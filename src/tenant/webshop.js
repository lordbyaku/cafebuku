// Toko online (website) — sisi POS. Website adalah Worker terpisah (folder shop/) yang hanya bisa memanggil jalur
// /internal/shop/* lewat service binding (src/shop-entry.js); tidak ada endpoint publik baru di alamat POS.
//
// Alur: checkout → stok DITAHAN (product_stock.reserved) + web_orders 'waiting' → bukti transfer ('verifying') →
// dikonfirmasi staf / payment gateway → jadi order lunas biasa di channel "Website" (stok, HPP, konsinyasi, laporan ikut
// aturan kasir) → disiapkan → siap diambil / dikirim → selesai. Tidak dibayar sampai batas waktu → stok dilepas.
import '../../public/js/shared/retail.js';
import '../../public/js/shared/money.js';
import '../../public/js/shared/order-ops.js';
import { bad, forbidden, notFound, readJson, json, HttpError } from '../lib/http.js';
import { businessDate } from '../lib/time.js';
import { parseJson, requirePerm, requireOutlet, scopeOutlets, actorName, can, requireFeature, isOwner } from './base.js';
import { audit, getOutlet } from './master.js';
import { productsByIds, stockByIds, priceRules, inList, holdStock } from './retail-core.js';
import { settleWebOrder, applyOrderOp } from './orders.js';
import { cleanLook, DEFAULT_LOOK, HERO_TITLE, TAGLINE, PICKS_TITLE, PAGES, THEMES, TOKENS } from '../lib/shop-look.js';

const { Retail, Money } = globalThis;
const now = () => Date.now();
const HOUR = 3600000;

/** Status yang masih perlu ditangani staf */
export const WEB_OPEN = ['waiting', 'verifying', 'paid', 'packing', 'ready', 'shipped'];
const UNPAID = ['waiting', 'verifying'];
const PAID = ['paid', 'packing', 'ready', 'shipped', 'done'];

const PROVINCES = {
    'Jawa': ['Banten', 'DKI Jakarta', 'Jawa Barat', 'Jawa Tengah', 'DI Yogyakarta', 'Jawa Timur'],
    'Bali & Nusa Tenggara': ['Bali', 'Nusa Tenggara Barat', 'Nusa Tenggara Timur'],
    'Sumatra': ['Aceh', 'Sumatera Utara', 'Sumatera Barat', 'Riau', 'Kepulauan Riau', 'Jambi', 'Sumatera Selatan', 'Kepulauan Bangka Belitung', 'Bengkulu', 'Lampung'],
    'Kalimantan': ['Kalimantan Barat', 'Kalimantan Tengah', 'Kalimantan Selatan', 'Kalimantan Timur', 'Kalimantan Utara'],
    'Sulawesi': ['Sulawesi Utara', 'Gorontalo', 'Sulawesi Tengah', 'Sulawesi Barat', 'Sulawesi Selatan', 'Sulawesi Tenggara'],
    'Maluku & Papua': ['Maluku', 'Maluku Utara', 'Papua', 'Papua Barat', 'Papua Barat Daya', 'Papua Tengah', 'Papua Pegunungan', 'Papua Selatan']
};
export const ALL_PROVINCES = Object.values(PROVINCES).flat();

const DEFAULT_CONFIG = {
    open: false, outlet_id: null, name: 'Buku Gunting Kertas', tagline: '', announcement: '', wa: '', instagram: '', address: '', hours: '',
    pay_transfer: true, pay_gateway: false, banks: [],
    pickup: true, ship: false, courier: '', default_weight: 300, packing_weight: 100,
    zones: Object.entries(PROVINCES).map(([name, provinces]) => ({ name, provinces, price: null, eta: '' })), // harga kosong = belum dilayani
    hold_hours: 24, max_qty: 10
};
export function webConfig(t) {
    const c = { ...DEFAULT_CONFIG, ...t.db.getMeta('webshop', {}) };
    if (!c.outlet_id || !t.db.one('SELECT id FROM outlets WHERE id = ? AND has_books = 1 AND is_active = 1', c.outlet_id)) {
        c.outlet_id = t.db.val('SELECT id FROM outlets WHERE has_books = 1 AND is_active = 1 ORDER BY id LIMIT 1');
    }
    return c;
}

const str = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, n);
const int = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) && v !== '' && v !== null ? Math.min(hi, Math.max(lo, n)) : d; };

/** Nomor HP Indonesia → 62… (kosong bila tidak valid) */
export function phone62(v) {
    let p = String(v || '').replace(/[^\d+]/g, '').replace(/^\+/, '');
    if (p.startsWith('0')) p = '62' + p.slice(1); else if (p.startsWith('8')) p = '62' + p;
    return /^628\d{7,12}$/.test(p) ? p : '';
}

