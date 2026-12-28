// Pesanan website: batas waktu bayar & pelepasan stok, memakai skema database asli (node:sqlite) dengan jam yang dimajukan.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { MIGRATIONS } from '../src/tenant/schema.js';
import { DB } from '../src/tenant/base.js';
import { registerWebshop, webConfig } from '../src/tenant/webshop.js';
import { demoTick } from '../src/tenant/demo.js';
import { PAGES, activeBanners, renderText } from '../src/lib/shop-look.js';

const HOUR = 3600000, T0 = Date.parse('2026-12-20T03:00:00Z');
const routes = new Map();
registerWebshop({ on: (m, p, h) => routes.set(m + ' ' + p, h) });
const OWNER = { kind: 'user', role: 'owner', user_id: 1, name: 'Pemilik', outlet_ids: null };

function shop() {
    const sql = new DatabaseSync(':memory:');
    const db = new DB({
        exec(q, ...p) {
            if (!p.length && /;\s*\S/.test(q)) { sql.exec(q); return { toArray: () => [] }; }
            const rows = sql.prepare(q).all(...p);
            return { toArray: () => rows };
        }
    });
    db.exec('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT) WITHOUT ROWID');
    for (const m of MIGRATIONS) sql.exec(m);
    const events = [];
    let depth = 0;
    const transactionSync = fn => {
        const n = 'sp' + depth++;
        sql.exec('SAVEPOINT ' + n);
        try { const r = fn(); sql.exec('RELEASE ' + n); return r; }
        catch (e) { sql.exec(`ROLLBACK TO ${n}; RELEASE ${n}`); throw e; }
        finally { depth--; }
    };
    const t = { db, env: {}, ctx: { storage: { transactionSync } }, broadcast: (o, type, d) => events.push({ type, ...d }) };
    db.setMeta('tenant_id', 1);
    db.setMeta('features', { webshop: true });
    db.insert('outlets', { id: 1, code: 'UTM', name: 'Toko Utama', created_at: T0 });
    db.insert('products', { id: 1, name: 'Buku Uji', price: 50000, cost: 30000, created_at: T0, updated_at: T0 });
    db.insert('product_stock', { outlet_id: 1, product_id: 1, qty: 3, updated_at: T0 });
    db.setMeta('webshop', { ...webConfig(t), open: true, wa: '6281200001111', pay_gateway: true, banks: [{ bank: 'BCA', number: '1', holder: 'Uji' }], hold_hours: 24 });
    const call = async (key, body = {}, params = {}, a = { kind: 'system' }) => {
        const r = await routes.get(key)(t, new Request('http://x', { method: 'POST', body: JSON.stringify(body) }), a, params, new URL('http://x/'));
        return r instanceof Response ? r.json() : r;
    };
    let n = 0;
    return {
        t, call, events,
        order: async (qty = 2, pay_method = 'transfer') => (await call('POST /internal/shop/orders', {
            client_key: 'kunci-uji-pesanan-' + ++n, items: [{ id: 1, qty }], expected_total: qty * 50000, name: 'Pembeli Uji', phone: '08123456789', delivery: 'pickup', pay_method
        })).order,
        stock: () => ({ ...db.one('SELECT qty, reserved FROM product_stock WHERE product_id = 1') }),
        row: o => db.one('SELECT * FROM web_orders WHERE token = ?', o.token)
    };
}
const clock = f => async () => {
    mock.timers.enable({ apis: ['Date'], now: T0 });
    try { await f(ms => mock.timers.setTime(ms)); } finally { mock.timers.reset(); }
};

test('website: pesanan tidak dibayar kedaluwarsa tepat setelah batas waktu dan stoknya lepas sekali', clock(async set => {
    const s = shop(), o = await s.order();
    assert.deepEqual(s.stock(), { qty: 3, reserved: 2 });
    set(T0 + 24 * HOUR - 1000);
    assert.equal((await s.call('POST /internal/shop/tick')).expired, 0);
    assert.equal(s.stock().reserved, 2);
    set(T0 + 24 * HOUR + 1000);
    assert.equal((await s.call('POST /internal/shop/tick')).expired, 1);
    assert.deepEqual(s.stock(), { qty: 3, reserved: 0 });
    assert.equal(s.row(o).status, 'expired');
    assert.equal((await s.call('POST /internal/shop/tick')).expired, 0);
    assert.equal(s.stock().reserved, 0);
}));

