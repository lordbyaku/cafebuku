// Pesan mandiri (QR meja): tamu memindai QR meja → memilih menu → mengirim permintaan pesanan.
// Permintaan masuk antrean self_orders (BUKAN langsung jadi order). Kasir menerima → tablet kasir membuat order
// lewat operasi biasa (buka meja → tambah item → kirim dapur), sehingga harga, stok, tiket dapur & offline
// mengikuti aturan yang sama dengan input kasir. Pembayaran tetap di kasir.
import '../../public/js/shared/money.js';
import '../../public/js/shared/pricing.js';
import '../../public/js/shared/bundle.js';
import { bad, notFound, HttpError, readJson } from '../lib/http.js';
import { randomToken } from '../lib/crypto.js';
import { mediaUrl } from '../lib/media.js';
import { parseJson, requireOutlet, requirePerm, actorName, features } from './base.js';
import { getOutlet, channels, menuData, bundleGroups } from './master.js';

const { Pricing, Money, Bundle } = globalThis;
const now = () => Date.now();
const TOKEN = /^[A-Za-z0-9_-]{16,64}$/;
const LIMITS = { lines: 30, qty: 50, pendingPerTable: 3, perTable10Min: 8, pendingPerOutlet: 60, name: 40, note: 200, itemNote: 100 };

const gone = (msg, code = 'selforder_unavailable') => new HttpError(409, msg, code);

/** Fitur aktif? (paket Pro + saklar superadmin; butuh fitur meja) */
function featureOn(t) {
    const f = features(t);
    return !!(f.selforder && f.tables);
}

/** Channel harga untuk pesanan meja: dine-in aktif pertama */
function dineIn(t) {
    return channels(t).find(c => c.active && c.code === 'dine_in') || channels(t).find(c => c.active && c.type === 'dine_in') || null;
}

/** QR → meja + outlet; semua syarat dicek di sini (dipakai setiap endpoint tamu) */
function tableByToken(t, token) {
    if (!TOKEN.test(String(token || ''))) throw notFound('QR meja tidak dikenali. Minta bantuan pelayan.');
    const tb = t.db.one('SELECT * FROM tables WHERE qr_token = ?', String(token));
    if (!tb || !tb.is_active) throw notFound('QR meja tidak berlaku lagi. Minta bantuan pelayan.');
    const outlet = getOutlet(t, tb.outlet_id);
    if (!featureOn(t)) throw gone('Pemesanan lewat QR sedang tidak tersedia. Silakan pesan ke kasir/pelayan.', 'feature_disabled');
    if (!outlet.is_active || !outlet.self_order) throw gone('Outlet ini sedang tidak menerima pesanan lewat QR. Silakan pesan ke kasir/pelayan.');
    const ch = dineIn(t);
    if (!ch) throw gone('Pemesanan lewat QR sedang tidak tersedia. Silakan pesan ke kasir/pelayan.');
    return { tb, outlet, ch };
}

/** Menu untuk tamu: aktif, dijual di outlet, harga dine-in (harga outlet/channel diperhitungkan) */
function guestMenu(t, outlet, ch) {
    // Paket Promo hanya tampil pada jadwal & channel berlakunya
    const menus = menuData(t, outlet.id).menus.filter(m => !m.bundle || Bundle.activeAt(m.bundle, outlet, ch.code, now()));
    const groups = t.db.all('SELECT id, name, min_select, max_select, options FROM modifier_groups WHERE is_active = 1').map(g => {
        parseJson(g, ['options']);
        return { id: g.id, name: g.name, min_select: g.min_select, max_select: g.max_select, options: g.options.map(o => ({ id: o.id, name: o.name, price: o.price })) };
    }).concat(bundleGroups(menus).map(g => ({ id: g.id, name: g.name, min_select: g.min_select, max_select: g.max_select, options: g.options.map(o => ({ id: o.id, name: o.qty > 1 ? `${o.qty}× ${o.name}` : o.name, price: o.price })) })));
    const gids = new Set(groups.map(g => g.id));
    const tid = t.db.getMeta('tenant_id');
    return {
        categories: [...(menus.some(m => m.bundle) ? [{ id: Bundle.CATEGORY_ID, name: 'Paket Promo', color: '#f97316' }] : []), ...t.db.all('SELECT id, name, color FROM categories WHERE is_active = 1 ORDER BY sort, name')],
        groups,
        menus: menus.map(m => ({
            id: m.id, name: m.name, description: m.description || (m.bundle ? 'Isi: ' + [Bundle.summary(m.bundle.items), ...m.bundle.choices.map(c => c.name)].filter(Boolean).join(' + ') : ''), category_id: m.category_id,
            price: Pricing.basePrice(m, m.outlet_price, ch, m.channel_prices[ch.code] ?? null),
            image: m.image_id ? mediaUrl(t.env, tid, m.image_id) : null, color: m.color || null,
            sold_out: m.sold_out, taxable: !!m.taxable,
            group_ids: (m.modifier_group_ids || []).filter(id => gids.has(id))
        }))
    };
}

