import { bad } from '../lib/http.js';
import { addDays, businessDate } from '../lib/time.js';
import { requirePerm, scopeOutlets, parseJson } from './base.js';
import { settings } from './master.js';
import '../../public/js/shared/money.js';
const { Money } = globalThis;

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Waktu penjualan terakhir outlet (cache memori Durable Object). */
export function lastSaleOf(t, outletId) {
    t.lastSale ||= new Map();
    if (!t.lastSale.has(outletId)) {
        const bd = t.db.val("SELECT business_date FROM sales_daily WHERE outlet_id = ? AND trx > 0 ORDER BY business_date DESC LIMIT 1", outletId);
        t.lastSale.set(outletId, bd ? t.db.val("SELECT MAX(closed_at) FROM orders WHERE outlet_id = ? AND business_date = ? AND status = 'paid'", outletId, bd) : null);
    }
    return t.lastSale.get(outletId);
}

const spanDays = r => Math.round((Date.parse(r.to) - Date.parse(r.from)) / 86400000) + 1;

/** ID menu yang merupakan Paket Promo (kategori laporan "Paket Promo") */
const bundleIds = t => new Set(t.db.all('SELECT id FROM menus WHERE bundle IS NOT NULL').map(m => m.id));
const catName = (cats, bundles, i) => cats[i.category_id] || (bundles.has(i.menu_id) ? 'Paket Promo' : 'Lainnya');

/** Hari bisnis sekarang untuk outlet (zona waktu + jam pergantian hari, mis. transaksi 01:00 masih hari kemarin). */
export const outletToday = o => businessDate(Date.now(), o && o.tz_offset_min != null ? o.tz_offset_min : 420, o && o.day_cutoff_hour != null ? o.day_cutoff_hour : 4);

/** Ambil rentang tanggal & daftar outlet (dibatasi hak akses). Tanpa tanggal = hari bisnis outlet pertama. */
export function range(t, a, url) {
    requirePerm(a, 'reports');
    const scope = scopeOutlets(a);
    const all = t.db.all('SELECT id, name, code, is_active, tz_offset_min, day_cutoff_hour FROM outlets ORDER BY id').filter(o => scope === null || scope.includes(o.id));
    const req = (url.searchParams.get('outlets') || url.searchParams.get('outlet') || '').split(',').map(Number).filter(Boolean);
    const outlets = req.length ? all.filter(o => req.includes(o.id)) : all;
    if (!outlets.length) throw bad('Tidak ada outlet yang bisa ditampilkan');
    const today = outletToday(outlets[0]);
    const from = url.searchParams.get('from') || today;
    const to = url.searchParams.get('to') || from;
    if (!DATE.test(from) || !DATE.test(to) || from > to) throw bad('Rentang tanggal tidak valid');
    const ids = outlets.map(o => o.id);
    return { from, to, outlets, ids, ph: ids.map(() => '?').join(',') };
}

const SUM_COLS = ['trx', 'guests', 'gross', 'discount', 'net', 'service', 'tax', 'rounding', 'total', 'commission', 'tip', 'cost', 'refund_trx', 'refund_total'];
const sumSql = SUM_COLS.map(c => `COALESCE(SUM(${c}),0) AS ${c}`).join(', ');

function totals(t, r, from, to) {
    return t.db.one(`SELECT ${sumSql} FROM sales_daily WHERE outlet_id IN (${r.ph}) AND business_date BETWEEN ? AND ?`, ...r.ids, from, to);
}

export function dailyStats(t) {
    const today = outletToday(t.db.one('SELECT tz_offset_min, day_cutoff_hour FROM outlets WHERE is_active = 1 ORDER BY id LIMIT 1'));
    const outlets = t.db.val('SELECT COUNT(*) FROM outlets WHERE is_active = 1');
    // 30 hari terakhir (INSERT OR REPLACE, jadi aman dijalankan berulang)
    return Array.from({ length: 30 }, (_, i) => addDays(today, i - 29)).map(date => {
        const r = t.db.one('SELECT COALESCE(SUM(trx),0) AS trx, COALESCE(SUM(total),0) AS sales FROM sales_daily WHERE business_date = ?', date);
        return { date, outlets, trx: r.trx, sales: r.sales };
    });
}

