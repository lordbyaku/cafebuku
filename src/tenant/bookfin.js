// Toko Buku — keuangan terpisah per departemen: konsinyasi (ledger & settlement), biaya operasional, laba-rugi per departemen,
// laporan ritel (terlaris per judul/penerbit/pengarang/kategori, nilai persediaan, stok lambat, saran pemesanan ulang, konflik stok).
import { bad, notFound, readJson, json, forbidden } from '../lib/http.js';
import { addDays, businessDate } from '../lib/time.js';
import { requirePerm, requireOutlet, scopeOutlets, actorName, requireFeature, memo, stockStamp } from './base.js';
import { getOutlet, audit, settings } from './master.js';
import { range } from './reports.js';
import { SCHEMES } from './consign.js';
import { entryTotals } from './pnl-entries.js';

const now = () => Date.now();
const uid = () => crypto.randomUUID();
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DEPTS = ['book', 'cafe', 'shared'];
const DEPT_COLS = ['trx', 'qty', 'gross', 'discount', 'net', 'service', 'tax', 'rounding', 'total', 'cost', 'consign_sales', 'consign_share', 'refund_total'];
const deptSum = DEPT_COLS.map(c => `COALESCE(SUM(${c}),0) AS ${c}`).join(', ');
const zero = () => Object.fromEntries(DEPT_COLS.map(c => [c, 0]));
/** Settlement konsinyasi menggabungkan penjualan semua cabang → hanya untuk pengguna dengan akses semua outlet. */
const requireAllOutlets = a => { if (scopeOutlets(a) !== null) throw forbidden('Settlement konsinyasi hanya untuk pemilik / pengguna dengan akses semua outlet'); };
const scopeSql = (a, col = 'outlet_id') => { const s = scopeOutlets(a); return s ? ` AND ${col} IN (${s.join(',') || 0})` : ''; };

/** Ringkasan penjualan per departemen untuk rentang & outlet. */
function deptTotals(t, r) {
    const rows = t.db.all(`SELECT dept, ${deptSum} FROM sales_dept_daily WHERE outlet_id IN (${r.ph}) AND business_date BETWEEN ? AND ? GROUP BY dept`, ...r.ids, r.from, r.to);
    const out = { book: zero(), cafe: zero() };
    for (const x of rows) out[x.dept] = x;
    return out;
}

/**
 * Laba-rugi per departemen. Pendapatan = penjualan neto (+ service kafe), tanpa pajak. HPP: buku = HPP rata-rata (beli putus)
 * + hak supplier (konsinyasi); kafe = HPP resep. Komisi channel & pembulatan dibagi menurut porsi total. Selisih stok
 * Harga termasuk pajak: pajak di dalam harga dikeluarkan dari pendapatan. DP hangus & voucher berbayar yang dibatalkan = pendapatan lain-lain buku.
 * (opname/penyesuaian) = beban departemennya.
 * Voucher promo & Kompliment mengurangi pendapatan; HPP bagian Kompliment, bahan terbuang, bahan terpakai pada refund dan buku titipan
 * hilang = beban tersendiri (pnl-entries.js). Komisi channel = beban penjualan, di bawah laba kotor. Biaya bersama dialokasikan menurut porsi pendapatan.
 */