/** Validasi & hitung ulang permintaan tamu dari data master. Kembalikan item siap disimpan. */
function buildItems(t, outlet, ch, input) {
    if (!Array.isArray(input) || !input.length) throw bad('Belum ada menu yang dipilih');
    if (input.length > LIMITS.lines) throw bad(`Maksimal ${LIMITS.lines} baris menu per pesanan`);
    const menu = guestMenu(t, outlet, ch);
    const byId = new Map(menu.menus.map(m => [m.id, m]));
    const groups = new Map(menu.groups.map(g => [g.id, g]));
    return input.map(raw => {
        const m = byId.get(Number(raw && raw.menu_id));
        if (!m) throw gone('Ada menu yang sudah tidak tersedia. Muat ulang halaman.', 'menu_unavailable');
        if (m.sold_out) throw gone(`${m.name} sedang habis. Hapus dari pesanan.`, 'sold_out');
        const qty = Number(raw.qty);
        if (!Number.isInteger(qty) || qty < 1 || qty > LIMITS.qty) throw bad(`Jumlah ${m.name} harus 1–${LIMITS.qty}`);
        const optIds = Array.isArray(raw.option_ids) ? [...new Set(raw.option_ids.map(String))].slice(0, 30) : [];
        const mods = [];
        for (const oid of optIds) {
            const g = m.group_ids.map(id => groups.get(id)).find(g => g.options.some(o => o.id === oid));
            if (!g) throw gone(`Pilihan untuk ${m.name} sudah berubah. Muat ulang halaman.`, 'modifier_invalid');
            const o = g.options.find(o => o.id === oid);
            mods.push({ group: g.name, group_id: g.id, option_id: o.id, name: o.name, price: o.price });
        }
        for (const gid of m.group_ids) {
            const g = groups.get(gid), n = mods.filter(x => x.group_id === gid).length;
            if (n < g.min_select) throw bad(`${m.name}: pilih ${g.name}`);
            if (n > g.max_select) throw bad(`${m.name}: ${g.name} maksimal ${g.max_select} pilihan`);
        }
        const price = Pricing.unitPrice(m.price, mods);
        return { menu_id: m.id, name: m.name, qty, price, mods, note: String(raw.note || '').trim().slice(0, LIMITS.itemNote), taxable: m.taxable };
    });
}

/** Perkiraan total (pajak & service outlet) untuk ditampilkan ke tamu & kasir */
function estimate(outlet, items) {
    const tot = Money.calc({ type: 'dine_in', items: items.map((it, i) => ({ id: 'x' + i, ...it, status: 'new', discount: 0 })), discount: null }, outlet);
    return tot.total;
}

const publicView = r => ({ id: r.id, status: r.status, table_name: r.table_name, total: r.total, order_no: r.order_no || null, reason: r.reason || null, created_at: r.created_at, updated_at: r.updated_at, items: JSON.parse(r.items) });
const staffView = r => ({ ...publicView(r), outlet_id: r.outlet_id, table_id: r.table_id, guest_name: r.guest_name, note: r.note, order_id: r.order_id, handled_by: r.handled_by });

function loadReq(t, a, id) {
    const r = t.db.one('SELECT * FROM self_orders WHERE id = ?', String(id || ''));
    if (!r) throw notFound('Pesanan QR tidak ditemukan');
    requireOutlet(a, r.outlet_id);
    return r;
}
function setStatus(t, r, patch, from) {
    const d = { ...patch, updated_at: now() };
    const keys = Object.keys(d);
    const row = t.db.one(`UPDATE self_orders SET ${keys.map(k => `${k} = ?`).join(', ')} WHERE id = ? AND status IN (${from.map(() => '?').join(',')}) RETURNING *`, ...keys.map(k => d[k]), r.id, ...from);
    if (!row) throw new HttpError(409, r.status === 'pending' ? 'Pesanan ini sedang diproses' : r.status === 'accepted' ? 'Pesanan ini sudah diterima' + (r.handled_by ? ' oleh ' + r.handled_by : '') : 'Pesanan ini sudah ditolak', 'selforder_taken');
    t.broadcast(row.outlet_id, 'selforder.updated', staffView(row));
    return row;
}

