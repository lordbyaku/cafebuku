// Pre-order (pemesanan buku khusus dengan DP) & voucher / gift card.
// Uang DP & penjualan voucher BUKAN penjualan: dicatat sebagai titipan pelanggan (kewajiban) di deposit_moves.
// Pendapatan baru diakui saat barang diambil / voucher dipakai bayar (metode bayar sistem `deposit` / `voucher`).
// Tunai masuk/keluar lewat laci shift kasir (ikut dihitung di "kas seharusnya").
import '../../public/js/shared/order-ops.js';
import { bad, notFound, readJson, forbidden } from '../lib/http.js';
import { businessDate } from '../lib/time.js';
import { requirePerm, requireOutlet, scopeOutlets, actorName, requireFeature, features, can } from './base.js';
import { getOutlet, audit, paymentMethods, verifyStaffPin } from './master.js';

const now = () => Date.now();
const OpError = (code, msg) => new OrderOps.OpError(code, msg);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const SAFE_ID = /^[A-Za-z0-9_-]{6,64}$/;
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // tanpa 0/O/1/I agar mudah dibaca

/** Kode voucher: 12 karakter acak (60 bit) → sulit ditebak. Disimpan tanpa tanda hubung. */
export const normCode = v => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20);
export const fmtCode = c => (c.match(/.{1,4}/g) || []).join('-');
function newCode(t) {
    for (;;) {
        const b = crypto.getRandomValues(new Uint8Array(12));
        const c = [...b].map(x => ALPHA[x % 32]).join('');
        if (!t.db.one('SELECT code FROM gift_cards WHERE code = ?', c)) return c;
    }
}
const normDoc = v => String(v || '').toUpperCase().replace(/\s+/g, '').slice(0, 30);
const money = v => Math.max(0, Math.round(Number(v) || 0));
const outletDate = (t, outletId, at = now()) => { const o = getOutlet(t, outletId); return businessDate(at, o.tz_offset_min, o.day_cutoff_hour); };
const scopeSql = (a, col) => { const s = scopeOutlets(a); return s === null ? '' : s.length ? ` AND ${col} IN (${s.map(Number).join(',')})` : ' AND 0'; };
const preorderRow = r => r && { ...r, items: JSON.parse(r.items || '[]'), balance: r.deposit - r.used };
const giftRow = r => r && { ...r, code_fmt: fmtCode(r.code), expired: !!(r.expires_on && r.expires_on < new Date().toISOString().slice(0, 10)) };

/**
 * Uang yang diterima/dikembalikan: metode harus terdaftar. Tunai wajib lewat shift kasir yang sedang buka di outlet itu
 * (agar laci kas cocok); dari Back Office hanya non-tunai.
 */
function moneyCtx(t, a, outletId, methodCode, shiftId) {
    const m = paymentMethods(t).find(x => x.code === methodCode && !x.system);
    if (!m) throw bad('Pilih cara pembayaran');
    let shift = null;
    if (m.type === 'cash') {
        if (a.kind !== 'device') throw bad('Uang tunai diterima/dikembalikan di kasir (tablet) agar masuk hitungan laci shift. Dari Back Office pilih metode non-tunai.');
        shift = t.db.one("SELECT id FROM shifts WHERE id = ? AND outlet_id = ? AND status = 'open'", String(shiftId || ''), outletId)
            || t.db.one("SELECT id FROM shifts WHERE device_id = ? AND status = 'open'", a.device_id);
        if (!shift) throw bad('Buka shift kasir terlebih dahulu');
    } else if (a.kind === 'device') {
        shift = t.db.one("SELECT id FROM shifts WHERE device_id = ? AND status = 'open'", a.device_id);
    }
    return { method: m.code, method_name: m.name, method_type: m.type, shift_id: shift ? shift.id : null };
}

