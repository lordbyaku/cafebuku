// Toko Buku — katalog produk ritel (buku/ATK), sinkron katalog tablet, stok per outlet, kartu stok, impor Excel, cari ISBN.
import '../../public/js/shared/retail.js';
import { bad, notFound, readJson, json, forbidden } from '../lib/http.js';
import { pick } from '../lib/validate.js';
import { businessDate } from '../lib/time.js';
import { parseJson, requirePerm, requireOutlet, scopeOutlets, actorName, can, features, requireFeature, memo, stockStamp } from './base.js';
import { getOutlet, audit } from './master.js';
import { moveStock, receiveCost, freeQty, chunked, inList, priceRules, checkSupplierKind, supplierAllows } from './retail-core.js';

const { Retail } = globalThis;
const now = () => Date.now();

export const productSpec = {
    name: { type: 'str', required: true, max: 160, label: 'Judul / nama produk' },
    barcode: { type: 'str', max: 40, default: '' },
    isbn: { type: 'str', max: 20, default: '' },
    sku: { type: 'str', max: 40, default: '' },
    author: { type: 'str', max: 160, default: '' },
    publisher: { type: 'str', max: 100, default: '' },
    year: { type: 'idnull', default: null },
    language: { type: 'str', max: 30, default: '' },
    format: { type: 'str', max: 30, default: '' },
    pages: { type: 'idnull', default: null },
    description: { type: 'str', max: 1000, default: '' },
    category_id: { type: 'idnull', default: null },
    kind: { type: 'str', enum: ['book', 'merch'], default: 'book' },
    price: { type: 'int', min: 0, max: 100000000, required: true, label: 'Harga jual' },
    compare_price: { type: 'idnull', default: null },
    cost: { type: 'num', min: 0, max: 100000000, default: 0 },
    taxable: { type: 'bool', default: 0 },
    ownership: { type: 'str', enum: ['owned', 'consign'], default: 'owned' },
    supplier_id: { type: 'idnull', default: null },
    consign_scheme: { type: 'str', enum: ['', 'percent_revenue', 'fixed_fee', 'net_price'], default: '' },
    consign_value: { type: 'raw', default: null },
    image_id: { type: 'str', max: 60, default: null },
    min_stock: { type: 'int', min: 0, max: 100000, default: 2 },
    weight: { type: 'int', min: 0, max: 50000, default: 0, label: 'Berat (gram)' },
    online: { type: 'bool', default: 1 },
    is_active: { type: 'bool', default: 1 }
};

/** Normalisasi & validasi data produk (barcode unik, ISBN valid, konsinyasi wajib supplier). */
function cleanProduct(t, d, id) {
    if (d.isbn !== undefined && d.isbn) {
        const v = Retail.isbn13(d.isbn);
        if (!v) throw bad(`ISBN "${d.isbn}" tidak valid (periksa digit terakhir)`);
        d.isbn = v;
    }
    if (d.barcode !== undefined) d.barcode = String(d.barcode).replace(/\s+/g, '');
    if (d.barcode === '' && d.isbn) d.barcode = d.isbn; // buku: barcode = ISBN-13 di sampul belakang
    if (d.barcode) {
        const dup = t.db.one('SELECT id, name FROM products WHERE barcode = ? AND id != ?', d.barcode, id || 0);
        if (dup) throw bad(`Barcode ${d.barcode} sudah dipakai "${dup.name}"`);
    }
    if (d.compare_price !== undefined && d.compare_price !== null && d.compare_price < 0) d.compare_price = null;
    if (d.consign_scheme === '') { d.consign_scheme = null; d.consign_value = null; }
    if (d.consign_value !== undefined && d.consign_value !== null) {
        const v = Number(d.consign_value);
        if (!Number.isFinite(v) || v < 0) throw bad('Nilai skema konsinyasi tidak valid');
        d.consign_value = v;
    }
    if (d.supplier_id && !t.db.one('SELECT id FROM suppliers WHERE id = ?', d.supplier_id)) throw bad('Supplier tidak ditemukan');
    if (d.category_id && !t.db.one('SELECT id FROM product_categories WHERE id = ?', d.category_id)) throw bad('Kategori tidak ditemukan');
    if (d.year !== undefined && d.year !== null && (d.year < 1000 || d.year > 2200)) throw bad('Tahun terbit tidak valid');
    return d;
}

/** Barcode internal berikutnya (awalan 20) untuk barang tanpa ISBN/EAN pabrik. */
export function nextInternalCode(t) {
    for (; ;) {
        const code = Retail.internalCode(t.db.counter('product_code'));
        if (!t.db.one('SELECT id FROM products WHERE barcode = ?', code)) return code;
    }
}

const outletsWithBooks = (t, a) => {
    const scope = scopeOutlets(a);
    return t.db.all('SELECT id, name, code, is_active, has_books FROM outlets WHERE has_books = 1 ORDER BY id').filter(o => scope === null || scope.includes(o.id));
};

/** Produk untuk tablet kasir (ringkas). */
const catalogRow = (p, s) => ({
    id: p.id, b: p.barcode, i: p.isbn, k: p.sku, n: p.name, a: p.author, pb: p.publisher, c: p.category_id, kd: p.kind,
    p: p.price, cp: p.compare_price, tx: p.taxable, sp: p.supplier_id, img: p.image_id, on: p.is_active,
    q: freeQty(s), op: s ? s.price : null, sh: s ? s.shelf : '', mn: Retail.minOf(p, s)
});

/** Angka dari Excel/tempelan: "Rp 89.000", "89.000,00", "48333.333" → bilangan bulat. Kosong → null, tidak dikenali → NaN. */
export function amountOf(v) {
    const raw = String(v ?? '').trim();
    if (!raw || raw === '-') return null;
    if (/^\d{4,}\.\d+$/.test(raw) || /^\d+\.\d{4,}$/.test(raw)) return Math.round(Number(raw));
    if (!/^(rp\.?\s*)?\d[\d.,\s]*$/i.test(raw)) return NaN;
    return Number(raw.replace(/^rp\.?/i, '').replace(/[.,]\d{1,2}$/, '').replace(/\D/g, ''));
}
/** Diskon faktur: "35%", "35", "32,5", 0.35 (sel persen Excel) → persen. */
export function percentOf(v) {
    const raw = String(v ?? '').trim();
    if (!raw || raw === '-') return null;
    const n = Number(raw.replace('%', '').replace(',', '.').trim());
    if (!Number.isFinite(n) || n < 0) return NaN;
    const p = !raw.includes('%') && n > 0 && n < 1 ? n * 100 : n;
    return p < 100 ? p : NaN;
}