export function pnl(t, r) {
    const d = deptTotals(t, r);
    const sd = t.db.one(`SELECT COALESCE(SUM(commission),0) AS commission, COALESCE(SUM(rounding),0) AS rounding, COALESCE(SUM(total),0) AS total FROM sales_daily WHERE outlet_id IN (${r.ph}) AND business_date BETWEEN ? AND ?`, ...r.ids, r.from, r.to);
    const exp = t.db.all(`SELECT dept, category, SUM(amount) AS amount FROM expenses WHERE outlet_id IN (${r.ph}) AND business_date BETWEEN ? AND ? GROUP BY dept, category`, ...r.ids, r.from, r.to);
    // selisih stok buku: opname, penyesuaian & kekurangan transfer (nilai HPP) — tanggal dari waktu posting (WIB)
    const fromMs = Date.parse(r.from + 'T00:00:00+07:00'), toMs = Date.parse(r.to + 'T00:00:00+07:00') + 86400000;
    const shrink = Number(t.db.val(`SELECT COALESCE(SUM(total), 0) FROM stock_docs WHERE ((type IN ('opname','adjust') AND status = 'posted') OR (type = 'transfer' AND status = 'received')) AND outlet_id IN (${r.ph}) AND updated_at >= ? AND updated_at < ?`, ...r.ids, fromMs, toMs)) || 0;
    // Pajak yang sudah termasuk harga = selisih (neto + service + pajak + pembulatan) terhadap total yang dibayar; nol bila pajak ditambahkan di luar harga
    const inc = k => d[k].net + d[k].service + d[k].tax + d[k].rounding - d[k].total;
    const taxIn = { book: inc('book'), cafe: inc('cafe') };
    // Voucher promo diterbitkan gratis, jadi pembatalannya bukan pendapatan
    const other = Number(t.db.val(`SELECT COALESCE(SUM(m.amount), 0) FROM deposit_moves m LEFT JOIN gift_cards g ON m.kind = 'gift' AND g.code = m.ref
        WHERE m.outlet_id IN (${r.ph}) AND m.business_date BETWEEN ? AND ? AND (m.type = 'forfeit' OR (m.type = 'void' AND g.kind = 'gift'))`, ...r.ids, r.from, r.to)) || 0;
    const en = entryTotals(t, r), E = (k, kind) => en[k][kind] || 0;
    const rev = { book: d.book.net - taxIn.book, cafe: d.cafe.net + d.cafe.service - taxIn.cafe };
    for (const k of ['book', 'cafe']) rev[k] -= E(k, 'promo') + E(k, 'comp_rev');
    const pos = k => Math.max(0, rev[k]); // porsi alokasi tidak boleh minus
    const revTotal = pos('book') + pos('cafe');
    const share = k => (revTotal > 0 ? pos(k) / revTotal : (k === 'book' ? 0.5 : 0.5));
    const totalAll = d.book.total + d.cafe.total;
    const tshare = k => (totalAll > 0 ? d[k].total / totalAll : 0);
    const out = {};
    const sharedRows = exp.filter(e => e.dept === 'shared');
    for (const k of ['book', 'cafe']) {
        const commission = k === 'book' ? Math.round(sd.commission * tshare('book')) : sd.commission - Math.round(sd.commission * tshare('book'));
        const rounding = k === 'book' ? Math.round(sd.rounding * tshare('book')) : sd.rounding - Math.round(sd.rounding * tshare('book'));
        const own = exp.filter(e => e.dept === k).map(e => ({ category: e.category, amount: e.amount }));
        const shared = sharedRows.map(e => ({ category: e.category, amount: k === 'book' ? Math.round(e.amount * share('book')) : e.amount - Math.round(e.amount * share('book')) }));
        const expenses = {};
        for (const e of [...own, ...shared]) expenses[e.category] = (expenses[e.category] || 0) + e.amount;
        const opex = Object.values(expenses).reduce((s, v) => s + v, 0);
        const cogs = d[k].cost - E(k, 'comp_cost') - E(k, 'comp_consign');
        const consignCogs = k === 'book' ? d.book.consign_share - E(k, 'comp_consign') : 0;
        const promoCost = E(k, 'comp_cost') + E(k, 'comp_consign') + E(k, 'comp_tax');
        const waste = E(k, 'waste'), refundCost = E(k, 'refund_cost'), consignLoss = E(k, 'consign_loss');
        const stockLoss = k === 'book' ? -shrink : E(k, 'stock_diff'); // nilai negatif opname = kehilangan
        const revenue = rev[k] + rounding;
        const gross = revenue - cogs;
        const otherIncome = k === 'book' ? other : 0;
        out[k] = {
            sales_gross: d[k].gross, discount: d[k].discount, net: d[k].net, service: d[k].service, tax_included: taxIn[k], promo: E(k, 'promo'), compliment: E(k, 'comp_rev'), rounding, revenue, tax: d[k].tax,
            cogs, cogs_owned: cogs - consignCogs, consign_cogs: consignCogs, consign_share: k === 'book' ? d.book.consign_share : 0, consign_sales: k === 'book' ? d.book.consign_sales : 0,
            commission, gross_profit: gross, gross_margin: revenue ? Math.round(gross / revenue * 1000) / 10 : 0,
            promo_cost: promoCost, stock_loss: stockLoss, waste, refund_cost: refundCost, consign_loss: consignLoss, other_income: otherIncome, expenses, own_expenses: own.reduce((s, e) => s + e.amount, 0), shared_expenses: shared.reduce((s, e) => s + e.amount, 0), opex,
            net_profit: gross - commission - promoCost - stockLoss - waste - refundCost - consignLoss + otherIncome - opex, refund_total: d[k].refund_total, trx: d[k].trx, qty: d[k].qty
        };
    }
    out.total = Object.fromEntries(['revenue', 'tax', 'cogs', 'commission', 'gross_profit', 'promo_cost', 'stock_loss', 'waste', 'refund_cost', 'consign_loss', 'other_income', 'opex', 'net_profit'].map(c => [c, out.book[c] + out.cafe[c]]));
    out.shared_alloc_pct = Math.round(share('book') * 1000) / 10;
    return out;
}