export function registerReports(router) {
    router.on('GET', '/reports/summary', (t, req, a, p, url) => {
        const r = range(t, a, url);
        const days = Math.round((new Date(r.to) - new Date(r.from)) / 86400000) + 1;
        const prevTo = addDays(r.from, -1), prevFrom = addDays(r.from, -days);
        const byOutlet = t.db.all(`SELECT outlet_id, ${sumSql} FROM sales_daily WHERE outlet_id IN (${r.ph}) AND business_date BETWEEN ? AND ? GROUP BY outlet_id`, ...r.ids, r.from, r.to);
        const live = t.db.all(`SELECT outlet_id, COUNT(*) AS open_orders, COALESCE(SUM(total),0) AS open_total FROM orders WHERE status = 'open' AND outlet_id IN (${r.ph}) GROUP BY outlet_id`, ...r.ids);
        // Transaksi terakhir: cache memori (diisi saat bayar); bila kosong cukup baca hari bisnis terakhir per outlet
        // (sebelumnya membaca semua order 7 hari pada setiap muat dashboard)
        const lastSale = r.ids.map(id => ({ outlet_id: id, last_sale: lastSaleOf(t, id) }));
        const shifts = t.db.all(`SELECT outlet_id, COUNT(*) AS n, GROUP_CONCAT(staff_name, ', ') AS staff FROM shifts WHERE status = 'open' AND outlet_id IN (${r.ph}) GROUP BY outlet_id`, ...r.ids);
        const by = (rows) => Object.fromEntries(rows.map(x => [x.outlet_id, x]));
        const bo = by(byOutlet), lv = by(live), ls = by(lastSale), sh = by(shifts);
        return {
            from: r.from, to: r.to,
            totals: totals(t, r, r.from, r.to),
            previous: { from: prevFrom, to: prevTo, ...totals(t, r, prevFrom, prevTo) },
            outlets: r.outlets.map(o => ({
                ...o, ...(bo[o.id] || Object.fromEntries(SUM_COLS.map(c => [c, 0]))),
                open_orders: lv[o.id] ? lv[o.id].open_orders : 0, open_total: lv[o.id] ? lv[o.id].open_total : 0,
                last_sale: ls[o.id] ? ls[o.id].last_sale : null,
                shifts_open: sh[o.id] ? sh[o.id].n : 0, cashiers: sh[o.id] ? sh[o.id].staff : '',
                devices: t.devicesOnline(o.id)
            })),
            by_channel: t.db.all(`SELECT channel, SUM(trx) AS trx, SUM(total) AS total, SUM(net) AS net, SUM(commission) AS commission FROM sales_daily WHERE outlet_id IN (${r.ph}) AND business_date BETWEEN ? AND ? GROUP BY channel ORDER BY total DESC`, ...r.ids, r.from, r.to),
            by_date: t.db.all(`SELECT business_date, outlet_id, SUM(trx) AS trx, SUM(total) AS total FROM sales_daily WHERE outlet_id IN (${r.ph}) AND business_date BETWEEN ? AND ? GROUP BY business_date, outlet_id ORDER BY business_date`, ...r.ids, r.from, r.to),
            hourly: t.db.all(`SELECT hour, outlet_id, SUM(trx) AS trx, SUM(total) AS total FROM sales_hourly WHERE outlet_id IN (${r.ph}) AND business_date BETWEEN ? AND ? GROUP BY hour, outlet_id ORDER BY hour`, ...r.ids, r.from, r.to),
            payments: t.db.all(`SELECT method, MAX(name) AS name, SUM(count) AS count, SUM(amount) AS amount FROM payments_daily WHERE outlet_id IN (${r.ph}) AND business_date BETWEEN ? AND ? GROUP BY method ORDER BY amount DESC`, ...r.ids, r.from, r.to),
            top_items: t.db.all(`SELECT item_key, MAX(name) AS name, SUM(qty) AS qty, SUM(gross) AS gross FROM sales_items_daily WHERE outlet_id IN (${r.ph}) AND business_date BETWEEN ? AND ? GROUP BY item_key HAVING SUM(qty) > 0 ORDER BY qty DESC LIMIT 10`, ...r.ids, r.from, r.to)
        };
    });

    router.on('GET', '/reports/transactions', (t, req, a, p, url) => {
        const r = range(t, a, url);
        const status = url.searchParams.get('status') || '';
        const channel = url.searchParams.get('channel') || '';
        const q = (url.searchParams.get('q') || '').trim().toLowerCase();
        const page = Math.max(1, Number(url.searchParams.get('page') || 1));
        const all = url.searchParams.get('all') === '1';
        // Filter & halaman dikerjakan database (tidak memuat seluruh rentang tanggal ke memori)
        let where = `outlet_id IN (${r.ph}) AND business_date BETWEEN ? AND ?`;
        const args = [...r.ids, r.from, r.to];
        if (status) { where += ' AND status = ?'; args.push(status); } else where += " AND status != 'merged'";
        if (channel) { where += ' AND channel = ?'; args.push(channel); }
        const method = url.searchParams.get('method') || '';
        if (method) { where += " AND EXISTS (SELECT 1 FROM json_each(orders.data, '$.payments') p WHERE json_extract(p.value, '$.method') = ?)"; args.push(method); }
        if (q) {
            where += " AND (lower(order_no) LIKE ? OR lower(COALESCE(json_extract(data, '$.customer_name'), '')) LIKE ? OR lower(COALESCE(json_extract(data, '$.table_name'), '')) LIKE ?)";
            args.push(`%${q}%`, `%${q}%`, `%${q}%`);
        }
        const per = 50;
        const totalRows = Number(t.db.val(`SELECT COUNT(*) FROM orders WHERE ${where}`, ...args));
        const limit = all ? 5000 : per, offset = all ? 0 : (page - 1) * per;
        const rows = t.db.all(`SELECT data FROM orders WHERE ${where} ORDER BY COALESCE(closed_at, opened_at) DESC LIMIT ${limit} OFFSET ${offset}`, ...args).map(x => JSON.parse(x.data));
        const staff = Object.fromEntries(t.db.all('SELECT id, name FROM staff').map(s => [s.id, s.name]));
        const mapped = rows.map(o => ({
            id: o.id, order_no: o.order_no, outlet_id: o.outlet_id, business_date: o.business_date, type: o.type, channel: o.channel,
            table_name: o.table_name, customer_name: o.customer_name, status: o.status, guests: o.guests,
            items: o.items.filter(i => i.status !== 'void').reduce((s, i) => s + i.qty, 0),
            subtotal: o.totals ? o.totals.subtotal : 0, discount: o.totals ? o.totals.item_discount + o.totals.order_discount : 0,
            service: o.totals ? o.totals.service : 0, tax: o.totals ? o.totals.tax : 0,
            total: (o.totals ? o.totals.total : 0) + (o.rounding || 0), payments: o.payments.map(x => x.name).join(', '),
            staff: staff[o.closed_by || o.staff_id] || '', opened_at: o.opened_at, closed_at: o.closed_at, offline: !!o.offline,
            voids: o.items.filter(i => i.status === 'void').length,
            paid: (o.payments || []).reduce((s, x) => s + (Number(x.amount) || 0), 0), change: o.change || 0,
            rounding: o.rounding || 0, promo: o.discount ? o.discount.name || '' : '', note: o.note || ''
        }));
        return { total_rows: totalRows, page, per_page: per, items: mapped };
    });

    router.on('GET', '/reports/items', (t, req, a, p, url) => {
        const r = range(t, a, url);
        const cats = Object.fromEntries(t.db.all('SELECT id, name FROM categories').map(c => [c.id, c.name]));
        const bundles = bundleIds(t);
        // bundle_qty = porsi menu ini yang terjual sebagai isi Paket Promo (omzet & HPP tercatat di baris paketnya)
        // Buku/ATK memakai kategori katalog buku (product_categories), bukan kategori menu. Join setelah GROUP BY: satu baca per judul.
        const items = t.db.all(`SELECT g.*, pc.name AS book_category FROM (SELECT item_key, MAX(menu_id) AS menu_id, MAX(product_id) AS product_id, MAX(dept) AS dept, MAX(name) AS name, MAX(category_id) AS category_id, SUM(qty) AS qty, SUM(gross) AS gross, SUM(cost) AS cost, SUM(bundle_qty) AS bundle_qty
            FROM sales_items_daily WHERE outlet_id IN (${r.ph}) AND business_date BETWEEN ? AND ? GROUP BY item_key HAVING SUM(qty) != 0 OR SUM(bundle_qty) != 0) g
            LEFT JOIN products p ON p.id = g.product_id LEFT JOIN product_categories pc ON pc.id = p.category_id ORDER BY g.gross DESC`, ...r.ids, r.from, r.to)
            .map(({ book_category, ...i }) => ({ ...i, category: i.dept === 'book' ? book_category || 'Tanpa kategori' : catName(cats, bundles, i), margin: i.gross - i.cost }));
        const byCat = {};
        for (const i of items) { const c = (byCat[i.dept + '|' + i.category] ||= { category: i.category, dept: i.dept, qty: 0, gross: 0, cost: 0 }); c.qty += i.qty; c.gross += i.gross; c.cost += i.cost; }
        return { items, categories: Object.values(byCat).sort((x, y) => y.gross - x.gross) };
    });

    // Detail per item terjual + waktu dapur (pesan → dikirim → selesai) & tanda terlambat
    router.on('GET', '/reports/item-lines', (t, req, a, p, url) => {
        const r = range(t, a, url);
        if (spanDays(r) > 31) throw bad('Laporan detail item maksimal 31 hari. Persempit rentang tanggal.');
        const qp = k => url.searchParams.get(k) || '';
        const dept = ['cafe', 'book'].includes(qp('dept')) ? qp('dept') : '';
        const category = Number(qp('category')) || 0, menu = Number(qp('menu')) || 0, channel = qp('channel'), status = qp('status') || 'sold', q = qp('q').trim().toLowerCase();
        const cats = Object.fromEntries(t.db.all('SELECT id, name FROM categories').map(c => [c.id, c.name]));
        const staff = Object.fromEntries(t.db.all('SELECT id, name FROM staff').map(s => [s.id, s.name]));
        // Kategori buku/ATK dibaca dari katalog buku saat dibutuhkan (hanya judul yang ada di laporan ini)
        const deptOf = it => it.product_id || it.dept === 'book' ? 'book' : 'cafe';
        const targets = settings(t).kitchen_targets || {};
        const target = st => Number(targets[st]) || Number(targets['*']) || 15;
        const orders = t.db.all(`SELECT data FROM orders WHERE outlet_id IN (${r.ph}) AND business_date BETWEEN ? AND ? AND status != 'merged' ${channel ? 'AND channel = ?' : ''}`, ...r.ids, r.from, r.to, ...(channel ? [channel] : [])).map(x => JSON.parse(x.data));
        // waktu dapur per item dari tiket (join ke orders: tanpa daftar id → aman dari batas 100 parameter SQLite DO)
        const kt = new Map();
        for (const tk of t.db.all(`SELECT k.station, k.items, k.created_at, k.started_at, k.done_at FROM kitchen_tickets k JOIN orders o ON o.id = k.order_id WHERE o.outlet_id IN (${r.ph}) AND o.business_date BETWEEN ? AND ?`, ...r.ids, r.from, r.to)) {
            for (const it of JSON.parse(tk.items)) {
                // isi Paket Promo bisa tersebar di beberapa tiket (Dapur & Bar): paket selesai saat tiket terakhir selesai
                const key = it.item_id || it.id, prev = kt.get(key);
                const cur = { station: tk.station, created: tk.created_at, started: tk.started_at, done: tk.done_at };
                kt.set(key, !prev ? cur : { station: prev.station === cur.station ? cur.station : prev.station + ', ' + cur.station, created: Math.min(prev.created, cur.created), started: prev.started && cur.started ? Math.min(prev.started, cur.started) : prev.started || cur.started, done: prev.done && cur.done ? Math.max(prev.done, cur.done) : null });
            }
        }
        const bookCat = new Map();
        if (dept !== 'cafe') {
            const ids = new Set();
            for (const o of orders) for (const it of o.items) if (it.product_id) ids.add(Number(it.product_id));
            if (ids.size) for (const x of t.db.all('SELECT p.id, p.category_id, pc.name FROM products p LEFT JOIN product_categories pc ON pc.id = p.category_id WHERE p.id IN (SELECT value FROM json_each(?))', JSON.stringify([...ids]))) bookCat.set(x.id, x);
        }
        // Retur sebagian per item: jumlah & nilai dengan basis yang sama seperti Rekap Produk (sebelum diskon bill)
        const returnsOf = (o, it) => {
            let qty = 0, amount = 0;
            for (const r of o.returns || []) for (const l of r.items) if (l.item_id === it.id) { qty += l.qty; amount += Math.round(Money.lineNet(it) * l.qty / it.qty); }
            return { qty, amount };
        };
        const rows = [];
        for (const o of orders) {
            for (const it of o.items) {
                const d = deptOf(it), bc = d === 'book' ? bookCat.get(Number(it.product_id)) : null;
                if (dept && d !== dept) continue;
                const st = it.status === 'void' ? 'void' : o.status === 'paid' ? 'paid' : o.status === 'refunded' ? 'refunded' : o.status === 'void' ? 'order_void' : 'open';
                if (status === 'sold' && st !== 'paid') continue;
                if (status === 'void' && st !== 'void' && st !== 'order_void') continue;
                // Nomor kategori kafe dan buku bisa sama, jadi tanpa dept berarti kategori kafe
                if (category && (d !== (dept || 'cafe') || (d === 'book' ? bc && bc.category_id : it.category_id) !== category)) continue;
                if (menu && Number(it.menu_id) !== menu) continue;
                if (q && !(it.name.toLowerCase().includes(q) || o.order_no.toLowerCase().includes(q))) continue;
                const k = kt.get(String(it.id).split(':v')[0]) || null;
                const prep = k && k.done ? Math.round((k.done - k.created) / 6000) / 10 : null;
                const tgt = target(k ? k.station : it.station);
                const ret = st === 'paid' ? returnsOf(o, it) : { qty: 0, amount: 0 };
                rows.push({
                    order_id: o.id, order_no: o.order_no, outlet_id: o.outlet_id, business_date: o.business_date, channel: o.channel,
                    table_name: o.table_name || '', customer_name: o.customer_name || '', staff: staff[it.added_by || o.staff_id] || '',
                    ordered_at: it.added_at || o.opened_at, sent_at: it.sent_at || (k && k.created) || null, started_at: k ? k.started : null, done_at: k ? k.done : null,
                    prep_min: prep, target_min: tgt, late: prep !== null && prep > tgt,
                    name: it.name, dept: d, category: d === 'book' ? (bc && bc.name) || 'Tanpa kategori' : cats[it.category_id] || (it.bundle ? 'Paket Promo' : 'Lainnya'), station: (k && k.station) || it.station || '',
                    mods: it.bundle ? 'Isi: ' + it.bundle.map(c => (c.qty > 1 ? c.qty + '× ' : '') + c.name).join(', ') : (it.mods || []).map(m => m.name).join(', '), note: it.note || '',
                    price: it.price, base_price: it.base_price, qty: it.qty, discount: it.discount || 0,
                    subtotal: it.price * it.qty, returned_qty: ret.qty, returned_amount: ret.amount, total: Money.lineNet(it) - ret.amount, status: st,
                    void_reason: it.void_reason || (st === 'order_void' ? o.void_reason || '' : ''), void_by: it.void_by ? staff[it.void_by] || '' : (st === 'order_void' && o.void_by ? staff[o.void_by] || '' : '')
                });
            }
        }
        rows.sort((x, y) => (y.ordered_at || 0) - (x.ordered_at || 0));
        const timed = rows.filter(x => x.prep_min !== null);
        const summary = {
            lines: rows.length, qty: rows.reduce((s, x) => s + x.qty - x.returned_qty, 0), returned: rows.reduce((s, x) => s + x.returned_qty, 0), total: rows.filter(x => x.status === 'paid').reduce((s, x) => s + x.total, 0),
            timed: timed.length, late: timed.filter(x => x.late).length, avg_prep: timed.length ? Math.round(timed.reduce((s, x) => s + x.prep_min, 0) / timed.length * 10) / 10 : null
        };
        const all = qp('all') === '1', page = Math.max(1, Number(qp('page')) || 1), per = 100;
        return { summary, total_rows: rows.length, page, per_page: per, items: all ? rows.slice(0, 20000) : rows.slice((page - 1) * per, page * per) };
    });

    // Rekap modifier & varian (topping, level, ukuran) dari transaksi lunas
    router.on('GET', '/reports/modifiers', (t, req, a, p, url) => {
        const r = range(t, a, url);
        if (spanDays(r) > 93) throw bad('Laporan modifier maksimal 3 bulan.');
        const by = new Map();
        for (const x of t.db.all(`SELECT data FROM orders WHERE outlet_id IN (${r.ph}) AND business_date BETWEEN ? AND ? AND status = 'paid'`, ...r.ids, r.from, r.to)) {
            const o = JSON.parse(x.data);
            for (const it of o.items) {
                if (it.status === 'void') continue;
                for (const m of it.mods || []) {
                    const key = (m.group || '') + '|' + m.name;
                    const g = by.get(key) || { group: m.group || '-', option: m.name, qty: 0, revenue: 0, menus: new Set() };
                    g.qty += it.qty; g.revenue += (Number(m.price) || 0) * it.qty; g.menus.add(it.name);
                    by.set(key, g);
                }
            }
        }
        const items = [...by.values()].map(g => ({ group: g.group, option: g.option, qty: g.qty, revenue: g.revenue, menus: [...g.menus].slice(0, 8).join(', '), menu_count: g.menus.size }))
            .sort((x, y) => x.group.localeCompare(y.group) || y.qty - x.qty);
        return { items };
    });

    // Menu aktif yang tidak terjual pada periode
    router.on('GET', '/reports/unsold', (t, req, a, p, url) => {
        const r = range(t, a, url);
        const sold = new Set(t.db.all(`SELECT DISTINCT menu_id FROM sales_items_daily WHERE outlet_id IN (${r.ph}) AND business_date BETWEEN ? AND ? AND menu_id IS NOT NULL AND (qty > 0 OR bundle_qty > 0)`, ...r.ids, r.from, r.to).map(x => x.menu_id));
        const lastSold = Object.fromEntries(t.db.all(`SELECT menu_id, MAX(business_date) AS d FROM sales_items_daily WHERE outlet_id IN (${r.ph}) AND menu_id IS NOT NULL AND (qty > 0 OR bundle_qty > 0) GROUP BY menu_id`, ...r.ids).map(x => [x.menu_id, x.d]));
        const cats = Object.fromEntries(t.db.all('SELECT id, name FROM categories').map(c => [c.id, c.name]));
        const bundles = bundleIds(t);
        const items = t.db.all('SELECT id, name, category_id, price, sku FROM menus WHERE is_active = 1 ORDER BY name').filter(m => !sold.has(m.id))
            .map(m => ({ ...m, category: catName(cats, bundles, { menu_id: m.id, category_id: m.category_id }), last_sold: lastSold[m.id] || null }));
        return { items };
    });

    // Ringkasan per bulan per outlet (tahun dipilih + tahun sebelumnya untuk perbandingan)
    router.on('GET', '/reports/monthly', (t, req, a, p, url) => {
        const r = range(t, a, url);
        const year = Math.min(2100, Math.max(2000, Number(url.searchParams.get('year')) || Number(r.to.slice(0, 4))));
        const q = y => t.db.all(`SELECT substr(business_date, 1, 7) AS month, outlet_id, ${sumSql} FROM sales_daily WHERE outlet_id IN (${r.ph}) AND business_date BETWEEN ? AND ? GROUP BY month, outlet_id ORDER BY month`, ...r.ids, y + '-01-01', y + '-12-31');
        return { year, outlets: r.outlets.map(o => ({ id: o.id, name: o.name })), items: q(year), previous: q(year - 1) };
    });

    router.on('GET', '/reports/staff', (t, req, a, p, url) => {
        const r = range(t, a, url);
        const staff = Object.fromEntries(t.db.all('SELECT id, name, role FROM staff').map(s => [s.id, s]));
        const rows = t.db.all(`SELECT data FROM orders WHERE outlet_id IN (${r.ph}) AND business_date BETWEEN ? AND ? AND status IN ('paid','refunded','void')`, ...r.ids, r.from, r.to).map(x => JSON.parse(x.data));
        const by = {};
        for (const o of rows) {
            const id = o.closed_by || o.staff_id || 0;
            const s = (by[id] ||= { staff_id: id, name: staff[id] ? staff[id].name : 'Tanpa nama', role: staff[id] ? staff[id].role : '', trx: 0, total: 0, discount: 0, void_orders: 0, void_items: 0, refunds: 0 });
            if (o.status === 'void') { s.void_orders++; continue; }
            s.trx++;
            s.total += o.totals.total + (o.rounding || 0);
            s.discount += o.totals.item_discount + o.totals.order_discount;
            s.void_items += o.items.filter(i => i.status === 'void').length;
            if (o.status === 'refunded') s.refunds++;
        }
        return { items: Object.values(by).sort((x, y) => y.total - x.total) };
    });

    router.on('GET', '/reports/shifts', (t, req, a, p, url) => {
        const r = range(t, a, url);
        return {
            items: t.db.all(`SELECT * FROM shifts WHERE outlet_id IN (${r.ph}) AND business_date BETWEEN ? AND ? ORDER BY opened_at DESC`, ...r.ids, r.from, r.to).map(s => parseJson(s, ['summary'])),
            // Shift yang masih buka selalu ditampilkan (apa pun filter tanggal) agar shift lupa ditutup tidak tersembunyi
            open: t.db.all(`SELECT * FROM shifts WHERE outlet_id IN (${r.ph}) AND status = 'open' ORDER BY opened_at`, ...r.ids).map(s => parseJson(s, ['summary']))
        };
    });

    router.on('GET', '/reports/daily', (t, req, a, p, url) => {
        const r = range(t, a, url);
        return { items: t.db.all(`SELECT business_date, ${sumSql} FROM sales_daily WHERE outlet_id IN (${r.ph}) AND business_date BETWEEN ? AND ? GROUP BY business_date ORDER BY business_date`, ...r.ids, r.from, r.to) };
    });
}
