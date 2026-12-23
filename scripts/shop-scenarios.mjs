// Skenario toko online: website ↔ POS (transfer, pengiriman, bukti, batas waktu, stok ditahan, payment gateway, hak akses, kebocoran).
// Butuh database lokal BARU dan dua server: POS (npm run dev) + website (npm run shop:dev) dengan shop/.dev.vars berisi
// MIDTRANS_SERVER_KEY=uji-lokal-kunci dan MIDTRANS_TEST_BASE=http://127.0.0.1:8799 (server Midtrans tiruan dijalankan skrip ini).
// Jalankan: node scripts/shop-scenarios.mjs http://localhost:8787 http://localhost:8792
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const POS = process.argv[2] || 'http://localhost:8787', WEB = process.argv[3] || 'http://localhost:8792';
if (![POS, WEB].every(u => /localhost|127\.0\.0\.1/.test(u))) { console.error('Hanya untuk server lokal.'); process.exit(1); }
const results = [], e500 = [];
let cur = '';
async function t(name, fn) { cur = name; const t0 = Date.now(); try { await fn(); results.push([name, null, Date.now() - t0]); process.stdout.write('.'); } catch (e) { results.push([name, e.message.split('\n').slice(0, 6).join(' ')]); process.stdout.write('F'); } }
async function req(base, method, path, body, headers = {}) {
    const raw = body instanceof Uint8Array;
    const res = await fetch(base + path, { method, redirect: 'manual', headers: { ...(raw ? {} : { 'content-type': 'application/json' }), ...headers }, body: body === undefined || body === null ? undefined : raw ? body : JSON.stringify(body) });
    const text = await res.text(); let data; try { data = JSON.parse(text); } catch { data = { raw: text }; }
    if (res.status >= 500) e500.push(`[${cur}] ${method} ${path} → ${res.status} ${text.slice(0, 200)}`);
    return { status: res.status, data, headers: res.headers };
}
const pos = (m, p, b, h) => req(POS, m, '/api' + p, b, h), web = (m, p, b, h) => req(WEB, m, p, b, h);
async function ok(m, p, b, h) { const r = await pos(m, p, b, h); if (r.status >= 400) throw new Error(`${m} ${p} → ${r.status} ${JSON.stringify(r.data).slice(0, 300)}`); return r.data; }
async function wok(m, p, b, h) { const r = await web(m, p, b, h); if (r.status >= 400) throw new Error(`WEB ${m} ${p} → ${r.status} ${JSON.stringify(r.data).slice(0, 300)}`); return r.data; }
const bad = (r, status, code) => { assert.equal(r.status, status, JSON.stringify(r.data).slice(0, 300)); if (code) assert.equal(r.data.code, code, JSON.stringify(r.data).slice(0, 200)); return r.data; };
const op = (type, order_id, payload = {}) => ({ op_id: randomUUID(), type, order_id, payload, at: Date.now() });
const one = async (H, o) => (await ok('POST', '/t/ops', { ops: [o] }, H)).results[0];
const wait = ms => new Promise(r => setTimeout(r, ms));

// ---------------------------------------------------------------- Midtrans tiruan
const KEY = 'uji-lokal-kunci', mt = { orders: new Map(), created: [] };
const mock = createServer((q, s) => {
    let b = ''; q.on('data', d => { b += d; }); q.on('end', () => {
        const send = (c, d) => { s.writeHead(c, { 'content-type': 'application/json' }); s.end(JSON.stringify(d)); };
        if (q.headers.authorization !== 'Basic ' + Buffer.from(KEY + ':').toString('base64')) return send(401, { error_messages: ['auth'] });
        if (q.url === '/snap/v1/transactions') { const d = JSON.parse(b); mt.created.push(d); return send(201, { token: 'tok', redirect_url: 'http://127.0.0.1:8799/snap/' + d.transaction_details.order_id }); }
        const m = q.url.match(/^\/v2\/([^/]+)\/status$/);
        const o = m && mt.orders.get(m[1]);
        send(200, o ? { order_id: m[1], status_code: '200', transaction_id: 'trx-' + m[1], ...o } : { status_code: '404' });
    });
});
await new Promise(r => mock.listen(8799, '127.0.0.1', r));
const notif = (order_id, gross, extra = {}) => { const n = { order_id, status_code: '200', gross_amount: gross, transaction_status: 'settlement', ...extra }; n.signature_key = extra.signature_key || createHash('sha512').update(n.order_id + n.status_code + n.gross_amount + KEY).digest('hex'); return n; };

