import '../../public/js/shared/money.js';
import '../../public/js/shared/order-ops.js';
import '../../public/js/shared/pricing.js';
import '../../public/js/shared/bundle.js';
import { bad, forbidden, notFound, HttpError, readJson } from '../lib/http.js';
import { businessDate, localHour } from '../lib/time.js';
import { parseJson, requireOutlet, requirePerm, can, licenseWritable, actorName, scopeOutlets, staffPerms, features } from './base.js';
import { getOutlet, channels, paymentMethods, settings, audit, verifyStaffPin, activePromos, menuData } from './master.js';
import { openApprovalProof } from './approval.js';
import { redeemDeposits, restoreDeposits, shiftDeposits } from './deposits.js';
import { entriesOnPaid, entriesOnRefund } from './pnl-entries.js';
import { attentionFor } from './attention.js';
import { retailCtx, priceProduct, checkStockOnPay, retailOnPaid, retailOnRefund, reverseConsign, returnPart, moveStock } from './retail-core.js';

const { OrderOps, Money, Pricing, Bundle } = globalThis;
const OpError = (code, msg) => new OrderOps.OpError(code, msg);
const now = () => Date.now();

// Izin dasar per operasi (void_item & discount ditentukan dinamis)
const PERM = {
    'order.open': 'order', 'order.add_items': 'order', 'order.update_item': 'order', 'order.remove_item': 'order',
    'order.set': 'order', 'order.send': 'order', 'order.print_bill': 'order', 'order.move': 'table',
    'order.merge': 'table', 'order.split': 'table', 'order.pay': 'pay', 'order.void': 'void', 'order.refund': 'refund', 'order.return': 'refund',
    'shift.open': 'shift', 'shift.close': 'shift', 'shift.cash': 'cash', 'table.clean': 'table', 'menu.availability': 'soldout'
};

function permFor(t, op, order) {
    if (op.type === 'order.void_item') {
        const it = order && order.items.find(i => i.id === op.payload.item_id);
        return it && it.status === 'sent' ? 'void' : 'order';
    }
    if (op.type === 'order.void') {
        return order && order.items.some(i => i.status === 'sent') ? 'void' : 'order';
    }
    if (op.type === 'order.update_item' && op.payload.discount > 0) {
        const it = order && order.items.find(i => i.id === op.payload.item_id);
        const limit = settings(t).discount_limit_pct;
        return it && op.payload.discount > it.price * it.qty * limit / 100 ? 'discount' : 'order';
    }
    if (op.type === 'order.discount') {
        const d = op.payload.discount;
        if (!d || !(d.value > 0) || d.promo_id) return 'order';
        const limit = settings(t).discount_limit_pct;
        // persen & nominal (setara persen subtotal) di bawah batas → tanpa persetujuan
        if (order && ['percent', 'amount'].includes(d.type) && Money.discountPct(order, d) <= limit) return 'order';
        return 'discount';
    }
    return PERM[op.type];
}

// ---------------------------------------------------------------- order helpers
function loadOrder(t, id) {
    const row = t.db.one('SELECT data FROM orders WHERE id = ?', id);
    return row ? JSON.parse(row.data) : null;
}

function saveOrder(t, o) {
    delete o._sent;
    delete o._voided;
    t.db.exec(`INSERT INTO orders (id, outlet_id, order_no, business_date, type, channel, table_id, status, customer_id, staff_id, shift_id, total, data, opened_at, closed_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET type = excluded.type, channel = excluded.channel, table_id = excluded.table_id, status = excluded.status,
            customer_id = excluded.customer_id, shift_id = excluded.shift_id, total = excluded.total, data = excluded.data,
            closed_at = excluded.closed_at, updated_at = excluded.updated_at`,
        o.id, o.outlet_id, o.order_no, o.business_date, o.type, o.channel, o.table_id, o.status, o.customer_id, o.staff_id,
        o.shift_id, (o.totals ? o.totals.total : 0) + (o.rounding || 0), JSON.stringify(o), o.opened_at, o.closed_at, o.updated_at);
}

function tableOf(t, outletId, tableId) {
    if (!tableId) return null;
    const tb = t.db.one('SELECT * FROM tables WHERE id = ? AND outlet_id = ?', Number(tableId), outletId);
    if (!tb) throw OpError('table_not_found', 'Meja tidak ditemukan');
    return tb;
}

function channelOf(t, code) {
    const ch = channels(t).find(c => c.code === code);
    if (!ch) throw OpError('channel_invalid', 'Channel penjualan tidak dikenal');
    return ch;
}

