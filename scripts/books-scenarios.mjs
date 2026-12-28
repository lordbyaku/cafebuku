// Skenario Toko Buku & Kafe: satu bill dua departemen, stok per judul, pembelian (PO → terima sebagian → HPP rata-rata),
// transfer antar cabang, retur/tukar barang, refund, opname, konsinyasi, biaya & laba-rugi, offline minus, keamanan multi-cabang.
// Jalankan terhadap server LOKAL dengan database baru: `npm run dev` lalu `node scripts/books-scenarios.mjs http://localhost:8787`.
import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import '../public/js/shared/money.js';
import '../public/js/shared/order-ops.js';

const { Money } = globalThis;
const BASE = process.argv[2] || 'http://localhost:8787';
if (!/localhost|127\.0\.0\.1/.test(BASE)) { console.error('Hanya untuk server lokal.'); process.exit(1); }

const results = [], server500 = [];
let current = '';
async function t(name, fn) {
    current = name;
    try { await fn(); results.push({ name, ok: true }); process.stdout.write('.'); }
    catch (e) { results.push({ name, ok: false, err: e.message.split('\n').slice(0, 4).join(' ') }); process.stdout.write('F'); }
}
async function call(method, path, body, headers = {}) {
    const res = await fetch(BASE + '/api' + path, { method, headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    let data; try { data = JSON.parse(text); } catch { data = { raw: text.slice(0, 200) }; }
    if (res.status >= 500) server500.push(`[${current}] ${method} ${path} → ${res.status} ${text.slice(0, 200)}`);
    return { status: res.status, data };
}
async function ok(method, path, body, headers) {
    const r = await call(method, path, body, headers);
    if (r.status >= 400) throw new Error(`${method} ${path} → ${r.status} ${JSON.stringify(r.data)}`);
    return r.data;
}
async function fail(method, path, body, headers, status) {
    const r = await call(method, path, body, headers);
    if (r.status < 400 || (status && r.status !== status)) throw new Error(`${method} ${path} diharapkan gagal ${status || ''}, dapat ${r.status} ${JSON.stringify(r.data).slice(0, 160)}`);
    return r.data;
}
const op = (type, order_id, payload = {}, extra = {}) => ({ op_id: randomUUID(), type, order_id, payload, at: Date.now(), ...extra });
async function one(H, o) { return (await ok('POST', '/t/ops', { ops: [o] }, H)).results[0]; }
const expectOk = (r, m = '') => { if (!r.ok) throw new Error(`${m} diharapkan OK, dapat ${r.code}: ${r.error}`); return r; };
const expectCode = (r, code, m = '') => { if (r.ok || r.code !== code) throw new Error(`${m} diharapkan ${code}, dapat ${r.ok ? 'OK' : r.code + ': ' + r.error}`); return r; };


// ---------------------------------------------------------------- admin lokal (superadmin) — outlet baru hanya dari admin
async function localAdmin(call) {
    const vars = readFileSync('.dev.vars', 'utf8');
    const adminEmail = (((vars.match(/^SUPERADMIN_EMAILS=(.*)$/m) || [])[1] || '').split(',')[0] || '').trim();
    if (!adminEmail) throw new Error('Isi SUPERADMIN_EMAILS di .dev.vars (email admin uji lokal)');
    const adminPw = randomBytes(12).toString('base64url');
    const r = spawnSync(process.execPath, ['scripts/superadmin.mjs', adminEmail, '--local'], { input: `Admin Uji\n${adminPw}\n${adminPw}\n`, encoding: 'utf8' });
    if (r.status !== 0) throw new Error('Gagal membuat admin lokal: ' + (r.stderr || r.stdout).slice(-300));
    const login = await call('POST', '/auth/login', { email: adminEmail, password: adminPw });
    return { authorization: 'Bearer ' + (login.data ? login.data.access_token : login.access_token) };
}

// ---------------------------------------------------------------- penyiapan (satu pemilik)
const stamp = Date.now();
const email = `pemilik+${stamp}@contoh.id`;
console.log(`Skenario Buku & Cafe → ${BASE}\n`);
let reg = await call('POST', '/auth/register', { accept_terms: true, business_name: 'Toko Buku & Kafe Uji', owner_name: 'Pemilik', email, password: 'rahasia123', outlet_name: 'Toko Utama' });
if (reg.status === 403 && reg.data.code === 'registration_closed') {
    console.error('Database lokal sudah berisi usaha. Hapus .wrangler/state lalu jalankan ulang untuk skenario bersih.');
    process.exit(1);
}
assert.equal(reg.status, 201, JSON.stringify(reg.data));
const U = { authorization: 'Bearer ' + reg.data.access_token };

await t('A1 pendaftaran kedua ditolak (satu pemilik), lisensi aktif tanpa batas outlet', async () => {
    const r = await call('POST', '/auth/register', { accept_terms: true, business_name: 'Lain', owner_name: 'X', email: `x+${stamp}@contoh.id`, password: 'rahasia123' });
    assert.equal(r.status, 403);
    assert.equal(r.data.code, 'registration_closed');
    const me = await ok('GET', '/auth/me', null, U);
    assert.equal(me.tenant.license.state, 'active');
    assert.ok(me.tenant.license.max_outlets >= 100);
});

let meta = await ok('GET', '/t/meta', null, U);
const o1 = meta.outlets[0];
await ok('PATCH', `/t/outlets/${o1.id}`, { service_rate: 5, tax_rate: 10, tax_on_service: true, tax_inclusive: false, cash_rounding: 0, retail_tax_rate: 11, has_books: true, has_cafe: true }, U);
// outlet baru hanya dari admin: pemilik ditolak, admin membuat lewat panel admin, pemilik melengkapi pengaturannya
const A = await localAdmin(call);
const tid = (await ok('GET', '/auth/me', null, U)).tenant.id;
await t('A2 pemilik tidak bisa membuat/menonaktifkan outlet; admin bisa', async () => {
    const r = await call('POST', '/t/outlets', { name: 'Coba', has_books: true }, U);
    assert.equal(r.status, 403); assert.equal(r.data.code, 'admin_only');
    assert.equal((await call('PATCH', `/t/outlets/${o1.id}`, { is_active: false }, U)).data.code, 'admin_only');
    assert.equal((await call('POST', `/admin/tenants/${tid}/outlets`, { name: 'X', has_books: true }, U)).status, 403, 'pemilik bukan admin');
});
const o2 = (await ok('POST', `/admin/tenants/${tid}/outlets`, { name: 'Cabang 1', code: 'CB1', has_books: true, has_cafe: false }, A)).item;
await ok('PATCH', `/t/outlets/${o2.id}`, { tax_rate: 0, service_rate: 0, retail_tax_rate: 11 }, U);
meta = await ok('GET', '/t/meta', null, U);
const pc = name => meta.product_categories.find(c => c.name === name);
const catDrink = meta.categories.find(c => c.station === 'Bar');
const mLatte = (await ok('POST', '/t/menus', { name: 'Kafe Latte', price: 28000, category_id: catDrink.id }, U)).item;

const supOwned = (await ok('POST', '/t/suppliers', { name: 'Distributor Nusantara', pay_terms: 30 }, U)).item;
const supConsign = (await ok('POST', '/t/suppliers', { name: 'Penulis Indie', kind: 'consign', consign_scheme: 'percent_revenue', consign_value: 70, discount_mode: 'store' }, U)).item;
const supNet = (await ok('POST', '/t/suppliers', { name: 'Penerbit Kecil', kind: 'consign', consign_scheme: 'net_price', consign_value: 40000 }, U)).item;

const prod = async (b) => (await ok('POST', '/t/products', b, U)).item;
const pNovel = await prod({ name: 'Laut Senja', isbn: '978-0-306-40615-7', author: 'R. Andika', publisher: 'Penerbit Senja', category_id: pc('Fiksi').id, price: 89000, cost: 0 });
const pKomik = await prod({ name: 'Petualang Kecil 1', author: 'Tim Kreatif', publisher: 'Penerbit Senja', category_id: pc('Komik').id, price: 45000 });
const pPena = await prod({ name: 'Pulpen Gel Hitam', kind: 'merch', category_id: pc('Alat Tulis').id, price: 8000, taxable: true });
const pIndie = await prod({ name: 'Puisi Kota Hujan', author: 'Penulis Indie', publisher: 'Mandiri', category_id: pc('Fiksi').id, price: 60000, ownership: 'consign', supplier_id: supConsign.id });
const pNet = await prod({ name: 'Resep Rumahan', publisher: 'Penerbit Kecil', category_id: pc('Nonfiksi').id, price: 55000, ownership: 'consign', supplier_id: supNet.id });

const staff = async (name, role, pin, outlets) => (await ok('POST', '/t/staff', { name, role, pin, outlet_ids: outlets }, U)).item;
const sKasir1 = await staff('Kasir Utama', 'cashier', '1111', [o1.id]);
const sKasir2 = await staff('Kasir Cabang', 'cashier', '2222', [o2.id]);
const sMgr2 = await staff('Manajer Cabang', 'manager', '654321', [o2.id]);
const sMgr1 = await staff('Manajer Utama', 'manager', '765432', [o1.id]);
const APV = { approval: { staff_id: sMgr1.id, pin: '765432' } };
async function device(outlet, name) {
    const code = await ok('POST', '/t/pair-codes', { outlet_id: outlet.id, type: 'pos', name }, U);
    const p = await ok('POST', '/auth/pair', { code: code.code });
    return { H: { authorization: 'Bearer ' + p.access_token } };
}
async function staffH(dev, s, pin) { const r = await ok('POST', '/t/staff-login', { staff_id: s.id, pin }, dev.H); return { ...dev.H, 'x-staff-token': r.staff_token }; }
const d1 = await device(o1, 'Kasir Utama'), d2 = await device(o2, 'Kasir Cabang');
const K1 = await staffH(d1, sKasir1, '1111'), K2 = await staffH(d2, sKasir2, '2222');
const sh1 = randomUUID(), sh2 = randomUUID();
expectOk(await one(K1, op('shift.open', null, { shift_id: sh1, opening_cash: 500000 })));
expectOk(await one(K2, op('shift.open', null, { shift_id: sh2, opening_cash: 300000 })));

const stockOf = async (pid, outlet) => (await ok('GET', `/t/products/${pid}`, null, U)).stock.find(s => s.outlet_id === outlet).qty;
const prodCost = async pid => (await ok('GET', `/t/products/${pid}`, null, U)).item.cost;

// ---------------------------------------------------------------- pembelian
let po;
await t('B1 PO → terima sebagian → terima sisa: stok, HPP rata-rata, hutang & status PO', async () => {
    po = (await ok('POST', '/t/stock-docs/po', { outlet_id: o1.id, supplier_id: supOwned.id, items: [{ product_id: pNovel.id, qty: 20, cost: 60000 }, { product_id: pKomik.id, qty: 30, cost: 30000 }, { product_id: pPena.id, qty: 100, cost: 4000 }] }, U)).item;
    assert.equal(po.status, 'ordered');
    const g1 = await ok('POST', '/t/stock-docs/grn', { po_id: po.id, invoice_no: 'INV-1', items: [{ product_id: pNovel.id, qty: 10, cost: 60000 }, { product_id: pKomik.id, qty: 30, cost: 30000 }, { product_id: pPena.id, qty: 100, cost: 4000 }] }, U);
    assert.equal(g1.po.status, 'partial');
    assert.equal(g1.item.total, 10 * 60000 + 30 * 30000 + 100 * 4000);
    await fail('POST', '/t/stock-docs/grn', { po_id: po.id, items: [{ product_id: pNovel.id, qty: 11, cost: 60000 }] }, U, 400); // melebihi sisa PO
    const g2 = await ok('POST', '/t/stock-docs/grn', { po_id: po.id, items: [{ product_id: pNovel.id, qty: 10, cost: 66000 }] }, U);
    assert.equal(g2.po.status, 'received');
    assert.equal(await stockOf(pNovel.id, o1.id), 20);
    assert.equal(await prodCost(pNovel.id), 63000); // (10×60.000 + 10×66.000) / 20
    const pay = await ok('GET', '/t/payables', null, U);
    assert.equal(pay.items.find(x => x.id === supOwned.id).balance, 10 * 60000 + 30 * 30000 + 100 * 4000 + 10 * 66000);
});
await t('B2 penerimaan konsinyasi: stok masuk tanpa hutang & tanpa mengubah HPP; barang beda status ditolak', async () => {
    const g = await ok('POST', '/t/stock-docs/grn', { outlet_id: o1.id, supplier_id: supConsign.id, ownership: 'consign', items: [{ product_id: pIndie.id, qty: 15, cost: 0 }] }, U);
    assert.equal(g.item.total, 0);
    await ok('POST', '/t/stock-docs/grn', { outlet_id: o1.id, supplier_id: supNet.id, ownership: 'consign', items: [{ product_id: pNet.id, qty: 10 }] }, U);
    await fail('POST', '/t/stock-docs/grn', { outlet_id: o1.id, supplier_id: supConsign.id, ownership: 'consign', items: [{ product_id: pNovel.id, qty: 1 }] }, U, 400);
    await fail('POST', '/t/stock-docs/grn', { outlet_id: o1.id, supplier_id: supConsign.id, ownership: 'consign', items: [{ product_id: pNet.id, qty: 1 }] }, U, 400); // titipan supplier lain
    assert.equal(await stockOf(pIndie.id, o1.id), 15);
});

// ---------------------------------------------------------------- transaksi satu bill dua departemen
let mixed;
await t('C1 satu bill buku + kafe: pajak/service per departemen, stok berkurang, tiket dapur hanya kafe', async () => {
    const id = randomUUID();
    expectOk(await one(K1, op('order.open', id, { id, order_no: 'U-1', channel: 'dine_in', guests: 1 })));
    const r = expectOk(await one(K1, op('order.add_items', id, { items: [
        { id: randomUUID(), product_id: pNovel.id, name: 'x', price: 1, qty: 2 },
        { id: randomUUID(), product_id: pPena.id, name: 'x', price: 1, qty: 3 },
        { id: randomUUID(), product_id: pIndie.id, name: 'x', price: 1, qty: 1 },
        { id: randomUUID(), menu_id: mLatte.id, name: 'Kafe Latte', price: 28000, qty: 2 }
    ] })));
    const o = r.order;
    const novel = o.items.find(i => i.product_id === pNovel.id);
    assert.equal(novel.price, 89000, 'harga dari katalog, bukan tablet');
    assert.equal(novel.dept, 'book');
    const tt = o.totals;
    assert.equal(tt.service, 2800);                       // 5% × 56.000 (kafe saja)
    assert.equal(tt.tax_cafe, Math.round((56000 + 2800) * 0.1));
    assert.equal(tt.tax_book, Math.round(24000 * 0.11));  // pulpen kena PPN, buku tidak
    expectOk(await one(K1, op('order.send', id, {})));
    const paid = expectOk(await one(K1, op('order.pay', id, { payments: [{ method: 'cash', amount: tt.total + 100000 }], shift_id: sh1 })));
    mixed = paid.order;
    assert.equal(await stockOf(pNovel.id, o1.id), 18);
    assert.equal(await stockOf(pPena.id, o1.id), 97);
    const tickets = await ok('GET', `/t/tickets?outlet=${o1.id}`, null, U);
    const mine = [...tickets.active, ...tickets.recent].filter(x => x.order_id === id);
    assert.ok(mine.length >= 1, 'tiket kafe dibuat');
    for (const tk of mine) assert.ok(tk.items.every(i => !/Laut|Pulpen|Puisi/.test(i.name)), 'buku tidak masuk tiket dapur');
});
await t('C2 laporan departemen & konsinyasi tercatat dari bill gabungan', async () => {
    const rep = await ok('GET', `/t/reports/items?outlet=${o1.id}`, null, U), byId = p => rep.items.find(x => x.product_id === p.id);
    assert.equal(byId(pNovel).category, 'Fiksi', 'buku memakai kategori katalog, bukan "Lainnya"');
    assert.equal(byId(pPena).category, 'Alat Tulis');
    assert.equal(rep.items.find(x => x.menu_id === mLatte.id).dept, 'cafe');
    assert.equal(rep.categories.reduce((n, c) => n + c.gross, 0), rep.items.reduce((n, i) => n + i.gross, 0));
    // Item Terjual: kategori & saringan bagian (nomor kategori kafe dan buku bisa sama)
    const L = q => ok('GET', `/t/reports/item-lines?outlet=${o1.id}&all=1&status=all${q}`, null, U).then(x => x.items);
    const lAll = await L(''), lBook = await L('&dept=book'), lCafe = await L('&dept=cafe');
    assert.equal(lBook.length + lCafe.length, lAll.length);
    assert.ok(lBook.length && lCafe.length && lBook.every(x => x.dept === 'book') && lCafe.every(x => x.dept === 'cafe'));
    assert.ok(lAll.filter(x => x.name === 'Laut Senja').every(x => x.category === 'Fiksi'));
    const fik = await L('&dept=book&category=' + pc('Fiksi').id);
    assert.ok(fik.length && fik.every(x => x.category === 'Fiksi'));
    assert.equal(fik.length, lAll.filter(x => x.dept === 'book' && x.category === 'Fiksi').length);
    for (const q of ['', '&dept=cafe']) assert.ok((await L(q + '&category=' + catDrink.id)).every(x => x.dept === 'cafe' && x.category === catDrink.name));
    const d = await ok('GET', `/t/reports/departments?outlet=${o1.id}`, null, U);
    const sp = Money.split(mixed, mixed.totals);
    assert.equal(d.totals.book.total, sp.book.total);
    assert.equal(d.totals.cafe.total, sp.cafe.total);
    assert.equal(d.totals.book.total + d.totals.cafe.total, mixed.totals.total);
    assert.equal(d.totals.book.consign_share, Math.round(60000 * 0.7));
    const cs = await ok('GET', '/t/consign/summary', null, U);
    const row = cs.items.find(x => x.id === supConsign.id);
    assert.equal(row.supplier_share, 42000);
    assert.equal(row.store_commission, 18000);
    assert.equal(d.totals.book.cost, 2 * 63000 + 3 * 4000 + 42000);
});
await t('C3 outlet khusus buku menolak menu kafe; stok tidak cukup ditolak saat online', async () => {
    const id = randomUUID();
    expectOk(await one(K2, op('order.open', id, { id, order_no: 'C-1', channel: 'take_away' })));
    expectCode(await one(K2, op('order.add_items', id, { items: [{ id: randomUUID(), menu_id: mLatte.id, name: 'Latte', price: 28000, qty: 1 }] })), 'dept_disabled');
    expectCode(await one(K2, op('order.add_items', id, { items: [{ id: randomUUID(), product_id: pNovel.id, name: 'x', price: 1, qty: 1 }] })), 'stock_insufficient');
    const boot = await ok('GET', '/t/bootstrap', null, K2);
    assert.equal(boot.menus.length, 0, 'cabang khusus buku tidak memuat menu kafe');
    expectOk(await one(K2, op('order.void', id, { reason: 'uji' }))).order;
});

// ---------------------------------------------------------------- transfer & keamanan multi-cabang
let tf;
await t('D1 transfer Utama → Cabang 1: dikirim (stok asal turun), diterima dengan selisih', async () => {
    tf = (await ok('POST', '/t/stock-docs/transfer', { outlet_id: o1.id, to_outlet_id: o2.id, items: [{ product_id: pNovel.id, qty: 5 }, { product_id: pKomik.id, qty: 10 }] }, U)).item;
    assert.equal(tf.status, 'sent');
    assert.equal(await stockOf(pNovel.id, o1.id), 13);
    assert.equal(await stockOf(pNovel.id, o2.id), 0, 'belum diterima');
    await fail('POST', '/t/stock-docs/transfer', { outlet_id: o1.id, to_outlet_id: o2.id, items: [{ product_id: pNovel.id, qty: 999 }] }, U, 400);
    const r = await ok('POST', `/t/stock-docs/${tf.id}/receive`, { items: [{ product_id: pNovel.id, qty: 5 }, { product_id: pKomik.id, qty: 9 }] }, U);
    assert.equal(r.item.status, 'received');
    assert.equal(r.item.data.short.length, 1);
    assert.equal(await stockOf(pKomik.id, o2.id), 9);
    await fail('POST', `/t/stock-docs/${tf.id}/receive`, {}, U, 400); // tidak bisa diterima dua kali
});
await t('D2 keamanan: kasir cabang tidak bisa menyentuh order/dokumen outlet lain; manajer cabang dibatasi outletnya', async () => {
    // order outlet utama tidak bisa dibayar/diubah dari tablet cabang
    const r = await one(K2, op('order.add_items', mixed.id, { items: [{ id: randomUUID(), product_id: pKomik.id, name: 'x', price: 1, qty: 1 }] }));
    assert.ok(!r.ok);
    // dokumen stok & katalog harga beli: kasir tidak berhak
    await fail('GET', '/t/stock-docs', null, K2, 403);
    await fail('POST', '/t/stock-docs/adjust', { outlet_id: o1.id, reason: 'x', items: [{ product_id: pNovel.id, qty: -1 }] }, K2, 403);
    await fail('GET', `/t/book-stock?outlet=${o1.id}`, null, K2, 403);
    // akun manajer (Back Office) dibatasi Cabang 1
    const mEmail = `mgr+${stamp}@contoh.id`;
    const nu = await ok('POST', '/t/users', { name: 'Manajer Cabang', email: mEmail, outlet_ids: [o2.id] }, U);
    const ml = await ok('POST', '/auth/login', { email: mEmail, password: nu.temp_password });
    const M = { authorization: 'Bearer ' + ml.access_token };
    await fail('GET', `/t/book-stock?outlet=${o1.id}`, null, M, 403);
    await fail('POST', '/t/stock-docs/transfer', { outlet_id: o1.id, to_outlet_id: o2.id, items: [{ product_id: pNovel.id, qty: 1 }] }, M, 403);
    await fail('POST', '/t/stock-docs/adjust', { outlet_id: o1.id, reason: 'x', items: [{ product_id: pNovel.id, qty: -1 }] }, M, 403);
    const docs = await ok('GET', '/t/stock-docs', null, M);
    assert.ok(docs.items.every(d => d.outlet_id === o2.id || d.to_outlet_id === o2.id), 'hanya dokumen yang melibatkan cabangnya');
    const rep = await ok('GET', '/t/reports/departments', null, M);
    assert.equal(rep.totals.cafe.total, 0, 'laporan manajer cabang tidak memuat outlet utama');
    await fail('GET', `/t/reports/departments?outlet=${o1.id}`, null, M);
    // cek stok cabang lain dari kasir: boleh (hanya jumlah)
    const av = await ok('GET', `/t/products/${pNovel.id}/availability`, null, K2);
    assert.equal(av.outlets.find(x => x.id === o1.id).qty, 13);
    // transfer yang dikirim manajer cabang: terima di cabang tujuan hanya oleh yang berhak atas tujuan
    const back = (await ok('POST', '/t/stock-docs/transfer', { outlet_id: o2.id, to_outlet_id: o1.id, items: [{ product_id: pKomik.id, qty: 1 }] }, M)).item;
    await fail('POST', `/t/stock-docs/${back.id}/receive`, {}, M, 403);
    await ok('POST', `/t/stock-docs/${back.id}/receive`, {}, U);
});

// ---------------------------------------------------------------- retur, tukar barang, refund
await t('E1 retur sebagian (kredit tukar) → dipakai bayar buku lain; stok & konsinyasi kembali', async () => {
    const indie = mixed.items.find(i => i.product_id === pIndie.id);
    const rid = 'RET' + Date.now();
    expectCode(await one(K1, op('order.return', mixed.id, { return_id: rid, items: [{ item_id: indie.id, qty: 1 }], reason: 'x', method: 'cash' })), 'approval_required', 'kasir tanpa PIN manajer');
    const r = expectOk(await one(K1, op('order.return', mixed.id, { return_id: rid, items: [{ item_id: indie.id, qty: 1 }], reason: 'Halaman rusak', method: 'exchange', ...APV })));
    assert.equal(r.return.amount, 60000);
    assert.equal(await stockOf(pIndie.id, o1.id), 15);
    const cs = await ok('GET', '/t/consign/summary', null, U);
    assert.equal((cs.items.find(x => x.id === supConsign.id) || { supplier_share: 0 }).supplier_share, 0, 'hak supplier dibatalkan');
    expectCode(await one(K1, op('order.return', mixed.id, { return_id: 'RETX' + Date.now(), items: [{ item_id: indie.id, qty: 1 }], reason: 'lagi', method: 'cash', ...APV })), 'invalid', 'retur melebihi jumlah');
    expectCode(await one(K1, op('order.refund', mixed.id, { reason: 'x', ...APV })), 'has_returns');
    // pakai kredit tukar
    const id = randomUUID();
    expectOk(await one(K1, op('order.open', id, { id, order_no: 'U-2', channel: 'take_away' })));
    const o = expectOk(await one(K1, op('order.add_items', id, { items: [{ id: randomUUID(), product_id: pKomik.id, name: 'x', price: 1, qty: 2 }] }))).order;
    expectCode(await one(K1, op('order.pay', id, { payments: [{ method: 'exchange', amount: 90000, ref: rid }], shift_id: sh1 })), 'exchange_invalid', 'melebihi kredit');
    const paid = expectOk(await one(K1, op('order.pay', id, { payments: [{ method: 'exchange', amount: 60000, ref: rid }, { method: 'cash', amount: o.totals.total - 60000 }], shift_id: sh1 }))).order;
    assert.equal(paid.status, 'paid');
    expectCode(await one(K1, op('order.pay', randomUUID(), { payments: [{ method: 'exchange', amount: 1, ref: rid }] })), 'order_not_found');
});
await t('E2 refund penuh: stok buku kembali, laporan departemen berkurang', async () => {
    const id = randomUUID();
    expectOk(await one(K1, op('order.open', id, { id, order_no: 'U-3', channel: 'take_away' })));
    const o = expectOk(await one(K1, op('order.add_items', id, { items: [{ id: randomUUID(), product_id: pNet.id, name: 'x', price: 1, qty: 2 }, { id: randomUUID(), menu_id: mLatte.id, name: 'L', price: 28000, qty: 1 }] }))).order;
    expectOk(await one(K1, op('order.pay', id, { payments: [{ method: 'qris', amount: o.totals.total }], shift_id: sh1 })));
    assert.equal(await stockOf(pNet.id, o1.id), 8);
    const before = (await ok('GET', `/t/reports/departments?outlet=${o1.id}`, null, U)).totals.book.consign_share;
    expectOk(await one(K1, op('order.refund', id, { reason: 'batal beli', ...APV })));
    assert.equal(await stockOf(pNet.id, o1.id), 10);
    const after = (await ok('GET', `/t/reports/departments?outlet=${o1.id}`, null, U)).totals.book.consign_share;
    assert.equal(before - after, 80000, 'harga titip nett 40.000 × 2 dibalik');
});

// ---------------------------------------------------------------- offline minus, opname, penyesuaian
await t('F1 penjualan offline melebihi stok diterima & ditandai konflik stok', async () => {
    const id = randomUUID(), at = Date.now() - 60000;
    const r = (await ok('POST', '/t/ops', { ops: [
        op('order.open', id, { id, order_no: 'C-OFF', channel: 'take_away' }, { offline: true, at, staff_id: sKasir2.id }),
        op('order.add_items', id, { items: [{ id: randomUUID(), product_id: pNovel.id, name: 'Laut Senja', price: 89000, qty: 7 }] }, { offline: true, at, staff_id: sKasir2.id }),
        op('order.pay', id, { payments: [{ method: 'cash', amount: 89000 * 7 }], shift_id: sh2 }, { offline: true, at, staff_id: sKasir2.id })
    ] }, K2)).results;
    r.forEach(x => expectOk(x));
    assert.equal(await stockOf(pNovel.id, o2.id), -2);
    const c = await ok('GET', '/t/reports/stock-conflicts', null, U);
    assert.ok(c.negative.some(x => x.id === pNovel.id && x.qty === -2));
    assert.ok(c.logs.length >= 1);
});
await t('F2 opname per rak: hasil hitung menggantikan stok sistem, selisih masuk kartu stok', async () => {
    const so = (await ok('POST', '/t/stock-docs/opname', { outlet_id: o2.id }, U)).item;
    await ok('PUT', `/t/stock-docs/${so.id}/counts`, { mode: 'add', counts: [{ product_id: pNovel.id, qty: 1 }, { product_id: pNovel.id, qty: 1 }] }, U);
    await ok('PUT', `/t/stock-docs/${so.id}/counts`, { mode: 'set', counts: [{ product_id: pKomik.id, qty: 7 }] }, U);
    const posted = (await ok('POST', `/t/stock-docs/${so.id}/post`, {}, U)).item;
    assert.equal(posted.status, 'posted');
    assert.equal(await stockOf(pNovel.id, o2.id), 2);
    assert.equal(await stockOf(pKomik.id, o2.id), 7);
    const moves = await ok('GET', `/t/products/${pNovel.id}/moves?outlet=${o2.id}`, null, U);
    assert.ok(moves.items.some(m => m.type === 'opname' && m.qty === 4));
});
await t('F3 penyesuaian rusak & retur ke supplier mengurangi stok; nota kredit mengurangi hutang', async () => {
    await ok('POST', '/t/stock-docs/adjust', { outlet_id: o1.id, reason: 'Rusak', items: [{ product_id: pPena.id, qty: -2 }] }, U);
    assert.equal(await stockOf(pPena.id, o1.id), 95);
    const before = (await ok('GET', '/t/payables', null, U)).items.find(x => x.id === supOwned.id).balance;
    await ok('POST', '/t/stock-docs/preturn', { outlet_id: o1.id, supplier_id: supOwned.id, reason: 'Cacat cetak', items: [{ product_id: pKomik.id, qty: 2, cost: 30000 }] }, U);
    const after = (await ok('GET', '/t/payables', null, U)).items.find(x => x.id === supOwned.id).balance;
    assert.equal(before - after, 60000);
});

// ---------------------------------------------------------------- konsinyasi settlement, biaya, laba-rugi
await t('G1 settlement konsinyasi: draf mengunci baris, bayar, baris baru masuk periode berikutnya', async () => {
    // jual titipan lagi
    const id = randomUUID();
    expectOk(await one(K1, op('order.open', id, { id, order_no: 'U-4', channel: 'take_away' })));
    const o = expectOk(await one(K1, op('order.add_items', id, { items: [{ id: randomUUID(), product_id: pIndie.id, name: 'x', price: 1, qty: 3 }] }))).order;
    expectOk(await one(K1, op('order.pay', id, { payments: [{ method: 'cash', amount: o.totals.total }], shift_id: sh1 })));
    const today = (await ok('GET', `/t/reports/departments?outlet=${o1.id}`, null, U)).to;
    const s = (await ok('POST', '/t/consign/settlements', { supplier_id: supConsign.id, to: today }, U)).item;
    assert.equal(s.total_supplier, 3 * 42000);
    await fail('POST', '/t/consign/settlements', { supplier_id: supConsign.id, to: today }, U, 400); // tidak ada lagi yang terbuka
    await ok('POST', `/t/consign/settlements/${s.id}/pay`, { note: 'Transfer BCA' }, U);
    const det = await ok('GET', `/t/consign/settlements/${s.id}`, null, U);
    assert.equal(det.item.status, 'paid');
});
await t('G2 biaya per departemen & laba-rugi terpisah konsisten', async () => {
    const today = (await ok('GET', `/t/reports/departments?outlet=${o1.id}`, null, U)).to;
    await ok('POST', '/t/expenses', { outlet_id: o1.id, dept: 'book', category: 'Gaji', amount: 100000, business_date: today }, U);
    await ok('POST', '/t/expenses', { outlet_id: o1.id, dept: 'cafe', category: 'Listrik & air', amount: 50000, business_date: today }, U);
    await ok('POST', '/t/expenses', { outlet_id: o1.id, dept: 'shared', category: 'Sewa', amount: 200000, business_date: today }, U);
    await fail('POST', '/t/expenses', { outlet_id: o2.id, dept: 'cafe', category: 'Gaji', amount: 1, business_date: today }, U, 400); // cabang tanpa kafe
    const p = await ok('GET', `/t/reports/pnl?outlet=${o1.id}&from=${today}&to=${today}`, null, U);
    assert.equal(p.book.own_expenses, 100000);
    assert.equal(p.cafe.own_expenses, 50000);
    assert.equal(p.book.shared_expenses + p.cafe.shared_expenses, 200000);
    assert.equal(p.total.net_profit, p.book.net_profit + p.cafe.net_profit);
    for (const k of ['book', 'cafe']) assert.equal(p[k].net_profit, p[k].revenue - p[k].cogs - p[k].commission - p[k].stock_loss - p[k].opex);
});
await t('G3 shift: rekap per departemen & retur tunai mengurangi kas', async () => {
    const id = mixed.id;
    const novel = mixed.items.find(i => i.product_id === pNovel.id);
    expectOk(await one(K1, op('order.return', id, { return_id: 'RETC' + Date.now(), items: [{ item_id: novel.id, qty: 1 }], reason: 'Salah beli', method: 'cash', ...APV })));
    const res = expectOk(await one(K1, op('shift.close', null, { shift_id: sh1, closing_cash: 0 })));
    const s = res.shift.summary;
    assert.ok(s.by_dept && s.by_dept.book.total > 0 && s.by_dept.cafe.total > 0, 'rekap departemen');
    assert.ok(s.return_cash > 0, 'retur tunai tercatat');
    assert.equal(s.expected_cash, 500000 + s.cash_sales + s.cash_in - s.cash_out - s.refund_cash - s.return_cash);
});

// ---------------------------------------------------------------- katalog besar: impor & sinkron tablet
await t('H1 impor katalog (cek dulu, lalu simpan) + stok awal + sinkron delta tablet', async () => {
    // ISBN valid di setiap baris: pencocokan kode memakai daftar dua kali per kueri (batas 100 parameter SQLite)
    const isbn = i => { const d = `9786238${String(10000 + i).padStart(5, '0')}`.split('').map(Number); const s = d.reduce((x, v, k) => x + v * (k % 2 ? 3 : 1), 0); return d.join('') + ((10 - s % 10) % 10); };
    const rows = Array.from({ length: 300 }, (_, i) => ({ isbn: isbn(i), name: `Judul Uji ${i + 1}`, author: `Pengarang ${i % 7}`, publisher: `Penerbit ${i % 5}`, category: i % 2 ? 'Fiksi' : 'Sejarah', price: 50000 + i * 100, cost: 30000, stock: 3, shelf: 'R' + (i % 10) }));
    rows.push({ name: '', price: 1 }, { name: 'ISBN salah', isbn: '9780306406158', price: 1 });
    const dry = await ok('POST', '/t/products/import', { rows, outlet_id: o2.id, dry_run: true }, U);
    assert.equal(dry.errors.length, 2);
    const okRows = rows.slice(0, 300);
    const saved = await ok('POST', '/t/products/import', { rows: okRows, outlet_id: o2.id }, U);
    assert.equal(saved.create, 300);
    assert.ok(saved.categories.includes('Sejarah'));
    let since = 0, n = 0, loops = 0;
    for (; ;) {
        const c = await ok('GET', `/t/catalog?since=${since}`, null, K2);
        n += c.items.length; since = c.next; loops++;
        if (c.done || loops > 20) break;
    }
    assert.ok(n >= 305, 'semua judul tersinkron: ' + n);
    const delta = await ok('GET', `/t/catalog?since=${since}`, null, K2);
    assert.equal(delta.items.length, 0);
    // perbarui harga lewat kode (barcode internal yang dibuat saat impor)
    const list = await ok('GET', '/t/products?q=Judul%20Uji&limit=5&sort=newest', null, U);
    const again = await ok('POST', '/t/products/import', { rows: list.items.map(p => ({ name: p.name, barcode: p.barcode, price: 99000 })) }, U);
    assert.equal(again.update, 5);
    assert.equal(again.create, 0);
    const after = await ok('GET', `/t/catalog?since=${since}`, null, K2);
    assert.ok(after.items.length >= 5, 'perubahan harga ikut tersinkron');
    // baris tanpa kode (ATK tanpa barcode): impor ulang memperbarui produk yang sama, bukan membuat duplikat
    const atk = [{ name: 'Pena Uji Tanpa Kode', price: 5000, cost: 3000, stock: 10, kind: 'atk' }];
    assert.equal((await ok('POST', '/t/products/import', { rows: atk, outlet_id: o1.id }, U)).create, 1);
    const re = await ok('POST', '/t/products/import', { rows: [{ ...atk[0], stock: 4 }], outlet_id: o2.id }, U);
    assert.equal(re.create, 0, 'tidak membuat duplikat');
    assert.equal(re.update, 1);
    assert.equal((await ok('GET', '/t/products?q=Pena%20Uji%20Tanpa%20Kode', null, U)).items.length, 1);
});
await t('A3 jenis supplier: barang titipan hanya dari supplier konsinyasi, beli putus hanya dari supplier beli putus', async () => {
    const r1 = await call('POST', '/t/stock-docs/grn', { outlet_id: o1.id, supplier_id: supOwned.id, ownership: 'consign', items: [{ product_id: pIndie.id, qty: 1 }] }, U);
    assert.equal(r1.data.code, 'supplier_kind');
    const r2 = await call('POST', '/t/stock-docs/po', { outlet_id: o1.id, supplier_id: supConsign.id, items: [{ product_id: pNovel.id, qty: 1, cost: 1000 }] }, U);
    assert.equal(r2.data.code, 'supplier_kind');
    const r3 = await call('POST', '/t/products', { name: 'Titipan salah', price: 1000, ownership: 'consign', supplier_id: supOwned.id }, U);
    assert.equal(r3.data.code, 'supplier_kind');
    const both = (await ok('POST', '/t/suppliers', { name: 'Penerbit Campuran', kind: 'both', consign_scheme: 'percent_revenue', consign_value: 65 }, U)).item;
    await ok('POST', '/t/products', { name: 'Titipan Campuran', price: 50000, ownership: 'consign', supplier_id: both.id }, U);
    await ok('POST', '/t/stock-docs/po', { outlet_id: o1.id, supplier_id: both.id, items: [{ product_id: pNovel.id, qty: 1, cost: 1000 }] }, U);
});
await t('A4 admin: matikan Konsinyasi menutup penerimaan titipan baru (settlement tetap jalan); outlet bisa dinonaktifkan admin', async () => {
    await ok('PUT', `/admin/tenants/${tid}/features`, { features: { consign: false } }, A);
    await ok('GET', '/t/consign/summary', null, U); // hak supplier lama tetap bisa dilihat & di-settle
    assert.equal((await call('POST', '/t/stock-docs/grn', { outlet_id: o1.id, supplier_id: supConsign.id, ownership: 'consign', items: [{ product_id: pIndie.id, qty: 1 }] }, U)).data.code, 'feature_disabled');
    await ok('PUT', `/admin/tenants/${tid}/features`, { features: { consign: true } }, A);
    await ok('GET', '/t/consign/summary', null, U);
    const extra = (await ok('POST', `/admin/tenants/${tid}/outlets`, { name: 'Pop-up Pameran', has_books: true }, A)).item;
    assert.equal((await ok('PATCH', `/admin/tenants/${tid}/outlets/${extra.id}`, { is_active: false }, A)).item.is_active, 0);
    assert.ok((await ok('GET', `/admin/tenants/${tid}/outlets`, null, A)).items.length >= 3);
});
await t('H2 promo penerbit: harga diskon & harga coret dari server', async () => {
    await ok('POST', '/t/price-rules', { name: 'Senja Fest', scope: 'publisher', target: 'Penerbit Senja', pct: 20 }, U);
    const id = randomUUID();
    expectOk(await one(K1, op('order.open', id, { id, order_no: 'U-5', channel: 'take_away' })));
    const o = expectOk(await one(K1, op('order.add_items', id, { items: [{ id: randomUUID(), product_id: pNovel.id, name: 'x', price: 1, qty: 1 }] }))).order;
    assert.equal(o.items[0].price, 71200);
    assert.equal(o.items[0].list_price, 89000);
    expectOk(await one(K1, op('order.void', id, { reason: 'uji' })));
});

// ---------------------------------------------------------------- pre-order (DP) & voucher
const APV2 = { approval: { staff_id: sMgr2.id, pin: '654321' } };
const pAtlas = await prod({ name: 'Atlas Langka', publisher: 'Penerbit Atlas', category_id: pc('Nonfiksi').id, price: 150000 });
const pPeta = await prod({ name: 'Peta Kuno', publisher: 'Penerbit Atlas', category_id: pc('Nonfiksi').id, price: 60000 });
await ok('POST', '/t/stock-docs/grn', { outlet_id: o2.id, supplier_id: supOwned.id, items: [{ product_id: pAtlas.id, qty: 2, cost: 90000 }, { product_id: pPeta.id, qty: 5, cost: 30000 }] }, U);
await ok('POST', '/t/stock-docs/grn', { outlet_id: o1.id, supplier_id: supOwned.id, items: [{ product_id: pPeta.id, qty: 5, cost: 30000 }] }, U);
let seq = 100;
async function sell(K, outletShift, product, qty, payments) {
    const id = randomUUID();
    expectOk(await one(K, op('order.open', id, { id, order_no: 'PV-' + (seq++), channel: 'take_away' })));
    expectOk(await one(K, op('order.add_items', id, { items: [{ id: randomUUID(), product_id: product.id, name: 'x', price: 1, qty }] })));
    return one(K, op('order.pay', id, { payments, shift_id: outletShift }));
}
let pre;
await t('I1 pre-order: DP tunai + tambah DP, barang datang, diambil di outlet yang sama dengan potong DP', async () => {
    pre = (await ok('POST', '/t/preorders', { id: randomUUID(), customer_name: 'Bu Rina', phone: '0812000111', items: [{ title: 'Atlas Langka', qty: 1, price: 150000 }], deposit: 50000, method: 'cash', shift_id: sh2 }, K2)).item;
    assert.match(pre.doc_no, /^PRE-\d{4}-\d{4}$/);
    assert.equal(pre.balance, 50000);
    await fail('GET', `/t/deposits/lookup?kind=deposit&code=${pre.doc_no}`, null, K1, 403); // kasir outlet lain
    await fail('POST', '/t/preorders', { customer_name: 'X', phone: '1', items: [{ title: 'A', qty: 1, price: 10000 }], deposit: 20000, method: 'qris' }, K2, 400); // DP > total
    pre = (await ok('POST', `/t/preorders/${pre.id}/deposit`, { id: randomUUID(), amount: 30000, method: 'qris' }, K2)).item;
    assert.equal(pre.balance, 80000);
    assert.equal((await ok('POST', `/t/preorders/${pre.id}/status`, { status: 'ready' }, K2)).item.status, 'ready');
    // pengambilan: DP 80.000 + tunai 70.000
    const r = expectOk(await sell(K2, sh2, pAtlas, 1, [{ method: 'deposit', amount: 80000, ref: pre.doc_no }, { method: 'cash', amount: 70000 }]));
    assert.equal(r.order.totals.total, 150000);
    const after = (await ok('GET', `/t/deposits/lookup?kind=deposit&code=${pre.doc_no}`, null, K2)).item;
    assert.equal(after.status, 'done'); assert.equal(after.balance, 0); assert.equal(after.order_no, r.order.order_no);
    expectCode(await sell(K2, sh2, pPeta, 1, [{ method: 'deposit', amount: 10000, ref: pre.doc_no }, { method: 'cash', amount: 50000 }]), 'deposit_invalid');
    const sum = await ok('GET', '/t/deposits/summary', null, U);
    assert.equal(sum.preorder.balance, 0);
    assert.equal(sum.periods.find(x => x.kind === 'preorder' && x.type === 'in').amount, 80000);
});
await t('I2 batal pre-order: kasir butuh PIN manager, DP tunai dikembalikan dari laci; shift menghitung DP', async () => {
    const p2 = (await ok('POST', '/t/preorders', { id: randomUUID(), customer_name: 'Pak Budi', phone: '0812000222', items: [{ title: 'Ensiklopedia Lama', qty: 1 }], deposit: 20000, method: 'cash', shift_id: sh2 }, K2)).item;
    const r = await call('POST', `/t/preorders/${p2.id}/cancel`, { reason: 'tidak tersedia', mode: 'refund', method: 'cash', shift_id: sh2 }, K2);
    assert.equal(r.status, 403); assert.equal(r.data.code, 'approval_required');
    const c = (await ok('POST', `/t/preorders/${p2.id}/cancel`, { reason: 'tidak tersedia', mode: 'refund', method: 'cash', shift_id: sh2, ...APV2 }, K2)).item;
    assert.equal(c.status, 'cancelled'); assert.equal(c.cancel_mode, 'refund');
    const p3 = (await ok('POST', '/t/preorders', { customer_name: 'Bu Sari', phone: '0812000333', items: [{ title: 'Novel X', qty: 1 }], deposit: 15000, method: 'qris' }, K2)).item;
    assert.equal((await ok('POST', `/t/preorders/${p3.id}/cancel`, { reason: 'tidak jadi', mode: 'forfeit' }, U)).item.cancel_mode, 'forfeit');
    await fail('POST', '/t/preorders', { customer_name: 'Tunai BO', phone: '1', items: [{ title: 'A' }], deposit: 5000, method: 'cash', outlet_id: o2.id }, U, 400); // tunai hanya dari kasir
    const res = expectOk(await one(K2, op('shift.close', null, { shift_id: sh2, closing_cash: 0 })));
    const s = res.shift.summary;
    assert.equal(s.deposit_cash_in, 50000 + 20000);
    assert.equal(s.deposit_cash_out, 20000);
    assert.equal(s.expected_cash, 300000 + s.cash_sales + s.cash_in - s.cash_out - s.refund_cash - s.return_cash + s.deposit_cash_in - s.deposit_cash_out);
});
await t('I2b sisa DP: buku lebih murah dari DP → sisa dikembalikan tunai; batal dengan pengembalian sebagian', async () => {
    const sh = randomUUID();
    expectOk(await one(K2, op('shift.open', null, { shift_id: sh, opening_cash: 100000 })));
    const mk = async (dp, method = 'cash') => (await ok('POST', '/t/preorders', { id: randomUUID(), customer_name: 'Bu Tini', phone: '0812000444', items: [{ title: 'Peta Kuno', qty: 1, price: 100000 }], deposit: dp, method, shift_id: sh }, K2)).item;
    const cash = { method: 'cash', shift_id: sh };
    const a1 = await mk(100000);
    await fail('POST', `/t/preorders/${a1.id}/settle`, { ...cash, ...APV2 }, K2, 400); // buku belum diambil
    const sale = expectOk(await sell(K2, sh, pPeta, 1, [{ method: 'deposit', amount: 60000, ref: a1.doc_no }])).order;
    assert.equal((await call('POST', `/t/preorders/${a1.id}/settle`, cash, K2)).data.code, 'approval_required');
    await fail('POST', `/t/preorders/${a1.id}/settle`, { method: 'cash' }, U, 400); // tunai hanya dari kasir
    const id = randomUUID();
    const r = await ok('POST', `/t/preorders/${a1.id}/settle`, { id, ...cash, ...APV2 }, K2);
    assert.equal(r.amount, 40000); assert.equal(r.item.status, 'done'); assert.equal(r.item.balance, 0);
    assert.equal((await ok('POST', `/t/preorders/${a1.id}/settle`, { id, ...cash, ...APV2 }, K2)).amount, 0, 'permintaan terulang tidak mengeluarkan uang lagi');
    await fail('POST', `/t/preorders/${a1.id}/settle`, { id: randomUUID(), ...cash, ...APV2 }, K2, 400);
    // refund transaksinya: yang kembali ke DP hanya 60.000 (40.000 sudah diterima pelanggan)
    expectOk(await one(K2, op('order.refund', sale.id, { reason: 'uji', ...APV2 })));
    assert.equal((await ok('GET', `/t/deposits/lookup?kind=deposit&code=${a1.doc_no}`, null, K2)).item.balance, 60000);
    await ok('POST', `/t/preorders/${a1.id}/cancel`, { reason: 'uji', mode: 'refund', ...cash, ...APV2 }, K2);
    const a2 = await mk(50000);
    for (const amount of [0, 50001]) await fail('POST', `/t/preorders/${a2.id}/cancel`, { reason: 'x', mode: 'refund', amount, ...cash, ...APV2 }, K2, 400);
    await ok('POST', `/t/preorders/${a2.id}/cancel`, { reason: 'batal', mode: 'refund', amount: 35000, ...cash, ...APV2 }, K2);
    const mv = (await ok('GET', '/t/deposits/summary', null, U)).moves.filter(m => m.ref === a2.id);
    assert.equal(mv.find(m => m.type === 'refund').amount, 35000); assert.equal(mv.find(m => m.type === 'forfeit').amount, 15000);
    const s = expectOk(await one(K2, op('shift.close', null, { shift_id: sh, closing_cash: 0 }))).shift.summary;
    assert.equal(s.deposit_cash_in, 150000); assert.equal(s.deposit_cash_out, 40000 + 60000 + 35000);
    assert.equal(s.expected_cash, 100000 + 150000 - 135000);
});
await t('I2c faktur: judul lama dicocokkan, judul baru didaftarkan, langsung jadi PO lalu diterima', async () => {
    const base = { supplier_id: supOwned.id, ownership: 'owned' };
    const rows = [
        { name: 'nama di faktur beda', barcode: pPeta.barcode, qty: '2', cost: '31.000' },
        { name: 'Buku Faktur Baru', isbn: '978-602-291-662-8', qty: '5', price: 'Rp 100.000', discount: '35%', category: 'Kategori Faktur' },
        { name: 'ISBN Salah Cetak', isbn: '978-602-291-662-9', qty: '3', price: '50000', cost: '30000' },
        { name: 'Buku Faktur Baru', isbn: '9786022916628', qty: '1', price: '100000', discount: '0.35' }];
    const bads = await ok('POST', '/t/products/resolve', { ...base, rows: [{ name: 'Tanpa Harga', qty: 1 }, { isbn: '9.78602E+12', name: 'X', qty: 1, price: 1, cost: 1 }, { name: 'Y', price: 10, cost: 5 }] }, U);
    assert.equal(bads.saved, false); assert.deepEqual(bads.errors.map(e => e.line), [2, 3, 4]);
    const dry = await ok('POST', '/t/products/resolve', { ...base, rows, dry_run: true }, U);
    assert.deepEqual([dry.match, dry.create, dry.saved, dry.errors.length], [1, 2, false, 0]);
    const r = await ok('POST', '/t/products/resolve', { ...base, rows }, U);
    assert.equal(r.saved, true); assert.ok(r.items.every(x => x.product_id));
    const baru = r.items.find(x => x.name === 'Buku Faktur Baru');
    assert.equal(baru.qty, 6); assert.equal(baru.cost, 65000); assert.equal(baru.barcode, '9786022916628');
    assert.equal(r.items.find(x => x.name === 'ISBN Salah Cetak').barcode, '9786022916629');
    assert.equal((await ok('GET', '/t/products/' + pPeta.id, null, U)).item.name, 'Peta Kuno', 'data katalog tidak ditimpa faktur');
    assert.equal((await ok('POST', '/t/products/resolve', { ...base, rows, dry_run: true }, U)).create, 0, 'impor ulang tidak membuat judul ganda');
    const items = r.items.map(x => ({ product_id: x.product_id, qty: x.qty, cost: x.cost }));
    const d = (await ok('POST', '/t/stock-docs/po', { outlet_id: o2.id, ...base, items }, U)).item;
    assert.equal(d.total, 2 * 31000 + 6 * 65000 + 3 * 30000);
    const g = (await ok('POST', '/t/stock-docs/grn', { po_id: d.id, items }, U)).item;
    assert.equal(g.total, d.total);
    const got = await ok('GET', '/t/products/' + baru.product_id, null, U);
    assert.equal(got.item.cost, 65000); assert.equal(got.stock.find(x => x.outlet_id === o2.id).qty, 6);
    await fail('POST', '/t/stock-docs/po', { outlet_id: o2.id, supplier_id: supConsign.id, ownership: 'consign', items: [{ product_id: pPeta.id, qty: 1, cost: 1 }] }, U, 400);
    await fail('POST', '/t/products/resolve', { ...base, rows }, K1, 403);
});
let sh1b;
await t('I3 voucher: jual tunai, pakai bertahap di outlet lain, saldo kurang ditolak, refund order mengembalikan saldo', async () => {
    sh1b = randomUUID();
    expectOk(await one(K1, op('shift.open', null, { shift_id: sh1b, opening_cash: 100000 })));
    const sh2b = randomUUID();
    expectOk(await one(K2, op('shift.open', null, { shift_id: sh2b, opening_cash: 0 })));
    const g = (await ok('POST', '/t/gift-cards', { id: randomUUID(), kind: 'gift', amount: 100000, method: 'cash', shift_id: sh2b, customer_name: 'Hadiah Dina' }, K2)).items[0];
    assert.equal(g.code.length, 12);
    await fail('POST', '/t/gift-cards', { kind: 'promo', amount: 10000 }, K2, 403); // promo hanya Back Office
    const r1 = expectOk(await sell(K1, sh1b, pPeta, 1, [{ method: 'voucher', amount: 60000, ref: g.code_fmt.toLowerCase() }]));
    assert.equal((await ok('GET', `/t/deposits/lookup?kind=voucher&code=${g.code}`, null, K1)).item.balance, 40000);
    expectCode(await sell(K1, sh1b, pPeta, 1, [{ method: 'voucher', amount: 60000, ref: g.code }]), 'voucher_invalid');
    expectOk(await sell(K1, sh1b, pPeta, 1, [{ method: 'voucher', amount: 40000, ref: g.code }, { method: 'qris', amount: 20000 }]));
    assert.equal((await ok('GET', `/t/deposits/lookup?kind=voucher&code=${g.code}`, null, K1)).item.balance, 0);
    expectOk(await one(K1, op('order.refund', r1.order.id, { reason: 'batal', ...APV })));
    assert.equal((await ok('GET', `/t/deposits/lookup?kind=voucher&code=${g.code}`, null, K1)).item.balance, 60000);
    const v = (await ok('POST', `/t/gift-cards/${g.code}/void`, { reason: 'diuangkan', refund: true, method: 'transfer' }, U)).item;
    assert.equal(v.status, 'void'); assert.equal(v.balance, 0);
    expectCode(await sell(K1, sh1b, pPeta, 1, [{ method: 'voucher', amount: 10000, ref: g.code }, { method: 'cash', amount: 50000 }]), 'voucher_invalid');
});
await t('I4 voucher promo (Back Office): banyak sekaligus, kedaluwarsa ditolak, saklar fitur admin', async () => {
    const promo = (await ok('POST', '/t/gift-cards', { kind: 'promo', amount: 25000, count: 3, outlet_id: o1.id, customer_name: 'Bazar Buku' }, U)).items;
    assert.equal(promo.length, 3);
    assert.equal(new Set(promo.map(x => x.code)).size, 3);
    const old = (await ok('POST', '/t/gift-cards', { kind: 'promo', amount: 25000, outlet_id: o1.id, expires_on: '2020-01-01' }, U)).items[0];
    expectCode(await sell(K1, sh1b, pPeta, 1, [{ method: 'voucher', amount: 25000, ref: old.code }, { method: 'cash', amount: 35000 }]), 'voucher_invalid');
    await ok('PUT', `/admin/tenants/${tid}/features`, { features: { giftcard: false, preorder: false } }, A);
    // penerbitan baru ditutup…
    assert.equal((await call('POST', '/t/gift-cards', { kind: 'promo', amount: 10000, outlet_id: o1.id }, U)).data.code, 'feature_disabled');
    assert.equal((await call('POST', '/t/preorders', { customer_name: 'X', phone: '1', items: [{ title: 'A', qty: 1, price: 10000 }], deposit: 5000, method: 'qris' }, K2)).data.code, 'feature_disabled');
    // …tetapi saldo yang sudah ada tetap bisa diselesaikan (dipakai bayar, dicek, dibatalkan)
    await ok('GET', '/t/preorders', null, U);
    const boot = await ok('GET', '/t/bootstrap', null, K1);
    assert.ok(boot.pending.giftcard > 0 && boot.payment_methods.some(m => m.code === 'voucher'), 'metode Voucher tetap ada selama masih ada saldo');
    assert.equal((await ok('GET', `/t/deposits/lookup?kind=voucher&code=${promo[0].code}`, null, K1)).item.balance, 25000);
    expectOk(await sell(K1, sh1b, pPeta, 1, [{ method: 'voucher', amount: 25000, ref: promo[0].code }, { method: 'cash', amount: 35000 }]), 'voucher lama saat fitur OFF');
    assert.equal((await ok('POST', `/t/gift-cards/${promo[1].code}/void`, { reason: 'fitur dihentikan' }, U)).item.status, 'void');
    await ok('PUT', `/admin/tenants/${tid}/features`, { features: { giftcard: true, preorder: true } }, A);
    const boot2 = await ok('GET', '/t/bootstrap', null, K2);
    assert.ok(boot2.payment_methods.some(m => m.code === 'deposit') && boot2.payment_methods.some(m => m.code === 'voucher'));
});
await t('I5 ubah jenis supplier di tengah jalan: ditolak bila masih dipakai, Keduanya selalu aman', async () => {
    const r = await call('PATCH', `/t/suppliers/${supConsign.id}`, { kind: 'regular' }, U);
    assert.equal(r.status, 400); assert.equal(r.data.code, 'supplier_kind_in_use');
    const r2 = await call('PATCH', `/t/suppliers/${supOwned.id}`, { kind: 'consign' }, U);
    assert.equal(r2.data.code, 'supplier_kind_in_use');
    assert.equal((await ok('PATCH', `/t/suppliers/${supConsign.id}`, { kind: 'both' }, U)).item.kind, 'both');
    await ok('POST', '/t/stock-docs/po', { outlet_id: o1.id, supplier_id: supConsign.id, items: [{ product_id: pNovel.id, qty: 1, cost: 1000 }] }, U);
    const fresh = (await ok('POST', '/t/suppliers', { name: 'Supplier Baru' }, U)).item;
    assert.equal((await ok('PATCH', `/t/suppliers/${fresh.id}`, { kind: 'consign' }, U)).item.kind, 'consign');
});
await t('I6 konsinyasi dimatikan: judul titipan baru ditolak, hak supplier lama tetap bisa di-settle', async () => {
    await ok('PUT', `/admin/tenants/${tid}/features`, { features: { consign: false } }, A);
    const r = await call('POST', '/t/products', { name: 'Titipan Baru', kind: 'book', price: 40000, ownership: 'consign', supplier_id: supNet.id }, U);
    assert.ok(r.status >= 400, 'judul titipan baru ditolak');
    await ok('GET', '/t/consign/summary', null, U);
    await ok('GET', '/t/consign/settlements', null, U);
    const meta = await ok('GET', '/t/meta', null, U);
    assert.equal(meta.features.consign, false);
    assert.ok('consign' in meta.pending);
    await ok('PUT', `/admin/tenants/${tid}/features`, { features: { consign: true } }, A);
});
await t('J1 tarik titipan: penitip tanpa penjualan terlihat, rekap stok, tarik sebagian & semua, akhiri titipan', async () => {
    const zs = (await ok('POST', '/t/suppliers', { name: 'Penitip Zine', kind: 'consign', consign_scheme: 'percent_revenue', consign_value: 70 }, U)).item;
    const zp = (await ok('POST', '/t/products', { name: 'Zine Kopi Pagi', kind: 'book', price: 25000, ownership: 'consign', supplier_id: zs.id }, U)).item;
    await ok('POST', '/t/stock-docs/grn', { outlet_id: o1.id, supplier_id: zs.id, ownership: 'consign', items: [{ product_id: zp.id, qty: 8 }] }, U);
    const sum = await ok('GET', '/t/consign/summary', null, U);
    const row = sum.items.find(x => x.id === zs.id);
    assert.ok(row, 'penitip tanpa penjualan tetap tampil'); assert.equal(row.stock.qty, 8); assert.equal(row.lines, 0);
    let st = await ok('GET', `/t/consign/stock?supplier=${zs.id}`, null, U);
    let it = st.items.find(x => x.product_id === zp.id && x.outlet_id === o1.id);
    assert.equal(it.received, 8); assert.equal(it.qty, 8);
    assert.equal((await call('POST', '/t/consign/withdraw', { supplier_id: zs.id, outlet_id: o1.id, items: [{ product_id: pNovel.id, qty: 1 }] }, U)).status, 400, 'barang beli putus ditolak');
    assert.equal((await call('POST', '/t/consign/withdraw', { supplier_id: zs.id, outlet_id: o1.id, items: [{ product_id: zp.id, qty: 9 }] }, U)).status, 400, 'melebihi stok ditolak');
    assert.equal((await call('POST', '/t/consign/withdraw', { supplier_id: zs.id, outlet_id: o2.id, all: true }, U)).status, 400, 'cabang tanpa stok titipan');
    const w1 = await ok('POST', '/t/consign/withdraw', { supplier_id: zs.id, outlet_id: o1.id, items: [{ product_id: zp.id, qty: 3 }], reason: 'Tidak laku' }, U);
    assert.equal(w1.item.total, 0); assert.equal(w1.item.ownership, 'consign'); assert.equal(w1.item.data.withdraw, true); assert.equal(w1.deactivated, 0);
    st = await ok('GET', `/t/consign/stock?supplier=${zs.id}`, null, U);
    it = st.items.find(x => x.product_id === zp.id && x.outlet_id === o1.id);
    assert.equal(it.qty, 5); assert.equal(it.withdrawn, 3);
    const w2 = await ok('POST', '/t/consign/withdraw', { supplier_id: zs.id, outlet_id: o1.id, all: true, deactivate: true }, U);
    assert.equal(w2.item.items[0].qty, 5); assert.equal(w2.deactivated, 1);
    assert.equal((await ok('GET', `/t/products/${zp.id}`, null, U)).item.is_active, 0, 'judul dinonaktifkan');
    assert.ok(!(await ok('GET', '/t/consign/summary', null, U)).items.some(x => x.id === zs.id), 'penitip selesai tidak tampil lagi');
    const doc = await ok('GET', `/t/stock-docs/${w2.item.id}`, null, U);
    assert.equal(doc.item.type, 'preturn');
    // kasir tidak punya hak inventori
    assert.ok((await call('POST', '/t/consign/withdraw', { supplier_id: zs.id, outlet_id: o1.id, all: true }, K1)).status >= 400);
});
await t('K1 audit: voucher tidak bisa dicairkan lewat retur, stok tidak minus lewat penyesuaian, kekurangan transfer = kerugian, ganti penitip ditolak', async () => {
    const promo = (await ok('POST', '/t/gift-cards', { kind: 'promo', amount: 25000, outlet_id: o1.id, customer_name: 'Audit' }, U)).items[0];
    const res = expectOk(await sell(K1, sh1b, pPeta, 1, [{ method: 'voucher', amount: 25000, ref: promo.code }, { method: 'cash', amount: 35000 }]));
    const ord = res.order, it = ord.items[0];
    const paidMoney = ord.totals.total + (ord.rounding || 0) - 25000;
    expectCode(await one(K1, op('order.return', ord.id, { return_id: 'RETK' + Date.now(), items: [{ item_id: it.id, qty: 1 }], reason: 'Cairkan voucher', method: 'cash', ...APV })), 'refund_credit_only', 'voucher tidak boleh jadi uang');
    const rx = expectOk(await one(K1, op('order.return', ord.id, { return_id: 'RETL' + Date.now(), items: [{ item_id: it.id, qty: 1 }], reason: 'Salah beli', method: 'exchange', ...APV })));
    assert.ok(rx.return.amount > paidMoney - 1, 'kredit tukar boleh penuh');
    // penyesuaian minus melebihi stok ditolak
    const st = (await ok('GET', `/t/products/${pNovel.id}`, null, U)).stock.find(s => s.outlet_id === o1.id).qty;
    assert.equal((await call('POST', '/t/stock-docs/adjust', { outlet_id: o1.id, reason: 'Hilang', items: [{ product_id: pNovel.id, qty: -(Math.max(st, 0) + 5) }] }, U)).status, 400);
    // kekurangan transfer (D1) tercatat sebagai nilai kerugian di cabang pengirim
    const tdoc = (await ok('GET', `/t/stock-docs/${tf.id}`, null, U)).item;
    assert.ok(tdoc.data.short.length > 0);
    // dokumen lama (diterima sebelum perbaikan) bernilai 0; transfer baru dengan selisih bernilai negatif
    const tf2 = (await ok('POST', '/t/stock-docs/transfer', { outlet_id: o1.id, to_outlet_id: o2.id, items: [{ product_id: pKomik.id, qty: 2 }] }, U)).item;
    const rcv = (await ok('POST', `/t/stock-docs/${tf2.id}/receive`, { items: [{ product_id: pKomik.id, qty: 1 }] }, U)).item;
    assert.ok(rcv.total < 0 && rcv.data.short_value === -rcv.total, 'nilai kekurangan transit');
    // ganti penitip pada judul titipan yang masih ada stoknya ditolak
    const stNet = (await ok('GET', `/t/products/${pNet.id}`, null, U)).stock.reduce((s, x) => s + Math.max(x.qty, 0), 0);
    if (stNet > 0) assert.equal((await call('PATCH', `/t/products/${pNet.id}`, { supplier_id: supConsign.id }, U)).status, 400);
    // persen bagi hasil > 100 lewat ubah nilai saja ditolak
    const supP = (await ok('POST', '/t/suppliers', { name: 'Penitip Persen', kind: 'consign', consign_scheme: 'percent_revenue', consign_value: 60 }, U)).item;
    assert.equal((await call('PATCH', `/t/suppliers/${supP.id}`, { consign_value: 150 }, U)).status, 400);
    // menu Konsinyasi tetap ada selama buku titipan masih di rak
    if (stNet > 0) assert.ok((await ok('GET', '/t/meta', null, U)).pending.consign > 0);
});
await t('K2 akuntansi: Item Terjual setelah retur = Rekap Produk; pajak di dalam harga & DP hangus benar di Laba-Rugi', async () => {
    const day = (await ok('GET', `/t/reports/departments?outlet=${o1.id}`, null, U)).to;
    const q = `outlet=${o1.id}&from=${day}&to=${day}`;
    const pnl = (o = o1) => ok('GET', `/t/reports/pnl?outlet=${o.id}&from=${day}&to=${day}`, null, U);
    const same = async () => {
        const rep = await ok('GET', `/t/reports/items?${q}`, null, U), ln = await ok('GET', `/t/reports/item-lines?${q}&all=1&status=sold`, null, U);
        const paid = ln.items.filter(x => x.status === 'paid');
        assert.equal(paid.reduce((s, x) => s + x.qty - x.returned_qty, 0), rep.items.reduce((s, x) => s + x.qty, 0), 'jumlah');
        assert.equal(paid.reduce((s, x) => s + x.total, 0), rep.items.reduce((s, x) => s + x.gross, 0), 'nilai');
        assert.ok(ln.summary.returned > 0);
    };
    await same();
    const p0 = await pnl();
    assert.equal(p0.book.tax_included + p0.cafe.tax_included, 0, 'pajak di luar harga');
    // harga sudah termasuk pajak: 28.000 + PBJT 10% di dalamnya, service 0
    await ok('PATCH', `/t/outlets/${o1.id}`, { tax_inclusive: true, service_rate: 0 }, U);
    const id = randomUUID();
    expectOk(await one(K1, op('order.open', id, { id, order_no: 'U-INC', channel: 'take_away' })));
    const o = expectOk(await one(K1, op('order.add_items', id, { items: [{ id: randomUUID(), menu_id: mLatte.id, name: 'L', price: 28000, qty: 1 }, { id: randomUUID(), product_id: pPena.id, name: 'x', price: 1, qty: 3 }] }))).order;
    assert.equal(o.totals.total, 52000);
    const pena = o.items.find(i => i.product_id === pPena.id);
    expectOk(await one(K1, op('order.pay', id, { payments: [{ method: 'qris', amount: 52000 }], shift_id: sh1b })));
    const p1 = await pnl();
    const txC = Math.round(28000 * 10 / 110), txB = Math.round(24000 * 11 / 111);
    assert.equal(p1.cafe.tax_included, txC); assert.equal(p1.book.tax_included, txB);
    assert.equal(p1.total.revenue - p0.total.revenue, 52000 - txC - txB, 'pendapatan tanpa pajak');
    expectOk(await one(K1, op('order.return', id, { return_id: 'RETI' + Date.now(), items: [{ item_id: pena.id, qty: 3 }], reason: 'uji', method: 'qris', ...APV })));
    const p2 = await pnl();
    assert.equal(p2.book.tax_included, 0, 'retur membalik pajak di dalam harga');
    assert.equal(p2.book.net_profit + p2.cafe.net_profit, p2.total.net_profit);
    await same();
    await ok('PATCH', `/t/outlets/${o1.id}`, { tax_inclusive: false, service_rate: 5 }, U);
    // DP hangus = pendapatan lain-lain; voucher berbayar batal ikut, voucher promo batal tidak
    const b0 = await pnl();
    const pre2 = (await ok('POST', '/t/preorders', { customer_name: 'DP Hangus', phone: '1', items: [{ title: 'Z', qty: 1, price: 90000 }], deposit: 40000, method: 'qris', outlet_id: o1.id }, U)).item;
    assert.equal((await pnl()).total.net_profit, b0.total.net_profit, 'DP diterima belum pendapatan');
    await ok('POST', `/t/preorders/${pre2.id}/cancel`, { mode: 'refund', amount: 15000, method: 'qris', reason: 'uji' }, U);
    const gc = (await ok('POST', '/t/gift-cards', { kind: 'gift', amount: 30000, method: 'qris', outlet_id: o1.id }, U)).items[0];
    const pr = (await ok('POST', '/t/gift-cards', { kind: 'promo', amount: 20000, outlet_id: o1.id }, U)).items[0];
    for (const g of [gc, pr]) await ok('POST', `/t/gift-cards/${g.code}/void`, { reason: 'uji' }, U);
    const b1 = await pnl();
    assert.equal(b1.book.other_income - b0.book.other_income, 25000 + 30000);
    assert.equal(b1.total.net_profit - b0.total.net_profit, 55000);
    assert.equal(b1.book.net_profit, b1.book.revenue - b1.book.cogs - b1.book.commission - b1.book.promo_cost - b1.book.stock_loss - b1.book.consign_loss + b1.book.other_income - b1.book.opex);
});
await t('K3 laba tidak dobel: bahan kafe (nyala-mati-nyala), refund, voucher promo, kompliment, buku titipan hilang', async () => {
    const day = (await ok('GET', `/t/reports/departments?outlet=${o1.id}`, null, U)).to;
    const pnl = async () => {
        const p = await ok('GET', `/t/reports/pnl?outlet=${o1.id}&from=${day}&to=${day}`, null, U);
        for (const k of ['book', 'cafe']) {
            const x = p[k];
            assert.equal(x.gross_profit, x.revenue - x.cogs);
            assert.equal(x.cogs, x.cogs_owned + x.consign_cogs);
            assert.equal(x.net_profit, x.gross_profit - x.commission - x.promo_cost - x.stock_loss - x.waste - x.refund_cost - x.consign_loss + x.other_income - x.opex, 'susunan laba ' + k);
        }
        assert.equal(p.total.net_profit, p.book.net_profit + p.cafe.net_profit);
        return p;
    };
    let last = await pnl();
    /** Laba total harus berubah persis sebesar n sejak pemeriksaan terakhir. */
    const delta = async (n, label) => { const p = await pnl(); assert.equal(p.total.net_profit - last.total.net_profit, n, label); const prev = last; last = p; return [p, prev]; };
    const feat = async on => ok('PUT', `/admin/tenants/${tid}/features`, { features: { ...(await ok('GET', '/t/meta', null, U)).features, inventory: on } }, A);
    await ok('PATCH', `/t/outlets/${o1.id}`, { service_rate: 0, tax_rate: 0, retail_tax_rate: 0, tax_inclusive: false, cash_rounding: 0 }, U);
    await feat(true);
    const biji = (await ok('POST', '/t/ingredients', { name: 'Biji Uji', unit: 'gr', cost: 100 }, U)).item;
    const kopi = (await ok('POST', '/t/menus', { name: 'Kopi Uji', price: 20000, category_id: catDrink.id, recipe: [{ ingredient_id: biji.id, qty: 20 }] }, U)).item; // HPP 2.000
    const mv = (type, x) => ok('POST', '/t/stock/moves', { outlet_id: o1.id, type, items: [{ ingredient_id: biji.id, ...x }] }, U);
    const qty = async () => (await ok('GET', `/t/stock?outlet=${o1.id}`, null, U)).items.find(i => i.id === biji.id).qty;
    let n = 0;
    const jual = async (items, pays, channel = 'take_away') => {
        const id = randomUUID();
        expectOk(await one(K1, op('order.open', id, { id, order_no: 'K3-' + (++n), channel })));
        const o = expectOk(await one(K1, op('order.add_items', id, { items: items.map(([x, q]) => ({ id: randomUUID(), ...(x.isbn !== undefined || x.ownership ? { product_id: x.id } : { menu_id: x.id }), name: x.name, price: x.price, qty: q })) }))).order;
        return expectOk(await one(K1, op('order.pay', id, { payments: pays(o.totals.total), shift_id: sh1b }))).order;
    };
    const qris = v => [{ method: 'qris', amount: v }];
    const refund = async o => expectOk(await one(K1, op('order.refund', o.id, { reason: 'uji', ...APV })));

    // --- fitur nyala
    await mv('purchase', { qty: 1000, cost: 100 });
    await delta(0, 'pembelian bukan beban');
    let r = await mv('opname', { actual: 900 });
    assert.equal(r.baseline, 1); await delta(0, 'opname pertama = stok awal');
    r = await mv('opname', { actual: 890 });
    assert.equal(r.baseline, 0); await delta(-1000, 'opname kedua: kurang 10 gr');
    await mv('opname', { actual: 895 }); await delta(500, 'selisih lebih membalik sebagian');
    await mv('waste', { qty: 5 }); await delta(-500, 'bahan terbuang');
    await mv('opname', { actual: 890 }); await delta(0, 'waste tidak dibebankan lagi oleh opname');
    let o = await jual([[kopi, 1]], qris);
    await delta(18000, 'penjualan'); assert.equal(await qty(), 870);
    await refund(o);
    let [p, prev] = await delta(-20000, 'refund: uang kembali, bahan tetap beban');
    assert.equal(p.cafe.refund_cost - prev.cafe.refund_cost, 2000); assert.equal(await qty(), 870);
    await mv('opname', { actual: 870 }); await delta(0, 'bahan refund tidak dibebankan lagi oleh opname');

    // --- fitur mati: laporan tetap, HPP tetap, stok diam
    await feat(false);
    [p, prev] = await delta(0, 'mematikan fitur tidak mengubah laba');
    assert.equal(p.cafe.waste, prev.cafe.waste); assert.equal(p.cafe.stock_loss, prev.cafe.stock_loss);
    assert.equal((await call('POST', '/t/stock/moves', { outlet_id: o1.id, type: 'waste', items: [{ ingredient_id: biji.id, qty: 1 }] }, U)).status, 403);
    await jual([[kopi, 3]], qris); await delta(3 * 18000, 'penjualan saat mati');
    o = await jual([[kopi, 1]], qris); await delta(18000);
    await refund(o); await delta(-20000, 'refund saat mati');
    // --- nyala lagi: 4 porsi (80 gr) terpakai tanpa memotong stok
    await feat(true);
    assert.equal(await qty(), 870);
    await delta(0, 'menyalakan fitur tidak mengubah laba');
    r = await mv('opname', { actual: 790 });
    assert.equal(r.baseline, 1); await delta(0, 'HPP saat fitur mati tidak dibebankan dua kali');
    await ok('POST', '/t/stock/gap/dismiss', {}, U);
    await mv('opname', { actual: 780 }); await delta(-1000, 'opname berikutnya kembali normal');

    // --- voucher promo & kompliment
    const promo = (await ok('POST', '/t/gift-cards', { kind: 'promo', amount: 15000, outlet_id: o1.id }, U)).items[0];
    await delta(0, 'menerbitkan promo belum mengubah laba');
    const before = last;
    o = await jual([[kopi, 1]], v => [{ method: 'voucher', amount: 15000, ref: promo.code }, { method: 'qris', amount: v - 15000 }]);
    [p, prev] = await delta(5000 - 2000, 'pendapatan hanya uang yang diterima');
    assert.equal(p.cafe.promo - prev.cafe.promo, 15000);
    await refund(o); [p] = await delta(-5000, 'refund promo');
    assert.equal(p.cafe.promo, before.cafe.promo, 'potongan promo dibalik persis');
    const gift = (await ok('POST', '/t/gift-cards', { kind: 'gift', amount: 20000, method: 'qris', outlet_id: o1.id }, U)).items[0];
    await jual([[kopi, 1]], v => [{ method: 'voucher', amount: v, ref: gift.code }]);
    await delta(18000, 'voucher berbayar tetap penjualan penuh');
    // campuran buku titipan + kafe, dibayar kompliment separuh
    const penitip = (await ok('POST', '/t/suppliers', { name: 'Penitip K3', kind: 'consign', consign_scheme: 'percent_revenue', consign_value: 70 }, U)).item;
    const titip = await prod({ name: 'Titipan K3', category_id: pc('Fiksi').id, price: 60000, ownership: 'consign', supplier_id: penitip.id });
    await ok('POST', '/t/stock-docs/grn', { outlet_id: o1.id, supplier_id: penitip.id, ownership: 'consign', items: [{ product_id: titip.id, qty: 10 }] }, U);
    o = await jual([[titip, 1], [kopi, 1]], v => [{ method: 'compliment', amount: v / 2 }, { method: 'qris', amount: v / 2 }]);
    [p, prev] = await delta(40000 - 42000 - 2000, 'kompliment: uang diterima dikurangi semua HPP');
    assert.equal(p.total.revenue - prev.total.revenue, 40000);
    assert.equal(p.total.promo_cost - prev.total.promo_cost, 22000);
    assert.equal(p.book.consign_share - prev.book.consign_share, 42000, 'hutang ke penitip tetap penuh');
    await refund(o);
    [p] = await delta(-40000 + 42000, 'refund kompliment: bahan kafe tetap beban');
    assert.equal(p.total.promo_cost, prev.total.promo_cost); assert.equal(p.total.compliment, prev.total.compliment);

    // --- buku titipan hilang
    const adj = q => ok('POST', '/t/stock-docs/adjust', { outlet_id: o1.id, reason: 'Hilang', items: [{ product_id: titip.id, qty: q }] }, U);
    await adj(-2); [p, prev] = await delta(-84000, 'hak penitip 2 buku');
    assert.equal(p.book.stock_loss, prev.book.stock_loss, 'tidak dihitung juga sebagai selisih stok');
    await adj(1); await delta(42000, 'satu ditemukan lagi');
    await adj(5); await delta(42000, 'kelebihan di luar kerugian tercatat bukan laba');
    await adj(3); await delta(0, 'tambahan titipan bukan laba');

    // --- komisi channel di bawah laba kotor
    o = await jual([[kopi, 1]], qris, 'gofood');
    [p, prev] = [await pnl(), last];
    assert.ok(p.total.commission > prev.total.commission);
    assert.equal(p.total.gross_profit - prev.total.gross_profit, o.totals.total - 2000);
    // fitur dimatikan di akhir: seluruh angka tetap
    await feat(false);
    assert.deepEqual((await pnl()).total, p.total);
    await feat(true);
});
await t('K4 retur Kompliment tidak bisa dicairkan menjadi uang; bagian yang dibayar uang tetap bisa', async () => {
    const ret = (ord, qty, method) => one(K1, op('order.return', ord.id, { return_id: 'RETC' + randomUUID().slice(0, 8), items: [{ item_id: ord.items[0].id, qty }], reason: 'Salah beli', method, ...APV }));
    const full = expectOk(await sell(K1, sh1b, pPeta, 1, [{ method: 'compliment', amount: 60000 }])).order;
    expectCode(await ret(full, 1, 'cash'), 'refund_credit_only', 'kompliment penuh tidak boleh jadi tunai');
    expectCode(await ret(full, 1, 'qris'), 'refund_credit_only', 'kompliment penuh tidak boleh jadi non-tunai');
    expectCode(await ret(full, 1, 'compliment'), 'payment_invalid', 'pengembalian ke Kompliment ditolak');
    assert.equal(expectOk(await ret(full, 1, 'exchange')).return.amount, 60000, 'ditukar barang tetap boleh');
    // separuh kompliment, separuh tunai: uang yang keluar paling banyak sebesar uang yang masuk
    const half = expectOk(await sell(K1, sh1b, pPeta, 2, [{ method: 'compliment', amount: 60000 }, { method: 'cash', amount: 60000 }])).order;
    expectCode(await ret(half, 2, 'cash'), 'refund_credit_only', 'melebihi uang yang dibayar');
    assert.equal(expectOk(await ret(half, 1, 'cash')).return.amount, 60000);
    expectCode(await ret(half, 1, 'cash'), 'refund_credit_only', 'uangnya sudah dikembalikan semua');
    expectOk(await ret(half, 1, 'exchange'));
});
await t('A5 admin menambah & mengubah usaha (tenant); data antar-usaha terpisah; pemilik tidak bisa', async () => {
    assert.equal((await call('POST', '/admin/tenants', { business_name: 'X', owner_name: 'Y', email: `y+${stamp}@contoh.id` }, U)).status, 403);
    const c = await ok('POST', '/admin/tenants', { business_name: 'Usaha Kedua', owner_name: 'Budi', email: `budi+${stamp}@contoh.id`, outlet_name: 'Pusat', has_books: true, has_cafe: false }, A);
    assert.ok(c.temp_password && c.tenant.id !== tid);
    assert.equal((await call('POST', '/admin/tenants', { business_name: 'X', owner_name: 'Y', email: email }, A)).data.code, 'email_taken');
    const U2 = { authorization: 'Bearer ' + (await ok('POST', '/auth/login', { email: `budi+${stamp}@contoh.id`, password: c.temp_password })).access_token };
    const m2 = await ok('GET', '/t/meta', null, U2);
    assert.equal(m2.outlets.length, 1); assert.equal(m2.outlets[0].has_cafe, 0);
    assert.equal((await ok('GET', '/t/products?limit=5', null, U2)).items.length, 0, 'katalog usaha lain tidak terlihat');
    assert.equal((await call('GET', `/t/orders/${randomUUID()}`, null, U2)).status, 404);
    await ok('PATCH', `/admin/tenants/${c.tenant.id}`, { name: 'Usaha Dua', owner_email: `budi2+${stamp}@contoh.id`, active: false }, A);
    assert.equal((await call('POST', '/auth/login', { email: `budi+${stamp}@contoh.id`, password: c.temp_password })).status, 401, 'email lama tidak berlaku');
    const U3 = { authorization: 'Bearer ' + (await ok('POST', '/auth/login', { email: `budi2+${stamp}@contoh.id`, password: c.temp_password })).access_token };
    const me = await ok('GET', '/auth/me', null, U3);
    assert.equal(me.tenant.name, 'Usaha Dua'); assert.equal(me.tenant.license.state, 'suspended');
    await ok('PATCH', `/admin/tenants/${c.tenant.id}`, { active: true }, A);
    assert.equal((await ok('GET', '/t/meta', null, U)).outlets.length >= 2, true, 'usaha pertama tidak tersentuh');
});

// ---------------------------------------------------------------- hasil
console.log('\n');
const failed = results.filter(r => !r.ok);
for (const r of results) console.log(`${r.ok ? '✔' : '✖'} ${r.name}${r.ok ? '' : '\n    ' + r.err}`);
if (server500.length) { console.log('\nError server 500:'); server500.forEach(x => console.log('  ' + x)); }
console.log(`\n${results.length - failed.length}/${results.length} lulus${server500.length ? `, ${server500.length} error 500` : ''}`);
process.exit(failed.length || server500.length ? 1 : 0);