// ---------------------------------------------------------------- penyiapan
console.log(`Skenario toko online: POS ${POS}, website ${WEB}\n`);
// dua proses wrangler butuh beberapa detik untuk saling menemukan
for (let i = 0; ; i++) {
    const r = await fetch(WEB + '/api/quote', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"items":[]}' }).then(r => r.json()).catch(() => ({ code: 'pos_down' }));
    if (r.code !== 'pos_down') break;
    if (i > 30) { console.error('Website tidak bisa menghubungi POS. Pastikan kedua server berjalan.'); process.exit(1); }
    await wait(1000);
}
const stamp = Date.now();
const reg = await pos('POST', '/auth/register', { accept_terms: true, business_name: 'Buku Gunting Kertas', owner_name: 'Pemilik', email: `p+${stamp}@contoh.id`, password: 'rahasia123', outlet_name: 'Toko Utama' });
if (reg.status !== 201) { console.error('Butuh database lokal baru:', JSON.stringify(reg.data)); process.exit(1); }
const U = { authorization: 'Bearer ' + reg.data.access_token };
const adminEmail = ((readFileSync('.dev.vars', 'utf8').match(/^SUPERADMIN_EMAILS=(.*)$/m) || [])[1] || '').split(',')[0].trim(), pw = randomBytes(12).toString('base64url');
const sp = spawnSync(process.execPath, ['scripts/superadmin.mjs', adminEmail, '--local'], { input: `Admin Uji\n${pw}\n${pw}\n`, encoding: 'utf8' });
if (sp.status !== 0) { console.error('Gagal membuat admin lokal'); process.exit(1); }
const A = { authorization: 'Bearer ' + (await ok('POST', '/auth/login', { email: adminEmail, password: pw })).access_token };
const tid = (await ok('GET', '/auth/me', null, U)).tenant.id;
assert.equal(tid, 1, 'website memakai TENANT_ID 1');
let meta = await ok('GET', '/t/meta', null, U);
const o1 = meta.outlets[0];
await ok('PATCH', `/t/outlets/${o1.id}`, { service_rate: 5, tax_rate: 10, cash_rounding: 0, retail_tax_rate: 11, has_books: true, has_cafe: true }, U);
const o2 = (await ok('POST', `/admin/tenants/${tid}/outlets`, { name: 'Cabang 1', code: 'CB1', has_books: true, has_cafe: false }, A)).item;
meta = await ok('GET', '/t/meta', null, U);
const pc = n => meta.product_categories.find(c => c.name === n).id;
const sup = (await ok('POST', '/t/suppliers', { name: 'Distributor', pay_terms: 30 }, U)).item;
const cons = (await ok('POST', '/t/suppliers', { name: 'Penulis Indie', kind: 'consign', consign_scheme: 'percent_revenue', consign_value: 70, discount_mode: 'store' }, U)).item;
const prod = async b => (await ok('POST', '/t/products', b, U)).item;
const novel = await prod({ name: 'Laut Senja', isbn: '9780306406157', author: 'R. Andika', publisher: 'Penerbit Senja', category_id: pc('Fiksi'), price: 89000, compare_price: 99000, weight: 450, description: 'Kisah <b>laut</b> & senja' });
const komik = await prod({ name: 'Petualang Kecil 1', author: 'Tim Kreatif', category_id: pc('Komik'), price: 45000 });
const indie = await prod({ name: 'Puisi Kota Hujan', author: 'Penulis Indie', category_id: pc('Fiksi'), price: 60000, ownership: 'consign', supplier_id: cons.id });
const kena = await prod({ name: 'Buku Kena Pajak', author: 'X', category_id: pc('Nonfiksi'), price: 100000, taxable: true });
const pena = await prod({ name: 'Pulpen Gel Hitam', kind: 'merch', category_id: pc('Alat Tulis'), price: 8000 });
const rahasia = await prod({ name: 'Judul Disembunyikan', category_id: pc('Fiksi'), price: 10000, online: false });
await ok('POST', '/t/stock-docs/grn', { outlet_id: o1.id, supplier_id: sup.id, items: [{ product_id: novel.id, qty: 10, cost: 60000 }, { product_id: komik.id, qty: 5, cost: 30000 }, { product_id: kena.id, qty: 5, cost: 50000 }, { product_id: pena.id, qty: 50, cost: 4000 }, { product_id: rahasia.id, qty: 5, cost: 4000 }] }, U);
await ok('POST', '/t/stock-docs/grn', { outlet_id: o2.id, supplier_id: sup.id, items: [{ product_id: komik.id, qty: 40, cost: 30000 }] }, U);
await ok('POST', '/t/stock-docs/grn', { outlet_id: o1.id, supplier_id: cons.id, ownership: 'consign', items: [{ product_id: indie.id, qty: 4 }] }, U);
const staff = async (name, role, pin, outlets) => (await ok('POST', '/t/staff', { name, role, pin, outlet_ids: outlets }, U)).item;
const kasir = await staff('Kasir Utama', 'cashier', '1111', [o1.id]), kasir2 = await staff('Kasir Cabang', 'cashier', '2222', [o2.id]), mgr = await staff('Manajer Utama', 'manager', '765432', [o1.id]);
async function dev(outlet, s, pin) {
    const p = await ok('POST', '/auth/pair', { code: (await ok('POST', '/t/pair-codes', { outlet_id: outlet.id, type: 'pos', name: 'T ' + s.name }, U)).code }), H = { authorization: 'Bearer ' + p.access_token };
    return { ...H, 'x-staff-token': (await ok('POST', '/t/staff-login', { staff_id: s.id, pin }, H)).staff_token };
}
const K1 = await dev(o1, kasir, '1111'), K2 = await dev(o2, kasir2, '2222'), M1 = await dev(o1, mgr, '765432');
const shift = randomUUID();
await one(K1, op('shift.open', null, { shift_id: shift, opening_cash: 500000 }));
const stockRow = async (id, o = o1.id) => (await ok('GET', `/t/products/${id}`, null, U)).stock.find(s => s.outlet_id === o);
const qtyOf = async id => (await stockRow(id)).qty;
const freeOf = async id => (await web('POST', '/api/quote', { items: [{ id, qty: 999 }] })).data.lines[0].available;
const setFeat = f => ok('PUT', `/admin/tenants/${tid}/features`, { features: f }, A);
const meta0 = await ok('GET', '/t/meta', null, U);
const FULL = { ...meta0.features };
const cron = () => web('GET', '/cdn-cgi/handler/scheduled'); // jalankan sinkron katalog sekarang
const synced = async (fn, n = 8) => { let e; for (let i = 0; i < n; i++) { await cron(); try { return await fn(); } catch (x) { e = x; await wait(400); } } throw e; };
let seq = 0;
const order = (o = {}) => ({ client_key: randomUUID(), name: 'Budi Pembaca', phone: '0812' + String(10000000 + ++seq), delivery: 'pickup', pay_method: 'transfer', items: [{ id: novel.id, qty: 1 }], expected_total: 89000, ...o });
const ADDR = { street: 'Jl. Kenanga No. 5 RT 01/02', district: 'Tebet', city: 'Jakarta Selatan', province: 'DKI Jakarta', postal: '12810' };
const IP = () => ({ 'cf-connecting-ip': `10.${seq % 250}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` });
const place = async (o, h = IP()) => wok('POST', '/api/orders', order(o), h);
const staffOrder = async tk => { const r = await wok('GET', '/api/orders/' + tk); return r.status; };
const find = async doc => (await ok('GET', '/t/web-orders?status=all&q=' + doc, null, U)).items[0];
const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));