function cleanConfig(t, b, cur) {
    const c = { ...cur };
    for (const k of ['open', 'pay_transfer', 'pay_gateway', 'pickup', 'ship']) if (b[k] !== undefined) c[k] = b[k] === true || b[k] === 1 || b[k] === '1';
    for (const [k, n] of [['name', 60], ['tagline', 120], ['announcement', 200], ['instagram', 60], ['address', 300], ['hours', 120], ['courier', 60]]) if (b[k] !== undefined) c[k] = str(b[k], n);
    if (b.wa !== undefined) { c.wa = b.wa ? phone62(b.wa) : ''; if (b.wa && !c.wa) throw bad('Nomor WhatsApp toko tidak valid (contoh: 081234567890)'); }
    if (b.outlet_id !== undefined) {
        const o = t.db.one('SELECT id, has_books, is_active FROM outlets WHERE id = ?', Number(b.outlet_id));
        if (!o || !o.has_books || !o.is_active) throw bad('Pilih outlet aktif yang menjual buku');
        c.outlet_id = o.id;
    }
    if (b.default_weight !== undefined) c.default_weight = int(b.default_weight, 1, 50000, 300);
    if (b.packing_weight !== undefined) c.packing_weight = int(b.packing_weight, 0, 50000, 100);
    if (b.hold_hours !== undefined) c.hold_hours = int(b.hold_hours, 1, 168, 24);
    if (b.max_qty !== undefined) c.max_qty = int(b.max_qty, 1, 500, 10);
    if (b.banks !== undefined) {
        c.banks = (Array.isArray(b.banks) ? b.banks : []).map(x => ({ bank: str(x.bank, 40), number: str(x.number, 40), holder: str(x.holder, 80) })).filter(x => x.bank || x.number || x.holder).slice(0, 6);
        if (c.banks.some(x => !x.bank || !x.number || !x.holder)) throw bad('Rekening: bank, nomor, dan nama pemilik wajib diisi semua');
    }
    if (b.zones !== undefined) {
        const seen = new Set();
        c.zones = (Array.isArray(b.zones) ? b.zones : []).slice(0, 40).map(z => {
            const provinces = (Array.isArray(z.provinces) ? z.provinces : []).map(String).filter(p => ALL_PROVINCES.includes(p));
            for (const p of provinces) { if (seen.has(p)) throw bad(`Provinsi ${p} ada di dua zona`); seen.add(p); }
            const empty = z.price === null || z.price === '' || z.price === undefined;
            const price = empty ? null : Math.round(Number(z.price));
            if (!empty && !(price >= 0 && price <= 10_000_000)) throw bad('Tarif ongkir tidak valid');
            return { name: str(z.name, 60) || 'Zona', provinces, price, eta: str(z.eta, 40) };
        });
    }
    if (c.open) {
        if (!c.pay_transfer && !c.pay_gateway) throw bad('Aktifkan minimal satu cara pembayaran sebelum membuka toko');
        if (c.pay_transfer && !c.pay_gateway && !c.banks.length) throw bad('Isi minimal satu rekening bank sebelum membuka toko');
        if (!c.pickup && !c.ship) throw bad('Aktifkan minimal satu cara pengiriman (ambil di toko atau kirim)');
        if (c.ship && !c.zones.some(z => z.price !== null && z.provinces.length)) throw bad('Isi tarif ongkir minimal satu zona, atau matikan pengiriman');
        if (!c.wa) throw bad('Isi nomor WhatsApp toko agar pembeli bisa menghubungi');
    }
    return c;
}

/** Tampilan website (tema, logo, banner, buku pilihan, halaman info); terpisah dari pengaturan toko */
const webLook = t => ({ ...DEFAULT_LOOK, ...t.db.getMeta('webshop_look', {}) });

/** Bagian pengaturan yang boleh dilihat pengunjung website */
function publicConfig(t) {
    const c = webConfig(t);
    const o = c.outlet_id ? getOutlet(t, c.outlet_id) : null;
    return {
        open: !!(c.open && o), name: c.name, tagline: c.tagline, announcement: c.announcement, wa: c.wa, instagram: c.instagram,
        address: c.address || (o ? o.address || '' : ''), hours: c.hours, outlet: o ? o.name : '', outlet_id: c.outlet_id,
        pay_transfer: c.pay_transfer && c.banks.length > 0, pay_gateway: c.pay_gateway, pickup: c.pickup, ship: c.ship, courier: c.courier,
        provinces: c.ship ? c.zones.filter(z => z.price !== null).flatMap(z => z.provinces).sort((a, b) => a.localeCompare(b)) : [],
        hold_hours: c.hold_hours, max_qty: c.max_qty, look: webLook(t), tz: o ? o.tz_offset_min : 420
    };
}

const today = o => businessDate(now(), o.tz_offset_min, o.day_cutoff_hour);
const sellable = p => p && p.is_active && p.online && p.kind === 'book';

// ---------------------------------------------------------------- hitung keranjang
export function shippingOf(cfg, province, grams) {
    const z = cfg.zones.find(x => x.price !== null && x.provinces.includes(province));
    if (!z) return null;
    const kg = Math.max(1, Math.ceil(grams / 1000));
    return { zone: z.name, kg, eta: z.eta, cost: z.price * kg };
}

/** Item ongkir: masuk omzet Buku dengan HPP sama besar (titipan untuk kurir), jadi tidak mengubah laba. */
const shipItem = cost => ({ id: 'ongkir', name: 'Ongkos kirim', dept: 'book', station: 'Ritel', qty: 1, price: cost, base_price: cost, taxable: false, mods: [] });