test('website: bukti yang sudah dikirim tidak ikut kedaluwarsa; bukti ditolak memberi waktu baru', clock(async set => {
    const s = shop(), o = await s.order();
    await s.call('POST /internal/shop/orders/:token/proof', { proof_id: 'bukti-uji-0123456789-abc' }, { token: o.token });
    set(T0 + 72 * HOUR);
    assert.equal((await s.call('POST /internal/shop/tick')).expired, 0);
    assert.equal(s.stock().reserved, 2);
    await s.call('POST /web-orders/:id/reject-proof', { reason: 'Nominal kurang' }, { id: s.row(o).id }, OWNER);
    set(T0 + 95 * HOUR);
    assert.equal((await s.call('POST /internal/shop/tick')).expired, 0);
    set(T0 + 97 * HOUR);
    assert.equal((await s.call('POST /internal/shop/tick')).expired, 1);
    assert.equal(s.stock().reserved, 0);
}));

test('website: pembayaran online ditahan paling lama 2 jam; uang yang telat masuk tetap jadi penjualan', clock(async set => {
    const s = shop(), o = await s.order(2, 'gateway');
    set(T0 + 2 * HOUR + 1000);
    assert.equal((await s.call('POST /internal/shop/tick')).expired, 1);
    await s.call('POST /internal/shop/gateway', { doc_no: o.doc_no, amount: o.total, ref: 'trx-1' });
    assert.equal(s.row(o).status, 'paid');
    assert.deepEqual(s.stock(), { qty: 1, reserved: 0 });
    await s.call('POST /internal/shop/gateway', { doc_no: o.doc_no, amount: o.total, ref: 'trx-1' });
    assert.deepEqual(s.stock(), { qty: 1, reserved: 0 }, 'notifikasi ganda tidak menjual dua kali');
}));

test('website: transfer telat dikonfirmasi staf hanya bila stok masih cukup', clock(async set => {
    const s = shop(), a = await s.order(2);
    set(T0 + 25 * HOUR);
    const b = await s.order(2); // membuat pesanan juga melepas yang kedaluwarsa
    assert.equal(s.row(a).status, 'expired');
    assert.deepEqual(s.stock(), { qty: 3, reserved: 2 });
    await assert.rejects(s.call('POST /web-orders/:id/confirm', {}, { id: s.row(a).id }, OWNER), /Stok "Buku Uji" tinggal 1/);
    assert.deepEqual(s.stock(), { qty: 3, reserved: 2 });
    await s.call('POST /internal/shop/orders/:token/cancel', {}, { token: b.token });
    await s.call('POST /web-orders/:id/confirm', {}, { id: s.row(a).id }, OWNER);
    assert.equal(s.row(a).status, 'paid');
    assert.deepEqual(s.stock(), { qty: 1, reserved: 0 });
}));

test('tampilan website: tersimpan terpisah, dikirim ke website, isian salah ditolak', async () => {
    const s = shop();
    const put = b => s.call('PUT /web-shop/look', b, {}, OWNER);
    const d = await put({ theme: 'senja', hero_title: 'Halo', tagline: 'Kalimat', banners: [{ title: 'Promo', link: '/katalog', start: '2026-12-01', end: '2026-12-31' }], picks: { title: '', ids: [1, 1, 999] }, pages: { retur: 'Teks **baru**', privasi: PAGES.privasi.text } });
    assert.deepEqual(d.look.picks.ids, [1, 999]);
    assert.deepEqual(d.picks.map(p => [p.id, p.shown]), [[1, true]], 'buku yang sudah tidak ada tidak ditampilkan di editor');
    assert.equal(d.look.pages.privasi, '', 'sama dengan bawaan disimpan kosong');
    const pub = (await s.call('GET /internal/shop/config')).config;
    assert.equal(pub.look.theme, 'senja');
    assert.equal(pub.tagline, 'Kalimat');
    assert.equal(pub.open, true, 'pengaturan toko lain tidak berubah');
    await assert.rejects(put({ theme: 'x' }), /Tema/);
    await assert.rejects(put({ banners: [{ title: '' }] }), /judul wajib/);
    for (const link of ['javascript:alert(1)', '//jahat.com', 'http://x.com', '/\\jahat.com']) await assert.rejects(put({ banners: [{ title: 'A', link }] }), /link harus/);
    await assert.rejects(put({ banners: [{ title: 'A', start: '2026-12-31', end: '2026-12-01' }] }), /lebih awal/);
    await assert.rejects(put({ banners: [{ title: 'A', start: '2026-02-31' }] }), /tanggal tidak valid/);
    await assert.rejects(s.call('PUT /web-shop/look', { theme: 'kertas' }, {}, { ...OWNER, role: 'manager' }), /pemilik/);
    assert.equal((await s.call('GET /web-shop/look', {}, {}, OWNER)).look.theme, 'senja');
});