/** Hitung ulang harga item dari data master (server sebagai acuan). */
function priceItems(t, outlet, order, items, offline, a, at) {
    const ch = channelOf(t, order.channel);
    const ids = [...new Set(items.map(i => Number(i.menu_id)).filter(Boolean))];
    const menus = ids.length ? Object.fromEntries(t.db.all(`SELECT * FROM menus WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids).map(m => [m.id, parseJson(m, ['modifier_group_ids', 'bundle'])])) : {};
    const cats = Object.fromEntries(t.db.all('SELECT id, station FROM categories').map(c => [c.id, c]));
    const groups = Object.fromEntries(t.db.all('SELECT * FROM modifier_groups').map(g => [g.id, parseJson(g, ['options'])]));
    const om = ids.length ? Object.fromEntries(t.db.all(`SELECT * FROM outlet_menus WHERE outlet_id = ? AND menu_id IN (${ids.map(() => '?').join(',')})`, outlet.id, ...ids).map(r => [r.menu_id, r])) : {};
    const cp = Object.fromEntries(t.db.all('SELECT menu_id, price FROM channel_prices WHERE channel = ?', ch.code).map(r => [r.menu_id, r.price]));
    // promo buku berlaku menurut tanggal transaksi (offline: saat dicatat di tablet)
    const today = businessDate(offline && at ? Math.min(Number(at), now()) : now(), outlet.tz_offset_min, outlet.day_cutoff_hour);
    let bundles = null; // Paket Promo yang berlaku di outlet ini (dihitung sekali bila ada item paket)
    const bundleCtx = () => bundles ||= new Map(menuData(t, outlet.id).menus.filter(x => x.bundle).map(x => [x.id, x]));
    const rctx = items.some(i => i.product_id) ? retailCtx(t, outlet, items) : null;
    const pending = { ...order, items: [...(order.items || [])] }; // stok dicek terhadap item yang sudah ada + item sebelumnya di kiriman ini

    return items.map(raw => {
        const it = { ...raw };
        if (it.product_id) {
            priceProduct(t, outlet, pending, it, rctx, offline, a, today);
            pending.items.push({ ...it, status: 'new' });
            return it;
        }
        if (!outlet.has_cafe && !offline) throw OpError('dept_disabled', `Outlet ${outlet.name} tidak menjual menu kafe`);
        if (!it.menu_id) {
            // Item custom (harga terbuka)
            if (!String(it.name || '').trim()) throw OpError('invalid_item', 'Nama item custom wajib diisi');
            it.station = it.station || 'Dapur';
            it.custom = true;
            it.base_price = Math.max(0, Math.round(Number(it.price) || 0));
            it.price = it.base_price;
            it.mods = [];
            audit(t, outlet.id, 'custom_item', order.order_no, a, { name: it.name, price: it.price });
            return it;
        }
        const m = menus[Number(it.menu_id)];
        if (!m) throw OpError('menu_not_found', 'Menu tidak ditemukan: ' + (it.name || it.menu_id));
        const o = om[m.id];
        if (!offline) {
            if (!m.is_active || (o && !o.is_available)) throw OpError('menu_unavailable', `${m.name} tidak tersedia di outlet ini`);
            if (o && o.sold_out_date === today) throw OpError('sold_out', `${m.name} sedang habis`);
        }
        const base = Pricing.basePrice(m, o && o.price !== null ? o.price : null, ch, cp[m.id] ?? null);
        if (m.bundle) return priceBundle(t, outlet, order, ch, it, m, base, offline, a, bundleCtx);
        // Validasi modifier terhadap grup milik menu
        const allowed = m.modifier_group_ids.map(id => groups[id]).filter(Boolean);
        const mods = [];
        for (const sel of it.mods || []) {
            const g = allowed.find(g => g.options.some(op => op.id === sel.option_id));
            const opt = g && g.options.find(op => op.id === sel.option_id);
            if (!opt) { if (offline) { mods.push(sel); continue; } throw OpError('modifier_invalid', 'Pilihan modifier tidak valid untuk ' + m.name); }
            mods.push({ group: g.name, group_id: g.id, option_id: opt.id, name: opt.name, price: opt.price });
        }
        if (!offline) {
            for (const g of allowed) {
                const n = mods.filter(x => x.group_id === g.id).length;
                if (n < g.min_select) throw OpError('modifier_required', `${m.name}: pilih ${g.name}`);
                if (n > g.max_select) throw OpError('modifier_invalid', `${m.name}: ${g.name} maksimal ${g.max_select}`);
            }
        }
        const serverUnit = Pricing.unitPrice(base, mods);
        it.station = m.station || (cats[m.category_id] && cats[m.category_id].station) || 'Dapur';
        it.category_id = m.category_id;
        it.taxable = !!m.taxable;
        it.name = m.name;
        if (offline) {
            if (Number(it.price) !== serverUnit) audit(t, outlet.id, 'price_mismatch', order.order_no, a, { menu: m.name, device_price: it.price, server_price: serverUnit });
        } else {
            it.price = serverUnit;
            it.base_price = base;
            it.mods = mods;
        }
        return it;
    });
}

/** Harga & isi Paket Promo dari data master (server acuan). Offline: tetap diterima, isi dari tablet bila definisi berubah. */
function priceBundle(t, outlet, order, ch, it, m, base, offline, a, bundleCtx) {
    const live = bundleCtx().get(m.id); // sudah memperhitungkan fitur promo, outlet, isi aktif & habis
    if (!offline) {
        if (!live) throw OpError('menu_unavailable', `${m.name} tidak tersedia di outlet ini`);
        if (live.sold_out) throw OpError('sold_out', `${m.name} sedang habis (ada isi paket yang habis)`);
        if (!Bundle.activeAt(live.bundle, outlet, order.channel, now())) throw OpError('bundle_inactive', `${m.name} tidak berlaku saat ini (jadwal/channel paket)`);
    }
    const def = live || m;
    const groups = Bundle.groups(def);
    const mods = [];
    let changed = !live;
    for (const sel of it.mods || []) {
        const g = groups.find(g => g.options.some(op => op.id === sel.option_id));
        const opt = g && g.options.find(op => op.id === sel.option_id);
        if (!opt) { if (offline) { changed = true; mods.push(sel); continue; } throw OpError('modifier_invalid', 'Pilihan isi paket tidak valid untuk ' + m.name); }
        mods.push({ group: g.name, group_id: g.id, option_id: opt.id, name: opt.name || sel.name, price: opt.price });
    }
    if (!offline) {
        for (const g of groups) {
            const n = mods.filter(x => x.group_id === g.id).length;
            if (n < g.min_select) throw OpError('modifier_required', `${m.name}: pilih ${g.name}`);
            if (n > g.max_select) throw OpError('modifier_invalid', `${m.name}: ${g.name} maksimal ${g.max_select}`);
        }
    }
    const info = id => t.db.one('SELECT m.name, COALESCE(m.station, c.station) AS station, m.category_id FROM menus m LEFT JOIN categories c ON c.id = m.category_id WHERE m.id = ?', Number(id));
    const client = Array.isArray(it.bundle) && it.bundle.length ? it.bundle : null;
    it.bundle = changed && client ? client : Bundle.components(def, mods, live ? null : info);
    const serverUnit = Pricing.unitPrice(base, mods);
    it.station = Bundle.stations(it.bundle);
    it.category_id = null;
    it.taxable = !!m.taxable;
    it.name = m.name;
    if (offline) {
        if (Number(it.price) !== serverUnit) audit(t, outlet.id, 'price_mismatch', order.order_no, a, { menu: m.name, device_price: it.price, server_price: serverUnit });
    } else {
        it.price = serverUnit;
        it.base_price = base;
        it.mods = mods;
    }
    return it;
}

function promoActive(p, outlet, order, at) {
    const local = new Date(at + outlet.tz_offset_min * 60000);
    const day = local.getUTCDay();
    const hhmm = local.toISOString().slice(11, 16);
    const date = local.toISOString().slice(0, 10);
    if (p.days.length && !p.days.map(Number).includes(day)) return false;
    if (p.start_time && hhmm < p.start_time) return false;
    if (p.end_time && hhmm > p.end_time) return false;
    if (p.start_date && date < p.start_date) return false;
    if (p.end_date && date > p.end_date) return false;
    if (p.channels.length && !p.channels.includes(order.channel)) return false;
    return (order.totals ? order.totals.subtotal : 0) >= p.min_subtotal;
}

// ---------------------------------------------------------------- tiket dapur
function ticketLabel(t, o) {
    if (o.table_name) return 'Meja ' + o.table_name;
    const ch = channels(t).find(c => c.code === o.channel);
    const parts = [o.order_no];
    if (ch && ch.type === 'online') parts.unshift(ch.name);
    if (o.customer_name) parts.push(o.customer_name);
    return parts.join(' · ');
}

function createTickets(t, o, itemIds, events, at = now()) {
    // Paket Promo dipecah per isi → tiap isi ke stasiunnya sendiri (burger ke Dapur, minuman ke Bar)
    // Buku/ritel tidak masuk dapur
    const lines = Bundle.kitchenLines(o.items.filter(i => itemIds.includes(i.id) && i.dept !== 'book'));
    if (!lines.length) return;
    const byStation = {};
    for (const it of lines) (byStation[it.station || 'Dapur'] ||= []).push(it);
    const label = ticketLabel(t, o);
    const extra = o.items.some(i => i.status === 'sent' && i.dept !== 'book' && !itemIds.includes(i.id));
    for (const [station, list] of Object.entries(byStation)) {
        const no = t.db.counter(`ticket:${o.outlet_id}:${o.business_date}`);
        const tk = t.db.insert('kitchen_tickets', {
            outlet_id: o.outlet_id, order_id: o.id, ticket_no: no, station, label: label + (extra ? ' (tambahan)' : ''), order_type: o.type,
            items: JSON.stringify(list.map(({ station: _s, ...i }) => ({ ...i, done: false }))),
            status: 'new', created_at: at
        });
        events.push({ outlet_id: o.outlet_id, type: 'ticket.new', data: parseJson(tk, ['items']) });
    }
}

function voidInTickets(t, o, voidedIds, events) {
    const tickets = t.db.all("SELECT * FROM kitchen_tickets WHERE order_id = ? AND status != 'void'", o.id).map(x => parseJson(x, ['items']));
    for (const vid of voidedIds) {
        const v = o.items.find(i => i.id === vid);
        const origId = vid.split(':v')[0];
        for (const tk of tickets) {
            // baris tiket item biasa ber-id sama; isi Paket Promo ber-id <item>:b<n> dengan item_id = item
            const hits = tk.items.filter(i => (i.item_id || i.id) === origId && !i.void);
            if (!hits.length) continue;
            for (const ti of hits) {
                if (v && v.id !== origId) { ti.qty -= v.qty * (ti.per || 1); if (ti.qty <= 0) ti.void = true; } else ti.void = true;
            }
            const allVoid = tk.items.every(i => i.void);
            t.db.exec('UPDATE kitchen_tickets SET items = ?, status = ? WHERE id = ?', JSON.stringify(tk.items), allVoid ? 'void' : tk.status, tk.id);
            events.push({ outlet_id: o.outlet_id, type: 'ticket.updated', data: { ...tk, status: allVoid ? 'void' : tk.status } });
        }
    }
}

// ---------------------------------------------------------------- penjualan, stok, pelanggan
/** Kebutuhan bahan & HPP per item berdasarkan resep menu + resep opsi modifier. */
function usageOf(t, o) {
    const items = o.items.filter(i => i.status !== 'void' && i.menu_id);
    const byIng = new Map();
    const costByItem = new Map();
    if (!items.length) return { byIng, costByItem };
    // resep isi Paket Promo ikut dihitung (paket sendiri tidak punya resep)
    const ids = [...new Set(items.flatMap(i => [Number(i.menu_id), ...(i.bundle || []).map(c => Number(c.menu_id))]).filter(Boolean))];
    const rows = ids.length > 90 ? t.db.all('SELECT id, recipe FROM menus') : t.db.all(`SELECT id, recipe FROM menus WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids); // batas 100 parameter SQLite DO
    const recipes = Object.fromEntries(rows.map(m => [m.id, JSON.parse(m.recipe || '[]')]));
    const optRecipes = {};
    for (const g of t.db.all('SELECT options FROM modifier_groups')) for (const op of JSON.parse(g.options)) if (op.recipe && op.recipe.length) optRecipes[op.id] = op.recipe;
    // pemakaian bahan per 1 porsi item: resep menu + resep pilihan modifier, atau (Paket Promo) resep tiap isi × jumlahnya
    const lines = it => Array.isArray(it.bundle) && it.bundle.length
        ? it.bundle.flatMap(c => (recipes[c.menu_id] || []).map(r => ({ ingredient_id: r.ingredient_id, qty: r.qty * (c.qty || 1) })))
        : [...(recipes[it.menu_id] || []), ...it.mods.flatMap(m => optRecipes[m.option_id] || [])];
    const ingIds = new Set();
    for (const it of items) {
        for (const r of lines(it)) ingIds.add(r.ingredient_id);
    }
    if (!ingIds.size) return { byIng, costByItem };
    const costs = Object.fromEntries(t.db.all(`SELECT id, cost FROM ingredients WHERE id IN (${[...ingIds].map(() => '?').join(',')})`, ...ingIds).map(r => [r.id, r.cost]));
    for (const it of items) {
        let cost = 0;
        for (const r of lines(it)) {
            const q = r.qty * it.qty;
            byIng.set(r.ingredient_id, (byIng.get(r.ingredient_id) || 0) + q);
            cost += q * (costs[r.ingredient_id] || 0);
        }
        costByItem.set(it.id, Math.round(cost));
    }
    return { byIng, costByItem };
}

/** Ringkasan per departemen (Buku / Kafe) untuk laporan & laba-rugi terpisah. */
function addDeptSales(t, o, s, bd, costByItem, consign) {
    const sp = Money.split(o, o.totals);
    const items = o.items.filter(i => i.status !== 'void');
    for (const dept of ['book', 'cafe']) {
        const d = sp[dept];
        if (!d.items) continue;
        const cost = items.filter(i => (dept === 'book') === (i.dept === 'book')).reduce((x, i) => x + (costByItem.get(i.id) || 0), 0);
        const cs = dept === 'book' && consign ? consign : { consign_sales: 0, consign_share: 0 };
        t.db.exec(`INSERT INTO sales_dept_daily (outlet_id, business_date, dept, trx, qty, gross, discount, net, service, tax, rounding, total, cost, consign_sales, consign_share, refund_total)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(outlet_id, business_date, dept) DO UPDATE SET trx = trx + excluded.trx, qty = qty + excluded.qty, gross = gross + excluded.gross,
                discount = discount + excluded.discount, net = net + excluded.net, service = service + excluded.service, tax = tax + excluded.tax,
                rounding = rounding + excluded.rounding, total = total + excluded.total, cost = cost + excluded.cost,
                consign_sales = consign_sales + excluded.consign_sales, consign_share = consign_share + excluded.consign_share, refund_total = refund_total + excluded.refund_total`,
            o.outlet_id, bd, dept, s, s * d.qty, s * d.gross, s * (d.item_discount + d.order_discount), s * d.net, s * d.service, s * d.tax, s * d.rounding, s * d.total,
            s * cost, s * cs.consign_sales, s * cs.consign_share, s < 0 ? d.total : 0);
    }
}

function addSales(t, o, sign, bdOverride, costByItem, consign) {
    const tt = o.totals;
    const ch = channels(t).find(c => c.code === o.channel) || { commission_pct: 0 };
    const paid = tt.total + (o.rounding || 0);
    const commission = Math.round(tt.total * (ch.commission_pct || 0) / 100);
    const bd = bdOverride || o.business_date;
    const outlet = getOutlet(t, o.outlet_id);
    const items = o.items.filter(i => i.status !== 'void');
    const cost = items.reduce((s, i) => s + (costByItem.get(i.id) || 0), 0);
    const s = sign;
    t.db.exec(`INSERT INTO sales_daily (outlet_id, business_date, channel, trx, guests, gross, discount, net, service, tax, rounding, total, commission, tip, cost, refund_trx, refund_total)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(outlet_id, business_date, channel) DO UPDATE SET trx = trx + excluded.trx, guests = guests + excluded.guests, gross = gross + excluded.gross,
            discount = discount + excluded.discount, net = net + excluded.net, service = service + excluded.service, tax = tax + excluded.tax,
            rounding = rounding + excluded.rounding, total = total + excluded.total, commission = commission + excluded.commission, tip = tip + excluded.tip,
            cost = cost + excluded.cost, refund_trx = refund_trx + excluded.refund_trx, refund_total = refund_total + excluded.refund_total`,
        o.outlet_id, bd, o.channel, s, s * (o.guests || 0), s * tt.gross, s * (tt.item_discount + tt.order_discount), s * tt.net, s * tt.service,
        s * tt.tax, s * (o.rounding || 0), s * paid, s * commission, s * (o.tip || 0), s * cost, s < 0 ? 1 : 0, s < 0 ? paid : 0);
    const hour = localHour(s < 0 ? now() : o.closed_at, outlet.tz_offset_min);
    t.db.exec(`INSERT INTO sales_hourly (outlet_id, business_date, hour, trx, total) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(outlet_id, business_date, hour) DO UPDATE SET trx = trx + excluded.trx, total = total + excluded.total`, o.outlet_id, bd, hour, s, s * paid);
    const byKey = {};
    for (const it of items) {
        const key = it.product_id ? 'p' + it.product_id : it.menu_id ? 'm' + it.menu_id : 'c:' + it.name;
        const x = (byKey[key] ||= { menu_id: it.menu_id || null, product_id: it.product_id || null, dept: it.dept === 'book' ? 'book' : 'cafe', name: it.name, category_id: it.category_id || null, qty: 0, gross: 0, cost: 0, bundle_qty: 0 });
        x.qty += it.qty; x.gross += Money.lineNet(it); x.cost += costByItem.get(it.id) || 0;
        // isi Paket Promo: jumlah porsi tercatat di menu isinya (tanpa omzet/HPP, sudah di baris paket)
        for (const c of it.bundle || []) {
            if (!c.menu_id) continue;
            const y = (byKey['m' + c.menu_id] ||= { menu_id: c.menu_id, product_id: null, dept: 'cafe', name: c.name, category_id: c.category_id || null, qty: 0, gross: 0, cost: 0, bundle_qty: 0 });
            y.bundle_qty += (c.qty || 1) * it.qty;
        }
    }
    for (const [key, x] of Object.entries(byKey)) {
        t.db.exec(`INSERT INTO sales_items_daily (outlet_id, business_date, item_key, menu_id, name, category_id, qty, gross, cost, bundle_qty, product_id, dept) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(outlet_id, business_date, item_key) DO UPDATE SET qty = qty + excluded.qty, gross = gross + excluded.gross, cost = cost + excluded.cost, bundle_qty = bundle_qty + excluded.bundle_qty, name = excluded.name`,
            o.outlet_id, bd, key, x.menu_id, x.name, x.category_id, s * x.qty, s * x.gross, s * x.cost, s * x.bundle_qty, x.product_id, x.dept);
    }
    addDeptSales(t, o, s, bd, costByItem, consign);
    for (const p of o.payments) {
        const amount = p.type === 'cash' ? p.amount - (o.change || 0) : p.amount;
        t.db.exec(`INSERT INTO payments_daily (outlet_id, business_date, method, name, count, amount) VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(outlet_id, business_date, method) DO UPDATE SET count = count + excluded.count, amount = amount + excluded.amount`,
            o.outlet_id, bd, p.method, p.name, s, s * amount);
    }
}

function deductStock(t, o, byIng, a) {
    if (!byIng.size) return;
    const items = [];
    let totalCost = 0;
    const costs = Object.fromEntries(t.db.all(`SELECT id, cost FROM ingredients WHERE id IN (${[...byIng.keys()].map(() => '?').join(',')})`, ...byIng.keys()).map(r => [r.id, r.cost]));
    for (const [ing, qty] of byIng) {
        t.db.exec(`INSERT INTO stock (outlet_id, ingredient_id, qty) VALUES (?, ?, ?) ON CONFLICT(outlet_id, ingredient_id) DO UPDATE SET qty = qty + excluded.qty`, o.outlet_id, ing, -qty);
        items.push({ ingredient_id: ing, qty: -qty });
        totalCost += qty * (costs[ing] || 0);
    }
    t.db.insert('stock_moves', { outlet_id: o.outlet_id, type: 'sale', ref: o.order_no, items: JSON.stringify(items), total_cost: Math.round(totalCost), by_name: actorName(a), created_at: now() });
}

function onPaid(t, o, a, events) {
    if (t.db.one('SELECT outlet_id FROM day_closes WHERE outlet_id = ? AND business_date = ?', o.outlet_id, o.business_date)) {
        audit(t, o.outlet_id, 'after_day_close', o.order_no, a, { business_date: o.business_date, total: o.totals.total, offline: !!o.offline }, o.closed_at);
    }
    (t.lastSale ||= new Map()).set(o.outlet_id, Math.max(t.lastSale.get(o.outlet_id) || 0, o.closed_at || 0));
    const feat = features(t);
    const { byIng, costByItem } = usageOf(t, o);
    const consign = retailOnPaid(t, o, a, costByItem); // buku: stok per judul, HPP, konsinyasi
    for (const i of o.items) if (i.ship) costByItem.set(i.id, i.cost); // ongkir website: HPP = ongkir (titipan kurir)
    o.consign_share = consign.consign_share || 0;
    o.consign_sales = consign.consign_sales || 0;
    addSales(t, o, 1, null, costByItem, consign);
    entriesOnPaid(t, o, costByItem);
    if (feat.inventory) deductStock(t, o, byIng, a);
    if (o.customer_id && feat.marketing) {
        const loy = settings(t).loyalty;
        const pts = loy.enabled ? Math.floor(o.totals.total / loy.amount_per_point) : 0;
        t.db.exec('UPDATE customers SET points = points + ?, visits = visits + 1, total_spent = total_spent + ?, last_visit_at = ? WHERE id = ?', pts, o.totals.total, o.closed_at || now(), o.customer_id);
        o.points_earned = pts;
    }
    if (o.type === 'dine_in' && o.table_id) {
        t.db.exec('UPDATE tables SET dirty = 1 WHERE id = ?', o.table_id);
        events.push({ outlet_id: o.outlet_id, type: 'table.updated', data: { id: o.table_id, dirty: 1 } });
    }
    if (o.discount && (o.discount.approved_by || !o.discount.promo_id)) audit(t, o.outlet_id, 'discount', o.order_no, a, { discount: o.discount, amount: o.totals.order_discount }, o.closed_at);
    t.db.exec("UPDATE kitchen_tickets SET status = 'served' WHERE order_id = ? AND status = 'ready'", o.id);
    events.push({
        outlet_id: o.outlet_id, type: 'sale.new',
        data: { id: o.id, order_no: o.order_no, outlet_id: o.outlet_id, channel: o.channel, type: o.type, total: o.totals.total + (o.rounding || 0), methods: o.payments.map(p => p.name), staff_id: o.closed_by, staff: a.staff ? a.staff.name : actorName(a), closed_at: o.closed_at, business_date: o.business_date, guests: o.guests, offline: !!o.offline }
    });
}

// ---------------------------------------------------------------- shift
export function shiftSummary(t, shift) {
    const orders = t.db.all("SELECT data FROM orders WHERE shift_id = ? AND status IN ('paid','refunded')", shift.id).map(r => JSON.parse(r.data));
    const refunded = t.db.all("SELECT data FROM orders WHERE status = 'refunded' AND json_extract(data, '$.refund_shift_id') = ?", shift.id).map(r => JSON.parse(r.data));
    const byMethod = {};
    let cashSales = 0, total = 0, trx = 0, discounts = 0, voidItems = 0;
    for (const o of orders) {
        trx++;
        total += o.totals.total + (o.rounding || 0);
        discounts += o.totals.item_discount + o.totals.order_discount;
        voidItems += o.items.filter(i => i.status === 'void').length;
        for (const p of o.payments) {
            const amt = p.type === 'cash' ? p.amount - (o.change || 0) : p.amount;
            byMethod[p.name] = (byMethod[p.name] || 0) + amt;
            if (p.type === 'cash') cashSales += amt;
        }
    }
    const refundCash = refunded.reduce((s, o) => s + o.payments.filter(p => p.type === 'cash').reduce((x, p) => x + p.amount - (o.change || 0), 0), 0);
    // Retur sebagian (buku) yang dibayar tunai dari laci shift ini
    const ret = t.db.one("SELECT COALESCE(SUM(CASE WHEN method = 'cash' THEN amount ELSE 0 END), 0) AS cash, COALESCE(SUM(amount), 0) AS total, COUNT(*) AS n FROM sale_returns WHERE shift_id = ?", shift.id);
    // Rekonsiliasi per departemen: hak Buku & Kafe dari bill gabungan (tunai dibagi proporsional total departemen)
    const byDept = { book: { trx: 0, total: 0, cash: 0, returns: 0 }, cafe: { trx: 0, total: 0, cash: 0, returns: 0 } };
    for (const o of orders) {
        const sp = Money.split(o, o.totals);
        const paidTotal = o.totals.total + (o.rounding || 0);
        const cash = o.payments.filter(p => p.type === 'cash').reduce((x, p) => x + p.amount, 0) - (o.change || 0);
        const bookCash = paidTotal > 0 ? Math.round(cash * sp.book.total / paidTotal) : 0;
        for (const k of ['book', 'cafe']) if (sp[k].items) { byDept[k].trx++; byDept[k].total += sp[k].total; }
        byDept.book.cash += bookCash; byDept.cafe.cash += cash - bookCash;
    }
    byDept.book.returns = ret.total;
    byDept.book.cash -= ret.cash;
    const mv = t.db.all('SELECT type, SUM(amount) AS amount, COUNT(*) AS n FROM cash_movements WHERE shift_id = ? GROUP BY type', shift.id);
    const m = Object.fromEntries(mv.map(r => [r.type, r]));
    const cashIn = m.in ? m.in.amount : 0, cashOut = m.out ? m.out.amount : 0;
    // DP pre-order & penjualan voucher: uang titipan pelanggan (bukan penjualan) tetapi tunainya ada di laci
    const dep = shiftDeposits(t, shift.id);
    const expected = shift.opening_cash + cashSales + cashIn - cashOut - refundCash - ret.cash + dep.cash_in - dep.cash_out;
    return { trx, total, by_method: byMethod, by_dept: byDept, cash_sales: cashSales, cash_in: cashIn, cash_out: cashOut, deposit_cash_in: dep.cash_in, deposit_cash_out: dep.cash_out, deposit_in: dep.all_in, no_sale: m.no_sale ? m.no_sale.n : 0, refund_cash: refundCash, refunds: refunded.length, return_cash: ret.cash, returns: ret.n, discounts, void_items: voidItems, expected_cash: expected };
}

/** Tutup shift (dari tablet mana pun di outlet itu, atau dari Back Office). */
function closeShift(t, a, shift, p, at, events, closedBy) {
    if (shift.status !== 'open') return parseJson(shift, ['summary']);
    const openOrders = t.db.val("SELECT COUNT(*) FROM orders WHERE shift_id = ? AND status = 'open'", shift.id);
    const summary = shiftSummary(t, shift);
    summary.open_orders = openOrders;
    const closing = Math.max(0, Math.round(Number(p.closing_cash) || 0));
    summary.difference = closing - summary.expected_cash;
    const s = t.db.update('shifts', shift.id, { status: 'closed', closing_cash: closing, expected_cash: summary.expected_cash, summary: JSON.stringify(summary), note: String(p.note || '').slice(0, 200), closed_at: at, closed_by: closedBy });
    if (summary.difference !== 0) audit(t, shift.outlet_id, 'cash_difference', shift.id, a, { expected: summary.expected_cash, actual: closing, difference: summary.difference }, at);
    events.push({ outlet_id: shift.outlet_id, type: 'shift.updated', data: parseJson(s, ['summary']) });
    return parseJson(s, ['summary']);
}

function applyShiftOp(t, a, op, events) {
    if (a.kind !== 'device') throw forbidden('Shift hanya dari perangkat kasir');
    const p = op.payload || {};
    const outlet = getOutlet(t, a.outlet_id);
    const at = op.offline && op.at ? Math.min(op.at, now()) : now();
    if (op.type === 'shift.open') {
        if (!p.shift_id || !OrderOps.SAFE_ID.test(String(p.shift_id))) throw OpError('invalid', 'ID shift wajib/tidak valid');
        const open = t.db.one("SELECT * FROM shifts WHERE device_id = ? AND status = 'open'", a.device_id);
        if (open) { if (open.id === p.shift_id) return { shift: open }; throw OpError('shift_open', 'Masih ada shift yang belum ditutup di perangkat ini'); }
        const s = t.db.insert('shifts', {
            id: String(p.shift_id), outlet_id: outlet.id, device_id: a.device_id, staff_id: a.staff.id, staff_name: a.staff.name,
            business_date: businessDate(at, outlet.tz_offset_min, outlet.day_cutoff_hour), opening_cash: Math.max(0, Math.round(Number(p.opening_cash) || 0)),
            status: 'open', opened_at: at
        });
        events.push({ outlet_id: outlet.id, type: 'shift.updated', data: s });
        return { shift: s };
    }
    const shift = t.db.one('SELECT * FROM shifts WHERE id = ?', String(p.shift_id));
    if (!shift || shift.outlet_id !== outlet.id) throw OpError('shift_not_found', 'Shift tidak ditemukan');
    if (op.type === 'shift.cash') {
        if (shift.status !== 'open') throw OpError('shift_closed', 'Shift sudah ditutup');
        if (!['in', 'out', 'no_sale'].includes(p.type)) throw OpError('invalid', 'Jenis kas tidak valid');
        const amount = p.type === 'no_sale' ? 0 : Math.max(0, Math.round(Number(p.amount) || 0));
        if (p.type !== 'no_sale' && !amount) throw OpError('invalid', 'Nominal wajib diisi');
        t.db.exec('INSERT OR IGNORE INTO cash_movements (id, shift_id, outlet_id, type, amount, note, staff_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            OrderOps.SAFE_ID.test(String(p.id || '')) ? String(p.id) : op.op_id, shift.id, outlet.id, p.type, amount, String(p.note || '').slice(0, 120), a.staff.id, at);
        if (p.type === 'no_sale') audit(t, outlet.id, 'no_sale', shift.id, a, { note: p.note }, at);
        return { ok: true };
    }
    if (op.type === 'shift.close') return { shift: closeShift(t, a, shift, p, at, events, a.staff.id) };
    throw OpError('unknown_op', 'Operasi shift tidak dikenal');
}

// ---------------------------------------------------------------- operasi order
export function applyOrderOp(t, a, op, approval, events) {
    let order = loadOrder(t, op.order_id);
    const outletId = order ? order.outlet_id : a.kind === 'device' ? Number(a.outlet_id) : Number(op.payload && op.payload.outlet_id);
    requireOutlet(a, outletId);
    const outlet = getOutlet(t, outletId);
    const type = op.type;
    if (op.offline && OrderOps.ONLINE_ONLY.includes(type)) throw OpError('online_only', 'Tindakan ini hanya bisa dilakukan saat online');
    if (type === 'order.open' && !licenseWritable(a)) {
        // Tanda "offline" diatur tablet; tanpa batas ini langganan habis bisa diakali dengan selalu mengirim offline
        const limit = (a.lic && a.lic.u ? Number(a.lic.u) : 0) + (Number(t.env.GRACE_DAYS || 3) + 1) * 86400000;
        const at = op.offline && op.at ? Math.min(Number(op.at), now()) : now();
        if (!op.offline || at > limit) throw new HttpError(402, 'Masa langganan habis. Transaksi baru tidak dapat dibuat.', 'license_expired');
    }

    const at = op.offline && op.at ? Math.min(Number(op.at), now()) : now();
    const staffId = a.staff ? a.staff.id : null;
    const ctx = { outlet, at, staff_id: staffId, device_id: a.device_id || null, offline: !!op.offline };
    const payload = { ...(op.payload || {}) };
    if (approval) payload.approved_by = approval.id;

    // Fitur yang dimatikan superadmin. Operasi offline dari tablet yang belum tahu tetap diterima
    // (aturan offline: yang sudah terjadi di outlet dicatat), operasi online ditolak dengan jelas.
    const feat = features(t);
    if (!feat.marketing && payload.customer_id) payload.customer_id = null; // cukup nama pemesan
    if (!feat.tables && payload.table_id && ['order.open', 'order.set', 'order.move'].includes(type) && !op.offline) {
        throw OpError('feature_disabled', 'Fitur meja tidak aktif untuk usaha ini. Muat ulang data tablet.');
    }

    switch (type) {
        case 'order.open': {
            if (String(payload.id) !== String(op.order_id)) throw OpError('invalid', 'ID order tidak cocok');
            const ch = channelOf(t, payload.channel || 'take_away');
            if (!ch.active && !op.offline) throw OpError('channel_inactive', 'Channel tidak aktif');
            payload.channel = ch.code;
            payload.type = ch.type;
            payload.outlet_id = outletId;
            payload.business_date = businessDate(at, outlet.tz_offset_min, outlet.day_cutoff_hour);
            const tb = tableOf(t, outletId, payload.table_id);
            payload.table_name = tb ? tb.name : null;
            if (tb && !op.offline) {
                const busy = t.db.val("SELECT order_no FROM orders WHERE outlet_id = ? AND status = 'open' AND table_id = ?", outletId, tb.id);
                if (busy) throw OpError('table_busy', `Meja ${tb.name} sudah dipakai order ${busy}`);
            }
            if (tb && tb.dirty) t.db.exec('UPDATE tables SET dirty = 0 WHERE id = ?', tb.id);
            if (payload.shift_id === undefined && a.kind === 'device') payload.shift_id = t.db.val("SELECT id FROM shifts WHERE device_id = ? AND status = 'open'", a.device_id);
            break;
        }
        case 'order.add_items':
            if (!order) throw OpError('order_not_found', 'Order tidak ditemukan');
            payload.items = priceItems(t, outlet, order, payload.items || [], !!op.offline, a, op.at);
            break;
        case 'order.set':
            if (!order) throw OpError('order_not_found', 'Order tidak ditemukan');
            if (payload.channel !== undefined && payload.channel !== order.channel) {
                if (order.items.some(i => i.status !== 'void')) throw OpError('channel_locked', 'Channel tidak bisa diubah setelah ada item. Buat order baru.');
                const ch = channelOf(t, payload.channel);
                payload.type = ch.type;
            }
            if (payload.table_id !== undefined) {
                const tb = tableOf(t, outletId, payload.table_id);
                payload.table_name = tb ? tb.name : null;
            }
            if (payload.customer_id) {
                const c = t.db.one('SELECT id, name FROM customers WHERE id = ?', Number(payload.customer_id));
                if (!c) throw OpError('customer_not_found', 'Pelanggan tidak ditemukan');
                payload.customer_name = payload.customer_name || c.name;
            }
            break;
        case 'order.move': {
            const tb = tableOf(t, outletId, payload.table_id);
            if (!tb) throw OpError('table_not_found', 'Pilih meja tujuan');
            const busy = t.db.val("SELECT order_no FROM orders WHERE outlet_id = ? AND status = 'open' AND table_id = ? AND id != ?", outletId, tb.id, op.order_id);
            if (busy) throw OpError('table_busy', `Meja ${tb.name} sudah dipakai — gunakan gabung meja`);
            payload.table_name = tb.name;
            if (order && order.type !== 'dine_in') throw OpError('not_dine_in', 'Hanya order dine-in yang bisa pindah meja');
            break;
        }
        case 'order.discount': {
            const d = payload.discount;
            if (d && d.promo_id) {
                const promo = activePromos(t, outletId).find(p => p.id === Number(d.promo_id));
                if (!promo) { if (!op.offline) throw OpError('promo_invalid', 'Promo tidak berlaku'); audit(t, outletId, 'promo_mismatch', order && order.order_no, a, d, at); }
                else {
                    if (!op.offline && !promoActive(promo, outlet, order, at)) throw OpError('promo_invalid', 'Promo tidak berlaku untuk order ini');
                    payload.discount = { type: promo.type, value: promo.value, name: promo.name, promo_id: promo.id };
                }
            } else if (d) {
                // Ditentukan server (nilai dari tablet diabaikan): siapa yang menyetujui & apakah lewat batas tanpa persetujuan
                payload.discount = { ...d, approved_by: approval ? approval.id : null, by_limit: !approval && !can(a, 'discount') };
            }
            break;
        }
        case 'order.pay': {
            if (!order) throw OpError('order_not_found', 'Order tidak ditemukan');
            const methods = Object.fromEntries(paymentMethods(t).map(m => [m.code, m]));
            payload.payments = (payload.payments || []).map(p => {
                const m = methods[p.method];
                if (!m) throw OpError('payment_invalid', 'Metode bayar tidak dikenal: ' + p.method);
                return { ...p, name: m.name, type: m.type };
            });
            if (!op.offline) checkStockOnPay(t, order);
            // Kredit tukar barang (retur): saldo dicek & dipakai di transaksi ini
            for (const p of payload.payments.filter(x => x.method === 'exchange' && Number(x.amount) > 0)) {
                const r = t.db.one("SELECT * FROM sale_returns WHERE id = ? AND method = 'exchange'", String(p.ref || ''));
                const left = r ? r.amount - r.used : 0;
                if (!r || Number(p.amount) > left) {
                    if (!op.offline) throw OpError('exchange_invalid', r ? `Sisa kredit tukar ${p.ref} tinggal Rp${left.toLocaleString('id-ID')}` : 'Kode kredit tukar tidak ditemukan');
                    audit(t, outletId, 'exchange_mismatch', order.order_no, a, { ref: p.ref, amount: p.amount, left }, at);
                }
                if (r) t.db.exec('UPDATE sale_returns SET used = MIN(amount, used + ?), used_order_id = ? WHERE id = ?', Math.round(Number(p.amount)), order.id, r.id);
            }
            // Voucher / gift card & DP pre-order: saldo dicek & dipotong
            redeemDeposits(t, a, op, order, payload.payments, outletId, at);
            // Shift dari tablet divalidasi: milik outlet ini & masih buka. Shift yang sudah ditutup (mis. ditutup paksa dari
            // Back Office saat tablet offline) → uang masuk ke shift yang sedang buka, agar tidak hilang dari hitungan kas.
            if (payload.shift_id) {
                const sh = t.db.one('SELECT id, outlet_id, status FROM shifts WHERE id = ?', String(payload.shift_id));
                if (!sh || sh.outlet_id !== outletId) payload.shift_id = null;
                else if (sh.status !== 'open') {
                    const cur = a.kind === 'device' ? t.db.val("SELECT id FROM shifts WHERE device_id = ? AND status = 'open'", a.device_id) : null;
                    if (cur || !op.offline) audit(t, outletId, 'payment_closed_shift', order.order_no, a, { from: sh.id, to: cur || null }, at);
                    payload.shift_id = cur || (op.offline ? sh.id : null);
                }
            }
            if (!payload.shift_id) {
                const own = order.shift_id && t.db.val("SELECT id FROM shifts WHERE id = ? AND status = 'open'", order.shift_id);
                payload.shift_id = own || (a.kind === 'device' ? t.db.val("SELECT id FROM shifts WHERE device_id = ? AND status = 'open'", a.device_id) : null);
            }
            if (a.kind === 'device' && !payload.shift_id && !op.offline && outlet.require_shift !== 0) throw OpError('no_shift', 'Buka shift kasir terlebih dahulu');
            // Diskon nominal tanpa persetujuan bisa melewati batas bila item dikurangi setelah diskon dipasang
            const disc = order.discount, limit = settings(t).discount_limit_pct;
            if (disc && disc.by_limit && !can(a, 'discount') && Money.discountPct(order, disc) > limit + 0.001) {
                if (!op.offline) throw OpError('discount_limit', `Diskon "${disc.name}" kini melebihi batas ${limit}% dari subtotal (item berkurang). Atur ulang diskon atau minta persetujuan manager.`);
                audit(t, outletId, 'discount_over_limit', order.order_no, a, { discount: disc, limit }, at);
            }
            break;
        }
        case 'order.refund':
            if (order && (order.returns || []).length) throw OpError('has_returns', `Order ${order.order_no} sudah pernah diretur sebagian — gunakan Retur untuk item yang tersisa`);
            break;
        case 'order.return':
            return returnItems(t, a, op, order, ctx, approval, events);
        case 'order.merge':
            return mergeOrders(t, a, op, order, ctx, events);
        case 'order.split':
            return splitOrder(t, a, op, order, ctx, events);
        default:
            break;
    }

    const next = OrderOps.apply(order, { type, payload }, ctx);
    if (type === 'order.open' && !next.staff_id) next.staff_id = staffId;

    if (next._sent && next._sent.length) createTickets(t, next, next._sent, events, ctx.at);
    if (next._voided && next._voided.length) {
        const v = next.items.find(i => i.id === next._voided[0]);
        if (v && v.prev_status === 'sent') voidInTickets(t, next, next._voided, events);
        audit(t, outletId, 'void_item', next.order_no, a, { item: v && v.name, qty: v && v.qty, reason: v && v.void_reason, approved_by: approval ? approval.name : null, approval_offline: approval && approval.offline ? true : undefined, was_sent: v && v.prev_status === 'sent' }, ctx.at);
    }
    if (type === 'order.pay') {
        // Item yang langsung dibayar tanpa "kirim dapur" tetap dibuatkan tiket
        const auto = next.items.filter(i => i.auto_sent && i.sent_at === ctx.at).map(i => i.id);
        if (auto.length) createTickets(t, next, auto, events, ctx.at);
        onPaid(t, next, a, events);
    }
    if (type === 'order.void') {
        const sentBefore = order.items.filter(i => i.status === 'sent').map(i => i.id);
        if (sentBefore.length) voidInTickets(t, next, sentBefore, events);
        audit(t, outletId, 'void_order', next.order_no, a, { reason: next.void_reason, total: order.totals ? order.totals.total : 0, approved_by: approval ? approval.name : null, approval_offline: approval && approval.offline ? true : undefined }, ctx.at);
    }
    if (type === 'order.refund') {
        next.refund_shift_id = a.kind === 'device' ? t.db.val("SELECT id FROM shifts WHERE device_id = ? AND status = 'open'", a.device_id) : null;
        const { costByItem } = usageOf(t, next);
        for (const i of next.items) if ((i.product_id || i.ship) && i.cost !== undefined) costByItem.set(i.id, i.cost);
        const today = businessDate(now(), outlet.tz_offset_min, outlet.day_cutoff_hour);
        next.refund_date = today;
        retailOnRefund(t, next, a);
        if (next.web_id) t.db.exec("UPDATE web_orders SET status = 'refunded', cancel_reason = ?, updated_at = ? WHERE id = ?", String(next.refund_reason || '').replace(/^Web: /, ''), now(), next.web_id);
        restoreDeposits(t, a, next);
        addSales(t, next, -1, today, costByItem, { consign_sales: next.consign_sales || 0, consign_share: next.consign_share || 0 });
        entriesOnRefund(t, next, costByItem);
        audit(t, outletId, 'refund', next.order_no, a, { reason: next.refund_reason, total: next.totals.total + (next.rounding || 0), approved_by: approval ? approval.name : null, approval_offline: approval && approval.offline ? true : undefined });
    }
    if (type === 'order.print_bill' && next.bill_printed_at && order.bill_printed_at) audit(t, outletId, 'reprint_bill', next.order_no, a, null, ctx.at);

    saveOrder(t, next);
    events.push({ outlet_id: outletId, type: 'order.updated', data: next });
    return { order: next };
}

/**
 * Retur sebagian item buku dari order lunas (barang kembali ke stok). Uang kembali: tunai (dari laci shift), metode non-tunai
 * asal (dicatat), atau kredit tukar barang (kode RET… dipakai sebagai pembayaran "Tukar barang" di transaksi berikutnya).
 */
function returnItems(t, a, op, order, ctx, approval, events) {
    const p = op.payload || {};
    if (!order || order.status !== 'paid') throw OpError('not_paid', 'Hanya order lunas yang bisa diretur');
    if (!String(p.reason || '').trim()) throw OpError('reason_required', 'Alasan retur wajib diisi');
    const methods = Object.fromEntries(paymentMethods(t).map(m => [m.code, m]));
    const method = String(p.method || 'cash');
    if (!methods[method]) throw OpError('payment_invalid', 'Cara pengembalian tidak dikenal');
    if (method === 'voucher' || method === 'deposit' || method === 'compliment') throw OpError('payment_invalid', 'Pengembalian retur tidak bisa ke voucher/DP/Kompliment — pilih tunai, non-tunai, atau kredit tukar');
    const id = OrderOps.SAFE_ID.test(String(p.return_id || '')) ? String(p.return_id) : null;
    if (!id) throw OpError('invalid', 'ID retur wajib');
    if (t.db.one('SELECT id FROM sale_returns WHERE id = ?', id)) throw OpError('duplicate', 'Retur ini sudah tercatat');
    const sel = (Array.isArray(p.items) ? p.items : []).filter(x => x && Number(x.qty) > 0);
    if (!sel.length) throw OpError('invalid', 'Pilih item & jumlah yang diretur');
    const o = JSON.parse(JSON.stringify(order));
    const outlet = ctx.outlet;
    const today = businessDate(now(), outlet.tz_offset_min, outlet.day_cutoff_hour);
    const lines = [];
    const sum = { gross: 0, discount: 0, net: 0, tax: 0, amount: 0, cost: 0, qty: 0, consign_sales: 0, consign_share: 0 };
    const partial = new Map();
    for (const x of sel) {
        const it = o.items.find(i => i.id === x.item_id && i.status !== 'void');
        if (!it || !it.product_id) throw OpError('invalid', 'Hanya item buku/ritel yang bisa diretur sebagian');
        const left = it.qty - (it.returned_qty || 0);
        const q = Math.round(Number(x.qty));
        if (!Number.isInteger(q) || q < 1 || q > left) throw OpError('invalid', `${it.name}: maksimal ${left} yang bisa diretur`);
        const part = returnPart(o, it, q);
        it.returned_qty = (it.returned_qty || 0) + q;
        partial.set(it.id, q);
        lines.push({ item_id: it.id, product_id: it.product_id, name: it.name, qty: q, amount: part.amount });
        for (const k of ['gross', 'discount', 'net', 'tax', 'amount', 'cost']) sum[k] += part[k];
        sum.qty += q;
        if (it.consign) { sum.consign_sales += part.net; }
        moveStock(t, { outlet_id: o.outlet_id, product_id: it.product_id, qty: q, type: 'return', ref: o.order_no, doc_id: id, by: actorName(a), note: String(p.reason).slice(0, 120) });
    }
    // Bagian yang dibayar voucher/kredit tukar/Kompliment tidak boleh keluar sebagai uang (toko tidak menerima uang untuk bagian itu):
    // pengembalian uang maksimal = yang dibayar dengan uang − pengembalian uang sebelumnya; sisanya wajib kredit tukar.
    if (method !== 'exchange') {
        const credit = (o.payments || []).filter(x => ['voucher', 'exchange', 'compliment'].includes(x.method)).reduce((s, x) => s + (Number(x.amount) || 0), 0);
        if (credit > 0) {
            const paid = (o.totals.total || 0) + (o.rounding || 0);
            const prevMoney = (o.returns || []).filter(r => r.method !== 'exchange').reduce((s, r) => s + r.amount, 0);
            const room = Math.max(0, paid - credit - prevMoney);
            if (sum.amount > room) throw OpError('refund_credit_only', `Transaksi ini dibayar Rp${credit.toLocaleString('id-ID')} dengan voucher/kredit tukar/Kompliment. Uang yang bisa dikembalikan tinggal Rp${room.toLocaleString('id-ID')} — pilih "Kredit tukar barang" untuk retur ini.`);
        }
    }
    // bagi hasil konsinyasi dibalik sebesar jumlah yang diretur
    const before = t.db.val('SELECT COALESCE(SUM(supplier_share), 0) FROM consign_ledger WHERE order_id = ?', o.id);
    o.refund_date = today;
    reverseConsign(t, o, partial);
    sum.consign_share = before - t.db.val('SELECT COALESCE(SUM(supplier_share), 0) FROM consign_ledger WHERE order_id = ?', o.id);
    const shiftId = a.kind === 'device' ? t.db.val("SELECT id FROM shifts WHERE device_id = ? AND status = 'open'", a.device_id) : null;
    if (method === 'cash' && a.kind === 'device' && !shiftId) throw OpError('no_shift', 'Buka shift kasir dulu untuk mengembalikan uang tunai');
    t.db.exec('INSERT INTO sale_returns (id, outlet_id, order_id, order_no, business_date, shift_id, items, amount, method, used, reason, staff_id, by_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)',
        id, o.outlet_id, o.id, o.order_no, today, shiftId, JSON.stringify(lines), sum.amount, method, String(p.reason).slice(0, 120), a.staff ? a.staff.id : null, actorName(a), now());
    // laporan: penjualan berkurang di hari retur (bukan hari transaksi asal)
    t.db.exec(`INSERT INTO sales_daily (outlet_id, business_date, channel, gross, discount, net, tax, total, cost, refund_total) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(outlet_id, business_date, channel) DO UPDATE SET gross = gross + excluded.gross, discount = discount + excluded.discount, net = net + excluded.net,
            tax = tax + excluded.tax, total = total + excluded.total, cost = cost + excluded.cost, refund_total = refund_total + excluded.refund_total`,
        o.outlet_id, today, o.channel, -sum.gross, -sum.discount, -sum.net, -sum.tax, -sum.amount, -sum.cost, sum.amount);
    t.db.exec(`INSERT INTO sales_dept_daily (outlet_id, business_date, dept, qty, gross, discount, net, tax, total, cost, consign_sales, consign_share, refund_total) VALUES (?, ?, 'book', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(outlet_id, business_date, dept) DO UPDATE SET qty = qty + excluded.qty, gross = gross + excluded.gross, discount = discount + excluded.discount, net = net + excluded.net,
            tax = tax + excluded.tax, total = total + excluded.total, cost = cost + excluded.cost, consign_sales = consign_sales + excluded.consign_sales, consign_share = consign_share + excluded.consign_share, refund_total = refund_total + excluded.refund_total`,
        o.outlet_id, today, -sum.qty, -sum.gross, -sum.discount, -sum.net, -sum.tax, -sum.amount, -sum.cost, -sum.consign_sales, -sum.consign_share, sum.amount);
    for (const l of lines) {
        const it = o.items.find(i => i.id === l.item_id);
        const part = returnPart(order, it, l.qty);
        const lineGross = Math.round(Money.lineNet(it) * l.qty / it.qty); // sama dengan basis penjualan (sebelum diskon bill)
        t.db.exec(`INSERT INTO sales_items_daily (outlet_id, business_date, item_key, menu_id, name, category_id, qty, gross, cost, product_id, dept) VALUES (?, ?, ?, NULL, ?, NULL, ?, ?, ?, ?, 'book')
            ON CONFLICT(outlet_id, business_date, item_key) DO UPDATE SET qty = qty + excluded.qty, gross = gross + excluded.gross, cost = cost + excluded.cost`,
            o.outlet_id, today, 'p' + l.product_id, l.name, -l.qty, -lineGross, -part.cost, l.product_id);
    }
    t.db.exec(`INSERT INTO payments_daily (outlet_id, business_date, method, name, count, amount) VALUES (?, ?, ?, ?, 0, ?)
        ON CONFLICT(outlet_id, business_date, method) DO UPDATE SET amount = amount + excluded.amount`, o.outlet_id, today, method, methods[method].name, -sum.amount);
    o.returns = [...(o.returns || []), { id, at: ctx.at, amount: sum.amount, method, method_name: methods[method].name, items: lines, reason: String(p.reason).slice(0, 120), by: actorName(a) }];
    o.updated_at = ctx.at;
    saveOrder(t, o);
    audit(t, o.outlet_id, 'return', o.order_no, a, { return_id: id, amount: sum.amount, method, items: lines.length, reason: p.reason, approved_by: approval ? approval.name : null });
    events.push({ outlet_id: o.outlet_id, type: 'order.updated', data: o });
    return { order: o, return: { id, amount: sum.amount, method, items: lines } };
}

function mergeOrders(t, a, op, target, ctx, events) {
    const src = loadOrder(t, op.payload.from_order_id);
    if (!target || !src) throw OpError('order_not_found', 'Order tidak ditemukan');
    if (target.status !== 'open' || src.status !== 'open') throw OpError('order_closed', 'Kedua order harus masih terbuka');
    if (target.outlet_id !== src.outlet_id || target.id === src.id) throw OpError('invalid', 'Order tidak bisa digabung');
    if (target.channel !== src.channel) throw OpError('invalid', 'Channel kedua order berbeda');
    for (const it of src.items) if (it.status !== 'void') target.items.push(it);
    target.guests = (target.guests || 0) + (src.guests || 0);
    target.updated_at = ctx.at;
    target.totals = Money.calc(target, ctx.outlet);
    src.items = src.items.filter(i => i.status === 'void');
    src.status = 'merged'; src.merged_into = target.id; src.closed_at = ctx.at; src.updated_at = ctx.at;
    src.totals = Money.calc({ ...src, status: 'open' }, ctx.outlet);
    t.db.exec('UPDATE kitchen_tickets SET order_id = ? WHERE order_id = ?', target.id, src.id);
    saveOrder(t, target);
    saveOrder(t, src);
    audit(t, target.outlet_id, 'merge', target.order_no, a, { from: src.order_no });
    events.push({ outlet_id: target.outlet_id, type: 'order.updated', data: src }, { outlet_id: target.outlet_id, type: 'order.updated', data: target });
    return { order: target, merged: src };
}

function splitOrder(t, a, op, src, ctx, events) {
    const p = op.payload;
    if (!src || src.status !== 'open') throw OpError('order_closed', 'Order sumber harus masih terbuka');
    if (!p.new_order_id || !p.new_order_no || !Array.isArray(p.items) || !p.items.length) throw OpError('invalid', 'Pilih item yang dipisah');
    if (!OrderOps.SAFE_ID.test(String(p.new_order_id)) || !OrderOps.SAFE_NO.test(String(p.new_order_no))) throw OpError('invalid', 'ID/nomor order baru tidak valid');
    if (loadOrder(t, p.new_order_id)) throw OpError('order_exists', 'Order baru sudah ada');
    const dst = OrderOps.apply(null, {
        type: 'order.open',
        payload: { id: p.new_order_id, order_no: p.new_order_no, type: src.type, channel: src.channel, table_id: src.table_id, table_name: src.table_name, guests: 0, outlet_id: src.outlet_id, business_date: src.business_date, shift_id: src.shift_id, customer_name: p.customer_name || '' }
    }, ctx);
    for (const sel of p.items) {
        const it = src.items.find(i => i.id === sel.item_id && i.status !== 'void');
        if (!it) throw OpError('item_not_found', 'Item tidak ditemukan');
        const qty = Math.min(Math.max(1, Math.round(Number(sel.qty) || it.qty)), it.qty);
        if (qty < it.qty) {
            const part = JSON.parse(JSON.stringify(it));
            part.id = it.id + ':s' + ctx.at;
            part.qty = qty;
            part.discount = 0;
            it.qty -= qty;
            dst.items.push(part);
        } else {
            src.items = src.items.filter(i => i !== it);
            dst.items.push(it);
        }
    }
    if (!src.items.some(i => i.status !== 'void')) throw OpError('invalid', 'Sisakan minimal satu item di bill asal');
    src.totals = Money.calc(src, ctx.outlet); src.updated_at = ctx.at;
    dst.totals = Money.calc(dst, ctx.outlet); dst.updated_at = ctx.at;
    saveOrder(t, src);
    saveOrder(t, dst);
    audit(t, src.outlet_id, 'split', src.order_no, a, { to: dst.order_no, items: p.items.length });
    events.push({ outlet_id: src.outlet_id, type: 'order.updated', data: src }, { outlet_id: src.outlet_id, type: 'order.updated', data: dst });
    return { order: src, created: dst };
}

/**
 * Pesanan website yang sudah dibayar → order lunas. Harga dikunci seperti saat checkout (pembeli sudah membayar jumlah itu).
 * Dipanggil di dalam transaksi oleh webshop.js setelah stok yang ditahan dilepas.
 */
export function settleWebOrder(t, a, w, { ref, shipItem }, events) {
    const outlet = getOutlet(t, w.outlet_id), at = now();
    const ctx = { outlet, at, staff_id: a.staff ? a.staff.id : null, device_id: null, offline: false };
    let customerId = null;
    if (features(t).marketing) {
        const local = '0' + w.phone.slice(2);
        const c = t.db.one('SELECT id FROM customers WHERE phone IN (?, ?, ?) ORDER BY id LIMIT 1', local, w.phone, '+' + w.phone);
        customerId = c ? c.id : t.db.insert('customers', { name: w.customer_name, phone: local, email: w.email || '', note: 'Dari website', created_at: at }).id;
    }
    let o = OrderOps.apply(null, {
        type: 'order.open',
        payload: { id: w.id, order_no: w.doc_no, type: 'online', channel: 'website', outlet_id: outlet.id, business_date: businessDate(at, outlet.tz_offset_min, outlet.day_cutoff_hour), customer_id: customerId, customer_name: w.customer_name, note: w.note || '' }
    }, ctx);
    const items = w.items.map(l => ({ id: 'p' + l.id, product_id: l.id, dept: 'book', station: 'Ritel', name: l.name, qty: l.qty, price: l.price, base_price: l.price, list_price: l.list_price, barcode: l.barcode, taxable: l.taxable, mods: [] }));
    o = OrderOps.apply(o, { type: 'order.add_items', payload: { items: shipItem ? [...items, shipItem] : items } }, ctx);
    const total = Money.calc(o, outlet).total;
    if (total !== w.total) audit(t, outlet.id, 'web_total_mismatch', w.doc_no, a, { web: w.total, pos: total }); // pajak outlet diubah setelah checkout
    const method = w.pay_method === 'gateway' ? { code: 'gateway', name: 'Payment Gateway' } : paymentMethods(t).find(m => m.code === 'transfer') || { code: 'transfer', name: 'Transfer' };
    o = OrderOps.apply(o, { type: 'order.pay', payload: { payments: [{ method: method.code, name: method.name, type: 'noncash', amount: total, ref: ref || '' }] } }, ctx);
    const ship = o.items.find(i => i.id === 'ongkir');
    if (ship) { ship.ship = 1; ship.cost = ship.price; }
    o.web_id = w.id;
    onPaid(t, o, a, events);
    saveOrder(t, o);
    events.push({ outlet_id: outlet.id, type: 'order.updated', data: o });
    return o;
}

/** Persetujuan manager (PIN) untuk void/diskon/refund. */
async function resolveApproval(t, a, op, order) {
    const perm = permFor(t, op, order);
    if (!perm || can(a, perm)) return null;
    const ap = op.payload && op.payload.approval;
    // Bukti terenkripsi dari tablet (operasi offline/tertunda): PIN tetap diverifikasi di server
    let pin = ap && ap.pin, viaProof = false;
    if (ap && ap.proof) {
        let proof;
        try { proof = await openApprovalProof(t, ap.proof); }
        catch { throw OpError('approval_invalid', 'Bukti persetujuan tidak valid. Muat ulang data tablet saat online.'); }
        if (proof.op_id !== op.op_id || proof.staff_id !== Number(ap.staff_id)) throw OpError('approval_invalid', 'Bukti persetujuan tidak cocok dengan transaksi ini');
        pin = proof.pin; viaProof = true;
    } else if (op.payload && op.payload.approved_by && !ap) {
        // Format lama: hanya ID manager tanpa PIN → tidak bisa dibuktikan, ditolak
        throw OpError('approval_invalid', 'Persetujuan manager tanpa bukti PIN ditolak. Perbarui aplikasi tablet lalu ulangi.');
    }
    if (!ap || !ap.staff_id || !pin) throw new HttpError(403, 'Butuh persetujuan manager (PIN)', 'approval_required', { perm });
    let s;
    try { s = await verifyStaffPin(t, ap.staff_id, pin, a.kind === 'device' ? a.outlet_id : null); }
    catch (e) {
        if (e.code === 'pin_locked') throw e; // sementara: tablet mencoba lagi nanti
        throw OpError('approval_invalid', 'Persetujuan gagal: ' + e.message);
    }
    if (!s.perms.includes(perm)) throw OpError('approval_invalid', `${s.name} tidak punya izin untuk menyetujui tindakan ini`);
    return { id: s.id, name: s.name, offline: !!op.offline, proof: viaProof };
}

function applyOp(t, a, op, approval, events) {
    const perm = op.type.startsWith('order.') ? permFor(t, op, loadOrder(t, op.order_id)) : PERM[op.type];
    if (!perm) throw OpError('unknown_op', 'Operasi tidak dikenal: ' + op.type);
    if (!approval) requirePerm(a, perm);
    if (op.type.startsWith('order.')) return applyOrderOp(t, a, op, approval, events);
    if (op.type.startsWith('shift.')) return applyShiftOp(t, a, op, events);
    if (op.type === 'table.clean') {
        const outletId = a.kind === 'device' ? Number(a.outlet_id) : Number(op.payload.outlet_id);
        requireOutlet(a, outletId);
        tableOf(t, outletId, op.payload.table_id);
        t.db.exec('UPDATE tables SET dirty = 0 WHERE id = ?', Number(op.payload.table_id));
        events.push({ outlet_id: outletId, type: 'table.updated', data: { id: Number(op.payload.table_id), dirty: 0 } });
        return { ok: true };
    }
    if (op.type === 'menu.availability') {
        const outletId = a.kind === 'device' ? Number(a.outlet_id) : Number(op.payload.outlet_id);
        requireOutlet(a, outletId);
        const outlet = getOutlet(t, outletId);
        const today = businessDate(now(), outlet.tz_offset_min, outlet.day_cutoff_hour);
        const menuId = Number(op.payload.menu_id);
        if (!t.db.one('SELECT id FROM menus WHERE id = ?', menuId)) throw OpError('menu_not_found', 'Menu tidak ditemukan');
        t.db.exec(`INSERT INTO outlet_menus (outlet_id, menu_id, sold_out_date) VALUES (?, ?, ?)
            ON CONFLICT(outlet_id, menu_id) DO UPDATE SET sold_out_date = excluded.sold_out_date`, outletId, menuId, op.payload.sold_out ? today : null);
        events.push({ outlet_id: outletId, type: 'menu.availability', data: { menu_id: menuId, sold_out: !!op.payload.sold_out } });
        return { ok: true };
    }
    throw OpError('unknown_op', 'Operasi tidak dikenal: ' + op.type);
}

/**
 * Operasi offline dicatat atas nama staff yang melakukannya di perangkat (op.staff_id),
 * bukan staff yang kebetulan login saat sinkron. Perangkat yang sudah dipasangkan dipercaya untuk mode offline.
 */
function offlineActor(t, a, op) {
    if (!op.offline || !op.staff_id || a.kind !== 'device' || (a.staff && a.staff.id === Number(op.staff_id))) return a;
    const s = t.db.one('SELECT * FROM staff WHERE id = ? AND is_active = 1', Number(op.staff_id));
    if (!s || !JSON.parse(s.outlet_ids).map(Number).includes(Number(a.outlet_id))) return a;
    return { ...a, staff: { id: s.id, name: s.name, role: s.role, perms: staffPerms(s) } };
}

/** Proses batch operasi secara berurutan & idempotent. */
export async function processOps(t, a, ops) {
    if (!Array.isArray(ops) || !ops.length) throw bad('Tidak ada operasi');
    if (ops.length > 100) throw bad('Maksimal 100 operasi per kiriman');
    const results = [];
    for (const op of ops) {
        if (!op || typeof op.op_id !== 'string' || !OrderOps.SAFE_ID.test(op.op_id) || typeof op.type !== 'string' || (op.order_id != null && !OrderOps.SAFE_ID.test(String(op.order_id)))) { results.push({ op_id: op && typeof op.op_id === 'string' ? op.op_id.slice(0, 80) : null, ok: false, code: 'invalid', error: 'Format operasi tidak valid' }); continue; }
        const prev = t.db.one('SELECT ok, result FROM ops WHERE op_id = ?', op.op_id);
        if (prev) { results.push({ op_id: op.op_id, duplicate: true, ...JSON.parse(prev.result) }); continue; }
        try {
            const actor = offlineActor(t, a, op);
            const approval = await resolveApproval(t, actor, op, op.type.startsWith('order.') ? loadOrder(t, op.order_id) : null);
            const events = [];
            let result = null, dup = false;
            t.ctx.storage.transactionSync(() => {
                if (t.db.one('SELECT op_id FROM ops WHERE op_id = ?', op.op_id)) { dup = true; return; }
                result = applyOp(t, actor, op, approval, events);
                t.db.exec('INSERT INTO ops (op_id, type, ok, result, created_at) VALUES (?, ?, 1, ?, ?)', op.op_id, op.type,
                    JSON.stringify({ ok: true, order_id: result.order ? result.order.id : undefined }), now());
            });
            if (dup) { results.push({ op_id: op.op_id, duplicate: true, ok: true }); continue; }
            for (const ev of events) t.broadcast(ev.outlet_id, ev.type, ev.data);
            results.push({ op_id: op.op_id, ok: true, ...result });
        } catch (e) {
            const opErr = e instanceof OrderOps.OpError;
            const httpErr = e instanceof HttpError && e.status < 500 && e.status !== 401;
            if (!opErr && !httpErr) throw e;
            const res = { ok: false, code: e.code, error: e.message, status: opErr ? 409 : e.status, ...(e.extra || {}) };
            // Kesalahan aturan bisnis bersifat tetap: simpan agar kiriman ulang mendapat jawaban sama
            if (opErr) t.db.exec('INSERT OR REPLACE INTO ops (op_id, type, ok, result, created_at) VALUES (?, ?, 0, ?, ?)', op.op_id, op.type, JSON.stringify(res), now());
            results.push({ op_id: op.op_id, ...res });
        }
    }
    return { results, server_time: now() };
}

// ---------------------------------------------------------------- tutup hari
export function closeDay(t, a, outletId, bd) {
    requirePerm(a, 'close_day');
    requireOutlet(a, outletId);
    const outlet = getOutlet(t, outletId);
    const today = businessDate(now(), outlet.tz_offset_min, outlet.day_cutoff_hour);
    if (bd && !/^\d{4}-\d{2}-\d{2}$/.test(bd)) throw bad('Tanggal tidak valid');
    if (bd && bd > today) throw bad('Hari bisnis itu belum berjalan');
    bd = bd || today;
    if (t.db.one('SELECT outlet_id FROM day_closes WHERE outlet_id = ? AND business_date = ?', outletId, bd)) throw bad('Hari ini sudah ditutup');
    const open = t.db.all("SELECT order_no FROM orders INDEXED BY idx_orders_open WHERE outlet_id = ? AND status = 'open' AND business_date <= ?", outletId, bd).map(r => r.order_no);
    if (open.length) throw new HttpError(409, `Masih ada ${open.length} order terbuka: ${open.slice(0, 5).join(', ')}. Selesaikan di kasir, atau batalkan dari Transaksi (status Terbuka).`, 'open_orders');
    // Hanya shift pada hari bisnis itu atau sebelumnya: shift hari berikutnya yang sudah dibuka tidak menghalangi tutup hari yang terlambat
    const shifts = t.db.all("SELECT staff_name FROM shifts WHERE outlet_id = ? AND status = 'open' AND business_date <= ?", outletId, bd).map(r => r.staff_name);
    if (shifts.length) throw new HttpError(409, `Masih ada shift terbuka (${shifts.join(', ')}). Tutup dari tablet kasir, atau dari Laporan → Shift bila tablet tidak tersedia.`, 'open_shifts');
    const qr = t.db.val("SELECT COUNT(*) FROM self_orders WHERE outlet_id = ? AND status = 'pending'", outletId);
    if (qr) throw new HttpError(409, `Masih ada ${qr} pesanan QR meja yang menunggu konfirmasi. Terima atau tolak dari tablet kasir (tombol "Pesanan QR").`, 'open_selforders');
    const sales = t.db.all('SELECT * FROM sales_daily WHERE outlet_id = ? AND business_date = ?', outletId, bd);
    const sum = k => sales.reduce((s, r) => s + r[k], 0);
    const summary = {
        business_date: bd, outlet: outlet.name,
        trx: sum('trx'), guests: sum('guests'), gross: sum('gross'), discount: sum('discount'), net: sum('net'), service: sum('service'),
        tax: sum('tax'), rounding: sum('rounding'), total: sum('total'), commission: sum('commission'), refund_trx: sum('refund_trx'), refund_total: sum('refund_total'),
        by_channel: sales.map(r => ({ channel: r.channel, trx: r.trx, total: r.total })),
        by_payment: t.db.all('SELECT method, name, count, amount FROM payments_daily WHERE outlet_id = ? AND business_date = ?', outletId, bd),
        top_items: t.db.all('SELECT name, qty, gross FROM sales_items_daily WHERE outlet_id = ? AND business_date = ? AND qty > 0 ORDER BY qty DESC LIMIT 10', outletId, bd),
        by_dept: t.db.all('SELECT dept, trx, qty, net, tax, total, cost, consign_share, refund_total FROM sales_dept_daily WHERE outlet_id = ? AND business_date = ?', outletId, bd),
        returns: t.db.one('SELECT COUNT(*) AS n, COALESCE(SUM(amount), 0) AS total FROM sale_returns WHERE outlet_id = ? AND business_date = ?', outletId, bd),
        shifts: t.db.all('SELECT staff_name, opening_cash, expected_cash, closing_cash FROM shifts WHERE outlet_id = ? AND business_date = ?', outletId, bd)
    };
    t.db.exec('INSERT INTO day_closes (outlet_id, business_date, summary, closed_by, closed_at) VALUES (?, ?, ?, ?, ?)', outletId, bd, JSON.stringify(summary), actorName(a), now());
    t.db.exec("UPDATE kitchen_tickets SET status = 'served', done_at = COALESCE(done_at, ?) WHERE outlet_id = ? AND status IN ('new','progress','ready')", now(), outletId);
    audit(t, outletId, 'close_day', bd, a, { total: summary.total, trx: summary.trx });
    return { summary };
}

// ---------------------------------------------------------------- router
export function registerOrders(router) {
    router.on('POST', '/ops', async (t, req, a) => {
        if (a.kind === 'device' && a.device_type !== 'pos') throw forbidden('Perangkat ini tidak bisa membuat transaksi');
        const { ops } = await readJson(req);
        return processOps(t, a, ops);
    });

    router.on('GET', '/orders', (t, req, a, p, url) => {
        const outlet = Number(url.searchParams.get('outlet') || a.outlet_id);
        requireOutlet(a, outlet);
        const status = url.searchParams.get('status') || 'open';
        const rows = status === 'open'
            ? t.db.all("SELECT data FROM orders WHERE outlet_id = ? AND status = 'open' ORDER BY opened_at", outlet)
            : t.db.all('SELECT data FROM orders WHERE outlet_id = ? AND business_date = ? ORDER BY updated_at DESC LIMIT 300', outlet, url.searchParams.get('date') || '');
        return { items: rows.map(r => JSON.parse(r.data)) };
    });

    // Cari order lunas berdasarkan nomor (retur/tukar barang dari kasir, bisa hari lain)
    router.on('GET', '/order-lookup', (t, req, a, p, url) => {
        const outlet = Number(url.searchParams.get('outlet') || a.outlet_id);
        requireOutlet(a, outlet);
        const no = String(url.searchParams.get('no') || '').trim().toUpperCase().slice(0, 40);
        if (!no) throw bad('Isi nomor order');
        const row = t.db.one("SELECT data FROM orders WHERE outlet_id = ? AND upper(order_no) = ? AND status IN ('paid','refunded') ORDER BY closed_at DESC LIMIT 1", outlet, no);
        if (!row) throw notFound(`Order ${no} tidak ditemukan di outlet ini`);
        return { order: JSON.parse(row.data) };
    });

    router.on('GET', '/orders/:id', (t, req, a, p) => {
        const o = loadOrder(t, p.id);
        if (!o) throw notFound('Order tidak ditemukan');
        requireOutlet(a, o.outlet_id);
        return { order: o };
    });

    // KDS
    router.on('GET', '/tickets', (t, req, a, p, url) => {
        const outlet = Number(url.searchParams.get('outlet') || a.outlet_id);
        requireOutlet(a, outlet);
        const active = t.db.all("SELECT * FROM kitchen_tickets WHERE outlet_id = ? AND status IN ('new','progress') AND created_at > ? ORDER BY created_at", outlet, now() - 16 * 3600000);
        // Cukup tiket terbaru per status (urut id lewat indeks), bukan seluruh riwayat outlet
        const recent = t.db.all(`SELECT * FROM (
                SELECT * FROM (SELECT * FROM kitchen_tickets WHERE outlet_id = ? AND status = 'ready' ORDER BY id DESC LIMIT 100)
                UNION ALL SELECT * FROM (SELECT * FROM kitchen_tickets WHERE outlet_id = ? AND status = 'served' ORDER BY id DESC LIMIT 100)
            ) WHERE done_at > ? ORDER BY done_at DESC LIMIT 30`, outlet, outlet, now() - 3 * 3600000);
        return { active: active.map(r => parseJson(r, ['items'])), recent: recent.map(r => parseJson(r, ['items'])) };
    });

    router.on('PATCH', '/tickets/:id', async (t, req, a, p) => {
        if (!can(a, 'kds') && !can(a, 'order')) throw forbidden();
        const tk = parseJson(t.db.one('SELECT * FROM kitchen_tickets WHERE id = ?', Number(p.id)), ['items']);
        if (!tk) throw notFound('Tiket tidak ditemukan');
        requireOutlet(a, tk.outlet_id);
        const body = await readJson(req);
        const patch = {};
        if (body.status) {
            if (!['new', 'progress', 'ready', 'served'].includes(body.status)) throw bad('Status tidak valid');
            patch.status = body.status;
            if (body.status === 'progress' && !tk.started_at) patch.started_at = now();
            if (body.status === 'ready' || body.status === 'served') patch.done_at = tk.done_at || now();
            if (body.status === 'new' || body.status === 'progress') patch.done_at = null;
        }
        if (Array.isArray(body.done_items)) {
            for (const it of tk.items) it.done = body.done_items.includes(it.id);
            patch.items = JSON.stringify(tk.items);
        }
        const out = parseJson(t.db.update('kitchen_tickets', tk.id, patch), ['items']);
        t.broadcast(tk.outlet_id, 'ticket.updated', out);
        return { ticket: out };
    });

    // Shift
    router.on('GET', '/shifts/current', (t, req, a) => {
        if (a.kind !== 'device') throw forbidden();
        const s = t.db.one("SELECT * FROM shifts WHERE device_id = ? AND status = 'open'", a.device_id);
        return { shift: s ? { ...s, live: shiftSummary(t, s) } : null };
    });
    router.on('GET', '/shifts/:id', (t, req, a, p) => {
        const s = t.db.one('SELECT * FROM shifts WHERE id = ?', p.id);
        if (!s) throw notFound('Shift tidak ditemukan');
        requireOutlet(a, s.outlet_id);
        const movements = t.db.all('SELECT * FROM cash_movements WHERE shift_id = ? ORDER BY created_at', s.id);
        return { shift: parseJson(s, ['summary']), live: s.status === 'open' ? shiftSummary(t, s) : null, movements };
    });

    // Tutup shift dari Back Office: untuk shift yang tertinggal (tablet rusak/hilang/dicabut atau kasir lupa tutup)
    router.on('POST', '/shifts/:id/close', async (t, req, a, p) => {
        if (a.kind !== 'user') throw forbidden('Gunakan menu Shift di tablet kasir');
        requirePerm(a, 'close_day');
        const s = t.db.one('SELECT * FROM shifts WHERE id = ?', p.id);
        if (!s) throw notFound('Shift tidak ditemukan');
        requireOutlet(a, s.outlet_id);
        if (s.status !== 'open') throw bad('Shift sudah ditutup');
        const body = await readJson(req);
        if (body.closing_cash === undefined || body.closing_cash === null || body.closing_cash === '' || !(Number(body.closing_cash) >= 0)) throw bad('Isi kas aktual (uang fisik di laci)');
        const note = `Ditutup dari Back Office oleh ${a.name}${body.note ? ': ' + String(body.note).slice(0, 150) : ''}`;
        const events = [];
        const out = closeShift(t, a, s, { closing_cash: body.closing_cash, note }, now(), events, null);
        audit(t, s.outlet_id, 'shift_force_close', s.id, a, { staff: s.staff_name, expected: out.expected_cash, actual: out.closing_cash, note: body.note || '' });
        for (const ev of events) t.broadcast(ev.outlet_id, ev.type, ev.data);
        return { shift: out };
    });

    // Perlu perhatian: shift lama yang belum ditutup, order terbuka hari lalu, hari bisnis yang belum ditutup (outlet dalam cakupan)
    router.on('GET', '/attention', (t, req, a, p, url) => {
        const scope = scopeOutlets(a);
        const want = Number(url.searchParams.get('outlet') || 0);
        const outlets = t.db.all('SELECT id, name, tz_offset_min, day_cutoff_hour FROM outlets WHERE is_active = 1 ORDER BY id')
            .filter(o => (scope === null || scope.includes(o.id)) && (!want || o.id === want));
        return { items: attentionFor(t, outlets) };
    });

    // Tutup hari
    router.on('POST', '/days/close', async (t, req, a) => {
        const body = await readJson(req);
        return closeDay(t, a, Number(body.outlet_id || a.outlet_id), body.business_date);
    });
    router.on('GET', '/days', (t, req, a, p, url) => {
        const scope = scopeOutlets(a);
        const from = url.searchParams.get('from') || '0000';
        const to = url.searchParams.get('to') || '9999';
        return {
            items: t.db.all('SELECT * FROM day_closes WHERE business_date BETWEEN ? AND ? ORDER BY business_date DESC', from, to)
                .filter(r => scope === null || scope.includes(r.outlet_id)).map(r => parseJson(r, ['summary']))
        };
    });
}