function cleanCart(items, cfg) {
    const m = new Map();
    for (const x of Array.isArray(items) ? items.slice(0, 200) : []) {
        const id = Math.round(Number(x && x.id)), qty = Math.round(Number(x && x.qty));
        if (id > 0 && qty > 0) m.set(id, Math.min(9999, (m.get(id) || 0) + qty));
    }
    if (m.size > 60) throw bad('Maksimal 60 judul per pesanan', 'cart_too_big');
    return m;
}

function quote(t, b, cfg = webConfig(t)) {
    if (!cfg.outlet_id) throw new HttpError(409, 'Toko online belum siap', 'shop_closed');
    const outlet = getOutlet(t, cfg.outlet_id);
    const cart = cleanCart(b.items, cfg);
    const ids = [...cart.keys()];
    const products = productsByIds(t, ids), stock = stockByIds(t, outlet.id, ids), rules = priceRules(t), date = today(outlet);
    const lines = [];
    let grams = 0;
    for (const [id, qty] of cart) {
        const p = products.get(id), s = stock.get(id);
        if (!sellable(p)) { lines.push({ id, qty, ok: false, available: 0, name: p ? p.name : 'Buku tidak ditemukan', price: 0, issue: 'Tidak dijual lagi di website' }); continue; }
        const available = Math.min(cfg.max_qty, Math.max(0, s ? s.qty - (s.reserved || 0) : 0));
        const pr = Retail.priceOf({ ...p, outlet_price: s ? s.price : null }, rules, outlet.id, date);
        const issue = !available ? 'Stok habis' : qty > available ? (available === cfg.max_qty ? `Maksimal ${available} per pesanan` : `Stok tinggal ${available}`) : '';
        lines.push({ id, qty, ok: !issue, available, issue, name: p.name, author: p.author, image: p.image_id || '', price: pr.price, list_price: pr.list_price || 0, taxable: !!p.taxable, barcode: p.barcode || p.isbn || '' });
        grams += (p.weight || cfg.default_weight) * qty;
    }
    if (lines.length) grams += cfg.packing_weight;
    const good = lines.filter(l => l.ok);
    const ship = b.delivery === 'ship' && cfg.ship ? shippingOf(cfg, String(b.province || ''), grams) : null;
    const items = good.map(l => ({ id: 'p' + l.id, dept: 'book', qty: l.qty, price: l.price, taxable: l.taxable }));
    const goods = Money.calc({ type: 'online', items }, outlet);
    const total = Money.calc({ type: 'online', items: ship && ship.cost ? [...items, shipItem(ship.cost)] : items }, outlet);
    return {
        lines, ok: lines.length > 0 && good.length === lines.length, weight: grams,
        subtotal: goods.subtotal, tax: goods.tax_included ? 0 : goods.tax, shipping: ship ? ship.cost : 0, ship, total: total.total
    };
}

// ---------------------------------------------------------------- pesanan
const load = (t, id) => parseJson(t.db.one('SELECT * FROM web_orders WHERE id = ?', String(id)), ['items', 'address']);
const byToken = (t, token) => {
    const o = /^[a-f0-9]{32}$/.test(String(token)) ? parseJson(t.db.one('SELECT * FROM web_orders WHERE token = ?', token), ['items', 'address']) : null;
    if (!o) throw notFound('Pesanan tidak ditemukan');
    return o;
};

function hold(t, o, sign) {
    if (sign > 0 ? o.held : !o.held) return;
    for (const l of o.items) holdStock(t, o.outlet_id, l.id, sign * l.qty);
    t.db.exec('UPDATE web_orders SET held = ? WHERE id = ?', sign > 0 ? 1 : 0, o.id);
    o.held = sign > 0 ? 1 : 0;
}

function setStatus(t, o, status, extra = {}) {
    const d = { status, updated_at: now(), ...extra };
    t.db.update('web_orders', o.id, d);
    Object.assign(o, d);
    return o;
}

const notify = (t, o, type = 'web.order') => t.broadcast(o.outlet_id, type, { id: o.id, doc_no: o.doc_no, outlet_id: o.outlet_id, status: o.status, total: o.total, customer_name: o.customer_name });

/** Lepas stok pesanan yang tidak dibayar sampai batas waktu. Yang sudah mengirim bukti menunggu keputusan staf. */
export function expireWebOrders(t) {
    const rows = t.db.all("SELECT * FROM web_orders WHERE status = 'waiting' AND expires_at < ? LIMIT 200", now()).map(o => parseJson(o, ['items', 'address']));
    if (!rows.length) return 0;
    t.ctx.storage.transactionSync(() => { for (const o of rows) { hold(t, o, -1); setStatus(t, o, 'expired'); } });
    for (const o of rows) notify(t, o, 'web.updated');
    return rows.length;
}

/** Data pesanan untuk pembeli (halaman lacak) — tanpa catatan internal */
function publicOrder(t, o) {
    const c = webConfig(t), out = getOutlet(t, o.outlet_id);
    return {
        token: o.token, doc_no: o.doc_no, status: o.status, customer_name: o.customer_name, phone: o.phone, delivery: o.delivery, address: o.address,
        items: o.items.map(l => ({ id: l.id, name: l.name, author: l.author, image: l.image, qty: l.qty, price: l.price })),
        subtotal: o.subtotal, tax: o.tax, shipping: o.shipping, total: o.total, pay_method: o.pay_method, pay_url: UNPAID.includes(o.status) ? o.pay_url || '' : '',
        proof: !!o.proof_id, proof_note: o.proof_note || '', courier: o.courier || '', resi: o.resi || '', note: o.note || '',
        cancel_reason: o.cancel_reason || '', created_at: o.created_at, expires_at: o.expires_at, paid_at: o.paid_at, ready_at: o.ready_at, done_at: o.done_at,
        banks: o.pay_method === 'transfer' && UNPAID.includes(o.status) ? c.banks : [], wa: c.wa,
        store: { name: out.name, address: c.address || out.address || '', hours: c.hours }
    };
}

