// Transaksi demo harian otomatis — HANYA untuk usaha yang ditandai "usaha demo" oleh admin.
// Dijalankan cron Worker tiap jam (lihat src/index.js) dan tombol "Isi sampai sekarang" di Superadmin.
// Setiap jalan melanjutkan dari penanda waktu terakhir: buka shift sesuai jam kerja, buat pesanan buku/kafe
// atas nama kasir di tablet demo, tutup shift (kas pas) dan tutup hari setelah shift sore selesai.
import '../../public/js/shared/retail.js';
import { businessDate } from '../lib/time.js';
import { staffPerms } from './base.js';
import { getOutlet, menuData } from './master.js';
import { processOps, shiftSummary, closeDay } from './orders.js';

const { Retail } = globalThis;
const MAX_CATCHUP_DAYS = 7;
// ±50 transaksi/hari: Toko Utama (buku+kafe) ±16 buku + ±20 kafe, cabang buku ±15
const VOL = { book: 16, cafe: 20, bookOnly: 15 };
const WINDOWS = [{ key: 'pagi', open: [8, 30], close: [15, 0], idx: 0 }, { key: 'sore', open: [15, 0], close: [21, 35], idx: 1 }];
const HOURS_BOOK = { 9: 3, 10: 5, 11: 7, 12: 8, 13: 7, 14: 6, 15: 6, 16: 8, 17: 9, 18: 9, 19: 8, 20: 5 };
const HOURS_CAFE = { 8: 6, 9: 7, 10: 6, 11: 5, 12: 8, 13: 8, 14: 5, 15: 6, 16: 8, 17: 7, 18: 6, 19: 5, 20: 3 };
const MIN = 60000, HOUR = 3600000, DAY = 86400000;