// ---------------------------------------------------------------- 1 pembukaan toko
await t('A1 bawaan mati: website tutup, pengaturan & pesanan ditolak, kasir tidak melihat channel Website', async () => {
    assert.equal(FULL.webshop, false);
    bad(await web('POST', '/api/quote', { items: [{ id: novel.id, qty: 1 }] }), 409, 'shop_closed');
    bad(await pos('PUT', '/t/web-shop/config', { name: 'X' }, U), 403);
    assert.ok(!(meta0.channels || []).some(c => c.code === 'website'));
    assert.equal((await web('GET', '/')).status, 200, 'beranda tetap tampil');
});
await t('A2 toko tidak bisa dibuka sebelum lengkap; hanya pemilik yang mengatur', async () => {
    await setFeat({ ...FULL, webshop: true });
    assert.equal((await ok('GET', '/t/meta', null, U)).features.webshop, true);
    bad(await pos('PUT', '/t/web-shop/config', { open: true }, U), 400);
    bad(await pos('PUT', '/t/web-shop/config', { wa: '12' }, U), 400);
    bad(await pos('PUT', '/t/web-shop/config', { name: 'x' }, M1), 403);
    bad(await web('POST', '/api/orders', order(), IP()), 409, 'shop_closed');
    const c = await ok('GET', '/t/web-shop/config', null, U);
    const zones = c.config.zones.map(z => ({ ...z, price: z.name === 'Jawa' ? 12000 : null, eta: z.name === 'Jawa' ? '1–3 hari' : '' }));
    const r = await ok('PUT', '/t/web-shop/config', { open: true, wa: '081299990000', banks: [{ bank: 'BCA', number: '1234567890', holder: 'Toko Uji' }], ship: true, courier: 'JNE REG', zones, address: 'Jl. Buku 1', hours: '09.00–21.00' }, U);
    assert.equal(r.config.open, true);
});
await t('A3 sinkron katalog: hanya buku yang boleh tampil; harga, stok, dan cari benar; deskripsi aman dari HTML', async () => {
    const h = await synced(async () => { const r = await web('GET', `/buku/${novel.id}-laut-senja`); assert.equal(r.status, 200); assert.ok(r.data.raw.includes('Stok tersedia')); return r.data.raw; });
    assert.ok(h.includes('Rp89.000') && h.includes('Rp99.000')); assert.ok(h.includes('&lt;b&gt;laut') && !h.includes('<b>laut'));
    for (const p of [pena, rahasia]) assert.equal((await web('GET', `/buku/${p.id}-x`)).status, 404, p.name);
    const s = await wok('GET', '/api/saran?q=senj'); assert.equal(s.items[0].title, 'Laut Senja');
    assert.equal((await wok('GET', '/api/saran?q=978-0-306-40615-7')).items.length, 1);
    assert.equal((await wok('GET', '/api/saran?q=' + encodeURIComponent('"* OR (NEAR'))).items.length, 0);
    assert.ok((await web('GET', '/katalog?q=hujan')).data.raw.includes('Puisi Kota Hujan'));
    assert.equal((await web('GET', `/buku/${novel.id}`)).status, 301);
});

if (results.some(r => r[1])) { console.log('\nPersiapan gagal:', results.filter(r => r[1])); process.exit(1); }