test('tampilan website: jadwal banner & teks halaman aman dari HTML', () => {
    const list = [{ on: true, start: '2026-12-10', end: '2026-12-20' }, { on: false }, { on: true, start: '', end: '' }];
    assert.deepEqual(['2026-12-09', '2026-12-10', '2026-12-20', '2026-12-21'].map(d => activeBanners(list, d).length), [1, 2, 2, 1]);
    assert.equal(renderText('<img onerror=x>\n\n## Judul\n- a\n- **b**\n1. c\nd {wa} {x}', { wa: '<a>W</a>' }), '<p>&lt;img onerror=x&gt;</p><h2>Judul</h2><ul><li>a</li><li><b>b</b></li></ul><ol><li>c</li></ol><p>d <a>W</a> {x}</p>');
    assert.equal(renderText('Lihat https://a.id/x?a=1&b=2. "https://b.id"'), '<p>Lihat <a href="https://a.id/x?a=1&amp;b=2" rel="noopener">https://a.id/x?a=1&amp;b=2</a>. &quot;<a href="https://b.id" rel="noopener">https://b.id</a>&quot;</p>');
});

test('migrasi supplier: departemen ditebak dari pemakaian lama', () => {
    const sql = new DatabaseSync(':memory:');
    sql.exec('CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT) WITHOUT ROWID');
    const at = MIGRATIONS.findIndex(m => m.includes('ALTER TABLE suppliers ADD COLUMN dept'));
    for (const m of MIGRATIONS.slice(0, at)) sql.exec(m);
    sql.exec(`INSERT INTO suppliers (id, name, kind) VALUES (1,'penerbit','regular'),(2,'kopi','regular'),(3,'dua','regular'),(4,'baru','regular'),(5,'titip','consign');
        INSERT INTO products (id, name, price, supplier_id, created_at, updated_at) VALUES (1,'a',1,1,0,0),(2,'b',1,3,0,0);
        INSERT INTO stock_moves (outlet_id, type, ref, items, created_at) VALUES (1,'purchase','supplier:2','[]',0),(1,'purchase','supplier:3','[]',0),(1,'transfer','to:4','[]',0);`);
    for (const m of MIGRATIONS.slice(at)) sql.exec(m);
    assert.deepEqual(sql.prepare('SELECT dept FROM suppliers ORDER BY id').all().map(r => r.dept), ['book', 'cafe', 'both', 'both', 'book']);
});

test('usaha demo: supplier kafe ditambahkan sekali, usaha biasa tidak tersentuh', async () => {
    const { t } = shop(), n = () => t.db.val("SELECT COUNT(*) FROM suppliers WHERE dept = 'cafe'");
    t.db.insert('ingredients', { name: 'Kopi', unit: 'gr' });
    await demoTick(t, { until: 5 });
    assert.equal(n(), 0);
    t.db.setMeta('demo_daily', { enabled: true, cursor: 10 });
    await demoTick(t, { until: 5 });
    assert.equal(n(), 5);
    t.db.exec('DELETE FROM suppliers');
    await demoTick(t, { until: 5 });
    assert.equal(n(), 0);
});