function createOrder(t, b) {
    expireWebOrders(t);
    const cfg = webConfig(t);
    if (!cfg.open || !cfg.outlet_id) throw new HttpError(409, 'Toko online sedang tutup', 'shop_closed');
    const key = String(b.client_key || '');
    if (!/^[\w-]{16,64}$/.test(key)) throw bad('Kunci pesanan tidak valid');
    const dup = t.db.one('SELECT id FROM web_orders WHERE client_key = ?', key);
    if (dup) return { order: load(t, dup.id), duplicate: true }; // tombol tertekan dua kali / jaringan terputus

    const name = str(b.name, 80), phone = phone62(b.phone), email = str(b.email, 120);
    if (name.length < 2) throw bad('Isi nama penerima', 'name');
    if (!phone) throw bad('Nomor WhatsApp tidak valid. Contoh: 081234567890', 'phone');
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw bad('Alamat email tidak valid', 'email');
    const delivery = b.delivery === 'ship' ? 'ship' : 'pickup';
    if (delivery === 'ship' && !cfg.ship) throw bad('Pengiriman sedang tidak tersedia. Pilih ambil di toko.', 'delivery');
    if (delivery === 'pickup' && !cfg.pickup) throw bad('Ambil di toko sedang tidak tersedia. Pilih kirim ke alamat.', 'delivery');
    let address = null;
    if (delivery === 'ship') {
        const x = b.address || {};
        address = { street: str(x.street, 300), district: str(x.district, 80), city: str(x.city, 80), province: str(x.province, 60), postal: str(x.postal, 5) };
        if (address.street.length < 8) throw bad('Tulis alamat lengkap: jalan, nomor rumah, RT/RW', 'street');
        if (!address.district) throw bad('Isi kecamatan', 'district');
        if (!address.city) throw bad('Isi kota atau kabupaten', 'city');
        if (!/^\d{5}$/.test(address.postal)) throw bad('Kode pos terdiri dari 5 angka', 'postal');
    }
    const pay = b.pay_method === 'gateway' ? 'gateway' : 'transfer';
    if (pay === 'gateway' ? !cfg.pay_gateway : !(cfg.pay_transfer && cfg.banks.length)) throw bad('Cara pembayaran ini sedang tidak tersedia', 'pay_method');

    // Pesanan palsu menahan stok: batasi pesanan belum dibayar per nomor & per alamat jaringan
    const ip = str(b.ip_hash, 64);
    if ((t.db.val("SELECT COUNT(*) FROM web_orders WHERE phone = ? AND status = 'waiting'", phone) || 0) >= 3) throw new HttpError(429, 'Masih ada 3 pesanan yang belum dibayar dengan nomor ini. Selesaikan atau batalkan dulu.', 'too_many_orders');
    if (ip && (t.db.val("SELECT COUNT(*) FROM web_orders WHERE ip_hash = ? AND created_at > ? AND paid_at IS NULL", ip, now() - HOUR) || 0) >= 8) throw new HttpError(429, 'Terlalu banyak pesanan dalam satu jam. Coba lagi nanti atau hubungi toko lewat WhatsApp.', 'too_many_orders');

    const q = quote(t, { items: b.items, delivery, province: address && address.province }, cfg);
    if (!q.lines.length) throw bad('Keranjang kosong', 'empty');
    if (!q.ok) throw new HttpError(409, 'Ada buku yang stoknya berubah. Periksa keranjang.', 'cart_changed', { quote: q });
    if (delivery === 'ship' && !q.ship) throw bad('Belum ada pengiriman ke provinsi ini. Pilih ambil di toko atau hubungi kami.', 'province');
    if (Math.round(Number(b.expected_total)) !== q.total) throw new HttpError(409, 'Harga berubah sejak keranjang dibuka. Periksa total yang baru.', 'price_changed', { quote: q });

    const outlet = getOutlet(t, cfg.outlet_id), at = now(), day = today(outlet);
    const o = {
        id: 'web-' + crypto.randomUUID(), token: crypto.randomUUID().replace(/-/g, ''), client_key: key, outlet_id: outlet.id,
        doc_no: '', status: 'waiting', held: 0, customer_name: name, phone, email, delivery, address, note: str(b.note, 200),
        items: q.lines.map(({ ok, issue, available, ...l }) => l), subtotal: q.subtotal, tax: q.tax, shipping: q.shipping, total: q.total, weight: q.weight,
        courier: delivery === 'ship' ? cfg.courier : '', pay_method: pay, ip_hash: ip, expires_at: at + (pay === 'gateway' ? Math.min(2, cfg.hold_hours) : cfg.hold_hours) * HOUR, created_at: at, updated_at: at
    };
    t.ctx.storage.transactionSync(() => {
        o.doc_no = `WEB-${day.slice(2).replace(/-/g, '')}-${String(t.db.counter('web:' + day)).padStart(4, '0')}`;
        t.db.insert('web_orders', { ...o, items: JSON.stringify(o.items), address: address ? JSON.stringify(address) : null });
        hold(t, o, 1);
    });
    notify(t, o);
    return { order: o };
}