/** Cocokkan baris faktur dengan katalog. Mengembalikan baris siap pakai (product_id null = judul baru) dan daftar kesalahan. */
export function resolveRows(t, rows, { own, supId }) {
    const code = r => {
        const raw = String(r.isbn || '').trim() || String(r.barcode || '').trim();
        const isbn = Retail.isbn13(raw);
        // ISBN salah cetak tetap dipakai sebagai barcode, karena itulah yang terbaca pemindai
        return { raw, isbn, barcode: String(r.barcode || '').replace(/\s+/g, '') || isbn || raw.replace(/[\s-]/g, '') };
    };
    const codes = [...new Set(rows.flatMap(r => { const c = code(r); return [c.isbn, c.barcode]; }).filter(Boolean))];
    const found = chunked(codes, part => t.db.all(`SELECT id, barcode, isbn FROM products WHERE barcode IN (${inList(part.length)}) OR isbn IN (${inList(part.length)})`, ...part, ...part), 45);
    const byCode = new Map(found.flatMap(p => [[p.isbn, p.id], [p.barcode, p.id]]).filter(([k]) => k));
    const names = [...new Set(rows.filter(r => !code(r).raw).map(r => String(r.name || '').trim().toLowerCase()).filter(Boolean))];
    const byName = new Map();
    for (const p of chunked(names, part => t.db.all(`SELECT id, lower(name) AS k FROM products WHERE is_active = 1 AND lower(name) IN (${inList(part.length)})`, ...part))) byName.set(p.k, byName.has(p.k) ? null : p.id);
    const ids = [...new Set([...byCode.values(), ...byName.values()].filter(Boolean))];
    const prods = new Map(chunked(ids, part => t.db.all(`SELECT * FROM products WHERE id IN (${inList(part.length)})`, ...part)).map(p => [p.id, p]));

    const errors = [], merged = new Map();
    rows.forEach((r, i) => {
        const line = Math.max(1, Math.round(Number(r._line)) || i + 2);
        const err = error => { errors.push({ line, error }); };
        const c = code(r), name = String(r.name || '').trim();
        if (/^\d+([.,]\d+)?e\+?\d+$/i.test(c.raw)) return err(`Kode "${c.raw}" terpotong oleh Excel. Ubah format kolom ISBN menjadi Teks lalu isi ulang`);
        if (c.barcode.length > 40) return err('Barcode lebih dari 40 karakter');
        if (!name && !c.raw) return err('Judul dan ISBN kosong');
        const lname = name.toLowerCase();
        if (!c.raw && byName.get(lname) === null) return err(`Ada lebih dari satu "${name}" di katalog. Isi ISBN/barcode-nya`);
        const id = (c.isbn && byCode.get(c.isbn)) || byCode.get(c.barcode) || (!c.raw && byName.get(lname)) || null;
        const p = id ? prods.get(id) : null;
        const qty = amountOf(r.qty), price = amountOf(r.price), net = amountOf(r.cost), disc = percentOf(r.discount);
        if (!Number.isInteger(qty) || qty < 1 || qty > 100000) return err('Jumlah kosong atau tidak valid');
        if (Number.isNaN(price) || price > 100000000) return err(`Harga jual tidak valid: "${String(r.price).slice(0, 20)}"`);
        if (Number.isNaN(net) || net > 100000000) return err(`Harga beli tidak valid: "${String(r.cost).slice(0, 20)}"`);
        if (Number.isNaN(disc)) return err(`Diskon tidak valid: "${String(r.discount).slice(0, 20)}"`);
        const base = price || (p ? p.price : 0);
        let cost = net !== null ? net : disc !== null && base ? Math.round(base * (1 - disc / 100)) : p ? Math.round(p.cost || 0) : null;
        if (own === 'consign' && cost === null) cost = 0;
        if (p) {
            if (!p.is_active) return err(`"${p.name}" nonaktif di katalog. Aktifkan dulu di Katalog Buku`);
            if (p.ownership !== own) return err(`"${p.name}" berstatus ${p.ownership === 'consign' ? 'konsinyasi' : 'beli putus'}, pisahkan dokumennya`);
            if (own === 'consign' && p.supplier_id !== supId) return err(`"${p.name}" adalah titipan supplier lain`);
        } else {
            if (!name) return err(`Kode ${c.raw} belum ada di katalog. Isi judulnya`);
            if (name.length > 160) return err('Judul lebih dari 160 karakter');
            if (!price) return err(`"${name}" belum ada di katalog. Isi harga jualnya`);
            if (cost === null) return err(`"${name}": isi harga beli atau diskon`);
        }
        const key = p ? 'p' + p.id : 'n' + (c.barcode || name).toLowerCase(), prev = merged.get(key);
        if (prev) { // judul yang sama di dua baris faktur
            if (prev.cost !== cost) return err(`"${prev.name}" muncul dua kali dengan harga beli berbeda. Gabungkan dulu`);
            prev.qty += qty;
            return undefined;
        }
        merged.set(key, {
            product_id: p ? p.id : null, isNew: !p, name: p ? p.name : name, barcode: p ? p.barcode : c.barcode, isbn: c.isbn, qty, cost, price: p ? p.price : price,
            author: String(r.author || '').trim().slice(0, 160), publisher: String(r.publisher || '').trim().slice(0, 100), category: String(r.category || '').trim().slice(0, 60),
            kind: /^(atk|merch|non.?buku|alat)/i.test(String(r.kind || '').trim()) ? 'merch' : 'book'
        });
        return undefined;
    });
    return { items: [...merged.values()], errors };
}