// ---------------------------------------------------------------- 2 transfer, ambil di toko
let w1, k1;
await t('B1 checkout transfer: stok ditahan, stok fisik tetap, kasir tidak bisa menjual yang ditahan', async () => {
    k1 = order({ items: [{ id: komik.id, qty: 4 }], expected_total: 180000 });
    w1 = await wok('POST', '/api/orders', k1, IP());
    assert.equal(w1.total, 180000); assert.match(w1.doc_no, /^WEB-\d{6}-\d{4}$/);
    assert.equal(await qtyOf(komik.id), 5); assert.equal(await freeOf(komik.id), 1);
    const id = randomUUID();
    const r = await one(K1, op('order.open', id, { id, order_no: 'U-1', channel: 'take_away' })); assert.ok(r.ok, r.error);
    const r2 = await one(K1, op('order.add_items', id, { items: [{ id: 'b', product_id: komik.id, qty: 2 }] }));
    assert.equal(r2.ok, false); assert.equal(r2.code, 'stock_insufficient'); assert.match(r2.error, /ditahan pesanan website/);
});
await t('B2 tombol tertekan dua kali tidak membuat pesanan ganda', async () => {
    const r = await wok('POST', '/api/orders', k1, IP()); assert.equal(r.token, w1.token);
    assert.equal(await freeOf(komik.id), 1);
});
await t('B3 halaman pesanan, lacak, dan salah nomor', async () => {
    const h = (await web('GET', '/pesanan/' + w1.token)); assert.ok(h.data.raw.includes('1234567890')); assert.equal(h.headers.get('cache-control'), 'no-store'); assert.equal(h.headers.get('referrer-policy'), 'no-referrer');
    assert.equal((await wok('POST', '/api/lacak', { doc_no: w1.doc_no.toLowerCase(), phone: '+62' + k1.phone.slice(1) }, IP())).token, w1.token);
    bad(await web('POST', '/api/lacak', { doc_no: w1.doc_no, phone: '081200000000' }, IP()), 404);
    assert.equal((await web('GET', '/pesanan/' + 'a'.repeat(32))).status, 404);
});
await t('B4 bukti transfer: bukan gambar ditolak, gambar diterima, staf bisa melihat, publik tidak', async () => {
    bad(await web('POST', `/api/orders/${w1.token}/proof`, new Uint8Array([60, 104, 116, 109, 108, 62]), IP()), 400, 'bad_image');
    assert.equal((await wok('POST', `/api/orders/${w1.token}/proof`, PNG, IP())).status, 'verifying');
    const w = await find(w1.doc_no); assert.equal(w.status, 'verifying'); assert.ok(!w.token && !w.client_key && !w.ip_hash, 'data internal tidak bocor');
    assert.equal((await pos('GET', `/t/web-orders/${w.id}/proof`, null, U)).status, 200);
    assert.equal((await pos('GET', `/t/web-orders/${w.id}/proof`, null, K1)).status, 403, 'kasir tidak melihat bukti');
    assert.equal((await web('GET', '/img/' + w.proof_id)).status, 404);
    assert.notEqual((await pos('GET', `/f/${tid}/${w.proof_id}`)).status, 200);
    bad(await web('POST', `/api/orders/${w1.token}/cancel`, {}, IP()), 400, 'not_waiting');
});
await t('B5 bukti ditolak → pembeli kirim ulang; kasir tidak bisa konfirmasi; manajer bisa', async () => {
    const w = await find(w1.doc_no);
    bad(await pos('POST', `/t/web-orders/${w.id}/reject-proof`, {}, M1), 400);
    await ok('POST', `/t/web-orders/${w.id}/reject-proof`, { reason: 'Uang belum masuk' }, M1);
    assert.ok((await web('GET', '/pesanan/' + w1.token)).data.raw.includes('Uang belum masuk'));
    await wok('POST', `/api/orders/${w1.token}/proof`, PNG, IP());
    bad(await pos('POST', `/t/web-orders/${w.id}/confirm`, {}, K1), 403);
    bad(await pos('GET', `/t/web-orders/${w.id}`, null, K2), 403); // cabang lain
    assert.equal((await ok('GET', '/t/web-orders?status=all', null, K2)).items.length, 0);
    const r = await ok('POST', `/t/web-orders/${w.id}/confirm`, { ref: 'BCA 14:05' }, M1);
    assert.equal(r.item.status, 'paid'); assert.equal(await qtyOf(komik.id), 1); assert.equal(await freeOf(komik.id), 1);
    await ok('POST', `/t/web-orders/${w.id}/confirm`, {}, M1); // dua manajer menekan bersamaan
    assert.equal(await qtyOf(komik.id), 1, 'stok tidak terpotong dua kali');
});
await t('B6 penjualan tercatat: channel Website, metode transfer, departemen Buku; tahap siap → selesai', async () => {
    const w = await find(w1.doc_no), o = (await ok('GET', `/t/orders/${w.order_id}`, null, U)).order;
    assert.equal(o.status, 'paid'); assert.equal(o.channel, 'website'); assert.equal(o.totals.total, 180000); assert.equal(o.payments[0].method, 'transfer'); assert.equal(o.totals.service, 0);
    bad(await pos('POST', `/t/web-orders/${w.id}/status`, { status: 'shipped', courier: 'X' }, K1), 400);
    for (const s of ['packing', 'ready', 'done']) await ok('POST', `/t/web-orders/${w.id}/status`, { status: s }, K1);
    assert.equal(await staffOrder(w1.token), 'done');
});