/** Pembayaran diterima → order lunas di POS. force: uang sudah masuk lewat gateway, tetap diterima walau stok kurang. */
function markPaid(t, a, o, { ref = '', force = false } = {}) {
    if (o.order_id) return o;
    if (PAID.includes(o.status)) return o;
    if (!force && !UNPAID.includes(o.status) && o.status !== 'expired') throw bad(`Pesanan ${o.doc_no} sudah ${o.status === 'cancelled' ? 'dibatalkan' : 'diproses'}`);
    const events = [];
    t.ctx.storage.transactionSync(() => {
        if (!o.held && !force) {
            const stock = stockByIds(t, o.outlet_id, o.items.map(l => l.id));
            for (const l of o.items) { const s = stock.get(l.id), left = s ? s.qty - (s.reserved || 0) : 0; if (left < l.qty) throw bad(`Stok "${l.name}" tinggal ${Math.max(0, left)} karena pesanan sudah kedaluwarsa. Tambah stok dulu atau batalkan pesanan.`, 'stock_insufficient'); }
        }
        hold(t, o, -1);
        const order = settleWebOrder(t, a, o, { ref, shipItem: o.shipping ? shipItem(o.shipping) : null }, events);
        setStatus(t, o, 'paid', { paid_at: now(), order_id: order.id, pay_ref: str(ref, 60), confirmed_by: actorName(a) });
        audit(t, o.outlet_id, 'web_paid', o.doc_no, a, { total: o.total, method: o.pay_method, ref: str(ref, 60) });
    });
    for (const ev of events) t.broadcast(ev.outlet_id, ev.type, ev.data);
    notify(t, o);
    return o;
}

function cancelUnpaid(t, a, o, reason) {
    if (!UNPAID.includes(o.status)) throw bad(`Pesanan ${o.doc_no} tidak bisa dibatalkan di tahap ini`);
    t.ctx.storage.transactionSync(() => {
        hold(t, o, -1);
        setStatus(t, o, 'cancelled', { cancel_reason: str(reason, 200) });
        audit(t, o.outlet_id, 'web_cancel', o.doc_no, a, { reason: str(reason, 200), total: o.total });
    });
    notify(t, o, 'web.updated');
    return o;
}

// ---------------------------------------------------------------- katalog untuk database website
const slugless = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Halaman perubahan katalog (delta). Baris dikirim sebagai teks JSON agar Worker website cukup meneruskan ke database. */
function catalogPage(t, since, limit) {
    const cfg = webConfig(t), outlet = getOutlet(t, cfg.outlet_id), rules = priceRules(t), date = today(outlet);
    const a = t.db.all('SELECT id, updated_at AS u FROM products WHERE updated_at > ? ORDER BY updated_at LIMIT ?', since, limit + 1);
    const b = t.db.all('SELECT product_id AS id, updated_at AS u FROM product_stock WHERE outlet_id = ? AND updated_at > ? ORDER BY updated_at LIMIT ?', outlet.id, since, limit + 1);
    const all = [...a, ...b].sort((x, y) => x.u - y.u);
    const done = all.length <= limit;
    let take = all;
    if (!done) { // jangan memotong di tengah waktu yang sama; satu impor besar bisa berwaktu sama persis → ambil semuanya
        const cut = all[limit].u;
        take = all.filter(x => x.u < cut);
        if (!take.length) take = [...t.db.all('SELECT id, updated_at AS u FROM products WHERE updated_at = ?', cut), ...t.db.all('SELECT product_id AS id, updated_at AS u FROM product_stock WHERE outlet_id = ? AND updated_at = ?', outlet.id, cut)];
    }
    const ids = [...new Set(take.map(x => x.id))];
    const products = productsByIds(t, ids), stock = stockByIds(t, outlet.id, ids);
    const rows = [];
    for (const id of ids) {
        const p = products.get(id), s = stock.get(id);
        if (!p || (p.kind !== 'book' && !since)) continue; // delta: judul yang berubah jadi non-buku dikirim sebagai tidak tampil
        const pr = Retail.priceOf({ ...p, outlet_price: s ? s.price : null }, rules, outlet.id, date);
        rows.push({
            id: p.id, on: sellable(p) ? 1 : 0, t: p.name, a: p.author || '', pb: p.publisher || '', y: p.year || null, i: p.isbn || '', c: p.category_id || null,
            p: pr.price, l: pr.list_price > pr.price ? pr.list_price : 0, s: Math.max(0, s ? s.qty - (s.reserved || 0) : 0), w: p.weight || 0, pg: p.pages || null,
            f: p.format || '', g: p.language || '', d: p.description || '', m: p.image_id || '', n: p.created_at || 0,
            q: slugless(`${p.name} ${p.author || ''} ${p.publisher || ''} ${p.isbn || ''}`)
        });
    }
    const pages = []; // ≤400 baris per teks: aman di bawah batas 2 MB per parameter database website
    for (let i = 0; i < rows.length; i += 400) pages.push(JSON.stringify(rows.slice(i, i + 400)));
    return { pages, count: rows.length, next: take.length ? take[take.length - 1].u : since, done };
}

