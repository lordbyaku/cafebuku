// Toko Buku — dokumen stok: Pesanan Pembelian (PO), Penerimaan Barang (sebagian boleh) + hutang supplier, Retur ke supplier,
// Transfer antar cabang (Dikirim → Diterima), Stok Opname (scan per rak/kategori), Penyesuaian stok.
import { bad, notFound, readJson, json, forbidden } from '../lib/http.js';
import { businessDate, addDays } from '../lib/time.js';
import { parseJson, requirePerm, requireOutlet, scopeOutlets, actorName, outletInScope, requireFeature } from './base.js';
import { getOutlet, audit } from './master.js';
import { freeQty, heldNote, moveStock, receiveCost, productsByIds, stockByIds, checkSupplierKind } from './retail-core.js';
import { consignStockDiff } from './pnl-entries.js';

const now = () => Date.now();
const uid = () => crypto.randomUUID();
const PREFIX = { po: 'PO', grn: 'TB', preturn: 'RS', transfer: 'TF', opname: 'SO', adjust: 'PS', opening: 'SA' };
const docNo = (t, type) => `${PREFIX[type]}-${String(t.db.counter('doc_' + type)).padStart(5, '0')}`;
const TYPES = Object.keys(PREFIX);
export const ADJUST_REASONS = ['Rusak', 'Hilang', 'Sampel/promosi', 'Pemakaian sendiri', 'Koreksi data', 'Lainnya'];

/** Peta penitip untuk menghitung hak penitip atas buku titipan yang hilang/rusak (kosong bila tidak ada titipan). */
const consignors = (t, products) => new Map([...products.values()].some(p => p.ownership === 'consign') ? t.db.all('SELECT * FROM suppliers').map(s => [s.id, s]) : []);

const loadDoc = (t, id) => {
    const d = t.db.one('SELECT * FROM stock_docs WHERE id = ?', String(id));
    if (!d) throw notFound('Dokumen tidak ditemukan');
    return parseJson(d, ['items', 'data']);
};
const saveDoc = (t, d) => t.db.exec('UPDATE stock_docs SET status = ?, items = ?, total = ?, data = ?, paid = ?, paid_at = ?, pay_note = ?, note = ?, updated_at = ? WHERE id = ?',
    d.status, JSON.stringify(d.items), d.total, d.data ? JSON.stringify(d.data) : null, d.paid || 0, d.paid_at || null, d.pay_note || null, d.note || '', now(), d.id);

/** Dokumen boleh dilihat bila outlet asal atau tujuannya dalam cakupan user. */
function canSee(a, d) {
    return outletInScope(a, d.outlet_id) || (d.to_outlet_id && outletInScope(a, d.to_outlet_id));
}

/** Validasi baris: produk ada & aktif, jumlah bulat positif (atau bertanda untuk penyesuaian). */
function cleanLines(t, raw, { signed = false, cost = false, max = 2000 } = {}) {
    const rows = (Array.isArray(raw) ? raw : []).filter(x => x && Number(x.product_id) > 0);
    if (!rows.length) throw bad('Tambahkan minimal satu produk');
    if (rows.length > max) throw bad(`Maksimal ${max} baris per dokumen`);
    const merged = new Map();
    for (const r of rows) {
        const q = Math.round(Number(r.qty));
        if (!Number.isFinite(q) || q === 0 || (!signed && q < 0) || Math.abs(q) > 100000) throw bad('Jumlah tidak valid');
        const c = cost ? Math.round(Number(r.cost) || 0) : 0;
        if (cost && (c < 0 || c > 100000000)) throw bad('Harga beli tidak valid');
        const k = Number(r.product_id);
        const prev = merged.get(k);
        merged.set(k, prev ? { ...prev, qty: prev.qty + q } : { product_id: k, qty: q, ...(cost ? { cost: c } : {}) });
    }
    const products = productsByIds(t, [...merged.keys()]);
    const out = [];
    for (const l of merged.values()) {
        const p = products.get(l.product_id);
        if (!p) throw bad('Produk tidak ditemukan: ' + l.product_id);
        out.push({ ...l, name: p.name, barcode: p.barcode, ownership: p.ownership, supplier_id: p.supplier_id });
    }
    return out;
}

const bookOutlet = (t, id) => {
    const o = getOutlet(t, id);
    if (!o.has_books) throw bad(`Outlet ${o.name} tidak menjual buku/ritel`);
    return o;
};
const supplierOf = (t, id) => {
    const s = t.db.one('SELECT * FROM suppliers WHERE id = ?', Number(id));
    if (!s) throw bad('Pilih supplier');
    return s;
};