function addMove(t, a, m) {
    const at = now();
    const id = m.id || crypto.randomUUID();
    t.db.exec(`INSERT OR IGNORE INTO deposit_moves (id, kind, ref, outlet_id, type, amount, method, method_type, shift_id, order_id, order_no, business_date, by_name, note, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, id, m.kind, m.ref, m.outlet_id || null, m.type, m.amount, m.method || null, m.method_type || null,
        m.shift_id || null, m.order_id || null, m.order_no || null, m.business_date || outletDate(t, m.outlet_id, at), a ? actorName(a) : 'sistem', String(m.note || '').slice(0, 200), at);
    return id;
}

/** Penjual/penerima uang: staff tablet dengan izin bayar, atau akun Back Office. */
function requireCashier(a) {
    if (a.kind === 'device') { requirePerm(a, 'pay'); return; }
    if (a.kind !== 'user') throw forbidden();
}

/** Pembatalan & pengembalian uang: izin refund (atau persetujuan PIN manager di tablet). */
async function requireRefund(t, a, b) {
    if (a.kind === 'user' || can(a, 'refund')) return null;
    const ap = b.approval || {};
    if (!ap.staff_id || !ap.pin) throw forbidden('Butuh persetujuan manager (PIN)', 'approval_required');
    const s = await verifyStaffPin(t, Number(ap.staff_id), String(ap.pin), a.outlet_id);
    if (!s.perms.includes('refund')) throw forbidden(`${s.name} tidak punya izin menyetujui pembatalan`);
    return s.name;
}

function outletFor(t, a, b) {
    const id = a.kind === 'device' ? Number(a.outlet_id) : Number(b.outlet_id);
    requireOutlet(a, id);
    getOutlet(t, id);
    return id;
}

function cleanItems(t, items) {
    const list = (Array.isArray(items) ? items : []).slice(0, 30).map(x => {
        const p = x.product_id ? t.db.one('SELECT id, name, isbn, barcode, price FROM products WHERE id = ?', Number(x.product_id)) : null;
        const title = String((p && p.name) || x.title || '').trim().slice(0, 120);
        return { product_id: p ? p.id : null, title, isbn: String((p && (p.isbn || p.barcode)) || x.isbn || '').replace(/[^0-9Xx]/g, '').slice(0, 13), author: String(x.author || '').slice(0, 80), qty: Math.min(999, Math.max(1, Math.round(Number(x.qty) || 1))), price: money(x.price !== undefined && x.price !== '' ? x.price : p ? p.price : 0) };
    }).filter(x => x.title);
    if (!list.length) throw bad('Isi minimal satu judul yang dipesan');
    return list;
}

// ---------------------------------------------------------------- dipanggil dari order.pay / order.refund
/**
 * Pakai saldo voucher / DP pre-order sebagai pembayaran. Online: saldo kurang/kode salah ditolak.
 * Offline (sinkron belakangan): dicatat apa adanya + log audit agar diperiksa pemilik.
 */
export function redeemDeposits(t, a, op, order, payments, outletId, at) {
    const used = payments.filter(p => (p.method === 'voucher' || p.method === 'deposit') && Number(p.amount) > 0);
    if (!used.length) return;
    // Saldo yang sudah dibayar pelanggan tetap bisa dipakai walau fiturnya dimatikan admin (hanya penerbitan baru yang ditutup)
    const today = outletDate(t, outletId, at);
    for (const p of used) {
        const isGift = p.method === 'voucher';
        const amount = Math.round(Number(p.amount));
        const moveId = `${order.id}:${p.method}:${normCode(p.ref) || normDoc(p.ref)}`.slice(0, 120);
        if (t.db.one('SELECT id FROM deposit_moves WHERE id = ?', moveId)) continue; // operasi diulang
        let left = 0, problem = null, ref = null;
        if (isGift) {
            const g = t.db.one('SELECT * FROM gift_cards WHERE code = ?', normCode(p.ref));
            if (!g) problem = 'Kode voucher tidak ditemukan';
            else if (g.status !== 'active') problem = `Voucher ${fmtCode(g.code)} sudah dibatalkan`;
            else if (g.expires_on && g.expires_on < today) problem = `Voucher ${fmtCode(g.code)} kedaluwarsa sejak ${g.expires_on}`;
            else { left = g.balance; ref = g.code; }
            p.ref = g ? fmtCode(g.code) : p.ref;
        } else {
            const po = t.db.one('SELECT * FROM preorders WHERE doc_no = ?', normDoc(p.ref));
            if (!po) problem = 'Nomor pre-order tidak ditemukan';
            else if (!['open', 'ready'].includes(po.status)) problem = `Pre-order ${po.doc_no} sudah ${po.status === 'done' ? 'selesai' : 'dibatalkan'}`;
            else if (po.outlet_id !== outletId) problem = `DP pre-order ${po.doc_no} tersimpan di outlet lain — ambil di outlet tempat memesan`;
            else { left = po.deposit - po.used; ref = po.id; }
        }
        if (!problem && amount > left) problem = `Sisa saldo tinggal Rp${left.toLocaleString('id-ID')}`;
        if (problem) {
            if (!op.offline) throw OpError(isGift ? 'voucher_invalid' : 'deposit_invalid', problem);
            audit(t, outletId, isGift ? 'voucher_mismatch' : 'deposit_mismatch', order.order_no, a, { ref: p.ref, amount, left, problem }, at);
            if (!ref) continue;
        }
        const take = Math.min(amount, left);
        if (!take) continue;
        if (isGift) t.db.exec('UPDATE gift_cards SET balance = balance - ?, updated_at = ? WHERE code = ?', take, now(), ref);
        else {
            const po = t.db.one('SELECT * FROM preorders WHERE id = ?', ref);
            const usedNow = po.used + take;
            t.db.exec('UPDATE preorders SET used = ?, status = ?, order_id = ?, order_no = ?, updated_at = ? WHERE id = ?',
                usedNow, usedNow >= po.deposit ? 'done' : po.status, order.id, order.order_no, now(), ref);
        }
        addMove(t, a, { id: moveId, kind: isGift ? 'gift' : 'preorder', ref, outlet_id: outletId, type: 'redeem', amount: take, order_id: order.id, order_no: order.order_no, business_date: today });
    }
}

/** Refund penuh order: saldo voucher/DP yang dipakai dikembalikan. */
export function restoreDeposits(t, a, order) {
    for (const p of (order.payments || []).filter(x => x.method === 'exchange' && x.ref && Number(x.amount) > 0)) {
        t.db.exec('UPDATE sale_returns SET used = MAX(0, used - ?) WHERE id = ?', Math.round(Number(p.amount)), String(p.ref));
    }
    const moves = t.db.all("SELECT * FROM deposit_moves WHERE order_id = ? AND type = 'redeem'", order.id);
    for (const m of moves) {
        const id = m.id + ':restore';
        if (t.db.one('SELECT id FROM deposit_moves WHERE id = ?', id)) continue;
        if (m.kind === 'gift') t.db.exec('UPDATE gift_cards SET balance = balance + ?, updated_at = ? WHERE code = ?', m.amount, now(), m.ref);
        else t.db.exec("UPDATE preorders SET used = MAX(0, used - ?), status = CASE WHEN status = 'done' THEN 'ready' ELSE status END, updated_at = ? WHERE id = ?", m.amount, now(), m.ref);
        addMove(t, a, { id, kind: m.kind, ref: m.ref, outlet_id: m.outlet_id, type: 'restore', amount: m.amount, order_id: order.id, order_no: order.order_no, note: 'Refund order' });
    }
}

/** Tunai titipan (DP/voucher) di laci shift: masuk & keluar. */
export function shiftDeposits(t, shiftId) {
    const r = t.db.one(`SELECT COALESCE(SUM(CASE WHEN type = 'in' AND method_type = 'cash' THEN amount ELSE 0 END), 0) AS cash_in,
        COALESCE(SUM(CASE WHEN type = 'refund' AND method_type = 'cash' THEN amount ELSE 0 END), 0) AS cash_out,
        COALESCE(SUM(CASE WHEN type = 'in' THEN amount ELSE 0 END), 0) AS all_in
        FROM deposit_moves WHERE shift_id = ?`, shiftId);
    return r || { cash_in: 0, cash_out: 0, all_in: 0 };
}

// ---------------------------------------------------------------- API
export function registerDeposits(router) {
    // Cek saldo (kasir sebelum bayar)
    router.on('GET', '/deposits/lookup', (t, req, a, p, url) => {
        const kind = url.searchParams.get('kind');
        const code = url.searchParams.get('code');
        if (kind === 'voucher') {
            const g = t.db.one('SELECT * FROM gift_cards WHERE code = ?', normCode(code));
            if (!g) throw notFound('Kode voucher tidak ditemukan');
            return { item: giftRow(g) };
        }
        const po = t.db.one('SELECT * FROM preorders WHERE doc_no = ?', normDoc(code));
        if (!po) throw notFound('Nomor pre-order tidak ditemukan');
        requireOutlet(a, po.outlet_id);
        return { item: preorderRow(po) };
    });

    // ---- voucher / gift card
    router.on('GET', '/gift-cards', (t, req, a, p, url) => {
        if (a.kind !== 'user') requirePerm(a, 'pay');
        const st = url.searchParams.get('status') || 'active';
        const q = String(url.searchParams.get('q') || '').trim();
        const where = [st === 'all' ? '1' : st === 'void' ? "status = 'void'" : st === 'empty' ? "status = 'active' AND balance = 0" : "status = 'active' AND balance > 0"];
        const args = [];
        if (q) { where.push('(code LIKE ? OR customer_name LIKE ? OR phone LIKE ?)'); args.push(`%${normCode(q)}%`, `%${q}%`, `%${q}%`); }
        const sc = scopeOutlets(a);
        const scope = sc === null ? '' : ` AND (outlet_id IS NULL OR outlet_id IN (${sc.map(Number).join(',') || 0}))`;
        const rows = t.db.all(`SELECT * FROM gift_cards WHERE ${where.join(' AND ')}${scope} ORDER BY created_at DESC LIMIT 300`, ...args);
        return { items: rows.map(giftRow) };
    });

    router.on('POST', '/gift-cards', async (t, req, a) => {
        requireFeature(t, 'giftcard');
        requireCashier(a);
        const b = await readJson(req);
        const outletId = outletFor(t, a, b);
        const kind = b.kind === 'promo' ? 'promo' : 'gift';
        if (kind === 'promo' && a.kind !== 'user') throw forbidden('Voucher promo (gratis) dibuat dari Back Office');
        const amount = money(b.amount);
        if (amount < 1000 || amount > 50000000) throw bad('Nilai voucher Rp1.000 – Rp50.000.000');
        const count = kind === 'promo' ? Math.min(200, Math.max(1, Math.round(Number(b.count) || 1))) : 1;
        if (b.expires_on && !DATE.test(String(b.expires_on))) throw bad('Tanggal berlaku tidak valid');
        const opId = SAFE_ID.test(String(b.id || '')) ? String(b.id) : null;
        if (opId) { const dup = t.db.one("SELECT ref FROM deposit_moves WHERE id = ?", opId); if (dup) return { items: [giftRow(t.db.one('SELECT * FROM gift_cards WHERE code = ?', dup.ref))] }; }
        const pay = kind === 'gift' ? moneyCtx(t, a, outletId, b.method, b.shift_id) : null;
        const out = [];
        for (let i = 0; i < count; i++) {
            const code = newCode(t);
            t.db.insert('gift_cards', {
                code, kind, outlet_id: outletId, amount, balance: amount, customer_name: String(b.customer_name || '').slice(0, 80), phone: String(b.phone || '').slice(0, 30),
                note: String(b.note || '').slice(0, 200), expires_on: b.expires_on || null, status: 'active', by_name: actorName(a), created_at: now(), updated_at: now()
            });
            addMove(t, a, { id: i === 0 && opId ? opId : null, kind: 'gift', ref: code, outlet_id: outletId, type: kind === 'gift' ? 'in' : 'promo', amount, ...(pay || {}) });
            out.push(giftRow(t.db.one('SELECT * FROM gift_cards WHERE code = ?', code)));
        }
        audit(t, outletId, kind === 'gift' ? 'giftcard_sold' : 'giftcard_promo', out.length === 1 ? fmtCode(out[0].code) : `${out.length} voucher`, a, { amount, count, method: pay && pay.method });
        return { items: out };
    });

    router.on('POST', '/gift-cards/:code/void', async (t, req, a, p) => {
        const b = await readJson(req);
        const g = t.db.one('SELECT * FROM gift_cards WHERE code = ?', normCode(p.code));
        if (!g) throw notFound('Voucher tidak ditemukan');
        if (g.status !== 'active') throw bad('Voucher sudah dibatalkan');
        if (g.outlet_id) requireOutlet(a, g.outlet_id);
        if (!String(b.reason || '').trim()) throw bad('Alasan wajib diisi');
        const approver = await requireRefund(t, a, b);
        const refund = g.kind === 'gift' && b.refund && g.balance > 0;
        const pay = refund ? moneyCtx(t, a, a.kind === 'device' ? Number(a.outlet_id) : g.outlet_id, b.method, b.shift_id) : null;
        t.db.exec("UPDATE gift_cards SET status = 'void', balance = 0, note = ?, updated_at = ? WHERE code = ?", (g.note ? g.note + ' · ' : '') + 'Batal: ' + String(b.reason).slice(0, 120), now(), g.code);
        if (g.balance > 0) addMove(t, a, { kind: 'gift', ref: g.code, outlet_id: pay ? (a.kind === 'device' ? Number(a.outlet_id) : g.outlet_id) : g.outlet_id, type: refund ? 'refund' : 'void', amount: g.balance, ...(pay || {}), note: b.reason });
        audit(t, g.outlet_id, 'giftcard_void', fmtCode(g.code), a, { balance: g.balance, refund: !!refund, method: pay && pay.method, reason: b.reason, approved_by: approver });
        return { item: giftRow(t.db.one('SELECT * FROM gift_cards WHERE code = ?', g.code)) };
    });

    // ---- pre-order
    router.on('GET', '/preorders', (t, req, a, p, url) => {
        if (a.kind !== 'user') requirePerm(a, 'pay');
        const st = url.searchParams.get('status') || 'active';
        const where = [st === 'all' ? '1' : st === 'active' ? "status IN ('open','ready')" : 'status = ?'];
        const args = st === 'all' || st === 'active' ? [] : [st];
        const outlet = Number(url.searchParams.get('outlet') || (a.kind === 'device' ? a.outlet_id : 0));
        if (outlet) { requireOutlet(a, outlet); where.push('outlet_id = ?'); args.push(outlet); }
        const q = String(url.searchParams.get('q') || '').trim();
        if (q) { where.push('(doc_no LIKE ? OR customer_name LIKE ? OR phone LIKE ? OR items LIKE ?)'); args.push(`%${q.toUpperCase()}%`, `%${q}%`, `%${q}%`, `%${q}%`); }
        const rows = t.db.all(`SELECT * FROM preorders WHERE ${where.join(' AND ')}${scopeSql(a, 'outlet_id')} ORDER BY CASE status WHEN 'ready' THEN 0 WHEN 'open' THEN 1 ELSE 2 END, created_at DESC LIMIT 300`, ...args);
        return { items: rows.map(preorderRow) };
    });

    router.on('POST', '/preorders', async (t, req, a) => {
        requireFeature(t, 'preorder');
        requireCashier(a);
        const b = await readJson(req);
        const outletId = outletFor(t, a, b);
        if (!getOutlet(t, outletId).has_books) throw bad('Pre-order buku hanya di outlet toko buku');
        const id = SAFE_ID.test(String(b.id || '')) ? String(b.id) : crypto.randomUUID();
        const dup = t.db.one('SELECT * FROM preorders WHERE id = ?', id);
        if (dup) return { item: preorderRow(dup) };
        const name = String(b.customer_name || '').trim();
        if (!name) throw bad('Nama pemesan wajib diisi');
        if (!String(b.phone || '').trim()) throw bad('No. HP/WA pemesan wajib diisi (untuk kabar buku datang)');
        if (b.due_date && !DATE.test(String(b.due_date))) throw bad('Perkiraan tanggal tidak valid');
        const items = cleanItems(t, b.items);
        const total = items.reduce((s, x) => s + x.qty * x.price, 0);
        const dp = money(b.deposit);
        if (total && dp > total) throw bad('DP tidak boleh melebihi perkiraan total');
        const pay = dp ? moneyCtx(t, a, outletId, b.method, b.shift_id) : null;
        const ym = outletDate(t, outletId).slice(2, 7).replace('-', '');
        const doc = `PRE-${ym}-${String(t.db.counter('preorder:' + ym)).padStart(4, '0')}`;
        t.db.insert('preorders', {
            id, doc_no: doc, outlet_id: outletId, customer_name: name.slice(0, 80), phone: String(b.phone).slice(0, 30), items: JSON.stringify(items), total,
            deposit: dp, used: 0, status: 'open', due_date: b.due_date || null, note: String(b.note || '').slice(0, 300), by_name: actorName(a), created_at: now(), updated_at: now()
        });
        if (dp) addMove(t, a, { kind: 'preorder', ref: id, outlet_id: outletId, type: 'in', amount: dp, ...pay, note: 'DP ' + doc });
        audit(t, outletId, 'preorder_new', doc, a, { customer: name, total, deposit: dp, method: pay && pay.method });
        return { item: preorderRow(t.db.one('SELECT * FROM preorders WHERE id = ?', id)) };
    });

    const loadPo = (t, a, id) => {
        const po = t.db.one('SELECT * FROM preorders WHERE id = ? OR doc_no = ?', String(id), normDoc(id));
        if (!po) throw notFound('Pre-order tidak ditemukan');
        requireOutlet(a, po.outlet_id);
        if (a.kind === 'device' && Number(a.outlet_id) !== po.outlet_id) throw forbidden('Pre-order ini milik outlet lain');
        return po;
    };

    // Tambah DP (cicilan)
    router.on('POST', '/preorders/:id/deposit', async (t, req, a, p) => {
        requireFeature(t, 'preorder');
        requireCashier(a);
        const po = loadPo(t, a, p.id);
        if (!['open', 'ready'].includes(po.status)) throw bad('Pre-order sudah selesai/dibatalkan');
        const b = await readJson(req);
        const amount = money(b.amount);
        if (!amount) throw bad('Nominal wajib diisi');
        if (po.total && po.deposit + amount > po.total) throw bad(`DP total melebihi perkiraan harga (${po.total.toLocaleString('id-ID')})`);
        const pay = moneyCtx(t, a, po.outlet_id, b.method, b.shift_id);
        const opId = SAFE_ID.test(String(b.id || '')) ? String(b.id) : null;
        if (opId && t.db.one('SELECT id FROM deposit_moves WHERE id = ?', opId)) return { item: preorderRow(po) };
        t.db.exec('UPDATE preorders SET deposit = deposit + ?, updated_at = ? WHERE id = ?', amount, now(), po.id);
        addMove(t, a, { id: opId, kind: 'preorder', ref: po.id, outlet_id: po.outlet_id, type: 'in', amount, ...pay, note: 'Tambah DP ' + po.doc_no });
        audit(t, po.outlet_id, 'preorder_deposit', po.doc_no, a, { amount, method: pay.method });
        return { item: preorderRow(t.db.one('SELECT * FROM preorders WHERE id = ?', po.id)) };
    });

    // Barang datang (siap diambil) / ubah catatan
    router.on('POST', '/preorders/:id/status', async (t, req, a, p) => {
        requireCashier(a);
        const po = loadPo(t, a, p.id);
        const b = await readJson(req);
        if (b.status === 'ready' || b.status === 'open') {
            if (!['open', 'ready'].includes(po.status)) throw bad('Pre-order sudah selesai/dibatalkan');
            t.db.exec('UPDATE preorders SET status = ?, updated_at = ? WHERE id = ?', b.status, now(), po.id);
        } else if (b.status === 'done') {
            // tanpa sisa DP (mis. tanpa DP) → tandai selesai manual setelah barang diambil & dibayar
            if (po.deposit - po.used > 0) throw bad(`Masih ada DP Rp${(po.deposit - po.used).toLocaleString('id-ID')}. Pakai metode bayar "DP Pre-order" saat pelanggan membayar, atau batalkan.`);
            if (!['open', 'ready'].includes(po.status)) throw bad('Pre-order sudah selesai/dibatalkan');
            t.db.exec("UPDATE preorders SET status = 'done', updated_at = ? WHERE id = ?", now(), po.id);
        } else throw bad('Status tidak valid');
        if (b.note !== undefined) t.db.exec('UPDATE preorders SET note = ? WHERE id = ?', String(b.note).slice(0, 300), po.id);
        audit(t, po.outlet_id, 'preorder_' + b.status, po.doc_no, a, null);
        return { item: preorderRow(t.db.one('SELECT * FROM preorders WHERE id = ?', po.id)) };
    });

    // Batal: DP dikembalikan (refund) atau hangus (forfeit → pendapatan lain-lain)
    router.on('POST', '/preorders/:id/cancel', async (t, req, a, p) => {
        const po = loadPo(t, a, p.id);
        if (!['open', 'ready'].includes(po.status)) throw bad('Pre-order sudah selesai/dibatalkan');
        const b = await readJson(req);
        if (!String(b.reason || '').trim()) throw bad('Alasan pembatalan wajib diisi');
        const approver = await requireRefund(t, a, b);
        const left = po.deposit - po.used;
        const mode = left > 0 ? (b.mode === 'forfeit' ? 'forfeit' : 'refund') : 'none';
        // kembali sebagian: amount = yang dikembalikan, selebihnya hangus (kosong = kembali semua)
        const back = mode !== 'refund' ? 0 : b.amount === undefined || b.amount === null || b.amount === '' ? left : money(b.amount);
        if (mode === 'refund' && (!back || back > left)) throw bad(`Nominal yang dikembalikan harus Rp1 – Rp${left.toLocaleString('id-ID')}`);
        const pay = mode === 'refund' ? moneyCtx(t, a, po.outlet_id, b.method, b.shift_id) : null;
        t.db.exec("UPDATE preorders SET status = 'cancelled', cancel_mode = ?, cancel_reason = ?, updated_at = ? WHERE id = ?", mode, String(b.reason).slice(0, 200), now(), po.id);
        if (back) addMove(t, a, { kind: 'preorder', ref: po.id, outlet_id: po.outlet_id, type: 'refund', amount: back, ...pay, note: b.reason });
        if (left - back > 0) addMove(t, a, { kind: 'preorder', ref: po.id, outlet_id: po.outlet_id, type: 'forfeit', amount: left - back, note: b.reason });
        audit(t, po.outlet_id, 'preorder_cancel', po.doc_no, a, { mode, amount: mode === 'refund' ? back : left, ...(mode === 'refund' && back < left ? { forfeit: left - back } : {}), method: pay && pay.method, reason: b.reason, approved_by: approver });
        return { item: preorderRow(t.db.one('SELECT * FROM preorders WHERE id = ?', po.id)) };
    });

    // Buku sudah diambil dan harganya lebih murah dari DP: sisa DP dikembalikan, pre-order selesai.
    // deposit dikurangi sebesar uang yang keluar (riwayat lengkap di deposit_moves), jadi saldo tetap = deposit - used.
    router.on('POST', '/preorders/:id/settle', async (t, req, a, p) => {
        const b = await readJson(req);
        const po = loadPo(t, a, p.id);
        const opId = SAFE_ID.test(String(b.id || '')) ? String(b.id) : null;
        if (opId && t.db.one("SELECT id FROM deposit_moves WHERE id = ? AND ref = ?", opId, po.id)) return { item: preorderRow(po), amount: 0 }; // permintaan terulang
        if (!['open', 'ready'].includes(po.status)) throw bad('Pre-order sudah selesai/dibatalkan');
        if (!(po.used > 0)) throw bad('Buku belum diambil. Potong DP lewat "Diambil & bayar" dulu, atau batalkan pre-order untuk mengembalikan seluruh DP.');
        const left = po.deposit - po.used;
        if (!(left > 0)) throw bad('Tidak ada sisa DP');
        const approver = await requireRefund(t, a, b);
        const pay = moneyCtx(t, a, po.outlet_id, b.method, b.shift_id);
        t.db.exec("UPDATE preorders SET deposit = used, status = 'done', updated_at = ? WHERE id = ?", now(), po.id);
        addMove(t, a, { id: opId, kind: 'preorder', ref: po.id, outlet_id: po.outlet_id, type: 'refund', amount: left, ...pay, note: 'Sisa DP ' + po.doc_no });
        audit(t, po.outlet_id, 'preorder_settle', po.doc_no, a, { amount: left, method: pay.method, order_no: po.order_no, approved_by: approver });
        return { item: preorderRow(t.db.one('SELECT * FROM preorders WHERE id = ?', po.id)), amount: left };
    });

    // ---- ringkasan titipan pelanggan (kewajiban) & mutasi periode
    router.on('GET', '/deposits/summary', (t, req, a, p, url) => {
        if (a.kind !== 'user') requirePerm(a, 'reports');
        const f = features(t);
        const from = url.searchParams.get('from') || '0000-01-01', to = url.searchParams.get('to') || '9999-12-31';
        const outletIds = String(url.searchParams.get('outlets') || '').split(',').map(Number).filter(Boolean);
        for (const o of outletIds) requireOutlet(a, o);
        const oSql = col => (outletIds.length ? ` AND ${col} IN (${outletIds.join(',')})` : '') + scopeSql(a, col);
        const today = businessDate(Date.now(), 420, 0);
        const gift = t.db.one(`SELECT COALESCE(SUM(CASE WHEN expires_on IS NULL OR expires_on >= ? THEN balance ELSE 0 END), 0) AS active,
                COALESCE(SUM(CASE WHEN expires_on < ? THEN balance ELSE 0 END), 0) AS expired, COUNT(CASE WHEN balance > 0 THEN 1 END) AS cards,
                COALESCE(SUM(CASE WHEN kind = 'gift' THEN balance ELSE 0 END), 0) AS sold_balance, COALESCE(SUM(CASE WHEN kind = 'promo' THEN balance ELSE 0 END), 0) AS promo_balance
            FROM gift_cards WHERE status = 'active'${oSql('outlet_id')}`, today, today);
        const pre = t.db.one(`SELECT COALESCE(SUM(deposit - used), 0) AS balance, COUNT(*) AS n, COUNT(CASE WHEN status = 'ready' THEN 1 END) AS ready FROM preorders WHERE status IN ('open','ready')${oSql('outlet_id')}`);
        const mv = t.db.all(`SELECT kind, type, COUNT(*) AS n, COALESCE(SUM(amount), 0) AS amount FROM deposit_moves WHERE business_date BETWEEN ? AND ?${oSql('outlet_id')} GROUP BY kind, type`, from, to);
        const moves = t.db.all(`SELECT m.*, COALESCE(g.code, po.doc_no) AS label, COALESCE(g.customer_name, po.customer_name) AS customer FROM deposit_moves m
            LEFT JOIN gift_cards g ON m.kind = 'gift' AND g.code = m.ref LEFT JOIN preorders po ON m.kind = 'preorder' AND po.id = m.ref
            WHERE m.business_date BETWEEN ? AND ?${oSql('m.outlet_id')} ORDER BY m.created_at DESC LIMIT 500`, from, to);
        return { features: { giftcard: f.giftcard, preorder: f.preorder }, gift: { ...gift, sold_balance: gift.sold_balance, promo_balance: gift.promo_balance }, preorder: pre, periods: mv, moves: moves.map(m => ({ ...m, label: m.kind === 'gift' ? fmtCode(m.label || m.ref) : m.label })) };
    });
}