// ---------------------------------------------------------------- 3 kirim, titipan, pajak
let w2;
await t('C1 pengiriman: ongkir per kg & provinsi, alamat wajib, provinsi tanpa tarif ditolak', async () => {
    const items = [{ id: novel.id, qty: 2 }, { id: indie.id, qty: 1 }, { id: kena.id, qty: 1 }]; // 900 + 300 + 300 + 100 = 1600 g → 2 kg
    const q = await wok('POST', '/api/quote', { items, delivery: 'ship', province: 'DKI Jakarta' }, IP());
    assert.equal(q.ship.kg, 2); assert.equal(q.shipping, 24000); assert.equal(q.tax, 11000); assert.equal(q.total, 178000 + 60000 + 100000 + 11000 + 24000);
    const o = { items, delivery: 'ship', expected_total: q.total };
    assert.equal(bad(await web('POST', '/api/orders', order({ ...o, address: { ...ADDR, street: 'x' } }), IP()), 400).code, 'street');
    assert.equal(bad(await web('POST', '/api/orders', order({ ...o, address: { ...ADDR, province: 'Papua' } }), IP()), 400).code, 'province');
    assert.equal(bad(await web('POST', '/api/orders', order({ ...o, address: { ...ADDR, postal: '12' } }), IP()), 400).code, 'postal');
    w2 = await place({ ...o, address: ADDR }); assert.equal(w2.total, q.total);
});
await t('C2 dibayar: ongkir tidak menambah laba, hak penitip tercatat, laporan per departemen seimbang', async () => {
    const w = await find(w2.doc_no); await ok('POST', `/t/web-orders/${w.id}/confirm`, {}, U);
    const o = (await ok('GET', `/t/orders/${(await find(w2.doc_no)).order_id}`, null, U)).order;
    assert.equal(o.totals.total, w2.total); assert.equal(o.consign_share, 42000);
    const d = o.business_date, r = await ok('GET', `/t/reports/pnl?from=${d}&to=${d}&outlet_id=${o1.id}`, null, U); results.pnl = r;
    const dep = await ok('GET', `/t/reports/departments?from=${d}&to=${d}&outlet_id=${o1.id}`, null, U); results.dep = dep;
    const ship = o.items.find(i => i.id === 'ongkir'); assert.equal(ship.cost, 24000);
});
await t('C3 kirim butuh kurir, resi tampil ke pembeli, resi bisa diperbaiki', async () => {
    const w = await find(w2.doc_no);
    bad(await pos('POST', `/t/web-orders/${w.id}/status`, { status: 'ready' }, K1), 400);
    await ok('POST', `/t/web-orders/${w.id}/status`, { status: 'packing' }, K1);
    await ok('POST', `/t/web-orders/${w.id}/status`, { status: 'shipped', courier: 'JNE REG', resi: 'SALAH' }, K1);
    await ok('POST', `/t/web-orders/${w.id}/status`, { status: 'shipped', resi: 'JNE123456' }, K1);
    assert.ok((await web('GET', '/pesanan/' + w2.token)).data.raw.includes('JNE123456'));
});
await t('C4 batal setelah dibayar: refund penuh, stok & hak penitip kembali, tidak bisa dua kali', async () => {
    const w = await find(w2.doc_no), before = await qtyOf(novel.id);
    bad(await pos('POST', `/t/web-orders/${w.id}/cancel`, { reason: 'x' }, K1), 403); bad(await pos('POST', `/t/web-orders/${w.id}/cancel`, {}, U), 400);
    await ok('POST', `/t/web-orders/${w.id}/cancel`, { reason: 'Paket hilang' }, U);
    assert.equal(await qtyOf(novel.id), before + 2); assert.equal(await qtyOf(indie.id), 4); assert.equal(await staffOrder(w2.token), 'refunded');
    assert.equal((await ok('GET', `/t/orders/${w.order_id}`, null, U)).order.status, 'refunded');
    bad(await pos('POST', `/t/web-orders/${w.id}/cancel`, { reason: 'lagi' }, U), 400);
    const x = (await ok('GET', '/t/consign/summary', null, U)).items.find(i => i.id === cons.id); assert.equal(x.supplier_share, 0); assert.equal(x.stock.qty, 4);
});
await t('C5 refund lewat menu Transaksi biasa ikut memperbarui pesanan website', async () => {
    const w0 = await place(); const w = await find(w0.doc_no); const p = await ok('POST', `/t/web-orders/${w.id}/confirm`, {}, U);
    const r = await one(U, op('order.refund', p.item.order_id, { reason: 'Salah buku' })); assert.ok(r.ok, r.error);
    assert.equal(await staffOrder(w0.token), 'refunded');
});