export function registerSelfOrder(router) {
    // ---------------------------------------------------------------- tamu (publik, tanpa login)
    router.on('GET', '/public/menu', (t, req, a, p, url) => {
        const { tb, outlet, ch } = tableByToken(t, url.searchParams.get('token'));
        return {
            business: t.db.getMeta('tenant_name'),
            outlet: { name: outlet.name, tax_rate: outlet.tax_rate, tax_label: outlet.tax_label, service_rate: outlet.service_rate, tax_on_service: outlet.tax_on_service, tax_inclusive: outlet.tax_inclusive, cash_rounding: outlet.cash_rounding },
            table: { name: tb.name },
            ...guestMenu(t, outlet, ch)
        };
    }, { public: true });

    router.on('POST', '/public/orders', async (t, req, a) => {
        const body = await readJson(req, 50000);
        const { tb, outlet, ch } = tableByToken(t, body.token);
        if (a.lic && a.lic.w !== 1) throw gone('Pemesanan lewat QR sedang tidak tersedia. Silakan pesan ke kasir/pelayan.');
        const clientId = /^[A-Za-z0-9-]{8,64}$/.test(String(body.client_id || '')) ? String(body.client_id) : null;
        if (clientId) {
            const dup = t.db.one('SELECT * FROM self_orders WHERE table_id = ? AND client_id = ?', tb.id, clientId);
            if (dup) return publicView(dup); // kirim ulang (mis. koneksi putus) → tidak dobel
        }
        const items = buildItems(t, outlet, ch, body.items);
        // Batas wajar per meja & outlet (cegah iseng/spam; ditambah rate limit WAF per IP)
        if (t.db.val("SELECT COUNT(*) FROM self_orders WHERE table_id = ? AND status = 'pending'", tb.id) >= LIMITS.pendingPerTable) throw new HttpError(429, 'Masih ada pesanan yang menunggu konfirmasi kasir. Tunggu sebentar ya.', 'selforder_busy');
        if (t.db.val('SELECT COUNT(*) FROM self_orders WHERE table_id = ? AND created_at > ?', tb.id, now() - 600000) >= LIMITS.perTable10Min) throw new HttpError(429, 'Terlalu banyak pesanan dari meja ini. Silakan panggil pelayan.', 'selforder_busy');
        if (t.db.val("SELECT COUNT(*) FROM self_orders WHERE outlet_id = ? AND status = 'pending'", outlet.id) >= LIMITS.pendingPerOutlet) throw new HttpError(429, 'Kasir sedang sibuk. Coba lagi sebentar atau panggil pelayan.', 'selforder_busy');
        const at = now();
        const row = t.db.insert('self_orders', {
            id: 'qr-' + randomToken(12), outlet_id: outlet.id, table_id: tb.id, table_name: tb.name, status: 'pending',
            guest_name: String(body.guest_name || '').trim().slice(0, LIMITS.name), note: String(body.note || '').trim().slice(0, LIMITS.note),
            items: JSON.stringify(items), total: estimate(outlet, items), client_id: clientId, created_at: at, updated_at: at
        });
        t.broadcast(outlet.id, 'selforder.new', staffView(row));
        return publicView(row);
    }, { public: true });

    router.on('GET', '/public/orders/:id', (t, req, a, p, url) => {
        const { tb } = tableByToken(t, url.searchParams.get('token'));
        const r = t.db.one('SELECT * FROM self_orders WHERE id = ? AND table_id = ?', String(p.id), tb.id);
        if (!r) throw notFound('Pesanan tidak ditemukan');
        return publicView(r);
    }, { public: true });

    // ---------------------------------------------------------------- kasir (tablet)
    router.on('GET', '/self-orders', (t, req, a, p, url) => {
        const outletId = Number(url.searchParams.get('outlet') || a.outlet_id);
        requireOutlet(a, outletId);
        const rows = t.db.all("SELECT * FROM self_orders WHERE outlet_id = ? AND (status = 'pending' OR (status = 'accepted' AND order_id IS NULL) OR updated_at > ?) ORDER BY created_at", outletId, now() - 3 * 3600000);
        return { items: rows.map(staffView), enabled: featureOn(t) && !!getOutlet(t, outletId).self_order };
    });
    // Klaim atomik: hanya satu tablet yang bisa menerima; isi pesanan dikembalikan untuk dibuat jadi order oleh tablet
    router.on('POST', '/self-orders/:id/accept', (t, req, a, p) => {
        requirePerm(a, 'order');
        const r = loadReq(t, a, p.id);
        const item = staffView(setStatus(t, r, { status: 'accepted', handled_by: actorName(a) }, ['pending']));
        // Order yang sedang terbuka di meja ini (bisa saja baru dibuka tablet lain) → tablet menambahkan ke sana, bukan membuka meja lagi
        const open = t.db.one("SELECT data FROM orders WHERE outlet_id = ? AND table_id = ? AND status = 'open' ORDER BY opened_at LIMIT 1", r.outlet_id, r.table_id);
        return { item, open_order: open ? JSON.parse(open.data) : null };
    });
    // Tablet gagal membuat order setelah klaim (mis. menu berubah) → kembali menunggu
    router.on('POST', '/self-orders/:id/release', (t, req, a, p) => {
        requirePerm(a, 'order');
        const r = loadReq(t, a, p.id);
        if (r.order_id) throw new HttpError(409, 'Pesanan sudah menjadi order ' + r.order_no, 'selforder_taken');
        return { item: staffView(setStatus(t, r, { status: 'pending', handled_by: null }, ['accepted'])) };
    });
    router.on('POST', '/self-orders/:id/link', async (t, req, a, p) => {
        requirePerm(a, 'order');
        const r = loadReq(t, a, p.id);
        const body = await readJson(req);
        const o = t.db.one('SELECT id, order_no, outlet_id FROM orders WHERE id = ?', String(body.order_id || ''));
        // Order bisa saja masih di antrean tablet (offline sesaat): simpan nomor yang dikirim tablet
        const orderNo = o ? o.order_no : String(body.order_no || '').slice(0, 40);
        if (o && o.outlet_id !== r.outlet_id) throw bad('Order bukan dari outlet ini');
        if (r.status !== 'accepted') throw new HttpError(409, 'Pesanan belum diterima', 'selforder_taken');
        return { item: staffView(setStatus(t, r, { order_id: String(body.order_id || '').slice(0, 80), order_no: orderNo }, ['accepted'])) };
    });
    router.on('POST', '/self-orders/:id/reject', async (t, req, a, p) => {
        requirePerm(a, 'order');
        const r = loadReq(t, a, p.id);
        const body = await readJson(req);
        const reason = String(body.reason || '').trim().slice(0, 120) || 'Ditolak kasir';
        return { item: staffView(setStatus(t, r, { status: 'rejected', reason, handled_by: actorName(a) }, ['pending'])) };
    });

    // ---------------------------------------------------------------- back office: QR meja
    router.on('GET', '/table-qr', (t, req, a, p, url) => {
        requirePerm(a, 'outlet');
        const outletId = Number(url.searchParams.get('outlet'));
        requireOutlet(a, outletId);
        const outlet = getOutlet(t, outletId);
        // Meja tanpa kode dibuatkan saat pertama kali dicetak
        for (const tb of t.db.all('SELECT id FROM tables WHERE outlet_id = ? AND qr_token IS NULL', outletId)) t.db.exec('UPDATE tables SET qr_token = ? WHERE id = ?', randomToken(18), tb.id);
        const areas = Object.fromEntries(t.db.all('SELECT id, name FROM areas WHERE outlet_id = ?', outletId).map(x => [x.id, x.name]));
        return {
            tenant_id: t.db.getMeta('tenant_id'), outlet: { id: outlet.id, name: outlet.name, self_order: !!outlet.self_order }, enabled: featureOn(t),
            tables: t.db.all('SELECT id, name, area_id, qr_token, is_active FROM tables WHERE outlet_id = ? ORDER BY sort, name', outletId).map(x => ({ ...x, area: areas[x.area_id] || '' }))
        };
    });
    // Ganti kode QR (mis. QR difoto & disalahgunakan): QR lama langsung tidak berlaku
    router.on('POST', '/tables/:id/qr-reset', (t, req, a, p) => {
        requirePerm(a, 'outlet');
        const tb = t.db.one('SELECT * FROM tables WHERE id = ?', Number(p.id));
        if (!tb) throw notFound('Meja tidak ditemukan');
        requireOutlet(a, tb.outlet_id);
        const token = randomToken(18);
        t.db.exec('UPDATE tables SET qr_token = ? WHERE id = ?', token, tb.id);
        return { id: tb.id, qr_token: token };
    });
}

/** Bersihkan antrean lama (dipanggil alarm harian) */
export function cleanupSelfOrders(t) {
    t.db.exec('DELETE FROM self_orders WHERE created_at < ?', now() - 14 * 86400000);
}