// ---------------------------------------------------------------- router
export function registerWebshop(router) {
    const SYS = { internal: true };
    const need = t => requireFeature(t, 'webshop');

    router.on('GET', '/internal/shop/config', t => {
        need(t);
        const c = publicConfig(t);
        const outlet = c.outlet_id ? getOutlet(t, c.outlet_id) : null;
        const date = outlet ? today(outlet) : '';
        // promo yang berlaku hari ini: berubah → website menghitung ulang semua harga
        const active = outlet ? priceRules(t).filter(r => (!r.start_date || date >= r.start_date) && (!r.end_date || date <= r.end_date)) : [];
        const stamp = JSON.stringify([c.outlet_id, active.map(r => [r.id, r.scope, r.target, r.pct, r.outlet_ids])]);
        return { config: c, stamp, categories: t.db.all('SELECT id, name FROM product_categories ORDER BY sort, name') };
    }, SYS);

    router.on('GET', '/internal/shop/catalog', (t, req, a, p, url) => {
        need(t);
        return catalogPage(t, Math.max(0, Number(url.searchParams.get('since')) || 0), int(url.searchParams.get('limit'), 50, 1000, 800));
    }, SYS);

    router.on('GET', '/internal/shop/top', t => {
        need(t);
        const c = webConfig(t), outlet = getOutlet(t, c.outlet_id);
        const from = new Date(Date.parse(today(outlet) + 'T00:00:00Z') - 60 * 86400000).toISOString().slice(0, 10);
        return { items: t.db.all('SELECT product_id AS id, SUM(qty) AS sold FROM sales_items_daily WHERE outlet_id = ? AND business_date >= ? AND product_id IS NOT NULL GROUP BY product_id HAVING sold > 0 ORDER BY sold DESC LIMIT 100', outlet.id, from) };
    }, SYS);

    router.on('POST', '/internal/shop/quote', async (t, req) => { need(t); expireWebOrders(t); return quote(t, await readJson(req)); }, SYS);
    router.on('POST', '/internal/shop/orders', async (t, req) => {
        need(t);
        const r = createOrder(t, await readJson(req));
        return json({ order: publicOrder(t, r.order), duplicate: !!r.duplicate }, r.duplicate ? 200 : 201);
    }, SYS);
    // Pesanan yang sudah ada tetap bisa dibuka & dibayar walau toko ditutup atau fitur dimatikan
    router.on('GET', '/internal/shop/orders/:token', (t, req, a, p) => { expireWebOrders(t); return { order: publicOrder(t, byToken(t, p.token)) }; }, SYS);
    router.on('POST', '/internal/shop/lookup', async (t, req) => {
        const b = await readJson(req), phone = phone62(b.phone);
        const o = phone && t.db.one('SELECT token FROM web_orders WHERE doc_no = ? AND phone = ?', str(b.doc_no, 30).toUpperCase(), phone);
        if (!o) throw notFound('Pesanan tidak ditemukan. Periksa nomor pesanan dan nomor WhatsApp.');
        return { token: o.token };
    }, SYS);
    router.on('POST', '/internal/shop/orders/:token/proof', async (t, req, a, p) => {
        const b = await readJson(req), o = byToken(t, p.token);
        if (!UNPAID.includes(o.status)) throw bad(o.status === 'expired' ? 'Batas waktu pesanan ini sudah lewat. Hubungi toko lewat WhatsApp bila kamu sudah transfer.' : 'Pesanan ini tidak menunggu pembayaran', 'not_waiting');
        if (o.pay_method !== 'transfer') throw bad('Pesanan ini dibayar lewat pembayaran online', 'not_transfer');
        if (o.proof_count >= 5) throw new HttpError(429, 'Bukti sudah dikirim 5 kali. Hubungi toko lewat WhatsApp.', 'too_many');
        if (b.check) return { ok: true };
        if (!/^[\w-]{20,60}$/.test(String(b.proof_id || ''))) throw bad('Bukti tidak valid');
        const old = o.proof_id;
        setStatus(t, o, 'verifying', { proof_id: b.proof_id, proof_note: null, proof_count: o.proof_count + 1, proof_at: now() });
        notify(t, o);
        return { order: publicOrder(t, o), old };
    }, SYS);
    router.on('POST', '/internal/shop/orders/:token/cancel', (t, req, a, p) => {
        const o = byToken(t, p.token);
        if (o.status !== 'waiting') throw bad('Pesanan ini sudah tidak bisa dibatalkan sendiri. Hubungi toko lewat WhatsApp.', 'not_waiting');
        return { order: publicOrder(t, cancelUnpaid(t, { kind: 'web' }, o, 'Dibatalkan pembeli')) };
    }, SYS);
    // Payment gateway: hanya dipanggil Worker website setelah tanda tangan & status diverifikasi ke penyedia
    router.on('POST', '/internal/shop/orders/:token/pay-url', async (t, req, a, p) => {
        const b = await readJson(req), o = byToken(t, p.token);
        if (o.status === 'waiting') t.db.exec('UPDATE web_orders SET pay_url = ? WHERE id = ?', str(b.url, 300), o.id);
        return { ok: true };
    }, SYS);
    router.on('POST', '/internal/shop/gateway', async (t, req) => {
        const b = await readJson(req);
        const o = parseJson(t.db.one('SELECT * FROM web_orders WHERE doc_no = ?', str(b.doc_no, 30)), ['items', 'address']);
        if (!o) throw notFound('Pesanan tidak ditemukan');
        const sys = { kind: 'web', name: 'Payment gateway' };
        if (Math.round(Number(b.amount)) !== o.total) {
            audit(t, o.outlet_id, 'web_amount_mismatch', o.doc_no, sys, { total: o.total, paid: b.amount, ref: str(b.ref, 60) });
            throw bad('Nominal tidak sama dengan tagihan', 'amount_mismatch');
        }
        // dibatalkan/dikembalikan lalu notifikasi lunas datang terlambat: uang sudah masuk → tetap diproses, staf yang memutuskan refund
        if (o.status === 'refunded') return { ok: true, ignored: true };
        markPaid(t, sys, o, { ref: b.ref, force: true });
        return { ok: true, doc_no: o.doc_no };
    }, SYS);
    router.on('POST', '/internal/shop/tick', t => ({ expired: expireWebOrders(t) }), SYS);

    // ------------------------------------------------------------ staf (Back Office & tablet)
    /** Uang & pembatalan: pemilik/manajer Back Office, atau staf tablet berizin refund (manajer) */
    const money = a => { if (!can(a, 'refund')) throw forbidden('Konfirmasi pembayaran & pembatalan hanya untuk manajer atau pemilik'); };
    const staffLoad = (t, a, id) => {
        if (a.kind === 'device' && a.device_type !== 'pos') throw forbidden();
        requirePerm(a, 'order');
        const o = load(t, id);
        if (!o) throw notFound('Pesanan tidak ditemukan');
        requireOutlet(a, o.outlet_id);
        return o;
    };
    const view = o => { const { client_key, ip_hash, token, ...x } = o; return x; };

    router.on('GET', '/web-orders', (t, req, a, p, url) => {
        requirePerm(a, 'order');
        if (a.kind === 'device' && a.device_type !== 'pos') throw forbidden();
        expireWebOrders(t);
        const scope = scopeOutlets(a), where = [], args = [];
        if (scope) where.push(`outlet_id IN (${scope.map(Number).join(',') || 0})`);
        const st = url.searchParams.get('status') || 'open';
        const groups = { open: WEB_OPEN, unpaid: UNPAID, process: ['paid', 'packing'], sent: ['ready', 'shipped'], done: ['done'], cancelled: ['cancelled', 'expired', 'refunded'] };
        const list = groups[st];
        if (list) { where.push(`status IN (${inList(list.length)})`); args.push(...list); }
        const q = str(url.searchParams.get('q'), 60);
        if (q) { where.push('(doc_no LIKE ? OR customer_name LIKE ? OR phone LIKE ?)'); args.push(`%${q}%`, `%${q}%`, `%${phone62(q) || q}%`); }
        const items = t.db.all(`SELECT * FROM web_orders${where.length ? ' WHERE ' + where.join(' AND ') : ''} ORDER BY created_at DESC LIMIT 200`, ...args).map(o => view(parseJson(o, ['items', 'address'])));
        const counts = Object.fromEntries(t.db.all(`SELECT status, COUNT(*) AS n FROM web_orders WHERE status IN (${inList(WEB_OPEN.length)})${scope ? ` AND outlet_id IN (${scope.map(Number).join(',') || 0})` : ''} GROUP BY status`, ...WEB_OPEN).map(r => [r.status, r.n]));
        return { items, counts, shop: webConfig(t).name };
    });
    router.on('GET', '/web-orders/:id', (t, req, a, p) => ({ item: view(staffLoad(t, a, p.id)) }));
    router.on('GET', '/web-orders/:id/proof', async (t, req, a, p) => {
        money(a);
        const o = staffLoad(t, a, p.id);
        const obj = o.proof_id && t.env.MEDIA ? await t.env.MEDIA.get(`proof/${t.db.getMeta('tenant_id')}/${o.proof_id}`) : null;
        if (!obj) throw notFound('Bukti transfer tidak ditemukan');
        return new Response(obj.body, { headers: { 'content-type': (obj.httpMetadata && obj.httpMetadata.contentType) || 'image/jpeg', 'cache-control': 'private, no-store' } });
    });
    router.on('POST', '/web-orders/:id/confirm', async (t, req, a, p) => {
        money(a);
        const b = await readJson(req);
        return { item: view(markPaid(t, a, staffLoad(t, a, p.id), { ref: b.ref })) };
    });
    router.on('POST', '/web-orders/:id/reject-proof', async (t, req, a, p) => {
        money(a);
        const b = await readJson(req), o = staffLoad(t, a, p.id);
        if (o.status !== 'verifying') throw bad('Pesanan ini tidak menunggu pengecekan bukti');
        const reason = str(b.reason, 200);
        if (!reason) throw bad('Isi alasan agar pembeli tahu apa yang harus diperbaiki');
        setStatus(t, o, 'waiting', { proof_note: reason, expires_at: now() + webConfig(t).hold_hours * HOUR });
        audit(t, o.outlet_id, 'web_proof_reject', o.doc_no, a, { reason });
        notify(t, o, 'web.updated');
        return { item: view(o) };
    });
    router.on('POST', '/web-orders/:id/status', async (t, req, a, p) => {
        const b = await readJson(req), o = staffLoad(t, a, p.id), to = String(b.status || '');
        const next = { paid: ['packing', o.delivery === 'ship' ? 'shipped' : 'ready'], packing: [o.delivery === 'ship' ? 'shipped' : 'ready'], ready: ['done', 'packing'], shipped: ['done', 'shipped'] }[o.status] || [];
        if (!next.includes(to)) throw bad(`Status pesanan ${o.doc_no} tidak bisa diubah ke tahap itu`);
        const extra = {};
        if (to === 'shipped') {
            extra.courier = str(b.courier, 60) || o.courier || '';
            extra.resi = str(b.resi, 60);
            if (!extra.courier) throw bad('Isi nama kurir');
        }
        if (to === 'ready' || (to === 'shipped' && o.status !== 'shipped')) extra.ready_at = now();
        if (to === 'done') extra.done_at = now();
        setStatus(t, o, to, extra);
        audit(t, o.outlet_id, 'web_status', o.doc_no, a, { status: to, ...(extra.resi ? { resi: extra.resi } : {}) });
        notify(t, o, 'web.updated');
        return { item: view(o) };
    });
    // Batal: belum dibayar → stok dilepas; sudah dibayar → refund penuh order POS (uang ditransfer balik oleh toko)
    router.on('POST', '/web-orders/:id/cancel', async (t, req, a, p) => {
        money(a);
        const b = await readJson(req), o = staffLoad(t, a, p.id), reason = str(b.reason, 120);
        if (!reason) throw bad('Alasan pembatalan wajib diisi');
        if (UNPAID.includes(o.status)) return { item: view(cancelUnpaid(t, a, o, reason)) };
        if (!PAID.includes(o.status) || !o.order_id) throw bad(`Pesanan ${o.doc_no} sudah selesai atau dibatalkan`);
        const events = [];
        t.ctx.storage.transactionSync(() => { applyOrderOp(t, a, { type: 'order.refund', order_id: o.order_id, payload: { reason: `Web: ${reason}` } }, null, events); });
        for (const ev of events) t.broadcast(ev.outlet_id, ev.type, ev.data);
        const cur = load(t, o.id);
        notify(t, cur, 'web.updated');
        return { item: view(cur) };
    });

    router.on('GET', '/web-shop/config', (t, req, a) => {
        requirePerm(a, 'outlet');
        if (a.kind !== 'user') throw forbidden();
        return { config: webConfig(t), provinces: ALL_PROVINCES, site_url: t.env.SHOP_URL || '' };
    });
    router.on('PUT', '/web-shop/config', async (t, req, a) => {
        need(t);
        if (!isOwner(a) || a.kind !== 'user') throw forbidden('Pengaturan toko online hanya untuk pemilik');
        const next = cleanConfig(t, await readJson(req), webConfig(t));
        t.db.setMeta('webshop', next);
        audit(t, next.outlet_id, 'web_config', null, a, { open: next.open, outlet_id: next.outlet_id, ship: next.ship, gateway: next.pay_gateway });
        return { config: next };
    });

    const lookData = t => {
        const look = webLook(t), c = webConfig(t), ids = look.picks.ids;
        const found = new Map(ids.length ? t.db.all(`SELECT p.id, p.name, p.author, p.image_id, p.kind, p.is_active, p.online, COALESCE(s.qty - s.reserved, 0) AS stock FROM products p LEFT JOIN product_stock s ON s.product_id = p.id AND s.outlet_id = ? WHERE p.id IN (${inList(ids.length)})`, c.outlet_id, ...ids).map(p => [p.id, { id: p.id, name: p.name, author: p.author, image_id: p.image_id, shown: !!sellable(p) && p.stock > 0 }]) : []);
        return {
            look, picks: ids.map(id => found.get(id)).filter(Boolean), tagline: c.tagline, announcement: c.announcement, site_url: t.env.SHOP_URL || '',
            defaults: { hero_title: HERO_TITLE, tagline: TAGLINE, picks_title: PICKS_TITLE, pages: PAGES }, themes: THEMES, tokens: TOKENS
        };
    };
    router.on('GET', '/web-shop/look', (t, req, a) => {
        if (!isOwner(a) || a.kind !== 'user') throw forbidden('Tampilan website hanya untuk pemilik');
        return lookData(t);
    });
    router.on('PUT', '/web-shop/look', async (t, req, a) => {
        need(t);
        if (!isOwner(a) || a.kind !== 'user') throw forbidden('Tampilan website hanya untuk pemilik');
        const b = await readJson(req);
        const next = cleanLook(b, webLook(t), m => { throw bad(m); });
        if (b.tagline !== undefined || b.announcement !== undefined) t.db.setMeta('webshop', cleanConfig(t, { tagline: b.tagline, announcement: b.announcement }, webConfig(t)));
        t.db.setMeta('webshop_look', next);
        audit(t, null, 'web_look', null, a, { theme: next.theme, banners: next.banners.length, picks: next.picks.ids.length });
        return lookData(t);
    });
}