export function registerBookFinance(router) {
    // ---------------------------------------------------------------- laporan departemen & laba-rugi
    router.on('GET', '/reports/departments', (t, req, a, p, url) => {
        const r = range(t, a, url);
        return {
            from: r.from, to: r.to, totals: deptTotals(t, r),
            by_date: t.db.all(`SELECT business_date, dept, ${deptSum} FROM sales_dept_daily WHERE outlet_id IN (${r.ph}) AND business_date BETWEEN ? AND ? GROUP BY business_date, dept ORDER BY business_date`, ...r.ids, r.from, r.to),
            by_outlet: t.db.all(`SELECT outlet_id, dept, ${deptSum} FROM sales_dept_daily WHERE outlet_id IN (${r.ph}) AND business_date BETWEEN ? AND ? GROUP BY outlet_id, dept`, ...r.ids, r.from, r.to),
            returns: t.db.one(`SELECT COUNT(*) AS n, COALESCE(SUM(amount), 0) AS total FROM sale_returns WHERE outlet_id IN (${r.ph}) AND business_date BETWEEN ? AND ?`, ...r.ids, r.from, r.to)
        };
    });

    router.on('GET', '/reports/pnl', (t, req, a, p, url) => {
        const r = range(t, a, url);
        const res = { from: r.from, to: r.to, outlets: r.outlets.map(o => o.name), ...pnl(t, r) };
        if (url.searchParams.get('by_outlet') === '1') res.by_outlet = r.outlets.map(o => ({ outlet_id: o.id, name: o.name, ...pnl(t, { ...r, ids: [o.id], ph: '?' }) }));
        return res;
    });

    // Terlaris ritel: per judul / penerbit / pengarang / kategori / supplier
    router.on('GET', '/reports/books', (t, req, a, p, url) => {
        const r = range(t, a, url);
        const group = url.searchParams.get('group') || 'product';
        const col = { product: 'p.id', publisher: "COALESCE(NULLIF(p.publisher, ''), '(tanpa penerbit)')", author: "COALESCE(NULLIF(p.author, ''), '(tanpa pengarang)')", category: 'COALESCE(c.name, \'(tanpa kategori)\')', supplier: "COALESCE(s.name, '(tanpa supplier)')" }[group];
        if (!col) throw bad('Pengelompokan tidak dikenal');
        const limit = Math.min(1000, Number(url.searchParams.get('limit') || 100));
        const rows = t.db.all(`SELECT ${col} AS k, ${group === 'product' ? 'MAX(p.name) AS name, MAX(p.author) AS author, MAX(p.publisher) AS publisher, MAX(p.barcode) AS barcode, MAX(p.ownership) AS ownership,' : `${col} AS name,`}
                SUM(x.qty) AS qty, SUM(x.gross) AS gross, SUM(x.cost) AS cost, COUNT(DISTINCT x.product_id) AS titles
            FROM sales_items_daily x JOIN products p ON p.id = x.product_id LEFT JOIN product_categories c ON c.id = p.category_id LEFT JOIN suppliers s ON s.id = p.supplier_id
            WHERE x.dept = 'book' AND x.outlet_id IN (${r.ph}) AND x.business_date BETWEEN ? AND ?
            GROUP BY k HAVING SUM(x.qty) != 0 ORDER BY qty DESC, gross DESC LIMIT ?`, ...r.ids, r.from, r.to, limit);
        return { from: r.from, to: r.to, group, items: rows.map(x => ({ ...x, margin: x.gross - x.cost })) };
    });

    // Nilai persediaan per outlet & kategori (beli putus @HPP rata-rata; konsinyasi bukan aset toko, ditampilkan terpisah)
    router.on('GET', '/reports/inventory-value', (t, req, a, p, url) => {
        requirePerm(a, 'reports');
        const scope = scopeOutlets(a);
        const ids = t.db.all('SELECT id FROM outlets WHERE has_books = 1').map(o => o.id).filter(id => !scope || scope.includes(id));
        const want = Number(url.searchParams.get('outlet') || 0);
        if (want) requireOutlet(a, want);
        const list = want ? [want] : ids;
        if (!list.length) return { items: [], by_outlet: [] };
        const ph = list.join(',');
        return memo(t, 'invval|' + ph, stockStamp(t), () => {
        const items = t.db.all(`SELECT COALESCE(c.name, '(tanpa kategori)') AS category, p.ownership,
                COUNT(DISTINCT CASE WHEN s.qty > 0 THEN p.id END) AS titles, COALESCE(SUM(MAX(s.qty, 0)), 0) AS qty,
                COALESCE(SUM(MAX(s.qty, 0) * p.cost), 0) AS cost_value, COALESCE(SUM(MAX(s.qty, 0) * COALESCE(s.price, p.price)), 0) AS retail_value
            FROM product_stock s JOIN products p ON p.id = s.product_id LEFT JOIN product_categories c ON c.id = p.category_id
            WHERE s.outlet_id IN (${ph}) GROUP BY category, p.ownership ORDER BY cost_value DESC`).map(x => ({ ...x, cost_value: Math.round(x.cost_value) }));
        const byOutlet = t.db.all(`SELECT s.outlet_id, o.name, p.ownership, COALESCE(SUM(MAX(s.qty, 0)), 0) AS qty, COALESCE(SUM(MAX(s.qty, 0) * p.cost), 0) AS cost_value, COALESCE(SUM(MAX(s.qty, 0) * COALESCE(s.price, p.price)), 0) AS retail_value,
                SUM(CASE WHEN s.qty < 0 THEN 1 ELSE 0 END) AS negative
            FROM product_stock s JOIN products p ON p.id = s.product_id JOIN outlets o ON o.id = s.outlet_id WHERE s.outlet_id IN (${ph}) GROUP BY s.outlet_id, p.ownership`).map(x => ({ ...x, cost_value: Math.round(x.cost_value) }));
        return { items, by_outlet: byOutlet };
        });
    });

    // Stok lambat: ada stok tetapi tidak terjual N hari
    router.on('GET', '/reports/slow-moving', (t, req, a, p, url) => {
        requirePerm(a, 'reports');
        const outlet = Number(url.searchParams.get('outlet'));
        requireOutlet(a, outlet);
        const days = Math.min(730, Math.max(7, Number(url.searchParams.get('days') || 90)));
        const cut = now() - days * 86400000;
        const rows = memo(t, `slow|${outlet}|${days}|${new Date().toISOString().slice(0, 13)}`, stockStamp(t), () => t.db.all(`SELECT p.id, p.name, p.author, p.publisher, p.barcode, p.ownership, p.cost, COALESCE(s.price, p.price) AS price, s.qty, s.shelf, s.last_sold_at, s.last_in_at
            FROM product_stock s JOIN products p ON p.id = s.product_id
            WHERE s.outlet_id = ? AND s.qty > 0 AND COALESCE(s.last_sold_at, 0) < ? AND COALESCE(s.last_in_at, 0) < ?
            ORDER BY COALESCE(s.last_sold_at, 0), s.qty * p.cost DESC LIMIT 1000`, outlet, cut, cut));
        return { days, items: rows.map(x => ({ ...x, value: Math.round(x.qty * (x.ownership === 'owned' ? x.cost : 0)) })) };
    });

    // Saran pemesanan ulang: laju jual N hari terakhir × hari cadangan − stok − pesanan PO yang belum diterima
    router.on('GET', '/reports/reorder', (t, req, a, p, url) => {
        requirePerm(a, 'reports');
        const outlet = Number(url.searchParams.get('outlet'));
        requireOutlet(a, outlet);
        const o = getOutlet(t, outlet);
        const days = Math.min(180, Math.max(7, Number(url.searchParams.get('days') || 30)));
        const cover = Math.min(120, Math.max(7, Number(url.searchParams.get('cover') || 21)));
        const sup = Number(url.searchParams.get('supplier') || 0); // hanya judul yang dipasok supplier ini (untuk isi PO)
        const today = businessDate(now(), o.tz_offset_min, o.day_cutoff_hour);
        const from = addDays(today, -days + 1);
        const sold = new Map(t.db.all("SELECT product_id, SUM(qty) AS qty FROM sales_items_daily WHERE outlet_id = ? AND dept = 'book' AND business_date BETWEEN ? AND ? AND product_id IS NOT NULL GROUP BY product_id", outlet, from, today).map(x => [x.product_id, x.qty]));
        const incoming = new Map();
        for (const d of t.db.all("SELECT items FROM stock_docs WHERE type = 'po' AND status IN ('ordered','partial') AND outlet_id = ?", outlet)) {
            for (const l of JSON.parse(d.items)) incoming.set(l.product_id, (incoming.get(l.product_id) || 0) + Math.max(0, l.qty - (l.received || 0)));
        }
        const rows = t.db.all(`SELECT p.id, p.name, p.author, p.publisher, p.barcode, p.ownership, p.cost, p.supplier_id, sp.name AS supplier, COALESCE(s.qty, 0) AS qty, COALESCE(s.min_stock, p.min_stock) AS min
            FROM products p LEFT JOIN product_stock s ON s.product_id = p.id AND s.outlet_id = ? LEFT JOIN suppliers sp ON sp.id = p.supplier_id
            WHERE p.is_active = 1${sup ? ' AND p.supplier_id = ?' : ''} AND ((s.product_id IS NOT NULL AND s.qty <= COALESCE(s.min_stock, p.min_stock)) OR p.id IN (SELECT product_id FROM sales_items_daily WHERE outlet_id = ? AND business_date >= ? AND product_id IS NOT NULL))`, outlet, ...(sup ? [sup] : []), outlet, from);
        const out = [];
        for (const r of rows) {
            const s = sold.get(r.id) || 0;
            const perDay = s / days;
            const target = Math.max(r.min, Math.ceil(perDay * cover));
            const inc = incoming.get(r.id) || 0;
            const suggest = target - r.qty - inc;
            if (suggest > 0 && (s > 0 || r.qty <= r.min)) out.push({ ...r, sold: s, per_day: Math.round(perDay * 100) / 100, incoming: inc, target, suggest, est_cost: Math.round(suggest * r.cost) });
        }
        out.sort((x, y) => y.sold - x.sold || y.suggest - x.suggest);
        return { days, cover, items: out.slice(0, 1000) };
    });

    // Konflik stok (penjualan offline membuat stok minus) & stok minus saat ini
    router.on('GET', '/reports/stock-conflicts', (t, req, a, p, url) => {
        requirePerm(a, 'inventory');
        const sc = scopeSql(a);
        const logs = t.db.all(`SELECT outlet_id, ref, data, created_at FROM audit_logs WHERE action = 'stock_conflict'${sc} ORDER BY created_at DESC LIMIT 200`).map(x => ({ ...x, data: JSON.parse(x.data || '{}') }));
        const negative = t.db.all(`SELECT s.outlet_id, o.name AS outlet, p.id, p.name, p.barcode, s.qty FROM product_stock s JOIN products p ON p.id = s.product_id JOIN outlets o ON o.id = s.outlet_id WHERE s.qty < 0${scopeSql(a, 's.outlet_id')} ORDER BY s.qty LIMIT 500`);
        return { logs, negative };
    });

    // ---------------------------------------------------------------- konsinyasi
    router.on('GET', '/consign/summary', (t, req, a, p, url) => {
        requirePerm(a, 'reports');
        const sc = scopeSql(a, 'l.outlet_id');
        const to = url.searchParams.get('to') || '9999-12-31';
        if (!DATE.test(to) && to !== '9999-12-31') throw bad('Tanggal tidak valid');
        const rows = t.db.all(`SELECT s.id, s.name, s.consign_scheme, s.consign_value, s.discount_mode, COUNT(l.id) AS lines, COALESCE(SUM(l.qty), 0) AS qty, COALESCE(SUM(l.net), 0) AS sales,
                COALESCE(SUM(l.supplier_share), 0) AS supplier_share, COALESCE(SUM(l.store_commission), 0) AS store_commission, MIN(l.business_date) AS first_date, MAX(l.business_date) AS last_date
            FROM consign_ledger l JOIN suppliers s ON s.id = l.supplier_id
            WHERE l.status = 'pending' AND l.settlement_id IS NULL AND l.business_date <= ?${sc} GROUP BY s.id ORDER BY supplier_share DESC`, to);
        // stok titipan yang masih ada di toko
        const stock = t.db.all(`SELECT p.supplier_id, COUNT(DISTINCT p.id) AS titles, COALESCE(SUM(MAX(st.qty, 0)), 0) AS qty FROM products p INDEXED BY idx_products_consign JOIN product_stock st ON st.product_id = p.id WHERE p.ownership = 'consign'${scopeSql(a, 'st.outlet_id')} GROUP BY p.supplier_id`);
        const sm = new Map(stock.map(x => [x.supplier_id, x]));
        const items = rows.map(r => ({ ...r, stock: sm.get(r.id) || { titles: 0, qty: 0 } }));
        const seen = new Set(items.map(x => x.id));
        // penitip yang bukunya belum terjual / sudah di-settle tetapi masih punya stok titipan di toko
        for (const sx of stock) {
            if (seen.has(sx.supplier_id) || !sx.qty) continue;
            const s = t.db.one('SELECT id, name, consign_scheme, consign_value, discount_mode FROM suppliers WHERE id = ?', sx.supplier_id);
            if (s) items.push({ ...s, lines: 0, qty: 0, sales: 0, supplier_share: 0, store_commission: 0, first_date: null, last_date: null, stock: sx });
        }
        return { schemes: SCHEMES, items };
    });

    router.on('GET', '/consign/ledger', (t, req, a, p, url) => {
        requirePerm(a, 'reports');
        const q = url.searchParams;
        const where = ['1=1'], args = [];
        if (q.get('supplier')) { where.push('l.supplier_id = ?'); args.push(Number(q.get('supplier'))); }
        if (q.get('settlement')) { where.push('l.settlement_id = ?'); args.push(q.get('settlement')); }
        else if (q.get('status')) { where.push('l.status = ?'); args.push(q.get('status')); }
        if (q.get('from')) { where.push('l.business_date >= ?'); args.push(q.get('from')); }
        if (q.get('to')) { where.push('l.business_date <= ?'); args.push(q.get('to')); }
        const rows = t.db.all(`SELECT l.*, p.name, p.barcode, o.name AS outlet FROM consign_ledger l JOIN products p ON p.id = l.product_id JOIN outlets o ON o.id = l.outlet_id
            WHERE ${where.join(' AND ')}${scopeSql(a, 'l.outlet_id')} ORDER BY l.business_date DESC, l.id DESC LIMIT 2000`, ...args);
        return { items: rows };
    });

    router.on('GET', '/consign/settlements', (t, req, a, p, url) => {
        requirePerm(a, 'reports');
        requireAllOutlets(a);
        const sup = Number(url.searchParams.get('supplier') || 0);
        return { items: t.db.all(`SELECT c.*, s.name AS supplier FROM consign_settlements c JOIN suppliers s ON s.id = c.supplier_id ${sup ? 'WHERE c.supplier_id = ?' : ''} ORDER BY c.created_at DESC LIMIT 200`, ...(sup ? [sup] : [])) };
    });

    router.on('GET', '/consign/settlements/:id', (t, req, a, p) => {
        requirePerm(a, 'reports');
        requireAllOutlets(a);
        const c = t.db.one('SELECT c.*, s.name AS supplier, s.bank, s.phone FROM consign_settlements c JOIN suppliers s ON s.id = c.supplier_id WHERE c.id = ?', p.id);
        if (!c) throw notFound('Settlement tidak ditemukan');
        const lines = t.db.all(`SELECT p.id, p.name, p.barcode, l.scheme, l.scheme_value, SUM(l.qty) AS qty, SUM(l.gross) AS gross, SUM(l.net) AS net, SUM(l.supplier_share) AS supplier_share, SUM(l.store_commission) AS store_commission
            FROM consign_ledger l JOIN products p ON p.id = l.product_id WHERE l.settlement_id = ? GROUP BY p.id, l.scheme, l.scheme_value ORDER BY p.name`, c.id);
        return { item: c, lines };
    });

    // Buat settlement (draf) untuk supplier: semua baris pending sampai tanggal 'to'
    router.on('POST', '/consign/settlements', async (t, req, a) => {
        requirePerm(a, 'reports');
        requireAllOutlets(a);
        requirePerm(a, 'inventory');
        const b = await readJson(req);
        const sup = t.db.one('SELECT * FROM suppliers WHERE id = ?', Number(b.supplier_id));
        if (!sup) throw bad('Pilih supplier');
        const to = String(b.to || '');
        if (!DATE.test(to)) throw bad('Tanggal akhir periode tidak valid');
        const sc = scopeSql(a);
        const rows = t.db.all(`SELECT id, business_date, qty, net, supplier_share, store_commission FROM consign_ledger WHERE supplier_id = ? AND status = 'pending' AND settlement_id IS NULL AND business_date <= ?${sc}`, sup.id, to);
        if (!rows.length) throw bad('Tidak ada penjualan titipan yang belum diselesaikan sampai tanggal itu');
        const sum = k => rows.reduce((s, r) => s + r[k], 0);
        const id = uid();
        const docNo = 'KS-' + String(t.db.counter('doc_consign')).padStart(5, '0');
        t.ctx.storage.transactionSync(() => {
            t.db.insert('consign_settlements', {
                id, doc_no: docNo, supplier_id: sup.id, outlet_id: null, period_from: rows.reduce((m, r) => (r.business_date < m ? r.business_date : m), to), period_to: to,
                qty: sum('qty'), total_sales: sum('net'), total_supplier: sum('supplier_share'), total_store: sum('store_commission'), status: 'draft',
                note: String(b.note || '').slice(0, 300), by_name: actorName(a), created_at: now()
            });
            for (let i = 0; i < rows.length; i += 90) {
                const part = rows.slice(i, i + 90).map(r => r.id);
                t.db.exec(`UPDATE consign_ledger SET settlement_id = ? WHERE id IN (${part.map(() => '?').join(',')})`, id, ...part);
            }
        });
        audit(t, null, 'consign_settlement', docNo, a, { supplier: sup.name, total_supplier: sum('supplier_share'), lines: rows.length });
        return json({ item: t.db.one('SELECT * FROM consign_settlements WHERE id = ?', id) }, 201);
    });

    router.on('POST', '/consign/settlements/:id/pay', async (t, req, a, p) => {
        requirePerm(a, 'inventory');
        requireAllOutlets(a);
        const c = t.db.one('SELECT * FROM consign_settlements WHERE id = ?', p.id);
        if (!c) throw notFound('Settlement tidak ditemukan');
        if (c.status !== 'draft') throw bad('Settlement ini sudah dibayar/dibatalkan');
        const b = await readJson(req).catch(() => ({}));
        t.ctx.storage.transactionSync(() => {
            t.db.exec("UPDATE consign_settlements SET status = 'paid', paid_at = ?, pay_note = ? WHERE id = ?", now(), String(b.note || '').slice(0, 200), c.id);
            t.db.exec("UPDATE consign_ledger SET status = 'settled' WHERE settlement_id = ?", c.id);
        });
        audit(t, null, 'consign_paid', c.doc_no, a, { total: c.total_supplier, note: b.note || null });
        return { ok: true };
    });

    router.on('POST', '/consign/settlements/:id/cancel', (t, req, a, p) => {
        requirePerm(a, 'inventory');
        requireAllOutlets(a);
        const c = t.db.one('SELECT * FROM consign_settlements WHERE id = ?', p.id);
        if (!c) throw notFound('Settlement tidak ditemukan');
        if (c.status !== 'draft') throw bad('Hanya draf yang bisa dibatalkan');
        t.ctx.storage.transactionSync(() => {
            t.db.exec("UPDATE consign_settlements SET status = 'cancelled' WHERE id = ?", c.id);
            t.db.exec('UPDATE consign_ledger SET settlement_id = NULL WHERE settlement_id = ?', c.id);
        });
        audit(t, null, 'consign_settlement_cancel', c.doc_no, a);
        return { ok: true };
    });

    // ---------------------------------------------------------------- biaya operasional per departemen
    router.on('GET', '/expenses', (t, req, a, p, url) => {
        const r = range(t, a, url);
        const rows = t.db.all(`SELECT e.*, o.name AS outlet FROM expenses e JOIN outlets o ON o.id = e.outlet_id WHERE e.outlet_id IN (${r.ph}) AND e.business_date BETWEEN ? AND ? ORDER BY e.business_date DESC, e.created_at DESC LIMIT 2000`, ...r.ids, r.from, r.to);
        return { items: rows, categories: settings(t).expense_categories };
    });

    router.on('POST', '/expenses', async (t, req, a) => {
        requirePerm(a, 'reports');
        const b = await readJson(req);
        const outletId = Number(b.outlet_id);
        requireOutlet(a, outletId);
        const o = getOutlet(t, outletId);
        const dept = DEPTS.includes(b.dept) ? b.dept : null;
        if (!dept) throw bad('Pilih departemen: Buku, Kafe, atau Bersama');
        if ((dept === 'book' && !o.has_books) || (dept === 'cafe' && !o.has_cafe)) throw bad(`Outlet ${o.name} tidak punya departemen itu`);
        const amount = Math.round(Number(b.amount));
        if (!(amount > 0) || amount > 10_000_000_000) throw bad('Nominal biaya tidak valid');
        const date = String(b.business_date || businessDate(now(), o.tz_offset_min, o.day_cutoff_hour));
        if (!DATE.test(date)) throw bad('Tanggal tidak valid');
        const category = String(b.category || '').trim().slice(0, 30);
        if (!category) throw bad('Pilih kategori biaya');
        const row = { id: uid(), outlet_id: outletId, dept, category, amount, business_date: date, note: String(b.note || '').slice(0, 200), by_name: actorName(a), created_at: now() };
        t.db.insert('expenses', row);
        audit(t, outletId, 'expense_add', category, a, { dept, amount, date });
        return json({ item: row }, 201);
    });

    router.on('DELETE', '/expenses/:id', (t, req, a, p) => {
        requirePerm(a, 'reports');
        const e = t.db.one('SELECT * FROM expenses WHERE id = ?', p.id);
        if (!e) throw notFound('Biaya tidak ditemukan');
        requireOutlet(a, e.outlet_id);
        t.db.exec('DELETE FROM expenses WHERE id = ?', e.id);
        audit(t, e.outlet_id, 'expense_delete', e.category, a, { dept: e.dept, amount: e.amount, date: e.business_date });
        return { ok: true };
    });
}