const rnd = n => Math.floor(Math.random() * n);
const weighted = list => { const s = list.reduce((x, [, w]) => x + w, 0); let r = Math.random() * s; for (const [v, w] of list) { if ((r -= w) < 0) return v; } return list[list.length - 1][0]; };
const uid = () => crypto.randomUUID();
const ymdAdd = (ymd, n) => new Date(Date.parse(ymd + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
/** jam lokal outlet → epoch ms */
const at = (ymd, [h, m], tz) => Date.parse(ymd + 'T00:00:00Z') + (h * 60 + m) * MIN - tz * MIN;

/** Supplier kafe untuk usaha demo (sekali saja; boleh diubah/dihapus sesudahnya) */
const CAFE_SUPPLIERS = [['Kopi Priangan Roastery', '022-700-2001', 'Biji kopi, teh, bubuk cokelat & matcha'], ['Peternakan Susu Lembang Segar', '022-700-2002', 'Susu segar & telur, kirim tiap pagi'], ['Toko Bahan Kue Manis Rasa', '022-700-2003', 'Gula aren, croissant beku, cheesecake, roti'], ['Pasar Segar Cihapit', '0812-0000-2004', 'Lemon, pisang, kentang, beras, mie'], ['CV Kemasan Praktis', '022-700-2005', 'Cup, tutup, air mineral botol']];
function demoSuppliers(t, s) {
    if (s.cafe_suppliers) return;
    if (t.db.one('SELECT id FROM ingredients LIMIT 1') && !t.db.one("SELECT id FROM suppliers WHERE dept = 'cafe' LIMIT 1")) {
        for (const [name, phone, note] of CAFE_SUPPLIERS) t.db.insert('suppliers', { name, phone, note, kind: 'regular', dept: 'cafe', pay_terms: 14 });
    }
    s.cafe_suppliers = 1;
    t.db.setMeta('demo_daily', s);
}

export const demoState = t => t.db.getMeta('demo_daily', { enabled: false });

/** Aktif/nonaktifkan. Saat diaktifkan, penanda mulai dari pesanan terakhir (atau sekarang). */
export function demoConfig(t, enabled) {
    const s = demoState(t);
    s.enabled = !!enabled;
    if (s.enabled && !s.cursor) {
        const last = t.db.val("SELECT MAX(opened_at) FROM orders") || 0;
        s.cursor = Math.max(last, Date.now() - MAX_CATCHUP_DAYS * DAY);
        s.shifts = {};
        s.seq = {};
    }
    t.db.setMeta('demo_daily', s);
    return s;
}

/**
 * Lanjutkan transaksi demo sampai `until`. devices: { [outlet_id]: { id, code } } (tablet demo per outlet, dari D1).
 */
export async function demoTick(t, { devices, lic, until = Date.now() }) {
    const s = demoState(t);
    if (!s.enabled) return { skipped: 'disabled' };
    demoSuppliers(t, s);
    const out = { orders: 0, shifts_opened: 0, shifts_closed: 0, days_closed: 0, outlets: [] };
    let from = Math.max(s.cursor || until, until - MAX_CATCHUP_DAYS * DAY);
    if (from >= until) return { ...out, cursor: s.cursor };
    s.shifts ||= {}; s.seq ||= {};
    const outlets = t.db.all('SELECT * FROM outlets WHERE is_active = 1 ORDER BY id');
    for (const o of outlets) {
        const dev = devices && devices[o.id];
        if (!dev) continue;
        const staff = t.db.all("SELECT * FROM staff WHERE is_active = 1 ORDER BY CASE role WHEN 'cashier' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END, id")
            .filter(x => JSON.parse(x.outlet_ids || '[]').map(Number).includes(o.id));
        if (!staff.length) continue;
        const cashiers = staff.filter(x => x.role === 'cashier');
        const pickStaff = idx => (cashiers.length ? cashiers[idx % cashiers.length] : staff[0]);
        const actor = st => ({ kind: 'device', tid: t.db.getMeta('tenant_id'), device_id: dev.id, device_type: 'pos', device_code: dev.code, device_name: dev.name || 'Kasir', outlet_id: o.id, outlet_ids: [o.id], lic, staff: { id: st.id, name: st.name, role: st.role, perms: staffPerms(st) } });
        const run = async (st, ops) => { for (let i = 0; i < ops.length; i += 100) await processOps(t, actor(st), ops.slice(i, i + 100)); };
        const op = (type, order_id, payload, when, st) => ({ op_id: uid(), type, order_id, payload, offline: true, at: when, staff_id: st.id });
        if (s.seq[o.id] == null) s.seq[o.id] = t.db.val('SELECT COUNT(*) FROM orders WHERE outlet_id = ?', o.id) || 0;

        // shift lama yang tertinggal di tablet demo (mis. data awal) → tutup dengan kas pas
        for (const sh of t.db.all("SELECT * FROM shifts WHERE device_id = ? AND status = 'open'", dev.id)) {
            if (s.shifts[o.id] && s.shifts[o.id].id === sh.id) continue;
            const st = staff.find(x => x.id === sh.staff_id) || pickStaff(0);
            const when = Math.min(until - MIN, Math.max(sh.opened_at + MIN, from));
            await run(st, [op('shift.close', null, { shift_id: sh.id, closing_cash: shiftSummary(t, sh).expected_cash, note: 'Ditutup otomatis (demo)' }, when, st)]);
            out.shifts_closed++;
        }

        const tz = o.tz_offset_min;
        const menus = o.has_cafe ? menuData(t, o.id).menus.filter(m => !m.bundle && !m.sold_out) : [];
        const station = Object.fromEntries(t.db.all('SELECT id, station FROM categories').map(c => [c.id, c.station || 'Dapur']));
        const rules = o.has_books ? t.db.all('SELECT * FROM price_rules WHERE is_active = 1').map(r => ({ ...r, outlet_ids: JSON.parse(r.outlet_ids || '[]') })) : [];
        const range = o.has_books ? t.db.one('SELECT MIN(id) AS lo, MAX(id) AS hi FROM products') : null;
        const pickBook = () => {
            if (!range || !range.hi) return null;
            for (let tries = 0; tries < 6; tries++) {
                const id = range.lo + rnd(range.hi - range.lo + 1);
                const p = t.db.one(`SELECT p.*, s.price AS outlet_price, s.qty FROM products p JOIN product_stock s ON s.product_id = p.id AND s.outlet_id = ?
                    WHERE p.id >= ? AND p.is_active = 1 AND s.qty > 0 ORDER BY p.id LIMIT 1`, o.id, id);
                if (p) return p;
            }
            return null;
        };

        let day = businessDate(from, tz, 0);
        const lastDay = businessDate(until, tz, 0);
        for (; day <= lastDay; day = ymdAdd(day, 1)) {
            const dow = new Date(day + 'T00:00:00Z').getUTCDay();
            const f = (dow === 6 ? 1.4 : dow === 0 ? 1.3 : dow === 5 ? 1.15 : 1) * (0.85 + Math.random() * 0.3);
            for (const w of WINDOWS) {
                const open = at(day, w.open, tz), close = at(day, w.close, tz);
                if (close <= from || open >= until) continue;
                const st = pickStaff(w.idx);
                let cur = s.shifts[o.id];
                if (!cur || cur.day !== day || cur.win !== w.key) {
                    cur = { id: 'SH' + uid().replace(/-/g, '').slice(0, 16), day, win: w.key, staff_id: st.id };
                    await run(st, [op('shift.open', null, { shift_id: cur.id, opening_cash: 500000 }, Math.max(open, from), st)]);
                    s.shifts[o.id] = cur;
                    out.shifts_opened++;
                }
                const a0 = Math.max(open, from), a1 = Math.min(close, until);
                // jumlah pesanan sebanding jam yang dilewati (bobot jam ramai)
                const plan = [];
                for (const dept of o.has_books && o.has_cafe ? ['book', 'cafe'] : o.has_books ? ['book'] : ['cafe']) {
                    const H = dept === 'book' ? HOURS_BOOK : HOURS_CAFE;
                    const total = Object.values(H).reduce((x, y) => x + y, 0);
                    const vol = dept === 'cafe' ? VOL.cafe : o.has_cafe ? VOL.book : VOL.bookOnly;
                    for (let h = Math.floor((a0 - at(day, [0, 0], tz)) / HOUR); h * HOUR + at(day, [0, 0], tz) < a1; h++) {
                        const hs = at(day, [h, 0], tz), he = hs + HOUR;
                        const lo = Math.max(hs, a0), hi = Math.min(he, a1);
                        if (hi <= lo || !H[h]) continue;
                        const expect = vol * f * (H[h] / total) * ((hi - lo) / HOUR);
                        let n = Math.floor(expect) + (Math.random() < expect % 1 ? 1 : 0);
                        while (n-- > 0) plan.push({ dept, t: lo + rnd(Math.max(1, hi - lo - 2 * MIN)) });
                    }
                }
                plan.sort((x, y) => x.t - y.t);
                const first = [], opened = [];
                for (const p of plan) {
                    const id = uid(), items = [];
                    const mixed = o.has_books && o.has_cafe && Math.random() < (p.dept === 'cafe' ? 0.12 : 0.18);
                    if (p.dept === 'book' || mixed) {
                        const count = weighted([[1, 60], [2, 28], [3, 9], [4, 3]]);
                        for (let j = 0; j < count; j++) {
                            const b = pickBook();
                            if (!b || items.some(x => x.product_id === b.id)) continue;
                            const pr = Retail.priceOf(b, rules, o.id, day);
                            const qty = b.kind === 'merch' && Math.random() < 0.3 ? Math.min(b.qty, 2 + rnd(2)) : 1;
                            items.push({ id: uid(), product_id: b.id, name: b.name, price: pr.price, base_price: pr.price, list_price: pr.list_price, qty, mods: [], dept: 'book', taxable: !!b.taxable, station: 'Ritel', ...(pr.rule ? { promo: pr.rule.name } : {}) });
                        }
                    }
                    if ((p.dept === 'cafe' || mixed) && menus.length) {
                        for (let j = 0, n = weighted([[1, 45], [2, 35], [3, 15], [4, 5]]); j < n; j++) {
                            const m = menus[rnd(menus.length)];
                            const price = m.outlet_price ?? m.price;
                            items.push({ id: uid(), menu_id: m.id, name: m.name, price, base_price: price, qty: Math.random() < 0.12 ? 2 : 1, mods: [], category_id: m.category_id, station: station[m.category_id] || 'Dapur', taxable: true, note: '' });
                        }
                    }
                    if (!items.length) continue;
                    const cafe = items.some(i => i.menu_id);
                    const channel = cafe ? (Math.random() < 0.7 ? 'dine_in' : 'take_away') : 'take_away';
                    const order_no = `${dev.code}${String(++s.seq[o.id]).padStart(5, '0')}`;
                    first.push(op('order.open', id, { id, order_no, channel, guests: channel === 'dine_in' ? 1 + rnd(3) : 0, shift_id: cur.id }, p.t, st));
                    first.push(op('order.add_items', id, { items }, p.t, st));
                    opened.push({ id, t: p.t, cafe, book: items.some(i => i.product_id) });
                }
                if (first.length) {
                    await run(st, first);
                    const second = [];
                    for (const x of opened) {
                        const row = t.db.one('SELECT data FROM orders WHERE id = ?', x.id);
                        if (!row) continue;
                        const ord = JSON.parse(row.data);
                        if (ord.status !== 'open') continue;
                        const total = ord.totals.total + (ord.rounding || 0);
                        const method = weighted(x.cafe && !x.book ? [['cash', 35], ['qris', 52], ['debit', 13]] : [['cash', 38], ['qris', 40], ['debit', 15], ['transfer', 5]]);
                        const amount = method === 'cash' ? (Math.random() < 0.35 ? total : Math.ceil(total / 50000) * 50000) : total;
                        const payAt = Math.min(x.t + MIN + rnd(4 * MIN), a1 - 1);
                        if (x.cafe) second.push(op('order.send', x.id, {}, Math.min(x.t + 30000, payAt), st));
                        second.push(op('order.pay', x.id, { payments: [{ method, amount }], shift_id: cur.id }, payAt, st));
                        out.orders++;
                    }
                    if (second.length) await run(st, second);
                }
                if (close <= until) {
                    const sh = t.db.one('SELECT * FROM shifts WHERE id = ?', cur.id);
                    if (sh && sh.status === 'open') {
                        await run(st, [op('shift.close', null, { shift_id: cur.id, closing_cash: shiftSummary(t, sh).expected_cash }, close, st)]);
                        out.shifts_closed++;
                    }
                    delete s.shifts[o.id];
                }
                s.cursor = Math.max(s.cursor || 0, a1);
                t.db.setMeta('demo_daily', s); // simpan kemajuan per shift (aman bila terhenti di tengah)
            }
            // tutup hari setelah shift sore selesai
            if (at(day, WINDOWS[WINDOWS.length - 1].close, tz) <= until && !t.db.one('SELECT outlet_id FROM day_closes WHERE outlet_id = ? AND business_date = ?', o.id, day)) {
                try { closeDay(t, { kind: 'system', role: 'owner', name: 'Demo otomatis', outlet_ids: null, perms: null, sa: true }, o.id, day); out.days_closed++; } catch (e) { out.close_error = e.message; }
            }
        }
        // tutup hari yang tertinggal sebelum rentang ini (mis. hari terakhir data awal)
        for (const r of t.db.all("SELECT DISTINCT business_date FROM orders WHERE outlet_id = ? AND business_date < ? AND business_date >= ? AND business_date NOT IN (SELECT business_date FROM day_closes WHERE outlet_id = ?)", o.id, businessDate(until, tz, 0), ymdAdd(businessDate(until, tz, 0), -MAX_CATCHUP_DAYS - 2), o.id)) {
            try { closeDay(t, { kind: 'system', role: 'owner', name: 'Demo otomatis', outlet_ids: null, perms: null, sa: true }, o.id, r.business_date); out.days_closed++; } catch (e) { out.close_error = e.message; }
        }
        out.outlets.push(o.name);
    }
    s.cursor = Math.max(s.cursor || 0, until);
    s.last_run = Date.now();
    s.last_result = { orders: out.orders, days_closed: out.days_closed, at: s.last_run };
    t.db.setMeta('demo_daily', s);
    return { ...out, cursor: s.cursor };
}
