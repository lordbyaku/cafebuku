// Website toko online "Buku Gunting Kertas". Halaman dibaca dari salinan katalog (D1); harga, stok, dan pesanan selalu lewat POS.
import { getState, setState, sync, pullConfig, pos } from './sync.js';
import { activeBanners, PAGES } from '../../src/lib/shop-look.js';
import { createPayment, gatewayReady, paidStatus, validSignature } from './midtrans.js';
import * as V from './views.js';

const PER_PAGE = 24;
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";
const LIST = 'id, title, author, publisher, price, list_price, stock, image, category_id';
const err = (status, message, code = 'error', data) => Object.assign(new Error(message), { status, code, data });
const json = (d, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const html = (s, status = 200, cache = 'no-store') => new Response(s, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': cache } });

async function context(env, url, ctx, req) {
    let st = await getState(env);
    // tombol "Lihat website" di Back Office (?lihat=…): pengaturan terbaru langsung dipakai, tanpa menunggu sinkron 5 menit
    if (req && url.searchParams.has('lihat') && Date.now() - (st.config_at || 0) > 3000) {
        try { await limited(env, req, 'lihat'); await pullConfig(env, st); st = await getState(env); } catch (e) { console.error('Pengaturan terbaru belum terambil:', e.message); }
    }
    // cadangan bila cron belum jalan (deploy pertama) atau terlambat
    if (Date.now() - (st.synced_at || 0) > 10 * 60000) ctx.waitUntil(sync(env).catch(e => console.error('Sinkron katalog gagal:', e.message)));
    const cfg = { open: false, name: 'Buku Gunting Kertas', ...(st.config || {}) };
    const counts = st.counts || {};
    return { env, cfg, st, host: url.host, gateway: !!cfg.pay_gateway && gatewayReady(env), cats: (st.categories || []).map(x => ({ ...x, n: counts[x.id] || 0 })).filter(x => x.n > 0) };
}

async function readBody(req, max = 60000) {
    if (!(req.headers.get('content-type') || '').includes('application/json')) throw err(415, 'Format tidak didukung');
    const text = await req.text();
    if (text.length > max) throw err(413, 'Data terlalu besar');
    try { const b = JSON.parse(text); if (b && typeof b === 'object') return b; } catch { /* di bawah */ }
    throw err(400, 'Data tidak valid');
}
/** Permintaan yang mengubah data hanya dari halaman website ini sendiri */
function sameOrigin(req, url) {
    const o = req.headers.get('origin');
    if (o && o !== url.origin) throw err(403, 'Permintaan ditolak');
}
async function limited(env, req, kind) {
    if (!env.LIMIT) return;
    const { success } = await env.LIMIT.limit({ key: `${kind}:${req.headers.get('cf-connecting-ip') || 'x'}` });
    if (!success) throw err(429, 'Terlalu banyak permintaan. Tunggu satu menit lalu coba lagi.', 'rate_limited');
}
async function ipHash(env, st, req) {
    const ip = req.headers.get('cf-connecting-ip');
    if (!ip) return '';
    let salt = st.salt;
    if (!salt) { salt = crypto.randomUUID(); await setState(env, { salt }); }
    const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + ip));
    return [...new Uint8Array(b)].slice(0, 16).map(x => x.toString(16).padStart(2, '0')).join('');
}

// ---------------------------------------------------------------- katalog
const rows = async (env, sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results;
const ORDER = { terbaru: 'created_at DESC, id DESC', terlaris: 'sold DESC, id DESC', termurah: 'price ASC, id ASC', termahal: 'price DESC, id DESC' };
const words = q => q.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean).slice(0, 8);

