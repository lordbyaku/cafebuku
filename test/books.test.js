import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../public/js/shared/money.js';
import '../public/js/shared/order-ops.js';
import '../public/js/shared/retail.js';
import { consignShare, consignConfig } from '../src/tenant/consign.js';

const { Money, OrderOps, Retail } = globalThis;
const outlet = { tax_rate: 10, service_rate: 5, tax_on_service: true, tax_inclusive: false, cash_rounding: 0, retail_tax_rate: 11 };
const cafe = (id, price, qty = 1, x = {}) => ({ id, name: 'Kopi ' + id, price, qty, station: 'Bar', dept: 'cafe', ...x });
const book = (id, price, qty = 1, x = {}) => ({ id, name: 'Buku ' + id, price, qty, product_id: 1, dept: 'book', taxable: false, station: 'Ritel', ...x });

test('calc: service & pajak resto hanya untuk kafe; buku bebas pajak', () => {
    const t = Money.calc({ type: 'dine_in', items: [cafe('a', 30000), book('b', 100000)] }, outlet);
    assert.equal(t.subtotal, 130000);
    assert.equal(t.service, 1500);          // 5% × 30.000
    assert.equal(t.tax_cafe, 3150);          // 10% × (30.000 + 1.500)
    assert.equal(t.tax_book, 0);
    assert.equal(t.total, 130000 + 1500 + 3150);
});

test('calc: ATK kena PPN ritel', () => {
    const t = Money.calc({ type: 'take_away', items: [book('p', 10000, 2, { taxable: true })] }, outlet);
    assert.equal(t.tax_book, 2200);
    assert.equal(t.total, 22200);
});

test('split: satu bill dibagi per departemen tanpa selisih (diskon bill & pembulatan)', () => {
    const o = { type: 'dine_in', items: [cafe('a', 27500), cafe('b', 18000, 2), book('c', 89000), book('d', 45000, 1, { taxable: true })], discount: { type: 'percent', value: 10, name: 'Member' } };
    const cfg = { ...outlet, cash_rounding: 500 };
    const tt = Money.calc(o, cfg);
    const sp = Money.split(o, tt);
    assert.equal(sp.book.total + sp.cafe.total, tt.total);
    assert.equal(sp.book.order_discount + sp.cafe.order_discount, tt.order_discount);
    assert.equal(sp.book.tax + sp.cafe.tax, tt.tax);
    assert.equal(sp.cafe.service, tt.service);
    assert.equal(sp.book.service, 0);
    // jumlah neto per baris = neto departemen
    const sumLines = ids => ids.reduce((s, id) => s + sp.lines[id], 0);
    assert.equal(sumLines(['c', 'd']), sp.book.net);
    assert.equal(sumLines(['a', 'b']), sp.cafe.net);
});

test('split: bill hanya buku', () => {
    const o = { type: 'take_away', items: [book('x', 75000, 3)] };
    const tt = Money.calc(o, outlet);
    const sp = Money.split(o, tt);
    assert.equal(sp.book.total, tt.total);
    assert.equal(sp.cafe.total, 0);
    assert.equal(sp.cafe.items, 0);
});

test('order-ops: item produk ditandai departemen buku', () => {
    const o = OrderOps.apply(null, { type: 'order.open', payload: { id: 'o1', order_no: 'A-1', outlet_id: 1, type: 'take_away', channel: 'take_away' } }, { at: 1 });
    const n = OrderOps.apply(o, { type: 'order.add_items', payload: { items: [{ id: 'i1', name: 'Novel', price: 89000, qty: 1, product_id: 7, barcode: '9786020000000', taxable: false }, { id: 'i2', name: 'Latte', price: 28000, qty: 1, menu_id: 3 }] } }, { at: 2 });
    assert.equal(n.items[0].dept, 'book');
    assert.equal(n.items[0].product_id, 7);
    assert.equal(n.items[1].dept, 'cafe');
    assert.ok(OrderOps.ONLINE_ONLY.includes('order.return'));
});

test('konsinyasi: tiga skema & mode diskon, hak supplier + komisi toko = neto', () => {
    const line = { qty: 2, gross: 200000, net: 180000 };
    let r = consignShare({ scheme: 'percent_revenue', value: 70, mode: 'store' }, line);
    assert.deepEqual(r, { supplier_share: 140000, store_commission: 40000 });
    r = consignShare({ scheme: 'percent_revenue', value: 70, mode: 'proportional' }, line);
    assert.deepEqual(r, { supplier_share: 126000, store_commission: 54000 });
    r = consignShare({ scheme: 'fixed_fee', value: 25000, mode: 'store' }, line);
    assert.deepEqual(r, { supplier_share: 150000, store_commission: 30000 });
    r = consignShare({ scheme: 'net_price', value: 65000, mode: 'store' }, line);
    assert.deepEqual(r, { supplier_share: 130000, store_commission: 50000 });
    // fee melebihi harga → hak supplier tidak negatif
    r = consignShare({ scheme: 'fixed_fee', value: 150000, mode: 'store' }, line);
    assert.equal(r.supplier_share, 0);
    const cfg = consignConfig({ consign_scheme: null }, { consign_scheme: 'net_price', consign_value: 40000, discount_mode: 'proportional' });
    assert.deepEqual(cfg, { scheme: 'net_price', value: 40000, mode: 'proportional' });
    assert.deepEqual(consignConfig({ consign_scheme: 'fixed_fee', consign_value: 5000 }, { consign_scheme: 'percent_revenue', consign_value: 70 }), { scheme: 'fixed_fee', value: 5000, mode: 'store' });
});

test('retail: ISBN-10 → ISBN-13, validasi digit cek, kode internal awalan 20', () => {
    assert.equal(Retail.isbn13('0-306-40615-2'), '9780306406157');
    assert.equal(Retail.isbn13('978-0-306-40615-7'), '9780306406157');
    assert.equal(Retail.isbn13('9780306406158'), '');
    const c = Retail.internalCode(42);
    assert.equal(c.length, 13);
    assert.ok(c.startsWith('20'));
    assert.equal(Retail.isbn13(c), c);
});

test('retail: promo terbesar menang, sesuai tanggal & outlet; harga coret', () => {
    const p = { price: 100000, compare_price: null, publisher: 'Penerbit Senja', category_id: 2, author: 'A', supplier_id: 5 };
    const rules = [
        { id: 1, name: 'Senja 20%', scope: 'publisher', target: 'penerbit senja', pct: 20, start_date: '2026-12-01', end_date: '2026-12-31', outlet_ids: [] },
        { id: 2, name: 'Fiksi 10%', scope: 'category', target: '2', pct: 10, outlet_ids: [] },
        { id: 3, name: 'Cabang 2 30%', scope: 'all', pct: 30, outlet_ids: [2] }
    ];
    let r = Retail.priceOf(p, rules, 1, '2026-12-05');
    assert.equal(r.price, 80000);
    assert.equal(r.list_price, 100000);
    assert.equal(r.rule.id, 1);
    r = Retail.priceOf(p, rules, 1, '2027-01-02');
    assert.equal(r.price, 90000);
    r = Retail.priceOf(p, rules, 2, '2027-01-02');
    assert.equal(r.price, 70000);
    r = Retail.priceOf({ ...p, outlet_price: 95000, compare_price: 120000 }, [], 1, '2026-12-05');
    assert.deepEqual([r.price, r.list_price], [95000, 120000]);
});
