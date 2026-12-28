// Catatan khusus Laba-Rugi: beban & koreksi yang tidak terlihat dari rekap penjualan (bahan terbuang, voucher promo, kompliment, dst).
// Ditulis SEKALI saat kejadian dan dibalik dengan nilai yang persis sama saat refund, sehingga laba tidak dobel dan
// periode lama tidak berubah walau fitur dinyalakan/dimatikan setelahnya.
import '../../public/js/shared/money.js';
import { businessDate } from '../lib/time.js';
import { getOutlet } from './master.js';
import { normCode } from './deposits.js';
import { consignShare, consignConfig } from './consign.js';

const { Money } = globalThis;
const now = () => Date.now();

/**
 * Jenis (nilai positif = mengurangi laba departemen):
 * promo        potongan voucher promo gratis (mengurangi pendapatan)
 * comp_rev     bagian penjualan yang dibayar Kompliment (mengurangi pendapatan)
 * comp_cost / comp_consign   HPP / hak penitip dari bagian Kompliment: dipindah dari HPP ke beban promosi (laba tetap sama)
 * comp_tax     pajak atas bagian Kompliment yang ditanggung toko
 * waste, stock_diff          bahan kafe terbuang / selisih opname & penyesuaian (selisih lebih = minus)
 * refund_cost  bahan kafe yang sudah terpakai pada order yang direfund
 * consign_loss hak penitip atas buku titipan yang hilang/rusak
 */
export function addEntry(t, e) {
    const amount = Math.round(e.amount || 0);
    if (!amount && !e.qty) return;
    t.db.exec('INSERT INTO pnl_entries (outlet_id, business_date, dept, kind, amount, product_id, qty, ref, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        e.outlet_id, e.business_date, e.dept, e.kind, amount, e.product_id || null, e.qty || 0, e.ref || null, now());
}

export const outletToday = (t, outletId) => { const o = getOutlet(t, outletId); return businessDate(now(), o.tz_offset_min, o.day_cutoff_hour); };

/** Order lunas: voucher promo & Kompliment. Hasilnya disimpan di order (o.pnl) agar refund membalik persis nilai ini. */
export function entriesOnPaid(t, o, costByItem) {
    const paid = o.totals.total + (o.rounding || 0);
    if (paid <= 0) return;
    const pays = (o.payments || []).filter(p => Number(p.amount) > 0);
    const sum = l => Math.min(paid, l.reduce((s, p) => s + Math.round(Number(p.amount)), 0));
    const comp = sum(pays.filter(p => p.method === 'compliment'));
    const promo = sum(pays.filter(p => p.method === 'voucher' && p.ref && t.db.val('SELECT kind FROM gift_cards WHERE code = ?', normCode(p.ref)) === 'promo'));
    if (!comp && !promo) return;
    const sp = Money.split(o, o.totals), f = comp / paid;
    const items = o.items.filter(i => i.status !== 'void');
    const list = [];
    const add = (dept, kind, amount) => { if (amount) list.push({ dept, kind, amount }); };
    const promoBook = Math.round(promo * sp.book.total / paid);
    for (const k of ['book', 'cafe']) {
        add(k, 'promo', k === 'book' ? promoBook : promo - promoBook);
        if (!comp) continue;
        const mine = items.filter(i => (i.dept === 'book') === (k === 'book'));
        const cost = l => l.reduce((s, i) => s + (costByItem.get(i.id) || 0), 0);
        add(k, 'comp_rev', Math.round((sp[k].total - sp[k].tax) * f));
        add(k, 'comp_tax', Math.round(sp[k].tax * f));
        add(k, 'comp_cost', Math.round(cost(mine.filter(i => !i.consign)) * f));
        add(k, 'comp_consign', Math.round(cost(mine.filter(i => i.consign)) * f));
    }
    for (const e of list) addEntry(t, { ...e, outlet_id: o.outlet_id, business_date: o.business_date, ref: o.order_no });
    if (list.length) o.pnl = list;
}

/** Refund penuh: balik catatan di atas; bahan kafe tidak kembali ke stok, jadi HPP-nya tetap beban. */
export function entriesOnRefund(t, o, costByItem) {
    const base = { outlet_id: o.outlet_id, business_date: o.refund_date, ref: o.order_no };
    for (const e of o.pnl || []) addEntry(t, { ...base, dept: e.dept, kind: e.kind, amount: -e.amount });
    const used = o.items.filter(i => i.status !== 'void' && i.dept !== 'book').reduce((s, i) => s + (costByItem.get(i.id) || 0), 0);
    addEntry(t, { ...base, dept: 'cafe', kind: 'refund_cost', amount: used });
}

/**
 * Buku titipan hilang/rusak (diff < 0) → beban sebesar hak penitip. Ditemukan lagi (diff > 0) → membalik kerugian yang
 * pernah dicatat untuk judul & outlet itu saja; stok awal/kelebihan lain tidak pernah dianggap laba.
 */
export function consignStockDiff(t, { outlet_id, product, supplier, diff, ref }) {
    if (!product || product.ownership !== 'consign' || !diff) return;
    const base = { outlet_id, business_date: outletToday(t, outlet_id), dept: 'book', kind: 'consign_loss', product_id: product.id, ref };
    if (diff < 0) {
        const unit = consignShare(consignConfig(product, supplier), { qty: 1, gross: product.price, net: product.price }).supplier_share;
        addEntry(t, { ...base, amount: unit * -diff, qty: -diff });
        return;
    }
    const open = t.db.one("SELECT COALESCE(SUM(qty), 0) AS qty, COALESCE(SUM(amount), 0) AS amount FROM pnl_entries WHERE product_id = ? AND outlet_id = ? AND kind = 'consign_loss'", product.id, outlet_id);
    const back = Math.min(diff, open.qty);
    if (back > 0) addEntry(t, { ...base, amount: -Math.round(open.amount * back / open.qty), qty: -back });
}

/** Jumlah per departemen & jenis untuk Laba-Rugi. */
export function entryTotals(t, r) {
    const out = { book: {}, cafe: {} };
    for (const x of t.db.all(`SELECT dept, kind, SUM(amount) AS amount FROM pnl_entries WHERE business_date BETWEEN ? AND ? AND outlet_id IN (${r.ph}) GROUP BY dept, kind`, r.from, r.to, ...r.ids)) out[x.dept][x.kind] = x.amount;
    return out;
}