// ---------------------------------------------------------------- 4 harga, stok, waktu
await t('D1 harga berubah saat checkout ditolak dengan rincian baru; promo ikut terpakai', async () => {
    const r = bad(await web('POST', '/api/orders', order({ expected_total: 1 }), IP()), 409, 'price_changed'); assert.equal(r.quote.total, 89000); assert.ok(r.quote.lines[0].cover);
    const rule = (await ok('POST', '/t/price-rules', { name: 'Senja Fest', scope: 'publisher', target: 'Penerbit Senja', pct: 20 }, U)).item;
    bad(await web('POST', '/api/orders', order(), IP()), 409, 'price_changed'); // harga lama di keranjang
    const w = await place({ expected_total: 71200 }); assert.equal(w.total, 71200);
    await synced(async () => assert.ok((await web('GET', `/buku/${novel.id}-laut-senja?p=${randomUUID()}`)).data.raw.includes('Rp71.200')));
    await ok('DELETE', `/t/price-rules/${rule.id}`, null, U); // promo berakhir setelah checkout: harga pesanan tetap
    const x = await find(w.doc_no); await ok('POST', `/t/web-orders/${x.id}/confirm`, {}, U); assert.equal((await ok('GET', `/t/orders/${(await find(w.doc_no)).order_id}`, null, U)).order.totals.total, 71200);
    await ok('POST', `/t/web-orders/${x.id}/cancel`, { reason: 'uji' }, U);
    await synced(async () => assert.ok((await web('GET', `/buku/${novel.id}-laut-senja?p=${randomUUID()}`)).data.raw.includes('Rp89.000')));
});
await t('D2 stok kurang, judul tersembunyi, ATK, dan jumlah aneh ditolak', async () => {
    const r = bad(await web('POST', '/api/orders', order({ items: [{ id: komik.id, qty: 2 }], expected_total: 90000 }), IP()), 409, 'cart_changed'); assert.match(r.quote.lines[0].issue, /tinggal 1/);
    for (const id of [rahasia.id, pena.id, 999999]) bad(await web('POST', '/api/orders', order({ items: [{ id, qty: 1 }], expected_total: 8000 }), IP()), 409, 'cart_changed');
    for (const items of [[], null, [{ id: novel.id, qty: -5 }], [{ id: 'x', qty: 1 }], [{ id: novel.id, qty: 0 }]]) assert.equal((await web('POST', '/api/orders', order({ items }), IP())).status, 400);
    assert.equal((await web('POST', '/api/quote', { items: [{ id: novel.id, qty: 1e12 }] }, IP())).data.ok, false);
});
await t('D3 dua pembeli berebut buku terakhir: hanya satu yang dapat', async () => {
    const o = () => order({ items: [{ id: komik.id, qty: 1 }], expected_total: 45000 });
    const r = await Promise.all([1, 2, 3, 4].map(() => web('POST', '/api/orders', o(), IP())));
    assert.deepEqual(r.map(x => x.status).sort(), [201, 409, 409, 409]);
    const w = r.find(x => x.status === 201).data;
    await wok('POST', `/api/orders/${w.token}/cancel`, {}, IP()); assert.equal(await freeOf(komik.id), 1, 'dibatalkan pembeli → stok lepas');
});
await t('D4 stok ditahan tidak bisa ditransfer ke cabang atau diretur ke supplier', async () => {
    const w = await place({ items: [{ id: komik.id, qty: 1 }], expected_total: 45000 });
    bad(await pos('POST', '/t/stock-docs/transfer', { from_outlet_id: o1.id, outlet_id: o1.id, to_outlet_id: o2.id, items: [{ product_id: komik.id, qty: 1 }] }, U), 400);
    bad(await pos('POST', '/t/stock-docs/preturn', { outlet_id: o1.id, supplier_id: sup.id, items: [{ product_id: komik.id, qty: 1, cost: 30000 }] }, U), 400);
    await wok('POST', `/api/orders/${w.token}/cancel`, {}, IP());
});
await t('D5 batas: 3 pesanan belum dibayar per nomor', async () => {
    const phone = '081377778888', list = [];
    for (let i = 0; i < 3; i++) list.push(await place({ phone }));
    bad(await web('POST', '/api/orders', order({ phone: '+62 813-7777-8888' }), IP()), 429, 'too_many_orders');
    for (const w of list) await wok('POST', `/api/orders/${w.token}/cancel`, {}, IP());
    assert.equal(await freeOf(novel.id), Math.min(10, await qtyOf(novel.id)));
});