async function search(env, q, limit, offset = 0) {
    const digits = q.replace(/[\s-]/g, '');
    if (/^(97[89])?\d{9}[\dXx]$/.test(digits)) {
        const hit = await rows(env, `SELECT ${LIST} FROM products WHERE isbn = ? AND active = 1`, digits.length === 10 ? isbn13(digits) : digits);
        if (hit.length) return offset ? [] : hit;
    }
    const w = words(q);
    if (!w.length) return [];
    return rows(env, `SELECT ${LIST.split(', ').map(x => 'p.' + x).join(', ')} FROM products_fts f JOIN products p ON p.id = f.rowid WHERE products_fts MATCH ? AND p.active = 1 ORDER BY p.show DESC, f.rank LIMIT ? OFFSET ?`, w.map(x => `"${x}"*`).join(' '), limit, offset);
}
function isbn13(s) {
    const b = '978' + s.slice(0, 9);
    const sum = [...b].reduce((a, d, i) => a + Number(d) * (i % 2 ? 3 : 1), 0);
    return b + (10 - sum % 10) % 10;
}

async function page(req, env, url, ctx) {
    const path = url.pathname.replace(/\/+$/, '') || '/';
    let m;
    const c = await context(env, url, ctx, req);
    if (path === '/') {
        const look = c.cfg.look || {}, ids = (look.picks && look.picks.ids) || [];
        const [top, fresh, chosen] = await Promise.all([rows(env, `SELECT ${LIST} FROM products WHERE show = 1 AND sold > 0 ORDER BY sold DESC, id DESC LIMIT 12`), rows(env, `SELECT ${LIST} FROM products WHERE show = 1 ORDER BY created_at DESC, id DESC LIMIT 12`),
            ids.length ? rows(env, `SELECT ${LIST} FROM products WHERE show = 1 AND id IN (SELECT value FROM json_each(?))`, JSON.stringify(ids)) : []]);
        const picks = chosen.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
        const banners = activeBanners(look.banners, new Date(Date.now() + (c.cfg.tz ?? 420) * 60000).toISOString().slice(0, 10));
        const pool = [...picks, ...top, ...fresh], photo = pool.filter(b => b.image);
        const hero = [...new Map([...photo, ...pool].map(b => [b.id, b])).values()];
        return html(V.home(c, { banners, picks, top, fresh, hero, cats: [...c.cats].sort((a, b) => b.n - a.n).slice(0, 12) }), 200, 'public, max-age=60');
    }
    if (path === '/katalog' || (m = path.match(/^\/kategori\/(\d{1,9})(?:-[\w-]*)?$/))) {
        const q = path === '/katalog' ? (url.searchParams.get('q') || '').trim().slice(0, 80) : '';
        const cat = m ? c.cats.find(x => x.id === Number(m[1])) || (c.st.categories || []).find(x => x.id === Number(m[1])) : null;
        if (m && !cat) return html(V.message(c, 'Kategori tidak ditemukan', 'Mungkin kategorinya sudah diganti. Lihat semua koleksi di sini.'), 404);
        const sort = ORDER[url.searchParams.get('urut')] ? url.searchParams.get('urut') : 'terbaru';
        const p = Math.min(200, Math.max(1, Math.round(Number(url.searchParams.get('hal'))) || 1)), off = (p - 1) * PER_PAGE;
        if (q) await limited(env, req, 'cari');
        const list = q ? await search(env, q, PER_PAGE + 1, off)
            : await rows(env, `SELECT ${LIST} FROM products WHERE show = 1${cat ? ' AND category_id = ?' : ''} ORDER BY ${ORDER[sort]} LIMIT ? OFFSET ?`, ...(cat ? [cat.id] : []), PER_PAGE + 1, off);
        return html(V.listing(c, { q, cat, sort, page: p, cats: c.cats, items: list.slice(0, PER_PAGE), more: list.length > PER_PAGE }), 200, q ? 'no-store' : 'public, max-age=60');
    }
    if ((m = path.match(/^\/buku\/(\d{1,9})(?:-[\w-]*)?$/))) {
        const b = (await rows(env, 'SELECT * FROM products WHERE id = ? AND active = 1', Number(m[1])))[0];
        if (!b) return html(V.message(c, 'Buku tidak ditemukan', 'Buku ini sudah tidak dijual atau alamatnya salah.'), 404);
        if (path !== V.bookUrl(b)) return Response.redirect(url.origin + V.bookUrl(b), 301);
        const more = b.category_id ? await rows(env, `SELECT ${LIST} FROM products WHERE show = 1 AND category_id = ? AND id <> ? ORDER BY created_at DESC, id DESC LIMIT 6`, b.category_id, b.id) : [];
        return html(V.book(c, b, more), 200, 'public, max-age=60');
    }
    if (path === '/keranjang') return html(V.cartPage(c));
    if (path === '/checkout') return c.cfg.open ? html(V.checkoutPage(c)) : html(V.message(c, 'Pemesanan online belum dibuka', 'Kamu tetap bisa melihat koleksi kami dan datang langsung ke toko.'));
    if (path === '/lacak') return html(V.trackPage(c));
    if (Object.hasOwn(PAGES, path.slice(1))) return html(V.infoPage(c, path.slice(1)), 200, 'public, max-age=60');
    if ((m = path.match(/^\/pesanan\/([a-f0-9]{32})$/))) {
        try { return html(V.orderPage(c, (await pos(env, 'GET', '/orders/' + m[1])).order)); }
        catch (e) {
            if (e.status === 404) return html(V.message(c, 'Pesanan tidak ditemukan', 'Periksa lagi alamatnya, atau pakai menu Lacak pesanan.'), 404);
            return html(V.message(c, 'Status pesanan belum bisa dibuka', e.message), 503);
        }
    }
    if (path === '/robots.txt') return new Response(new URL(env.SITE_URL).host === url.host ? `User-agent: *\nDisallow: /pesanan/\nDisallow: /checkout\nDisallow: /keranjang\nSitemap: ${env.SITE_URL}/sitemap.xml\n` : 'User-agent: *\nDisallow: /\n', { headers: { 'content-type': 'text/plain' } });
    if (path === '/sitemap.xml') {
        const list = await rows(env, 'SELECT id, title FROM products WHERE show = 1 ORDER BY created_at DESC LIMIT 5000');
        const u = ['/', '/katalog', ...c.cats.map(V.catUrl), ...list.map(V.bookUrl)];
        return new Response(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${u.map(x => `<url><loc>${V.esc(env.SITE_URL + x)}</loc></url>`).join('')}</urlset>`, { headers: { 'content-type': 'application/xml', 'cache-control': 'public, max-age=86400' } });
    }
    return html(V.message(c, 'Halaman tidak ditemukan', 'Alamatnya mungkin salah ketik atau sudah dipindah.'), 404);
}

// ---------------------------------------------------------------- API
const withCovers = q => ({ ...q, lines: q.lines.map(l => ({ ...l, cover: V.cover({ id: l.id, title: l.name, image: l.image }), url: V.bookUrl({ id: l.id, title: l.name }) })) });
const IMG = [[[0xff, 0xd8, 0xff], 'image/jpeg'], [[0x89, 0x50, 0x4e, 0x47], 'image/png'], [[0x52, 0x49, 0x46, 0x46], 'image/webp']];

async function payUrl(env, url, token) {
    const { order } = await pos(env, 'GET', '/orders/' + token);
    if (order.pay_method !== 'gateway' || order.status !== 'waiting') throw err(400, 'Pesanan ini tidak menunggu pembayaran', 'not_waiting');
    if (order.pay_url) return order.pay_url;
    if (!gatewayReady(env)) throw err(503, 'Pembayaran online belum tersedia. Hubungi toko.', 'gateway_off');
    const u = await createPayment(env, order, url.origin);
    await pos(env, 'POST', `/orders/${token}/pay-url`, { url: u });
    return u;
}

async function api(req, env, url, ctx) {
    const path = url.pathname.slice(4), post = req.method === 'POST';
    let m;
    if (path === '/saran' && req.method === 'GET') {
        await limited(env, req, 'saran');
        const q = (url.searchParams.get('q') || '').trim().slice(0, 60);
        const list = q.length >= 2 ? await search(env, q, 6) : [];
        return json({ items: list.map(b => ({ title: b.title, author: b.author || '', price: b.price, stock: b.stock, url: V.bookUrl(b) })) });
    }
    // Notifikasi Midtrans: dari server Midtrans (bukan halaman kita) → tanda tangan, lalu status ditanyakan ulang ke Midtrans
    if (path === '/midtrans' && post) {
        if (!gatewayReady(env)) throw err(404, 'Tidak ditemukan');
        const n = await readBody(req);
        if (!(await validSignature(env, n))) throw err(403, 'Tanda tangan tidak valid');
        const paid = await paidStatus(env, String(n.order_id));
        if (paid) {
            try { await pos(env, 'POST', '/gateway', { doc_no: String(n.order_id), ...paid }); ctx.waitUntil(sync(env).catch(() => { })); }
            // nominal beda / pesanan tak dikenal: dicatat, jangan membuat Midtrans mengulang terus
            catch (e) { if (e.status >= 500) throw e; console.error('Notifikasi Midtrans ditolak POS:', n.order_id, e.message); }
        }
        return json({ ok: true });
    }
    if ((m = path.match(/^\/orders\/([a-f0-9]{32})$/)) && req.method === 'GET') {
        await limited(env, req, 'status');
        let { order } = await pos(env, 'GET', '/orders/' + m[1]);
        if (order.pay_method === 'gateway' && order.status === 'waiting' && order.pay_url && gatewayReady(env)) { // notifikasi terlambat/gagal
            const paid = await paidStatus(env, order.doc_no).catch(() => null);
            if (paid) { await pos(env, 'POST', '/gateway', { doc_no: order.doc_no, ...paid }); order = (await pos(env, 'GET', '/orders/' + m[1])).order; }
        }
        return json({ status: order.status });
    }
    if (!post) throw err(404, 'Tidak ditemukan');
    sameOrigin(req, url);
    if (path === '/quote') {
        await limited(env, req, 'quote');
        const b = await readBody(req);
        return json(withCovers(await pos(env, 'POST', '/quote', { items: b.items, delivery: b.delivery, province: b.province })));
    }
    if (path === '/orders') {
        await limited(env, req, 'order');
        const b = await readBody(req), st = await getState(env);
        if (b.pay_method === 'gateway' && !gatewayReady(env)) throw err(400, 'Cara pembayaran ini sedang tidak tersedia', 'pay_method');
        try {
            const { order } = await pos(env, 'POST', '/orders', { ...b, ip_hash: await ipHash(env, st, req) });
            ctx.waitUntil(sync(env).catch(() => { })); // stok yang ditahan langsung terlihat di katalog
            return json({ token: order.token, doc_no: order.doc_no, total: order.total }, 201);
        } catch (e) { if (e.data && e.data.quote) e.data.quote = withCovers(e.data.quote); throw e; }
    }
    if (path === '/lacak') {
        await limited(env, req, 'lacak');
        const b = await readBody(req);
        return json(await pos(env, 'POST', '/lookup', { doc_no: b.doc_no, phone: b.phone }));
    }
    if ((m = path.match(/^\/orders\/([a-f0-9]{32})\/(pay|cancel|proof)$/))) {
        await limited(env, req, 'order');
        const [, token, act] = m;
        if (act === 'pay') return json({ url: await payUrl(env, url, token) });
        if (act === 'cancel') {
            const r = await pos(env, 'POST', `/orders/${token}/cancel`, {});
            ctx.waitUntil(sync(env).catch(() => { }));
            return json({ status: r.order.status });
        }
        if (Number(req.headers.get('content-length') || 0) > 4_000_000) throw err(413, 'Ukuran foto maksimal 4 MB');
        const buf = new Uint8Array(await req.arrayBuffer());
        if (buf.byteLength > 4_000_000) throw err(413, 'Ukuran foto maksimal 4 MB');
        const type = IMG.find(([sig]) => sig.every((x, i) => buf[i] === x));
        if (!type) throw err(400, 'Kirim foto atau tangkapan layar (JPG, PNG, atau WebP)', 'bad_image');
        await pos(env, 'POST', `/orders/${token}/proof`, { check: true });
        const id = crypto.randomUUID(), key = x => `proof/${Number(env.TENANT_ID)}/${x}`; // tidak terjangkau /img maupun /api/f
        await env.MEDIA.put(key(id), buf, { httpMetadata: { contentType: type[1] } });
        try {
            const r = await pos(env, 'POST', `/orders/${token}/proof`, { proof_id: id });
            if (r.old) ctx.waitUntil(env.MEDIA.delete(key(r.old)));
            return json({ status: r.order.status });
        } catch (e) { ctx.waitUntil(env.MEDIA.delete(key(id))); throw e; }
    }
    throw err(404, 'Tidak ditemukan');
}

async function image(env, id) {
    const obj = await env.MEDIA.get(`${Number(env.TENANT_ID)}/${id}`);
    if (!obj) return new Response('Tidak ditemukan', { status: 404 });
    return new Response(obj.body, { headers: { 'content-type': (obj.httpMetadata && obj.httpMetadata.contentType) || 'image/webp', 'cache-control': 'public, max-age=31536000, immutable' } });
}

export default {
    async fetch(req, env, ctx) {
        const url = new URL(req.url);
        let res;
        try {
            if (url.host === 'www.' + new URL(env.SITE_URL).host) return Response.redirect(env.SITE_URL + url.pathname + url.search, 301);
            const img = url.pathname.match(/^\/img\/([\w-]{1,80})$/);
            // halaman umum disimpan di cache Cloudflare 1 menit (hanya di domain sendiri; workers.dev tidak punya cache)
            const cacheable = req.method === 'GET' && !url.pathname.startsWith('/api/');
            const key = new Request(url.origin + url.pathname + url.search);
            const hit = cacheable && await caches.default.match(key);
            if (hit) return hit;
            if (url.pathname.startsWith('/api/')) res = await api(req, env, url, ctx);
            else if (!['GET', 'HEAD'].includes(req.method)) res = json({ error: 'Metode tidak didukung' }, 405);
            else res = img ? await image(env, img[1]) : await page(req, env, url, ctx);
            res = new Response(res.body, res);
            for (const [k, v] of [['content-security-policy', CSP], ['x-content-type-options', 'nosniff'], ['referrer-policy', 'strict-origin-when-cross-origin'], ['strict-transport-security', 'max-age=31536000'], ['x-frame-options', 'DENY']]) res.headers.set(k, v);
            if (url.pathname.startsWith('/pesanan/')) res.headers.set('referrer-policy', 'no-referrer'); // alamat pesanan bersifat rahasia
            if (cacheable && res.status === 200 && (res.headers.get('cache-control') || '').startsWith('public')) ctx.waitUntil(caches.default.put(key, res.clone()));
            return res;
        } catch (e) {
            const status = e.status || 500;
            if (status >= 500) console.error('Kesalahan website:', url.pathname, e.stack || e.message);
            if (url.pathname.startsWith('/api/')) return json({ error: e.status ? e.message : 'Terjadi kesalahan. Coba lagi sebentar lagi.', code: e.code || 'error', ...(e.data && e.data.quote ? { quote: e.data.quote } : {}) }, status);
            return html(`<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Coba lagi</title><link rel="stylesheet" href="/style.css?v=3"><main class="wrap narrow empty"><h1>${status === 429 ? 'Terlalu banyak permintaan' : 'Halaman belum bisa dibuka'}</h1><p>${V.esc(status === 429 ? e.message : 'Ada gangguan sebentar. Muat ulang halaman ini dalam satu menit.')}</p><a class="btn" href="/">Ke beranda</a></main>`, status);
        }
    },
    async scheduled(event, env, ctx) { ctx.waitUntil(sync(env).then(r => console.log('Sinkron katalog:', JSON.stringify(r))).catch(e => console.error('Sinkron katalog gagal:', e.message))); }
};