function insertDoc(t, a, d) {
    const row = { id: uid(), doc_no: docNo(t, d.type), type: d.type, status: d.status, outlet_id: d.outlet_id, to_outlet_id: d.to_outlet_id || null, supplier_id: d.supplier_id || null,
        ownership: d.ownership || 'owned', ref_id: d.ref_id || null, items: JSON.stringify(d.items || []), total: d.total || 0, due_date: d.due_date || null,
        paid: d.paid || 0, note: String(d.note || '').slice(0, 300), data: d.data ? JSON.stringify(d.data) : null, by_name: actorName(a), created_at: now(), updated_at: now() };
    t.db.insert('stock_docs', row);
    return parseJson({ ...row }, ['items', 'data']);
}

/** Retur ke supplier: barang beli putus → nota kredit (mengurangi hutang); titipan → dikembalikan ke penitip tanpa nilai. */
function supplierReturn(t, a, b, { withdraw = false } = {}) {
    const outletId = Number(b.outlet_id);
    requireOutlet(a, outletId);
    bookOutlet(t, outletId);
    const sup = supplierOf(t, b.supplier_id);
    if (!String(b.reason || '').trim()) throw bad('Alasan retur wajib diisi');
    const items = cleanLines(t, b.items, { cost: true });
    const stock = stockByIds(t, outletId, items.map(l => l.product_id));
    const products = productsByIds(t, items.map(l => l.product_id));
    for (const l of items) {
        const have = freeQty(stock.get(l.product_id));
        if (l.qty > have) throw bad(`Stok "${l.name}" di outlet ini ${have}${heldNote(stock.get(l.product_id))} — tidak bisa meretur ${l.qty}`);
        if (l.ownership === 'consign' && l.supplier_id !== sup.id) throw bad(`"${l.name}" adalah titipan supplier lain`);
        if (!l.cost && l.ownership === 'owned') l.cost = Math.round(products.get(l.product_id).cost);
        if (l.ownership === 'consign') l.cost = 0;
    }
    // nilai nota kredit hanya untuk barang beli putus; titipan konsinyasi cukup dikembalikan
    const total = items.filter(l => l.ownership === 'owned').reduce((s, l) => s + l.qty * l.cost, 0);
    const allConsign = items.every(l => l.ownership === 'consign');
    let d;
    t.ctx.storage.transactionSync(() => {
        d = insertDoc(t, a, { type: 'preturn', status: 'posted', outlet_id: outletId, supplier_id: sup.id, ownership: allConsign ? 'consign' : 'owned', items, total, paid: total > 0 ? 0 : 1,
            note: String(b.reason).slice(0, 300), data: withdraw || allConsign ? { withdraw: true } : null });
        for (const l of items) moveStock(t, { outlet_id: outletId, product_id: l.product_id, qty: -l.qty, type: l.ownership === 'consign' ? 'consign_out' : 'purchase_return', unit_cost: l.cost, ref: d.doc_no, doc_id: d.id, by: actorName(a), note: b.reason });
    });
    audit(t, outletId, allConsign ? 'consign_withdraw' : 'purchase_return', d.doc_no, a, { supplier: sup.name, total, lines: items.length, qty: items.reduce((s, l) => s + l.qty, 0), reason: b.reason });
    d.supplier = sup.name;
    d.outlet = getOutlet(t, outletId).name;
    return d;
}