export function registerRetail(router) {
    // ---------------------------------------------------------------- sinkron katalog tablet (delta)
    // since = penanda dari sinkron sebelumnya (ms). Halaman 2000 baris; tablet mengulang sampai done.
    router.on('GET', '/catalog', (t, req, a, p, url) => {
        const outletId = Number(url.searchParams.get('outlet') || a.outlet_id);
        requireOutlet(a, outletId);
        const outlet = getOutlet(t, outletId);
        if (!outlet.has_books) return { items: [], next: 0, done: true, server_time: now() };
        const since = Math.max(0, Number(url.searchParams.get('since') || 0));
        const LIMIT = 2000;
        // produk berubah sejak 'since' + produk yang stok/harga outletnya berubah
        const changed = t.db.all('SELECT id, updated_at AS u FROM products WHERE updated_at > ? ORDER BY updated_at LIMIT ?', since, LIMIT + 1);
        const stockChanged = t.db.all('SELECT product_id AS id, updated_at AS u FROM product_stock WHERE outlet_id = ? AND updated_at > ? ORDER BY updated_at LIMIT ?', outletId, since, LIMIT + 1);
        const all = [...changed, ...stockChanged].sort((x, y) => x.u - y.u);
        let take = all.slice(0, LIMIT);
        // jangan memotong di tengah waktu yang sama (agar penanda berikutnya aman)
        const done = all.length <= LIMIT;
        if (!done) { const lastU = take[take.length - 1].u; take = take.filter(x => x.u < lastU); if (!take.length) take = all.filter(x => x.u === all[0].u); }
        const ids = [...new Set(take.map(x => x.id))];
        const products = new Map(chunked(ids, part => t.db.all(`SELECT * FROM products WHERE id IN (${inList(part.length)})`, ...part)).map(x => [x.id, x]));
        const stock = new Map(chunked(ids, part => t.db.all(`SELECT * FROM product_stock WHERE outlet_id = ? AND product_id IN (${inList(part.length)})`, outletId, ...part)).map(x => [x.product_id, x]));
        const items = ids.map(id => products.get(id)).filter(Boolean).map(x => catalogRow(x, stock.get(x.id)));
        return { items, next: take.length ? take[take.length - 1].u : since, done, server_time: now(), ...(since ? {} : { total: t.db.val('SELECT COUNT(*) FROM products WHERE is_active = 1') }) };
    });

    // Stok satu judul di semua outlet (cek stok cabang lain dari kasir)
    router.on('GET', '/products/:id/availability', (t, req, a, p) => {
        const prod = t.db.one('SELECT id, name, min_stock FROM products WHERE id = ?', Number(p.id));
        if (!prod) throw notFound('Produk tidak ditemukan');
        const rows = t.db.all('SELECT o.id, o.name, o.address, o.phone, COALESCE(s.qty - s.reserved, 0) AS qty, s.shelf FROM outlets o LEFT JOIN product_stock s ON s.outlet_id = o.id AND s.product_id = ? WHERE o.is_active = 1 AND o.has_books = 1 ORDER BY o.id', prod.id);
        return { product: prod, outlets: rows };
    });

    // ---------------------------------------------------------------- katalog (Back Office)
    router.on('GET', '/products', (t, req, a, p, url) => {
        const q = url.searchParams;
        const where = [], args = [];
        const term = (q.get('q') || '').trim();
        if (term) {
            const digits = term.replace(/[^0-9Xx]/g, '');
            if (digits.length >= 8 && digits.length === term.replace(/[\s-]/g, '').length) { where.push('(p.barcode = ? OR p.isbn = ? OR p.sku = ?)'); const code = Retail.isbn13(digits) || digits; args.push(code, code, term); }
            else { where.push('(p.name LIKE ? OR p.author LIKE ? OR p.publisher LIKE ? OR p.sku LIKE ? OR p.barcode LIKE ?)'); const like = `%${term}%`; args.push(like, like, like, like, like); }
        }
        if (q.get('category')) { where.push('p.category_id = ?'); args.push(Number(q.get('category'))); }
        if (q.get('publisher')) { where.push('p.publisher = ?'); args.push(q.get('publisher')); }
        if (q.get('author')) { where.push('p.author = ?'); args.push(q.get('author')); }
        if (q.get('supplier')) { where.push('p.supplier_id = ?'); args.push(Number(q.get('supplier'))); }
        if (q.get('ownership')) { where.push('p.ownership = ?'); args.push(q.get('ownership')); }
        if (q.get('kind')) { where.push('p.kind = ?'); args.push(q.get('kind')); }
        const active = q.get('active') ?? '1';
        if (active !== 'all') { where.push('p.is_active = ?'); args.push(active === '0' ? 0 : 1); }
        const outlet = Number(q.get('outlet') || 0);
        if (outlet) requireOutlet(a, outlet);
        const scope = scopeOutlets(a);
        const stockExpr = outlet ? '(SELECT qty FROM product_stock WHERE outlet_id = ? AND product_id = p.id)'
            : `(SELECT SUM(qty) FROM product_stock WHERE product_id = p.id${scope ? ` AND outlet_id IN (${scope.join(',') || 0})` : ''})`;
        const stockArgs = outlet ? [outlet] : [];
        const low = q.get('low') === '1';
        if (low) { where.push(`COALESCE(${stockExpr}, 0) <= p.min_stock`); args.push(...stockArgs); }
        const W = where.length ? 'WHERE ' + where.join(' AND ') : '';
        const sorts = { name: 'p.name', newest: 'p.id DESC', price: 'p.price DESC', stock: 'stock DESC', stock_asc: 'stock ASC', updated: 'p.updated_at DESC' };
        const sort = sorts[q.get('sort')] || 'p.name';
        const limit = Math.min(200, Math.max(1, Number(q.get('limit') || 50)));
        const page = Math.max(1, Number(q.get('page') || 1));
        const total = memo(t, 'pcount|' + W + '|' + JSON.stringify(args), stockStamp(t), () => t.db.val(`SELECT COUNT(*) FROM products p ${W}`, ...args));
        const rows = t.db.all(`SELECT p.*, COALESCE(${stockExpr}, 0) AS stock FROM products p ${W} ORDER BY ${sort} LIMIT ? OFFSET ?`, ...stockArgs, ...args, limit, (page - 1) * limit);
        if (!can(a, 'inventory')) for (const r of rows) delete r.cost; // harga beli hanya untuk yang berwenang
        return { items: rows, total, page, limit };
    });

    // Daftar penerbit/pengarang (saran isian & filter)
    router.on('GET', '/products/facets', (t, req, a, p, url) => {
        const f = url.searchParams.get('field') === 'author' ? 'author' : 'publisher';
        return { items: memo(t, 'facets|' + f, String(t.db.val('SELECT MAX(updated_at) FROM products') || 0), () => t.db.all(`SELECT ${f} AS name, COUNT(*) AS n FROM products WHERE ${f} != '' AND is_active = 1 GROUP BY ${f} ORDER BY n DESC LIMIT 500`)) };
    });

    router.on('GET', '/products/code', t => ({ code: nextInternalCode(t) }));

    // ---------------------------------------------------------------- cari data buku dari ISBN
    // Sumber dicari bersamaan: Open Library, Perpusnas ISBN (penerbit Indonesia 978602/978623),
    // OneSearch Indonesia (katalog perpustakaan), Google Books (hanya bila GOOGLE_BOOKS_KEY diisi).
    router.on('GET', '/products/lookup', async (t, req, a, p, url) => {
        requirePerm(a, 'inventory');
        const isbn = Retail.isbn13(url.searchParams.get('isbn'));
        if (!isbn) throw bad('ISBN tidak valid');
        const existing = t.db.one('SELECT id, name FROM products WHERE isbn = ? OR barcode = ?', isbn, isbn);
        return { isbn, existing, ...(await lookupIsbn(isbn, t.env)) };
    });

    router.on('GET', '/products/:id', (t, req, a, p) => {
        const prod = t.db.one('SELECT * FROM products WHERE id = ?', Number(p.id));
        if (!prod) throw notFound('Produk tidak ditemukan');
        const outs = outletsWithBooks(t, a);
        const stock = Object.fromEntries(t.db.all('SELECT * FROM product_stock WHERE product_id = ?', prod.id).map(s => [s.outlet_id, s]));
        if (!can(a, 'inventory')) delete prod.cost;
        return { item: prod, stock: outs.map(o => ({ outlet_id: o.id, outlet: o.name, qty: 0, price: null, shelf: '', min_stock: null, ...(stock[o.id] || {}) })) };
    });

    router.on('POST', '/products', async (t, req, a) => {
        requirePerm(a, 'inventory');
        const body = await readJson(req);
        const d = cleanProduct(t, pick(body, productSpec));
        if (d.ownership === 'consign' && !d.supplier_id) throw bad('Produk konsinyasi wajib memilih supplier (penitip)');
        if (d.ownership === 'consign') requireFeature(t, 'consign');
        checkSupplierKind(t, d.supplier_id, d.ownership || 'owned');
        if (!d.barcode) d.barcode = nextInternalCode(t);
        d.created_at = d.updated_at = now();
        const row = t.db.insert('products', d);
        audit(t, null, 'product_create', row.name, a, { id: row.id, price: row.price });
        return json({ item: row }, 201);
    });

    router.on('PATCH', '/products/:id', async (t, req, a, p) => {
        requirePerm(a, 'inventory');
        const cur = t.db.one('SELECT * FROM products WHERE id = ?', Number(p.id));
        if (!cur) throw notFound('Produk tidak ditemukan');
        const d = cleanProduct(t, pick(await readJson(req), productSpec, { partial: true }), cur.id);
        const own = d.ownership || cur.ownership;
        if (own === 'consign' && !(d.supplier_id !== undefined ? d.supplier_id : cur.supplier_id)) throw bad('Produk konsinyasi wajib memilih supplier (penitip)');
        if (d.ownership === 'consign' && cur.ownership !== 'consign') requireFeature(t, 'consign');
        if (d.supplier_id !== undefined || d.ownership) checkSupplierKind(t, d.supplier_id !== undefined ? d.supplier_id : cur.supplier_id, own);
        const stockAll = t.db.val('SELECT COALESCE(SUM(MAX(qty, 0)), 0) FROM product_stock WHERE product_id = ?', cur.id);
        if (d.ownership && d.ownership !== cur.ownership && stockAll > 0) throw bad('Status kepemilikan (beli putus/konsinyasi) hanya bisa diubah saat stok semua outlet 0');
        // buku titipan milik penitip lama: tarik dulu ke penitip lama sebelum dipindah ke penitip lain
        if (own === 'consign' && cur.ownership === 'consign' && d.supplier_id !== undefined && Number(d.supplier_id) !== Number(cur.supplier_id) && stockAll > 0) {
            throw bad(`Masih ada ${stockAll} eks titipan penitip lama di toko. Tarik dulu lewat Konsinyasi → Stok titipan, baru ganti penitip.`);
        }
        if (d.barcode === '') d.barcode = cur.isbn || nextInternalCode(t);
        d.updated_at = now();
        const out = t.db.update('products', cur.id, d);
        if (d.price !== undefined && d.price !== cur.price) audit(t, null, 'product_price', cur.name, a, { id: cur.id, from: cur.price, to: d.price });
        return { item: out };
    });

    router.on('DELETE', '/products/:id', (t, req, a, p) => {
        requirePerm(a, 'inventory');
        const cur = t.db.one('SELECT * FROM products WHERE id = ?', Number(p.id));
        if (!cur) throw notFound('Produk tidak ditemukan');
        t.db.exec('UPDATE products SET is_active = 0, updated_at = ? WHERE id = ?', now(), cur.id);
        return { ok: true };
    });

    // Pengaturan per outlet: harga khusus, rak, stok minimum
    router.on('PUT', '/products/:id/outlet', async (t, req, a, p) => {
        requirePerm(a, 'inventory');
        const prod = t.db.one('SELECT id, name FROM products WHERE id = ?', Number(p.id));
        if (!prod) throw notFound('Produk tidak ditemukan');
        const body = await readJson(req);
        const outletId = Number(body.outlet_id);
        requireOutlet(a, outletId);
        getOutlet(t, outletId);
        const price = body.price === '' || body.price === null || body.price === undefined ? null : Math.max(0, Math.round(Number(body.price)));
        const min = body.min_stock === '' || body.min_stock === null || body.min_stock === undefined ? null : Math.max(0, Math.round(Number(body.min_stock)));
        if ((price !== null && !Number.isFinite(price)) || (min !== null && !Number.isFinite(min))) throw bad('Angka tidak valid');
        t.db.exec(`INSERT INTO product_stock (outlet_id, product_id, qty, price, shelf, min_stock, updated_at) VALUES (?, ?, 0, ?, ?, ?, ?)
            ON CONFLICT(outlet_id, product_id) DO UPDATE SET price = excluded.price, shelf = excluded.shelf, min_stock = excluded.min_stock, updated_at = excluded.updated_at`,
            outletId, prod.id, price, String(body.shelf || '').trim().slice(0, 30), min, now());
        return { ok: true };
    });

    // Kartu stok (riwayat mutasi) satu judul
    router.on('GET', '/products/:id/moves', (t, req, a, p, url) => {
        requirePerm(a, 'inventory');
        const outlet = Number(url.searchParams.get('outlet') || 0);
        const scope = scopeOutlets(a);
        if (outlet) requireOutlet(a, outlet);
        const ids = outlet ? [outlet] : scope;
        const rows = t.db.all(`SELECT m.*, o.name AS outlet FROM product_moves m JOIN outlets o ON o.id = m.outlet_id WHERE m.product_id = ?${ids ? ` AND m.outlet_id IN (${ids.join(',') || 0})` : ''} ORDER BY m.created_at DESC, m.id DESC LIMIT 500`, Number(p.id));
        return { items: rows };
    });

    // ---------------------------------------------------------------- impor katalog (Excel/CSV dibaca di browser)
    // Baris: judul, isbn/barcode, sku, pengarang, penerbit, tahun, kategori, harga, harga_coret, harga_beli, rak, stok, min_stok, kepemilikan, supplier
    router.on('POST', '/products/import', async (t, req, a) => {
        requirePerm(a, 'inventory');
        const body = await readJson(req, 6_000_000);
        const rows = Array.isArray(body.rows) ? body.rows : [];
        if (!rows.length) throw bad('Tidak ada baris untuk diimpor');
        if (rows.length > 2000) throw bad('Maksimal 2000 baris per kiriman (aplikasi mengirim bertahap)');
        const outletId = body.outlet_id ? Number(body.outlet_id) : null;
        if (outletId) { requireOutlet(a, outletId); if (!getOutlet(t, outletId).has_books) throw bad('Outlet tujuan stok awal tidak menjual buku'); }
        const cats = new Map(t.db.all('SELECT id, name FROM product_categories').map(c => [c.name.trim().toLowerCase(), c.id]));
        const sups = new Map(t.db.all('SELECT id, name FROM suppliers').map(s => [s.name.trim().toLowerCase(), s.id]));
        const errors = [], plan = [], seen = new Set(), newCats = new Map(), newSups = new Map(), supNeed = new Map();
        const consignOn = features(t).consign;
        // pencocokan: barcode/ISBN → SKU (dibaca per potongan agar ringan)
        const codes = [...new Set(rows.flatMap(r => [String(r.isbn || '').trim(), String(r.barcode || '').trim()]).map(c => Retail.isbn13(c) || c.replace(/\s+/g, '')).filter(Boolean))];
        const byCode = new Map(chunked(codes, part => t.db.all(`SELECT id, barcode, isbn FROM products WHERE barcode IN (${inList(part.length)}) OR isbn IN (${inList(part.length)})`, ...part, ...part), 45).flatMap(p => [[p.barcode, p.id], [p.isbn, p.id]]).filter(([k]) => k));
        const skus = [...new Set(rows.map(r => String(r.sku || '').trim()).filter(Boolean))];
        const bySku = new Map(chunked(skus, part => t.db.all(`SELECT id, sku FROM products WHERE sku IN (${inList(part.length)})`, ...part)).map(p => [p.sku, p.id]));
        // baris tanpa kode (mis. ATK tanpa barcode): cocokkan nama yang sama persis bila hanya ada satu produk bernama itu — impor ulang/stok cabang tidak membuat duplikat
        const bare = [...new Set(rows.filter(r => !String(r.isbn || '').trim() && !String(r.barcode || '').trim() && !String(r.sku || '').trim()).map(r => String(r.name || '').trim().toLowerCase()).filter(Boolean))];
        const byName = new Map();
        for (const p of chunked(bare, part => t.db.all(`SELECT id, lower(name) AS k FROM products WHERE lower(name) IN (${inList(part.length)})`, ...part))) byName.set(p.k, byName.has(p.k) ? null : p.id);
        const num = (v, label, line, { allowEmpty = true } = {}) => {
            const raw = String(v ?? '').trim();
            if (!raw) return allowEmpty ? null : (errors.push({ line, error: `${label} kosong` }), undefined);
            if (!/^(rp\.?\s*)?-?\d[\d.,\s]*$/i.test(raw)) { errors.push({ line, error: `${label} tidak valid: "${raw.slice(0, 20)}"` }); return undefined; }
            return Number(raw.replace(/[.,]\d{1,2}$/, '').replace(/[^\d-]/g, ''));
        };
        rows.forEach((r, i) => {
            const line = Math.max(2, Math.round(Number(r._line)) || i + 2);
            const name = String(r.name || '').trim();
            if (!name) return errors.push({ line, error: 'Judul kosong' });
            if (name.length > 160) return errors.push({ line, error: 'Judul lebih dari 160 karakter' });
            const isbnRaw = String(r.isbn || '').trim();
            const isbn = isbnRaw ? Retail.isbn13(isbnRaw) : '';
            if (isbnRaw && !isbn) return errors.push({ line, error: `ISBN tidak valid: ${isbnRaw}` });
            const barcode = String(r.barcode || '').replace(/\s+/g, '') || isbn;
            const sku = String(r.sku || '').trim().slice(0, 40);
            const key = (barcode || sku || name).toLowerCase();
            if (seen.has(key)) return errors.push({ line, error: `Duplikat di berkas: ${barcode || sku || name}` });
            seen.add(key);
            const price = num(r.price, 'Harga jual', line, { allowEmpty: false });
            const compare = num(r.compare_price, 'Harga coret', line);
            const cost = num(r.cost, 'Harga beli', line);
            const stock = num(r.stock, 'Stok', line);
            const min = num(r.min_stock, 'Stok minimum', line);
            const year = num(r.year, 'Tahun', line);
            const weight = num(r.weight, 'Berat (gram)', line);
            if (weight < 0 || weight > 50000) return errors.push({ line, error: 'Berat harus 0–50000 gram' });
            if ([price, compare, cost, stock, min, year, weight].includes(undefined)) return;
            if (price > 100000000) return errors.push({ line, error: 'Harga terlalu besar' });
            const category = String(r.category || '').trim().slice(0, 60);
            if (category && !cats.has(category.toLowerCase())) newCats.set(category.toLowerCase(), category);
            const own = /^(konsinyasi|consign|titip|k)$/i.test(String(r.ownership || '').trim()) ? 'consign' : 'owned';
            const supplier = String(r.supplier || '').trim().slice(0, 80);
            if (own === 'consign' && !supplier) return errors.push({ line, error: 'Produk konsinyasi wajib kolom supplier' });
            if (own === 'consign' && !consignOn) return errors.push({ line, error: 'Fitur Konsinyasi tidak aktif — hubungi admin' });
            if (supplier) { const k = supplier.toLowerCase(); (supNeed.get(k) || supNeed.set(k, new Set()).get(k)).add(own); }
            if (supplier && !sups.has(supplier.toLowerCase())) newSups.set(supplier.toLowerCase(), supplier);
            const id = (barcode && byCode.get(barcode)) || (isbn && byCode.get(isbn)) || (sku && bySku.get(sku)) || (!isbnRaw && !String(r.barcode || '').trim() && !sku && byName.get(name.toLowerCase())) || null;
            plan.push({
                id, line, name, isbn, barcode, sku, price, compare, cost, stock, min, year, weight, category, own, supplier,
                author: String(r.author || '').trim().slice(0, 160), publisher: String(r.publisher || '').trim().slice(0, 100),
                shelf: String(r.shelf || '').trim().slice(0, 30), kind: /^(atk|merch|non.?buku|alat)/i.test(String(r.kind || '')) ? 'merch' : 'book',
                language: String(r.language || '').trim().slice(0, 30), format: String(r.format || '').trim().slice(0, 30)
            });
        });
        const summary = { create: plan.filter(x => !x.id).length, update: plan.filter(x => x.id).length, categories: [...newCats.values()], suppliers: [...newSups.values()], stock_rows: outletId ? plan.filter(x => x.stock).length : 0, errors };
        if (errors.length || body.dry_run) return { ...summary, saved: false };
        const by = actorName(a);
        const docId = outletId && plan.some(x => x.stock) ? 'IMP-' + now().toString(36) : null;
        t.ctx.storage.transactionSync(() => {
            let sort = Number(t.db.val('SELECT COALESCE(MAX(sort), 0) FROM product_categories'));
            for (const c of newCats.values()) cats.set(c.toLowerCase(), t.db.insert('product_categories', { name: c, kind: 'book', color: '#0ea5e9', sort: ++sort }).id);
            // jenis supplier mengikuti barang di berkas: baru → beli putus/konsinyasi/keduanya; lama yang belum cocok → keduanya
            const kindOf = need => need && need.has('consign') ? (need.has('owned') ? 'both' : 'consign') : 'regular';
            for (const s of newSups.values()) sups.set(s.toLowerCase(), t.db.insert('suppliers', { name: s, kind: kindOf(supNeed.get(s.toLowerCase())), dept: 'book' }).id);
            for (const [k, need] of supNeed) {
                const s = t.db.one('SELECT * FROM suppliers WHERE id = ?', sups.get(k));
                if (s && [...need].some(o => !supplierAllows(s, o))) t.db.exec("UPDATE suppliers SET kind = 'both' WHERE id = ?", s.id);
                if (s && s.dept === 'cafe') t.db.exec("UPDATE suppliers SET dept = 'both' WHERE id = ?", s.id); // nama sama dengan supplier kafe → dipakai bersama
            }
            const lines = [];
            for (const x of plan) {
                const d = {
                    name: x.name, price: x.price, author: x.author, publisher: x.publisher, kind: x.kind, ownership: x.own, updated_at: now(),
                    ...(x.isbn ? { isbn: x.isbn } : {}), ...(x.barcode ? { barcode: x.barcode } : {}), ...(x.sku ? { sku: x.sku } : {}),
                    ...(x.year ? { year: x.year } : {}), ...(x.compare !== null ? { compare_price: x.compare || null } : {}), ...(x.min !== null ? { min_stock: x.min } : {}),
                    ...(x.category ? { category_id: cats.get(x.category.toLowerCase()) } : {}), ...(x.supplier ? { supplier_id: sups.get(x.supplier.toLowerCase()) } : {}),
                    ...(x.weight ? { weight: x.weight } : {}), ...(x.language ? { language: x.language } : {}), ...(x.format ? { format: x.format } : {})
                };
                if (x.id) {
                    if (!x.author) delete d.author; if (!x.publisher) delete d.publisher;
                    if (x.cost !== null && !t.db.val('SELECT COALESCE(SUM(qty), 0) FROM product_stock WHERE product_id = ?', x.id)) d.cost = x.cost;
                    t.db.update('products', x.id, d);
                } else {
                    if (!d.barcode) d.barcode = nextInternalCode(t);
                    x.id = t.db.insert('products', { ...d, cost: x.cost || 0, created_at: now() }).id;
                }
                if (outletId && (x.shelf || x.min !== null)) {
                    t.db.exec(`INSERT INTO product_stock (outlet_id, product_id, qty, shelf, updated_at) VALUES (?, ?, 0, ?, ?)
                        ON CONFLICT(outlet_id, product_id) DO UPDATE SET shelf = CASE WHEN excluded.shelf != '' THEN excluded.shelf ELSE shelf END, updated_at = excluded.updated_at`, outletId, x.id, x.shelf, now());
                }
                if (docId && x.stock) {
                    // stok awal: ditambahkan ke stok outlet (bukan menimpa), HPP dari harga beli
                    if (x.own === 'owned' && x.cost !== null) receiveCost(t, x.id, x.stock, x.cost);
                    moveStock(t, { outlet_id: outletId, product_id: x.id, qty: x.stock, type: 'opening', unit_cost: x.cost || 0, ref: 'Impor katalog', doc_id: docId, by, received: true });
                    lines.push({ product_id: x.id, qty: x.stock, cost: x.cost || 0 });
                }
            }
            if (docId) t.db.insert('stock_docs', { id: docId, doc_no: docId, type: 'opening', status: 'posted', outlet_id: outletId, items: JSON.stringify(lines), total: Math.round(lines.reduce((s, l) => s + l.qty * l.cost, 0)), note: 'Stok awal dari impor katalog', by_name: by, created_at: now(), updated_at: now() });
        });
        audit(t, outletId, 'product_import', null, a, { create: summary.create, update: summary.update, stock_rows: summary.stock_rows });
        return { ...summary, saved: true };
    });

    // ---------------------------------------------------------------- baris faktur/surat jalan → baris PO/penerimaan
    // Judul yang sudah ada dipakai apa adanya (harga & data katalog TIDAK diubah); yang belum ada didaftarkan. Stok tidak berubah di sini.
    router.on('POST', '/products/resolve', async (t, req, a) => {
        requirePerm(a, 'inventory');
        const body = await readJson(req, 3_000_000);
        const rows = Array.isArray(body.rows) ? body.rows : [];
        if (!rows.length) throw bad('Tidak ada baris');
        if (rows.length > 1000) throw bad('Maksimal 1000 baris per dokumen');
        const own = body.ownership === 'consign' ? 'consign' : 'owned';
        if (own === 'consign') requireFeature(t, 'consign');
        const supId = Number(body.supplier_id) || null;
        if (!supId) throw bad('Pilih supplier');
        checkSupplierKind(t, supId, own);
        const { items, errors } = resolveRows(t, rows, { own, supId });
        const summary = { errors, create: items.filter(x => !x.product_id).length, match: items.filter(x => x.product_id).length };
        const out = () => items.map(({ product_id, name, barcode, qty, cost, price, isNew }) => ({ product_id, name, barcode, qty, cost, price, isNew }));
        if (errors.length || body.dry_run) return { ...summary, items: out(), saved: false };
        t.ctx.storage.transactionSync(() => {
            const cats = new Map(t.db.all('SELECT id, name FROM product_categories').map(c => [c.name.trim().toLowerCase(), c.id]));
            let sort = Number(t.db.val('SELECT COALESCE(MAX(sort), 0) FROM product_categories'));
            for (const x of items) {
                if (x.product_id) continue;
                const k = x.category.toLowerCase();
                if (k && !cats.has(k)) cats.set(k, t.db.insert('product_categories', { name: x.category, kind: x.kind, color: '#0ea5e9', sort: ++sort }).id);
                x.barcode = x.barcode || nextInternalCode(t);
                x.product_id = t.db.insert('products', {
                    name: x.name, isbn: x.isbn, barcode: x.barcode, author: x.author, publisher: x.publisher, kind: x.kind, category_id: k ? cats.get(k) : null,
                    price: x.price, cost: own === 'owned' ? x.cost : 0, ownership: own, supplier_id: supId, created_at: now(), updated_at: now()
                }).id;
            }
        });
        if (summary.create) audit(t, null, 'product_import', null, a, { create: summary.create, update: 0, source: 'faktur' });
        return { ...summary, items: out(), saved: true };
    });

    // ---------------------------------------------------------------- stok per outlet (daftar)
    router.on('GET', '/book-stock', (t, req, a, p, url) => {
        requirePerm(a, 'inventory');
        const outlet = Number(url.searchParams.get('outlet'));
        requireOutlet(a, outlet);
        const q = (url.searchParams.get('q') || '').trim();
        const filter = url.searchParams.get('filter') || '';
        const where = ['p.is_active = 1'], args = [outlet];
        if (q) { where.push('(p.name LIKE ? OR p.author LIKE ? OR p.barcode = ? OR s.shelf LIKE ?)'); args.push(`%${q}%`, `%${q}%`, Retail.isbn13(q) || q, `%${q}%`); }
        if (url.searchParams.get('category')) { where.push('p.category_id = ?'); args.push(Number(url.searchParams.get('category'))); }
        if (filter === 'low') where.push('COALESCE(s.qty, 0) <= COALESCE(s.min_stock, p.min_stock)');
        if (filter === 'negative') where.push('COALESCE(s.qty, 0) < 0');
        if (filter === 'instock') where.push('COALESCE(s.qty, 0) > 0');
        if (filter === 'consign') where.push("p.ownership = 'consign'");
        const limit = Math.min(500, Number(url.searchParams.get('limit') || 100)), page = Math.max(1, Number(url.searchParams.get('page') || 1));
        const W = 'WHERE ' + where.join(' AND ');
        const base = `FROM products p LEFT JOIN product_stock s ON s.product_id = p.id AND s.outlet_id = ? ${W}`;
        const { total, sum } = memo(t, 'bstock|' + base + '|' + JSON.stringify(args), stockStamp(t), () => ({
            total: t.db.val(`SELECT COUNT(*) ${base}`, ...args),
            sum: t.db.one(`SELECT COALESCE(SUM(MAX(COALESCE(s.qty, 0), 0)), 0) AS qty, COALESCE(SUM(MAX(COALESCE(s.qty, 0), 0) * CASE WHEN p.ownership = 'owned' THEN p.cost ELSE 0 END), 0) AS value ${base}`, ...args)
        }));
        const rows = t.db.all(`SELECT p.id, p.name, p.author, p.publisher, p.barcode, p.category_id, p.price, p.cost, p.ownership, p.min_stock AS cat_min, COALESCE(s.qty, 0) AS qty, s.price AS outlet_price, s.shelf, s.min_stock, s.last_sold_at, s.last_in_at
            ${base} ORDER BY ${filter === 'low' ? 'qty ASC, p.name' : 'p.name'} LIMIT ? OFFSET ?`, ...args, limit, (page - 1) * limit);
        return { items: rows.map(r => ({ ...r, min: r.min_stock ?? r.cat_min, value: r.ownership === 'owned' ? Math.round(Math.max(0, r.qty) * r.cost) : 0 })), total, page, limit, sum };
    });
}