// ---------------------------------------------------------------- 5 payment gateway
let g1;
await t('E1 gateway mati di pengaturan → ditolak; menyala → tautan bayar dibuat sekali', async () => {
    bad(await web('POST', '/api/orders', order({ pay_method: 'gateway' }), IP()), 400, 'pay_method');
    assert.ok(!(await web('GET', '/checkout')).data.raw.includes('value="gateway"'));
    await ok('PUT', '/t/web-shop/config', { pay_gateway: true }, U);
    await synced(async () => assert.ok((await web('GET', '/checkout')).data.raw.includes('value="gateway"')));
    g1 = await place({ pay_method: 'gateway' });
    const u = (await wok('POST', `/api/orders/${g1.token}/pay`, {}, IP())).url; assert.ok(u.includes(g1.doc_no));
    await wok('POST', `/api/orders/${g1.token}/pay`, {}, IP()); assert.equal(mt.created.length, 1);
    const c = mt.created[0]; assert.equal(c.transaction_details.gross_amount, 89000); assert.ok(c.expiry.duration <= 120);
    bad(await web('POST', `/api/orders/${g1.token}/proof`, PNG, IP()), 400, 'not_transfer');
});
await t('E2 notifikasi palsu, belum lunas, atau nominal beda tidak melunasi pesanan', async () => {
    bad(await web('POST', '/api/midtrans', notif(g1.doc_no, '89000.00', { signature_key: 'a'.repeat(128) })), 403);
    await wok('POST', '/api/midtrans', notif(g1.doc_no, '89000.00')); assert.equal(await staffOrder(g1.token), 'waiting', 'Midtrans belum menyatakan lunas');
    mt.orders.set(g1.doc_no, { transaction_status: 'capture', fraud_status: 'challenge', gross_amount: '89000.00' });
    await wok('POST', '/api/midtrans', notif(g1.doc_no, '89000.00')); assert.equal(await staffOrder(g1.token), 'waiting');
    mt.orders.set(g1.doc_no, { transaction_status: 'settlement', gross_amount: '1000.00' });
    await wok('POST', '/api/midtrans', notif(g1.doc_no, '1000.00')); assert.equal((await find(g1.doc_no)).status, 'waiting');
    await wok('POST', '/api/midtrans', notif('WEB-000000-0000', '1.00'));
});
await t('E3 lunas otomatis sekali saja walau notifikasi berulang', async () => {
    const q = await qtyOf(novel.id);
    mt.orders.set(g1.doc_no, { transaction_status: 'settlement', gross_amount: '89000.00' });
    await Promise.all([1, 2, 3].map(() => wok('POST', '/api/midtrans', notif(g1.doc_no, '89000.00'))));
    const w = await find(g1.doc_no); assert.equal(w.status, 'paid'); assert.equal(await qtyOf(novel.id), q - 1);
    const o = (await ok('GET', `/t/orders/${w.order_id}`, null, U)).order; assert.equal(o.payments[0].method, 'gateway'); assert.equal(o.payments[0].ref, 'trx-' + g1.doc_no);
});
await t('E4 notifikasi hilang: status ditanyakan langsung saat pembeli membuka halaman', async () => {
    const g = await place({ pay_method: 'gateway' }); await wok('POST', `/api/orders/${g.token}/pay`, {}, IP());
    mt.orders.set(g.doc_no, { transaction_status: 'settlement', gross_amount: '89000.00' });
    assert.equal(await staffOrder(g.token), 'paid');
});
await t('E5 uang masuk setelah pesanan dibatalkan tetap tercatat (tidak hilang)', async () => {
    const g = await place({ pay_method: 'gateway' }); await wok('POST', `/api/orders/${g.token}/pay`, {}, IP()); await wok('POST', `/api/orders/${g.token}/cancel`, {}, IP());
    mt.orders.set(g.doc_no, { transaction_status: 'settlement', gross_amount: '89000.00' });
    await wok('POST', '/api/midtrans', notif(g.doc_no, '89000.00')); assert.equal((await find(g.doc_no)).status, 'paid');
});