export function registerStockDocs(router) {
    router.on('GET', '/stock-docs', (t, req, a, p, url) => {
        requirePerm(a, 'inventory');
        const q = url.searchParams;
        const where = [], args = [];
        const type = q.get('type');
        if (type) { if (!TYPES.includes(type)) throw bad('Jenis dokumen tidak dikenal'); where.push('d.type = ?'); args.push(type); }
        if (q.get('status')) { where.push('d.status = ?'); args.push(q.get('status')); }
        if (q.get('supplier')) { where.push('d.supplier_id = ?'); args.push(Number(q.get('supplier'))); }
        if (q.get('unpaid') === '1') where.push("d.type IN ('grn','preturn') AND d.paid = 0 AND d.total > 0 AND d.status = 'posted'");
        if (q.get('from')) { where.push('d.created_at >= ?'); args.push(Date.parse(q.get('from') + 'T00:00:00+07:00')); }
        if (q.get('to')) { where.push('d.created_at < ?'); args.push(Date.parse(q.get('to') + 'T00:00:00+07:00') + 86400000); }
        const outlet = Number(q.get('outlet') || 0);
        const scope = scopeOutlets(a);
        if (outlet) { requireOutlet(a, outlet); where.push('(d.outlet_id = ? OR d.to_outlet_id = ?)'); args.push(outlet, outlet); }
        else if (scope) { where.push(`(d.outlet_id IN (${scope.join(',') || 0}) OR d.to_outlet_id IN (${scope.join(',') || 0}))`); }
        const W = where.length ? 'WHERE ' + where.join(' AND ') : '';
        const limit = Math.min(200, Number(q.get('limit') || 50)), page = Math.max(1, Number(q.get('page') || 1));
        const total = t.db.val(`SELECT COUNT(*) FROM stock_docs d ${W}`, ...args);
        const rows = t.db.all(`SELECT d.id, d.doc_no, d.type, d.status, d.outlet_id, d.to_outlet_id, d.supplier_id, d.ownership, d.ref_id, d.total, d.due_date, d.paid, d.paid_at, d.note, d.by_name, d.created_at, d.updated_at,
            json_array_length(d.items) AS lines, o.name AS outlet, o2.name AS to_outlet, s.name AS supplier
            FROM stock_docs d JOIN outlets o ON o.id = d.outlet_id LEFT JOIN outlets o2 ON o2.id = d.to_outlet_id LEFT JOIN suppliers s ON s.id = d.supplier_id
            ${W} ORDER BY d.created_at DESC LIMIT ? OFFSET ?`, ...args, limit, (page - 1) * limit);
        return { items: rows, total, page, limit };
    });

    router.on('GET', '/stock-docs/:id', (t, req, a, p) => {
        requirePerm(a, 'inventory');
        const d = loadDoc(t, p.id);
        if (!canSee(a, d)) throw forbidden();
        d.outlet = getOutlet(t, d.outlet_id).name;
        if (d.to_outlet_id) d.to_outlet = getOutlet(t, d.to_outlet_id).name;
        if (d.supplier_id) d.supplier = (t.db.one('SELECT name FROM suppliers WHERE id = ?', d.supplier_id) || {}).name;
        if (d.type === 'opname') {
            // stok sistem terkini untuk baris yang dihitung (dibandingkan saat memeriksa sebelum diposting)
            const stock = stockByIds(t, d.outlet_id, d.items.map(i => i.product_id));
            for (const i of d.items) i.system = d.status === 'posted' ? i.system : (stock.get(i.product_id) || { qty: 0 }).qty;
        }
        if (d.type === 'grn' && d.ref_id) d.po = (t.db.one('SELECT doc_no FROM stock_docs WHERE id = ?', d.ref_id) || {}).doc_no;
        return { item: d };
    });

    // ---------------------------------------------------------------- Pesanan Pembelian (PO)
    router.on('POST', '/stock-docs/po', async (t, req, a) => {
        requirePerm(a, 'inventory');
        const b = await readJson(req);
        requireOutlet(a, Number(b.outlet_id));
        bookOutlet(t, b.outlet_id);
        const sup = supplierOf(t, b.supplier_id);
        if (b.ownership === 'consign') requireFeature(t, 'consign');
        checkSupplierKind(t, sup.id, b.ownership === 'consign' ? 'consign' : 'owned');
        const own = b.ownership === 'consign' ? 'consign' : 'owned';
        const items = cleanLines(t, b.items, { cost: true }).map(l => ({ ...l, received: 0 }));
        for (const l of items) { // sama dengan aturan penerimaan, supaya PO tidak macet saat barang datang
            if (l.ownership !== own) throw bad(`"${l.name}" berstatus ${l.ownership === 'consign' ? 'konsinyasi' : 'beli putus'} — pisahkan PO-nya`);
            if (own === 'consign' && l.supplier_id !== sup.id) throw bad(`"${l.name}" adalah titipan supplier lain`);
        }
        const d = insertDoc(t, a, { type: 'po', status: 'ordered', outlet_id: Number(b.outlet_id), supplier_id: sup.id, ownership: b.ownership === 'consign' ? 'consign' : 'owned', items, total: items.reduce((s, l) => s + l.qty * l.cost, 0), note: b.note });
        audit(t, d.outlet_id, 'po_create', d.doc_no, a, { supplier: sup.name, total: d.total, lines: items.length });
        return json({ item: d }, 201);
    });

    router.on('POST', '/stock-docs/:id/cancel', async (t, req, a, p) => {
        requirePerm(a, 'inventory');
        const d = loadDoc(t, p.id);
        requireOutlet(a, d.outlet_id);
        const b = await readJson(req).catch(() => ({}));
        if (d.type === 'po') {
            if (!['ordered', 'partial'].includes(d.status)) throw bad('PO ini sudah selesai/dibatalkan');
            d.status = d.items.some(i => i.received > 0) ? 'closed' : 'cancelled'; // PO yang sebagian diterima ditutup (sisa tidak ditunggu)
        } else if (d.type === 'transfer') {
            if (d.status !== 'sent') throw bad('Hanya transfer berstatus Dikirim yang bisa dibatalkan');
            d.status = 'cancelled';
            d.note = [d.note, b.reason ? 'Batal: ' + String(b.reason).slice(0, 120) : ''].filter(Boolean).join(' · ');
            t.ctx.storage.transactionSync(() => {
                for (const l of d.items) moveStock(t, { outlet_id: d.outlet_id, product_id: l.product_id, qty: l.qty, type: 'transfer_cancel', ref: d.doc_no, doc_id: d.id, by: actorName(a) });
                saveDoc(t, d);
            });
            audit(t, d.outlet_id, d.type + '_cancel', d.doc_no, a, { reason: b.reason || null });
            return { item: d };
        } else if (d.type === 'opname') {
            if (d.status !== 'open') throw bad('Opname ini sudah diposting');
            d.status = 'cancelled';
        } else throw bad('Dokumen ini tidak bisa dibatalkan — buat dokumen koreksi');
        d.note = [d.note, b.reason ? 'Batal: ' + String(b.reason).slice(0, 120) : ''].filter(Boolean).join(' · ');
        saveDoc(t, d);
        audit(t, d.outlet_id, d.type + '_cancel', d.doc_no, a, { reason: b.reason || null });
        return { item: d };
    });

    // ---------------------------------------------------------------- Penerimaan barang (dari PO atau langsung)
    router.on('POST', '/stock-docs/grn', async (t, req, a) => {
        requirePerm(a, 'inventory');
        const b = await readJson(req);
        let po = null;
        if (b.po_id) {
            po = loadDoc(t, b.po_id);
            if (po.type !== 'po' || !['ordered', 'partial'].includes(po.status)) throw bad('PO tidak bisa diterima (sudah selesai/dibatalkan)');
            b.outlet_id = po.outlet_id; b.supplier_id = po.supplier_id; b.ownership = po.ownership;
        }
        const outletId = Number(b.outlet_id);
        requireOutlet(a, outletId);
        bookOutlet(t, outletId);
        const sup = supplierOf(t, b.supplier_id);
        const ownership = b.ownership === 'consign' ? 'consign' : 'owned';
        if (ownership === 'consign') requireFeature(t, 'consign');
        checkSupplierKind(t, sup.id, ownership);
        const items = cleanLines(t, b.items, { cost: true });
        for (const l of items) {
            if (l.ownership !== ownership) throw bad(`"${l.name}" berstatus ${l.ownership === 'consign' ? 'konsinyasi' : 'beli putus'} — pisahkan penerimaannya`);
            if (ownership === 'consign' && l.supplier_id !== sup.id) throw bad(`"${l.name}" adalah titipan supplier lain`);
        }
        if (po) {
            for (const l of items) {
                const pl = po.items.find(x => x.product_id === l.product_id);
                if (!pl) throw bad(`"${l.name}" tidak ada di ${po.doc_no}`);
                if (l.qty > pl.qty - pl.received) throw bad(`"${l.name}": maksimal ${pl.qty - pl.received} lagi (dipesan ${pl.qty}, sudah diterima ${pl.received})`);
            }
        }
        const total = ownership === 'owned' ? items.reduce((s, l) => s + l.qty * l.cost, 0) : 0;
        const outlet = getOutlet(t, outletId);
        const today = businessDate(now(), outlet.tz_offset_min, outlet.day_cutoff_hour);
        let d;
        t.ctx.storage.transactionSync(() => {
            d = insertDoc(t, a, {
                type: 'grn', status: 'posted', outlet_id: outletId, supplier_id: sup.id, ownership, ref_id: po ? po.id : null, items, total,
                due_date: total > 0 ? addDays(today, sup.pay_terms ?? 30) : null, paid: total > 0 ? 0 : 1, note: b.note,
                data: { invoice_no: String(b.invoice_no || '').slice(0, 60) }
            });
            for (const l of items) {
                if (ownership === 'owned') {
                    receiveCost(t, l.product_id, l.qty, l.cost);
                    if (!t.db.one('SELECT supplier_id FROM products WHERE id = ? AND supplier_id IS NOT NULL', l.product_id)) t.db.exec('UPDATE products SET supplier_id = ?, updated_at = ? WHERE id = ?', sup.id, now(), l.product_id);
                }
                moveStock(t, { outlet_id: outletId, product_id: l.product_id, qty: l.qty, type: ownership === 'consign' ? 'consign_in' : 'purchase', unit_cost: l.cost, ref: d.doc_no, doc_id: d.id, by: actorName(a), received: true });
            }
            if (po) {
                for (const l of items) po.items.find(x => x.product_id === l.product_id).received += l.qty;
                po.status = po.items.every(x => x.received >= x.qty) ? 'received' : 'partial';
                saveDoc(t, po);
            }
        });
        audit(t, outletId, 'grn', d.doc_no, a, { supplier: sup.name, total, lines: items.length, po: po ? po.doc_no : null });
        return json({ item: d, po: po ? { id: po.id, status: po.status } : null }, 201);
    });

    // Tandai hutang (penerimaan) / nota retur lunas
    router.on('POST', '/stock-docs/:id/pay', async (t, req, a, p) => {
        requirePerm(a, 'inventory');
        const d = loadDoc(t, p.id);
        requireOutlet(a, d.outlet_id);
        if (!['grn', 'preturn'].includes(d.type) || d.status !== 'posted') throw bad('Dokumen ini tidak punya tagihan');
        if (d.paid) throw bad('Sudah ditandai lunas');
        const b = await readJson(req).catch(() => ({}));
        d.paid = 1; d.paid_at = now(); d.pay_note = String(b.note || '').slice(0, 200);
        saveDoc(t, d);
        audit(t, d.outlet_id, d.type === 'grn' ? 'payable_paid' : 'supplier_credit_used', d.doc_no, a, { total: d.total, note: d.pay_note });
        return { item: d };
    });

    // ---------------------------------------------------------------- Retur ke supplier
    router.on('POST', '/stock-docs/preturn', async (t, req, a) => {
        requirePerm(a, 'inventory');
        const b = await readJson(req);
        return json({ item: supplierReturn(t, a, b) }, 201);
    });

    // ---------------------------------------------------------------- Konsinyasi: stok titipan & tarik titipan ke penitip
    // Tetap bisa dipakai walau fitur Konsinyasi dimatikan admin (menyelesaikan titipan yang tersisa).
    router.on('GET', '/consign/stock', (t, req, a, p, url) => {
        requirePerm(a, 'inventory');
        const sup = supplierOf(t, url.searchParams.get('supplier'));
        const scope = scopeOutlets(a);
        const sc = scope ? ` AND st.outlet_id IN (${scope.join(',') || 0})` : '';
        const rows = t.db.all(`SELECT p.id AS product_id, p.name, p.barcode, p.isbn, p.price, p.is_active, st.outlet_id, o.name AS outlet, st.qty
            FROM products p JOIN product_stock st ON st.product_id = p.id JOIN outlets o ON o.id = st.outlet_id
            WHERE p.ownership = 'consign' AND p.supplier_id = ?${sc} ORDER BY o.id, p.name`, sup.id);
        // rekonsiliasi per judul & outlet dari kartu stok: masuk, terjual bersih, dikembalikan ke penitip, lain-lain
        const mv = t.db.all(`SELECT m.product_id, m.outlet_id,
                COALESCE(SUM(CASE WHEN m.type IN ('consign_in', 'opening') THEN m.qty END), 0) AS received,
                COALESCE(SUM(CASE WHEN m.type IN ('sale', 'refund', 'return') THEN -m.qty END), 0) AS sold,
                COALESCE(SUM(CASE WHEN m.type = 'consign_out' THEN -m.qty END), 0) AS withdrawn,
                COALESCE(SUM(CASE WHEN m.type NOT IN ('consign_in', 'opening', 'sale', 'refund', 'return', 'consign_out') THEN m.qty END), 0) AS other
            FROM product_moves m JOIN products p ON p.id = m.product_id
            WHERE p.ownership = 'consign' AND p.supplier_id = ?${sc.replace(/st\.outlet_id/g, 'm.outlet_id')} GROUP BY m.product_id, m.outlet_id`, sup.id);
        const mm = new Map(mv.map(x => [x.product_id + ':' + x.outlet_id, x]));
        const items = rows.map(r => ({ ...r, ...(mm.get(r.product_id + ':' + r.outlet_id) || { received: 0, sold: 0, withdrawn: 0, other: 0 }) }));
        const pending = t.db.one(`SELECT COUNT(*) AS lines, COALESCE(SUM(supplier_share), 0) AS share FROM consign_ledger WHERE supplier_id = ? AND status = 'pending' AND settlement_id IS NULL`, sup.id);
        return { supplier: { id: sup.id, name: sup.name, kind: sup.kind }, items, pending };
    });

    router.on('POST', '/consign/withdraw', async (t, req, a) => {
        requirePerm(a, 'inventory');
        const b = await readJson(req);
        const outletId = Number(b.outlet_id);
        requireOutlet(a, outletId);
        const sup = supplierOf(t, b.supplier_id);
        let lines = b.items;
        if (b.all) {
            lines = t.db.all(`SELECT p.id AS product_id, st.qty - st.reserved AS qty FROM products p JOIN product_stock st ON st.product_id = p.id
                WHERE p.ownership = 'consign' AND p.supplier_id = ? AND st.outlet_id = ? AND st.qty - st.reserved > 0`, sup.id, outletId);
            if (!lines.length) throw bad(`Tidak ada stok titipan ${sup.name} di outlet ini`);
        }
        const products = productsByIds(t, (Array.isArray(lines) ? lines : []).map(l => Number(l.product_id)));
        for (const l of lines || []) {
            const pr = products.get(Number(l.product_id));
            if (pr && (pr.ownership !== 'consign' || pr.supplier_id !== sup.id)) throw bad(`"${pr.name}" bukan titipan ${sup.name} — gunakan Retur ke supplier biasa`);
        }
        const d = supplierReturn(t, a, { outlet_id: outletId, supplier_id: sup.id, items: lines, reason: String(b.reason || '').trim() || 'Pengembalian titipan ke penitip' }, { withdraw: true });
        // akhiri titipan: judul yang stoknya habis di semua cabang dinonaktifkan (riwayat & laporan tetap utuh)
        let deactivated = 0;
        if (b.deactivate) {
            for (const l of d.items) {
                const left = t.db.val('SELECT COALESCE(SUM(qty), 0) FROM product_stock WHERE product_id = ?', l.product_id);
                if (left <= 0) { t.db.exec('UPDATE products SET is_active = 0, updated_at = ? WHERE id = ? AND is_active = 1', now(), l.product_id); deactivated++; }
            }
        }
        const pending = t.db.one(`SELECT COUNT(*) AS lines, COALESCE(SUM(supplier_share), 0) AS share FROM consign_ledger WHERE supplier_id = ? AND status = 'pending' AND settlement_id IS NULL`, sup.id);
        return json({ item: d, deactivated, pending }, 201);
    });

    // ---------------------------------------------------------------- Transfer antar cabang
    router.on('POST', '/stock-docs/transfer', async (t, req, a) => {
        requirePerm(a, 'inventory');
        const b = await readJson(req);
        const from = Number(b.outlet_id), to = Number(b.to_outlet_id);
        requireOutlet(a, from);
        if (!to || to === from) throw bad('Pilih cabang tujuan yang berbeda');
        bookOutlet(t, from);
        const dest = bookOutlet(t, to);
        if (!dest.is_active) throw bad('Cabang tujuan tidak aktif');
        const items = cleanLines(t, b.items);
        const stock = stockByIds(t, from, items.map(l => l.product_id));
        for (const l of items) {
            const have = freeQty(stock.get(l.product_id));
            if (l.qty > have) throw bad(`Stok "${l.name}" di cabang asal ${have}${heldNote(stock.get(l.product_id))} — tidak cukup untuk ${l.qty}`);
            l.received = 0;
        }
        let d;
        t.ctx.storage.transactionSync(() => {
            d = insertDoc(t, a, { type: 'transfer', status: 'sent', outlet_id: from, to_outlet_id: to, items, note: b.note });
            for (const l of items) moveStock(t, { outlet_id: from, product_id: l.product_id, qty: -l.qty, type: 'transfer_out', ref: d.doc_no, doc_id: d.id, by: actorName(a), note: 'Ke ' + dest.name });
        });
        audit(t, from, 'transfer_send', d.doc_no, a, { to: dest.name, lines: items.length, qty: items.reduce((s, l) => s + l.qty, 0) });
        return json({ item: d }, 201);
    });

    // Terima transfer di cabang tujuan (jumlah diterima per baris; selisih dicatat sebagai hilang dalam perjalanan)
    router.on('POST', '/stock-docs/:id/receive', async (t, req, a, p) => {
        requirePerm(a, 'inventory');
        const d = loadDoc(t, p.id);
        if (d.type !== 'transfer') throw bad('Bukan dokumen transfer');
        requireOutlet(a, d.to_outlet_id);
        if (d.status !== 'sent') throw bad('Transfer ini sudah diterima/dibatalkan');
        const b = await readJson(req).catch(() => ({}));
        const got = new Map((Array.isArray(b.items) ? b.items : []).map(x => [Number(x.product_id), Math.round(Number(x.qty))]));
        const from = getOutlet(t, d.outlet_id);
        const short = [];
        const prods = productsByIds(t, d.items.map(l => l.product_id));
        let shortValue = 0;
        const owners = consignors(t, prods);
        t.ctx.storage.transactionSync(() => {
            for (const l of d.items) {
                const q = got.has(l.product_id) ? got.get(l.product_id) : l.qty;
                if (!Number.isFinite(q) || q < 0 || q > l.qty) throw bad(`"${l.name}": jumlah diterima 0–${l.qty}`);
                l.received = q;
                if (q > 0) moveStock(t, { outlet_id: d.to_outlet_id, product_id: l.product_id, qty: q, type: 'transfer_in', ref: d.doc_no, doc_id: d.id, by: actorName(a), note: 'Dari ' + from.name, received: true });
                if (q < l.qty) {
                    const pr = prods.get(l.product_id);
                    const cost = pr && pr.ownership === 'owned' ? Math.round(pr.cost) : 0;
                    short.push({ product_id: l.product_id, name: l.name, sent: l.qty, received: q, cost, ownership: pr ? pr.ownership : 'owned' });
                    shortValue += (l.qty - q) * cost;
                    consignStockDiff(t, { outlet_id: d.outlet_id, product: pr, supplier: pr && owners.get(pr.supplier_id), diff: q - l.qty, ref: d.doc_no });
                }
            }
            d.status = 'received';
            d.total = -shortValue; // nilai barang hilang di perjalanan → selisih stok (laba-rugi) cabang pengirim
            d.data = { ...(d.data || {}), short_value: shortValue, received_by: actorName(a), received_at: now(), short, note: String(b.note || '').slice(0, 200) };
            saveDoc(t, d);
        });
        audit(t, d.to_outlet_id, 'transfer_receive', d.doc_no, a, { from: from.name, short: short.length ? short : undefined });
        return { item: d };
    });

    // ---------------------------------------------------------------- Stok opname
    router.on('POST', '/stock-docs/opname', async (t, req, a) => {
        requirePerm(a, 'inventory');
        const b = await readJson(req);
        const outletId = Number(b.outlet_id);
        requireOutlet(a, outletId);
        bookOutlet(t, outletId);
        if (t.db.one("SELECT id FROM stock_docs WHERE type = 'opname' AND status = 'open' AND outlet_id = ? AND COALESCE(json_extract(data, '$.scope_label'), '') = ?", outletId, String(b.scope_label || 'Semua'))) {
            throw bad('Masih ada opname terbuka dengan cakupan yang sama — lanjutkan atau batalkan dulu');
        }
        const scope = { category_id: Number(b.category_id) || null, shelf: String(b.shelf || '').trim().slice(0, 30) || null };
        const label = [scope.category_id ? (t.db.one('SELECT name FROM product_categories WHERE id = ?', scope.category_id) || {}).name : null, scope.shelf ? 'Rak ' + scope.shelf : null].filter(Boolean).join(' · ') || 'Semua';
        const d = insertDoc(t, a, { type: 'opname', status: 'open', outlet_id: outletId, items: [], note: b.note, data: { scope, scope_label: label, started_at: now() } });
        audit(t, outletId, 'opname_start', d.doc_no, a, { scope: label });
        return json({ item: d }, 201);
    });

    // Simpan hasil hitung (bisa berkali-kali, per scan). mode 'add' (scan +1) atau 'set' (isi jumlah)
    router.on('PUT', '/stock-docs/:id/counts', async (t, req, a, p) => {
        requirePerm(a, 'inventory');
        const d = loadDoc(t, p.id);
        requireOutlet(a, d.outlet_id);
        if (d.type !== 'opname' || d.status !== 'open') throw bad('Opname ini tidak terbuka');
        const b = await readJson(req);
        const counts = (Array.isArray(b.counts) ? b.counts : []).filter(x => x && Number(x.product_id) > 0);
        if (counts.length > 2000) throw bad('Maksimal 2000 baris per simpan');
        const products = productsByIds(t, counts.map(c => c.product_id));
        const map = new Map(d.items.map(i => [i.product_id, i]));
        for (const c of counts) {
            const pr = products.get(Number(c.product_id));
            if (!pr) continue;
            const q = Math.round(Number(c.qty));
            if (!Number.isFinite(q) || q < 0 || q > 100000) throw bad('Jumlah hitung tidak valid');
            const cur = map.get(pr.id) || { product_id: pr.id, name: pr.name, barcode: pr.barcode, counted: 0 };
            cur.counted = b.mode === 'add' ? cur.counted + q : q;
            map.set(pr.id, cur);
        }
        d.items = [...map.values()].filter(i => !(b.remove || []).map(Number).includes(i.product_id));
        saveDoc(t, d);
        return { item: d };
    });

    // Posting opname: stok sistem disesuaikan ke hasil hitung. zero_uncounted: judul dalam cakupan yang tidak terhitung → 0
    router.on('POST', '/stock-docs/:id/post', async (t, req, a, p) => {
        requirePerm(a, 'inventory');
        const d = loadDoc(t, p.id);
        requireOutlet(a, d.outlet_id);
        if (d.type !== 'opname' || d.status !== 'open') throw bad('Opname ini tidak terbuka');
        const b = await readJson(req).catch(() => ({}));
        const scope = (d.data || {}).scope || {};
        if (b.zero_uncounted) {
            const where = ['s.outlet_id = ?', 's.qty != 0'], args = [d.outlet_id];
            if (scope.category_id) { where.push('p.category_id = ?'); args.push(scope.category_id); }
            if (scope.shelf) { where.push('s.shelf = ?'); args.push(scope.shelf); }
            const counted = new Set(d.items.map(i => i.product_id));
            for (const r of t.db.all(`SELECT p.id, p.name, p.barcode FROM product_stock s JOIN products p ON p.id = s.product_id WHERE ${where.join(' AND ')}`, ...args)) {
                if (!counted.has(r.id)) d.items.push({ product_id: r.id, name: r.name, barcode: r.barcode, counted: 0, uncounted: true });
            }
        }
        if (!d.items.length) throw bad('Belum ada hasil hitung');
        const products = productsByIds(t, d.items.map(i => i.product_id));
        let plus = 0, minus = 0, valuePlus = 0, valueMinus = 0;
        t.ctx.storage.transactionSync(() => {
            const stock = stockByIds(t, d.outlet_id, d.items.map(i => i.product_id));
            const owners = consignors(t, products);
            for (const i of d.items) {
                i.system = (stock.get(i.product_id) || { qty: 0 }).qty;
                i.diff = i.counted - i.system;
                const pr = products.get(i.product_id);
                i.cost = pr && pr.ownership === 'owned' ? Math.round(pr.cost) : 0;
                if (i.diff) moveStock(t, { outlet_id: d.outlet_id, product_id: i.product_id, qty: i.diff, type: 'opname', unit_cost: i.cost, ref: d.doc_no, doc_id: d.id, by: actorName(a) });
                consignStockDiff(t, { outlet_id: d.outlet_id, product: pr, supplier: pr && owners.get(pr.supplier_id), diff: i.diff, ref: d.doc_no });
                if (i.diff > 0) { plus += i.diff; valuePlus += i.diff * i.cost; } else { minus -= i.diff; valueMinus -= i.diff * i.cost; }
            }
            d.status = 'posted';
            d.total = valuePlus - valueMinus;
            d.data = { ...(d.data || {}), posted_at: now(), posted_by: actorName(a), plus, minus, value_plus: valuePlus, value_minus: valueMinus };
            saveDoc(t, d);
        });
        audit(t, d.outlet_id, 'opname_post', d.doc_no, a, { lines: d.items.length, plus, minus, value: d.total });
        return { item: d };
    });

    // ---------------------------------------------------------------- Penyesuaian stok (rusak/hilang/koreksi)
    router.on('POST', '/stock-docs/adjust', async (t, req, a) => {
        requirePerm(a, 'inventory');
        const b = await readJson(req);
        const outletId = Number(b.outlet_id);
        requireOutlet(a, outletId);
        bookOutlet(t, outletId);
        const reason = String(b.reason || '').trim();
        if (!reason) throw bad('Alasan penyesuaian wajib diisi');
        const items = cleanLines(t, b.items, { signed: true });
        const products = productsByIds(t, items.map(l => l.product_id));
        const have = stockByIds(t, outletId, items.map(l => l.product_id));
        for (const l of items) {
            const q = (have.get(l.product_id) || { qty: 0 }).qty;
            if (l.qty < 0 && -l.qty > Math.max(q, 0)) throw bad(`Stok "${l.name}" di outlet ini ${q} — tidak bisa dikurangi ${-l.qty}. Periksa jumlahnya atau lakukan opname.`);
        }
        let d;
        t.ctx.storage.transactionSync(() => {
            for (const l of items) { const pr = products.get(l.product_id); l.cost = pr.ownership === 'owned' ? Math.round(pr.cost) : 0; }
            d = insertDoc(t, a, { type: 'adjust', status: 'posted', outlet_id: outletId, items, total: items.reduce((s, l) => s + l.qty * l.cost, 0), note: reason.slice(0, 300) });
            const owners = consignors(t, products);
            for (const l of items) {
                moveStock(t, { outlet_id: outletId, product_id: l.product_id, qty: l.qty, type: 'adjust', unit_cost: l.cost, ref: d.doc_no, doc_id: d.id, by: actorName(a), note: reason });
                const pr = products.get(l.product_id);
                consignStockDiff(t, { outlet_id: outletId, product: pr, supplier: owners.get(pr.supplier_id), diff: l.qty, ref: d.doc_no });
            }
        });
        audit(t, outletId, 'stock_adjust', d.doc_no, a, { reason, lines: items.length, value: d.total });
        return json({ item: d }, 201);
    });

    // Ringkasan hutang supplier (penerimaan belum lunas − nota retur belum dipakai)
    router.on('GET', '/payables', (t, req, a) => {
        requirePerm(a, 'inventory');
        const scope = scopeOutlets(a);
        const sc = scope ? ` AND d.outlet_id IN (${scope.join(',') || 0})` : '';
        const rows = t.db.all(`SELECT s.id, s.name, s.pay_terms,
                COALESCE(SUM(CASE WHEN d.type = 'grn' THEN d.total ELSE 0 END), 0) AS bills,
                COALESCE(SUM(CASE WHEN d.type = 'preturn' THEN d.total ELSE 0 END), 0) AS credits,
                MIN(CASE WHEN d.type = 'grn' THEN d.due_date END) AS next_due, COUNT(*) AS docs
            FROM stock_docs d JOIN suppliers s ON s.id = d.supplier_id
            WHERE d.type IN ('grn','preturn') AND d.status = 'posted' AND d.paid = 0 AND d.total > 0${sc}
            GROUP BY s.id ORDER BY next_due`);
        return { items: rows.map(r => ({ ...r, balance: r.bills - r.credits })) };
    });
}