// ==================================================================== pencarian ISBN multi-sumber
const UA = { 'user-agent': 'ReLaPOS-Buku/1.0 (katalog toko buku)' };
async function fetchSrc(u, type = 'json') {
    try {
        const r = await fetch(u, { headers: { ...UA, accept: type === 'json' ? 'application/json' : 'application/rss+xml, text/xml' }, cf: { cacheTtl: 86400 }, signal: AbortSignal.timeout(7000) });
        if (!r.ok) return null;
        return type === 'json' ? await r.json() : await r.text();
    } catch { return null; }
}
const clip = (v, n = 160) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, n);
const yearOf = v => { const y = Number(String(v || '').match(/(1[5-9]|20)\d{2}/)?.[0]); return y || null; };
function tidyTitle(v) {
    let x = clip(v).replace(/^\(e\)\s*/i, '').replace(/\s*\/\s*$/, '');
    if (x && x === x.toUpperCase()) x = x.toLowerCase();
    return x ? x[0].toUpperCase() + x.slice(1) : '';
}
const normKey = v => String(v || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w.length > 2);
const sameBook = (x, y) => { const A = normKey(x), B = new Set(normKey(y)); return !A.length || !B.size || A.some(w => B.has(w)); };
const unxml = v => String(v || '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").trim();

async function srcOpenLibrary(isbn) {
    const j = await fetchSrc(`https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`);
    const b = j && j['ISBN:' + isbn];
    if (!b) return null;
    return {
        source: 'Open Library', name: clip([b.title, b.subtitle].filter(Boolean).join(': ')), author: clip((b.authors || []).map(x => x.name).join(', ')),
        publisher: ((b.publishers || [])[0] || {}).name || '', year: yearOf(b.publish_date), pages: b.number_of_pages || null, cover: b.cover ? b.cover.medium || b.cover.small : null
    };
}
async function srcPerpusnas(isbn) {
    const j = await fetchSrc(`https://isbn.perpusnas.go.id/landing_page/serverside_search2?search=${isbn}&filter_by=code&length=1`);
    const d = j && Array.isArray(j.data) && j.data.find(x => String(x.code || '').replace(/\D/g, '') === isbn);
    if (!d) return null;
    return {
        source: 'Perpusnas', name: tidyTitle(String(d.title || '').split(' : ')[0]), author: clip(String(d.kepeng || '').split(' ; ')[0]),
        publisher: clip(d.nama_penerbit), year: yearOf(d.tahun_terbit), pages: Number(d.jml_hlm) || null
    };
}
async function srcOneSearch(isbn) {
    const x = await fetchSrc(`https://onesearch.id/Search/Results?lookfor=${isbn}&type=ISN&view=rss&limit=5`, 'xml');
    if (!x) return null;
    const tag = (it, n) => unxml((it.match(new RegExp(`<${n}>([\\s\\S]*?)</${n}>`)) || [])[1]);
    const items = [...x.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(m => ({ title: tag(m[1], 'title'), author: tag(m[1], 'dc:creator') || tag(m[1], 'author'), date: tag(m[1], 'dc:date') }))
        .filter(i => i.title);
    if (!items.length) return null;
    // pilih entri paling rapi: bukan e-book "(e)", nama pengarang lengkap, huruf tidak kapital semua
    const score = i => (/^\(e\)/i.test(i.title) ? 0 : 2) + (/\s/.test(i.author) ? 2 : 0) + (i.title !== i.title.toUpperCase() ? 1 : 0);
    const best = items.sort((p, q) => score(q) - score(p))[0];
    let author = clip(best.author.replace(/,?\s*\d{4}-?\d*\.?$/, ''));
    const inv = author.match(/^([^,]+),\s*(.+)$/); // "Fuadi, A." -> "A. Fuadi"
    if (inv) author = `${inv[2]} ${inv[1]}`.trim();
    return { source: 'OneSearch', name: tidyTitle(best.title), author, publisher: '', year: yearOf(best.date) };
}
async function srcGoogle(isbn, key) {
    if (!key) return null;
    const j = await fetchSrc(`https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn}&key=${encodeURIComponent(key)}`);
    const v = j && j.items && j.items[0] && j.items[0].volumeInfo;
    if (!v) return null;
    return {
        source: 'Google Books', name: clip([v.title, v.subtitle].filter(Boolean).join(': ')), author: clip((v.authors || []).join(', ')), publisher: v.publisher || '',
        year: yearOf(v.publishedDate), pages: v.pageCount || null, language: v.language || '', description: clip(v.description, 1000),
        cover: v.imageLinks ? (v.imageLinks.thumbnail || '').replace('http://', 'https://') : null
    };
}

export async function lookupIsbn(isbn, env = {}) {
    const [ol, pn, os, gb] = await Promise.all([srcOpenLibrary(isbn), srcPerpusnas(isbn), srcOneSearch(isbn), srcGoogle(isbn, env.GOOGLE_BOOKS_KEY)]);
    // judul & pengarang: katalog (Open Library / Google / OneSearch) didahulukan; data Perpusnas kadang
    // salah judul, jadi Perpusnas dipakai untuk penerbit/tahun hanya bila judulnya cocok.
    const head = ol || gb || os || pn;
    if (!head) return { found: false };
    const agree = r => r && sameBook(r.name, head.name);
    const pick = (k, ...src) => { for (const r of src) if (agree(r) && r[k]) return r[k]; return k === 'year' || k === 'pages' || k === 'cover' ? null : ''; };
    const used = [];
    const out = {
        found: true, name: head.name, author: pick('author', head, ol, gb, os, pn),
        publisher: pick('publisher', pn, gb, ol), year: pick('year', pn, gb, ol, os), pages: pick('pages', gb, ol, pn),
        language: pick('language', gb), description: pick('description', gb), cover: pick('cover', gb, ol)
    };
    for (const r of [ol, gb, pn, os]) if (agree(r) && !used.includes(r.source)) used.push(r.source);
    out.source = used.join(' + ');
    return out;
}