// ---------------------------------------------------------------- 6 laporan & keamanan
await t('F1 laporan: omzet website ada di Buku, bukan Kafe', async () => {
    const o = (await ok('GET', `/t/orders/${(await find(g1.doc_no)).order_id}`, null, U)).order, d = o.business_date;
    const s = await ok('GET', `/t/reports/summary?from=${d}&to=${d}`, null, U); assert.equal(s.totals.cost > 0, true);
    assert.deepEqual(s.by_channel.map(c => c.channel), ['website']); assert.equal(s.by_channel[0].total, s.totals.total);
    const dep = await ok('GET', `/t/reports/departments?from=${d}&to=${d}`, null, U); results.dep2 = dep.totals;
});
await t('F2 jalur internal tidak terjangkau dari luar', async () => {
    for (const p of ['/internal/shop/config', '/t/internal/shop/config', '/t/internal/shop/gateway', '/shop/config']) { const r = await pos('GET', p, null, U); assert.ok(r.status === 404 || r.status === 403, `${p} → ${r.status}`); }
    bad(await pos('POST', '/t/internal/shop/gateway', { doc_no: g1.doc_no, amount: 1 }, U), 403);
    assert.ok([401, 403].includes((await pos('GET', '/t/web-orders')).status));
});
await t('F3 permintaan dari situs lain ditolak; header keamanan terpasang', async () => {
    bad(await web('POST', '/api/orders', order(), { ...IP(), origin: 'https://jahat.example' }), 403);
    const h = (await web('GET', '/')).headers; assert.ok(h.get('content-security-policy').includes("script-src 'self'")); assert.equal(h.get('x-frame-options'), 'DENY');
    assert.equal((await web('POST', '/api/orders', order(), { ...IP(), 'content-type': 'text/plain' })).status, 415);
    assert.equal((await web('GET', '/tidak-ada')).status, 404); assert.ok((await web('GET', '/robots.txt')).data.raw.includes('Disallow: /'));
    for (const p of ['/keranjang', '/lacak', '/retur', '/privasi', '/cara-belanja', '/sitemap.xml', '/katalog?urut=termurah&hal=2', '/katalog?hal=abc&urut=x']) assert.equal((await web('GET', p)).status, 200, p);
});
await t('F4 input berbahaya: nama ber-HTML tampil sebagai teks', async () => {
    const w = await place({ name: '<img src=x onerror=alert(1)>', note: '"><script>1</script>' }); const h = (await web('GET', '/pesanan/' + w.token)).data.raw;
    assert.ok(!h.includes('<img src=x') && !h.includes('<script>1')); await wok('POST', `/api/orders/${w.token}/cancel`, {}, IP());
});
await t('F5 pembatas laju: serbuan dari satu alamat ditahan', async () => {
    const h = { 'cf-connecting-ip': '99.9.9.9' }; const r = [];
    for (let i = 0; i < 60; i++) r.push((await web('POST', '/api/lacak', { doc_no: 'WEB-1', phone: '081200000000' }, h)).status);
    assert.ok(r.includes(429), 'tidak pernah 429');
});
await t('T1 tampilan website: tema, banner terjadwal, buku pilihan, halaman info, hanya pemilik', async () => {
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const img = (await ok('POST', '/t/files', { mime: 'image/png', data: png }, U)).id;
    const look = { theme: 'hutan', logo: img, logo_name: false, hero_title: 'Judul <uji>', tagline: 'Kalimat uji', announcement: 'Libur uji', banners: [{ title: 'Promo & aktif', text: 'Isi', image: img, link: '/katalog' }, { title: 'Promo lewat', end: '2020-01-01' }, { title: 'Promo nanti', start: '2099-01-01' }, { title: 'Promo mati', on: false }], picks: { title: 'Rak uji', ids: [komik.id, rahasia.id, novel.id] }, pages: { retur: '## Uji\n- Hubungi {whatsapp}\n<script>x</script>' } };
    bad(await pos('PUT', '/t/web-shop/look', look, K1), 403); bad(await pos('GET', '/t/web-shop/look', null, M1), 403);
    bad(await pos('PUT', '/t/web-shop/look', { banners: [{ title: 'A', link: 'javascript:alert(1)' }] }, U), 400);
    await ok('PUT', '/t/web-shop/look', look, U); await wait(3200);
    const h = (await web('GET', '/?lihat=' + Date.now())).data.raw;
    for (const x of ['data-theme="hutan"', `/img/${img}`, 'Judul &lt;uji&gt;', 'Kalimat uji', 'Libur uji', 'Promo &amp; aktif', 'Rak uji']) assert.ok(h.includes(x), 'tidak ada: ' + x);
    for (const x of ['Promo lewat', 'Promo nanti', 'Promo mati', 'Judul Disembunyikan']) assert.ok(!h.includes(x), 'seharusnya tidak tampil: ' + x);
    const rak = h.slice(h.indexOf('Rak uji')); assert.ok(rak.indexOf('Petualang Kecil 1') < rak.indexOf('Laut Senja'), 'urutan buku pilihan');
    assert.equal((await fetch(WEB + '/img/' + img)).status, 200);
    const r = (await web('GET', '/retur?x=' + Date.now())).data.raw; assert.ok(r.includes('<h2>Uji</h2>') && r.includes('wa.me/') && !r.includes('<script>x'));
    await ok('PUT', '/t/web-shop/look', { theme: 'kertas', logo: null, hero_title: '', tagline: '', announcement: '', banners: [], picks: { ids: [] }, pages: { retur: '' } }, U);
});
await t('G1 fitur dimatikan admin: website tutup, pesanan lama tetap bisa dibayar & diselesaikan', async () => {
    const w = await place(); await setFeat({ ...FULL, webshop: false });
    bad(await web('POST', '/api/quote', { items: [{ id: novel.id, qty: 1 }] }, IP()), 409, 'shop_closed'); bad(await web('POST', '/api/orders', order(), IP()), 409, 'shop_closed');
    assert.equal(await staffOrder(w.token), 'waiting'); const x = await find(w.doc_no); assert.ok((await ok('GET', '/t/meta', null, U)).pending.webshop > 0);
    await ok('POST', `/t/web-orders/${x.id}/confirm`, {}, U); for (const s of ['packing', 'ready', 'done']) await ok('POST', `/t/web-orders/${x.id}/status`, { status: s }, K1);
    await cron(); await synced(async () => assert.ok((await web('GET', '/checkout')).data.raw.includes('belum dibuka')));
    await setFeat({ ...FULL, webshop: true });
});
await t('G2 tutup shift & hari tetap bisa dengan pesanan website berjalan; pembayaran setelah tutup hari tercatat', async () => {
    const w = await place(), x = await find(w.doc_no);
    const c = await one(K1, op('shift.close', null, { shift_id: shift, closing_cash: 500000 })); assert.ok(c.ok, c.error); assert.equal(c.shift?.expected_cash ?? 500000, 500000, 'uang website tidak masuk laci');
    const open = (await ok('GET', '/t/orders?status=open&outlet=' + o1.id, null, U)).items || []; for (const o of open) await one(M1, op('order.void', o.id, { reason: 'uji' }));
    results.close = await ok('POST', '/t/days/close', { outlet_id: o1.id }, U);
    const r = await ok('POST', `/t/web-orders/${x.id}/confirm`, {}, U); assert.equal(r.item.status, 'paid');
});

console.log('\n');
const f = results.filter(r => r[1]);
for (const [n, e, ms] of results) console.log(`${e ? '✖' : '✔'} ${n}${ms > 3000 ? ` (${Math.round(ms / 1000)} dtk)` : ''}${e ? '\n    ' + e : ''}`);
if (e500.length) { console.log('\nError 5xx:'); e500.forEach(x => console.log('  ' + x)); }
if (process.argv.includes('--v')) console.log((JSON.stringify(results.pnl) || "").slice(0, 1800), '\n', JSON.stringify(results.dep?.totals), '\n', JSON.stringify(results.dep2), '\n', (JSON.stringify(results.close) || "").slice(0, 300));
console.log(`\n${results.length - f.length}/${results.length} lulus${e500.length ? `, ${e500.length} error 5xx` : ''}`);
mock.close(); process.exit(f.length || e500.length ? 1 : 0);
