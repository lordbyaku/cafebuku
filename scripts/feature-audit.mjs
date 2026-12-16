// Audit saklar fitur: nyalakan/matikan fitur bergantian, lalu jalankan semua laporan, bootstrap tablet,
// transaksi buku+kafe, pre-order, voucher, konsinyasi, meja, KDS, pesan mandiri — cari error 500 / perilaku tak konsisten.
// Jalankan terhadap server LOKAL berisi data demo (scripts/demo-buku.mjs): `node scripts/feature-audit.mjs http://localhost:8791`.
// Fitur dikembalikan ke semua aktif di akhir.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import '../public/js/shared/features.js';

const BASE = process.argv[2] || 'http://localhost:8791';
if (!/localhost|127\.0\.0\.1/.test(BASE)) { console.error('Hanya untuk server lokal.'); process.exit(1); }
const KEYS = globalThis.Features.KEYS;

const findings = [], server500 = [];
let ctx = '';
const finding = (sev, msg) => { findings.push(`[${sev}] (${ctx}) ${msg}`); process.stdout.write(sev === 'BUG' ? 'F' : 'w'); };
async function call(method, path, body, headers = {}) {
    const res = await fetch(BASE + '/api' + path, { method, headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    let data; try { data = JSON.parse(text); } catch { data = { raw: text.slice(0, 200) }; }
    if (res.status >= 500) server500.push(`(${ctx}) ${method} ${path} → ${res.status} ${text.slice(0, 220)}`);
    return { status: res.status, data };
}
async function ok(method, path, body, headers) {
    const r = await call(method, path, body, headers);
    if (r.status >= 400) throw new Error(`${method} ${path} → ${r.status} ${JSON.stringify(r.data).slice(0, 200)}`);
    return r.data;
}
const op = (type, order_id, payload = {}, extra = {}) => ({ op_id: randomUUID(), type, order_id, payload, at: Date.now(), ...extra });
async function one(H, o) { return (await ok('POST', '/t/ops', { ops: [o] }, H)).results[0]; }

// ---------------------------------------------------------------- akun demo (.demo-buku.md, tidak di-commit)
const md = readFileSync('.demo-buku.md', 'utf8');
const adm = md.match(/Admin lokal[^:]*:\s*(\S+)\s*\/\s*(\S+)/);
const own = md.match(/\|\s*Pemilik\s*\|\s*(\S+)\s*\|\s*(\S+)\s*\|/);
if (!adm || !own) { console.error('Format .demo-buku.md tidak dikenali — jalankan scripts/demo-buku.mjs dulu.'); process.exit(1); }
const login = async (email, password) => ({ authorization: 'Bearer ' + (await ok('POST', '/auth/login', { email, password })).access_token });
const A = await login(adm[1], adm[2]);
const U = await login(own[1], own[2]);
const me = await ok('GET', '/auth/me', null, U);
const tid = me.tenant.id;
const meta0 = await ok('GET', '/t/meta', null, U);
const oMain = meta0.outlets.find(o => o.has_books && o.has_cafe), oBook = meta0.outlets.find(o => o.has_books && !o.has_cafe);
const pinOf = {};
for (const m of md.matchAll(/^\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*(\d{4,6})\s*\|/gm)) pinOf[m[2]] = m[4];
const staffAll = (await ok('GET', '/t/staff', null, U)).items;
const mgrOf = o => staffAll.find(s => s.role === 'manager' && pinOf[s.name] && (s.outlet_ids || []).includes(o.id)) || staffAll.find(s => s.role === 'manager' && pinOf[s.name]);
async function device(outlet, type = 'pos') {
    const code = await ok('POST', '/t/pair-codes', { outlet_id: outlet.id, type, name: 'Audit ' + type + ' ' + outlet.name }, U);
    const p = await call('POST', '/auth/pair', { code: code.code });
    return p.status < 400 ? { H: { authorization: 'Bearer ' + p.data.access_token } } : { error: p };
}
async function staffH(dev, s) { const r = await ok('POST', '/t/staff-login', { staff_id: s.id, pin: pinOf[s.name] }, dev.H); return { ...dev.H, 'x-staff-token': r.staff_token }; }
const dMain = await device(oMain), dBook = await device(oBook);
const MG = staffH.bind(null);
const KM = await MG(dMain, mgrOf(oMain)), KB = await MG(dBook, mgrOf(oBook));
const shMain = randomUUID(), shBook = randomUUID();
for (const [K, sh] of [[KM, shMain], [KB, shBook]]) {
    const r = await one(K, op('shift.open', null, { shift_id: sh, opening_cash: 100000 }));
    if (!r.ok) throw new Error('Buka shift audit gagal: ' + r.error);
}

// Data awal saat semua fitur aktif: pre-order & voucher yang akan "tertinggal" ketika fitur dimatikan
const setFeatures = async f => ok('PUT', `/admin/tenants/${tid}/features`, { features: f }, A);
const ALL_ON = Object.fromEntries(KEYS.map(k => [k, true]));
await setFeatures(ALL_ON);
ctx = 'persiapan';
const boot0 = await ok('GET', '/t/bootstrap', null, KM);
let cat = [], since = 0;
for (let i = 0; i < 20; i++) { const r = await ok('GET', `/t/catalog?since=${since}`, null, KM); cat.push(...r.items); if (r.done) break; since = r.next; }
const pool = cat.filter(p => p.on && p.kd === 'book' && p.q >= 2).map(c => ({ id: c.id, name: c.n, price: c.op ?? c.p }));
if (pool.length < 80) throw new Error('Judul berstok di Toko Utama terlalu sedikit: ' + pool.length);
let pi = 0;
const nextBook = () => pool[pi++ % pool.length];
const cafe = (boot0.menus || []).find(m => m.is_active !== 0 && !m.sold_out);
const preLeft = (await ok('POST', '/t/preorders', { id: randomUUID(), customer_name: 'Audit DP', phone: '0800', items: [{ title: 'Buku Audit', qty: 1, price: 200000 }], deposit: 50000, method: 'cash', shift_id: shMain }, KM)).item;
const giftLeft = (await ok('POST', '/t/gift-cards', { id: randomUUID(), kind: 'gift', amount: 100000, customer_name: 'Audit GC', method: 'cash', shift_id: shMain }, KM)).items[0];

const kdsDev = await device(oMain, 'kds');
// pembayaran memakai voucher/DP lama harus juga bisa saat fitur OFF — ketiga tes 4) di bawah
// ---------------------------------------------------------------- kombinasi
const combos = [['semua aktif', {}], ...KEYS.map(k => [`${k} OFF`, { [k]: false }]),
    ['semua nonaktif', Object.fromEntries(KEYS.map(k => [k, false]))],
    ['meja OFF + pesan mandiri ON', { tables: false, selforder: true }],
    ['pre-order & voucher OFF', { preorder: false, giftcard: false }],
    ['bahan baku + promo OFF', { inventory: false, marketing: false }],
    ['konsinyasi + pre-order OFF, lainnya ON', { consign: false, preorder: false }]];

let Q = 'from=2026-12-01&to=2026-12-16';
const GATED = {
    '/t/consign/summary': 'consign', [`/t/consign/ledger?${Q}`]: 'consign', '/t/consign/settlements': 'consign',
    '/t/gift-cards': 'giftcard', '/t/preorders': 'preorder', '/t/ingredients': 'inventory', [`/t/reports/hpp?${Q}`]: 'inventory', '/t/stock': 'inventory', [`/t/stock/moves?${Q}`]: 'inventory',
    '/t/promos': 'marketing', '/t/customers': 'marketing', '/t/areas': 'tables', '/t/tables': 'tables', '/t/self-orders': 'selforder', '/t/table-qr': 'selforder'
};
const OPEN = ['/t/meta', '/t/settings', '/t/outlets', '/t/staff', '/t/products?limit=50', '/t/products/facets', '/t/categories', '/t/menus', '/t/modifier-groups',
    '/t/product-categories', '/t/price-rules', '/t/suppliers', '/t/bundles', '/t/outlet-menus', '/t/channel-prices', '/t/catalog', '/t/book-stock?limit=50',
    '/t/stock-docs', '/t/payables', `/t/expenses?${Q}`, `/t/orders?${Q}`, '/t/attention', `/t/days?${Q}`,
    `/t/reports/summary?${Q}`, `/t/reports/transactions?${Q}`, `/t/reports/items?${Q}`, `/t/reports/item-lines?${Q}`, `/t/reports/modifiers?${Q}`,
    `/t/reports/unsold?${Q}`, `/t/reports/monthly?${Q}`, `/t/reports/staff?${Q}`, `/t/reports/shifts?${Q}`, `/t/reports/daily?${Q}`,
    `/t/reports/departments?${Q}`, `/t/reports/pnl?${Q}`, `/t/reports/books?${Q}`, '/t/reports/inventory-value', '/t/reports/slow-moving', '/t/reports/reorder',
    '/t/reports/stock-conflicts', `/t/deposits/summary?${Q}`, '/t/audit', '/t/tickets'];

let seq = 1;
for (const [name, off] of combos) { try { await runCombo(name, off); } catch (e) { ctx = name; finding('BUG', 'skrip berhenti: ' + e.message.slice(0, 220)); } }
async function runCombo(name, off) {
    ctx = name;
    const f = { ...ALL_ON, ...off };
    await setFeatures(f);
    const metaF = (await ok('GET', '/t/meta', null, U)).features;
    for (const k of KEYS) if (metaF[k] !== f[k]) finding('BUG', `meta.features.${k}=${metaF[k]}, diharapkan ${f[k]}`);

    // 1) semua halaman/laporan pemilik
    const withOutlet = p => p + (p.includes('?') ? '&' : '?') + 'outlet=' + oMain.id;
    for (const p of OPEN) {
        const r = await call('GET', withOutlet(p), null, U);
        if (r.status >= 400 && r.status < 500) finding('BUG', `GET ${p} → ${r.status} ${r.data.code || ''} ${r.data.error || ''}`.slice(0, 200));
    }
    for (const [p, k] of Object.entries(GATED)) {
        const r = await call('GET', withOutlet(p), null, U);
        if (f[k] && r.status >= 400) finding('BUG', `GET ${p} (fitur ${k} aktif) → ${r.status} ${r.data.error || ''}`);
    }

    // 2) bootstrap tablet: metode bayar & daftar sesuai fitur
    for (const [label, K, outlet] of [['Utama', KM, oMain], ['Cabang', KB, oBook]]) {
        const b = await ok('GET', '/t/bootstrap', null, K);
        const codes = (b.payment_methods || []).map(m => m.code), pend = b.pending || {};
        if (codes.includes('voucher') !== !!(f.giftcard || pend.giftcard)) finding('BUG', `${label}: metode Voucher ${codes.includes('voucher') ? 'muncul' : 'hilang'} (giftcard=${f.giftcard}, saldo=${pend.giftcard})`);
        const wantDep = !!((f.preorder || pend.preorder) && outlet.has_books);
        if (codes.includes('deposit') !== wantDep) finding('BUG', `${label}: metode DP ${codes.includes('deposit') ? 'muncul' : 'hilang'} (preorder=${f.preorder})`);
        if (!f.marketing && (b.promos || []).length) finding('BUG', `${label}: promo otomatis masih dikirim saat promo OFF`);
        if (b.features && JSON.stringify(b.features) !== JSON.stringify(f)) finding('BUG', `${label}: bootstrap.features tidak sama dengan setelan admin`);
    }

    // 3) transaksi gabungan buku + kafe, bayar tunai (wajib selalu jalan)
    {
        const id = randomUUID();
        const bt = await ok('GET', '/t/bootstrap', null, KM);
        const tables = bt.tables || [];
        const busy = new Set((bt.open_orders || []).map(o => o.table_id).filter(Boolean));
        const freeTable = f.tables ? tables.find(tb => !busy.has(tb.id)) : null;
        let r = await one(KM, op('order.open', id, { id, order_no: `AUD-${seq++}`, channel: freeTable ? 'dine_in' : 'take_away', type: freeTable ? 'dine_in' : 'take_away', table_id: freeTable ? freeTable.id : null }));
        if (!r.ok) finding('BUG', `order.open gagal: ${r.code} ${r.error}`);
        const book = nextBook();
        const items = [{ id: randomUUID(), product_id: book.id, name: book.name, price: book.price, base_price: book.price, qty: 1, mods: [], dept: 'book' }];
        if (cafe) items.push({ id: randomUUID(), menu_id: cafe.id, name: cafe.name, price: cafe.price, base_price: cafe.price, qty: 1, mods: [], category_id: cafe.category_id, taxable: true });
        r = await one(KM, op('order.add_items', id, { items }));
        if (!r.ok) finding('BUG', `add_items gagal: ${r.code} ${r.error}`);
        const o = (await ok("GET", `/t/orders/${id}`, null, U)).order;
        r = await one(KM, op('order.pay', id, { payments: [{ id: randomUUID(), method: 'cash', amount: o.totals.total, tendered: o.totals.total }], shift_id: shMain }));
        if (!r.ok) finding('BUG', `bayar tunai buku+kafe gagal: ${r.code} ${r.error}`);
        // meja dikirim padahal fitur meja OFF (tablet lama belum muat ulang)
        if (!f.tables && tables.length === 0) {
            const any = (await ok('GET', '/t/meta', null, U));
            void any;
        }
    }

    // 4) pre-order & voucher: baru (harus ikut saklar) + sisa lama (harus tetap bisa diselesaikan)
    {
        const r = await call('POST', '/t/preorders', { id: randomUUID(), customer_name: 'Baru', phone: '0811', items: [{ title: 'X', qty: 1, price: 50000 }], deposit: 10000, method: 'cash', shift_id: shBook }, KB);
        if (f.preorder !== (r.status < 400)) finding('BUG', `buat pre-order baru (preorder=${f.preorder}) → ${r.status} ${r.data.error || ''}`);
        const g = await call('POST', '/t/gift-cards', { id: randomUUID(), kind: 'gift', amount: 25000, method: 'qris', shift_id: shBook }, KB);
        if (f.giftcard !== (g.status < 400)) finding('BUG', `jual voucher baru (giftcard=${f.giftcard}) → ${g.status} ${g.data.error || ''}`);
        // pakai voucher lama Rp1.000 & DP lama Rp1.000
        for (const [method, ref, key] of [['voucher', giftLeft.code, 'giftcard'], ['deposit', preLeft.doc_no, 'preorder']]) {
            const id = randomUUID(), book = nextBook();
            await one(KM, op('order.open', id, { id, order_no: `AUD-${seq++}`, channel: 'take_away', type: 'take_away' }));
            await one(KM, op('order.add_items', id, { items: [{ id: randomUUID(), product_id: book.id, name: book.name, price: book.price, base_price: book.price, qty: 1, mods: [], dept: 'book' }] }));
            const o = (await ok("GET", `/t/orders/${id}`, null, U)).order;
            const pr = await one(KM, op('order.pay', id, { payments: [{ id: randomUUID(), method, ref, amount: 1000 }, { id: randomUUID(), method: 'cash', amount: o.totals.total - 1000, tendered: o.totals.total - 1000 }], shift_id: shMain }));
            if (!pr.ok && f[key]) finding('BUG', `bayar pakai ${method} lama (fitur aktif) gagal: ${pr.code} ${pr.error}`);
            if (!pr.ok && !f[key]) {
                finding('BUG', `${method} yang sudah dibayar pelanggan tidak bisa dipakai saat fitur ${key} dimatikan (${pr.code})`);
                await one(KM, op('order.void', id, { reason: 'audit', approval: null }));
            }
        }
        const lk = await call('GET', `/t/deposits/lookup?kind=deposit&code=${preLeft.doc_no}`, null, KM);
        if (lk.status >= 400) finding('BUG', `cek saldo DP lama ditolak saat pre-order OFF (${lk.status})`);
    }

    // 5) konsinyasi: settlement penjualan titipan lama
    {
        const r = await call('GET', '/t/consign/summary', null, U);
        if (r.status >= 400) finding('BUG', 'ringkasan & settlement konsinyasi tertutup saat fitur OFF — hak supplier atas penjualan titipan yang sudah terjadi tidak bisa dibayar');
        const sup = (await ok('GET', '/t/suppliers', null, U)).items.find(s => s.kind === 'consign' || s.kind === 'both');
        if (sup) {
            const pr = await call('POST', '/t/products', { name: `Titipan audit ${seq++}`, kind: 'book', price: 30000, ownership: 'consign', supplier_id: sup.id, consign_scheme: 'percent_revenue', consign_value: 30 }, U);
            if (f.consign && pr.status >= 400) finding('BUG', `buat judul titipan (konsinyasi aktif) → ${pr.status} ${pr.data.error || ''}`);
            if (!f.consign && pr.status < 400) finding('WARN', 'judul titipan baru tetap bisa dibuat saat konsinyasi OFF');
        }
    }

    // 6) KDS, pesan mandiri, Mode AI, bahan baku
    {
        const kc = await call('POST', '/t/pair-codes', { outlet_id: oMain.id, type: 'kds', name: 'Audit KDS' }, U);
        if (f.kds && kc.status >= 400) finding('BUG', `kode pairing KDS (aktif) gagal ${kc.status}`);
        if (!f.kds && kc.status < 400) finding('BUG', 'kode pairing KDS tetap terbit saat KDS OFF');
        const k = kdsDev;
        if (!f.kds && k) {
            const b = await call('GET', '/t/tickets', null, k.H);
            if (b.status < 400) finding('BUG', 'perangkat KDS tetap bisa membaca tiket saat KDS OFF');
        }
        const m = await call('GET', `/public/${tid}/menu?outlet=${oMain.id}`, null);
        if (!f.selforder && m.status !== 409) finding('BUG', `menu QR publik saat pesan mandiri OFF → ${m.status}`);
        if (!f.ai) {
            const ai = await call('POST', '/assist', { question: 'tes' }, U);
            if (ai.status !== 403) finding('BUG', `Mode AI OFF tetapi /assist → ${ai.status}`);
        }
        const ing = await call('GET', '/t/ingredients', null, U);
        void ing; // baca data bahan baku tetap boleh saat OFF (ubah ditolak) — disengaja
    }
}

// ---------------------------------------------------------------- pulihkan & ringkasan
ctx = 'akhir';
await setFeatures(ALL_ON);
for (const [K, sh] of [[KM, shMain], [KB, shBook]]) {
    const s = (await ok('GET', '/t/shifts/current', null, K)).item || (await ok('GET', `/t/shifts/${sh}`, null, U)).item;
    const r = await one(K, op('shift.close', null, { shift_id: sh, closing_cash: s ? (s.summary?.expected_cash ?? s.expected_cash ?? 0) : 0 }));
    if (!r.ok) finding('BUG', `tutup shift audit gagal: ${r.code} ${r.error}`);
}
const uniq = a => [...new Set(a)];
console.log(`\n\nKombinasi diuji: ${combos.length}`);
console.log(`Error server (5xx): ${server500.length}`);
uniq(server500).forEach(x => console.log('  ' + x));
console.log(`Temuan: ${findings.length}`);
uniq(findings).forEach(x => console.log('  ' + x));
process.exit(server500.length || findings.some(x => x.startsWith('[BUG]')) ? 1 : 0);
