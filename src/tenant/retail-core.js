// Inti ritel (Toko Buku): mutasi stok per judul + kartu stok, harga dari katalog, efek penjualan (stok, HPP, konsinyasi),
// refund & retur sebagian. Dipakai orders.js (transaksi) dan modul dokumen stok.
import '../../public/js/shared/retail.js';
import '../../public/js/shared/money.js';
import '../../public/js/shared/order-ops.js';
import { HttpError } from '../lib/http.js';
import { parseJson, actorName } from './base.js';
import { audit, settings } from './master.js';
import { consignShare, consignConfig } from './consign.js';

const { Retail, Money, OrderOps } = globalThis;
const OpError = (code, msg) => new OrderOps.OpError(code, msg);
const now = () => Date.now();

/** Pecah daftar id per `size` (batas parameter SQLite Durable Object = 100; kueri yang memakai daftar dua kali → 45). */
export function chunked(ids, fn, size = 90) {
    const out = [];
    for (let i = 0; i < ids.length; i += size) out.push(...fn(ids.slice(i, i + size)));
    return out;
}
export const inList = n => Array(n).fill('?').join(',');

/** Jenis supplier: beli putus, penitip konsinyasi, atau keduanya. */
export const SUPPLIER_KINDS = { regular: 'Beli putus', consign: 'Konsinyasi (penitip)', both: 'Beli putus & konsinyasi' };
export const supplierAllows = (s, ownership) => s.kind === 'both' || s.kind === (ownership === 'consign' ? 'consign' : 'regular');
/** Tolak supplier yang jenisnya tidak cocok dengan kepemilikan barang (beli putus / titipan). */
export function checkSupplierKind(t, supplierId, ownership) {
    if (!supplierId) return null;
    const s = t.db.one('SELECT * FROM suppliers WHERE id = ?', Number(supplierId));
    if (!s) throw new HttpError(400, 'Supplier tidak ditemukan', 'bad_request');
    if (!supplierAllows(s, ownership)) {
        const need = ownership === 'consign' ? 'Konsinyasi (penitip)' : 'Beli putus';
        throw new HttpError(400, `Supplier "${s.name}" berjenis ${SUPPLIER_KINDS[s.kind] || s.kind}. Barang ${ownership === 'consign' ? 'titipan' : 'beli putus'} butuh supplier berjenis ${need} atau Keduanya — ubah di Stok & Pembelian → Supplier.`, 'supplier_kind');
    }
    return s;
}

export function productsByIds(t, ids) {
    const u = [...new Set(ids.map(Number).filter(Boolean))];
    return new Map(chunked(u, part => t.db.all(`SELECT * FROM products WHERE id IN (${inList(part.length)})`, ...part)).map(p => [p.id, p]));
}

export function stockByIds(t, outletId, ids) {
    const u = [...new Set(ids.map(Number).filter(Boolean))];
    return new Map(chunked(u, part => t.db.all(`SELECT * FROM product_stock WHERE outlet_id = ? AND product_id IN (${inList(part.length)})`, outletId, ...part)).map(s => [s.product_id, s]));
}

/** Promo harga ritel aktif (semua outlet; difilter per outlet/tanggal oleh Retail.rule). */
export const priceRules = t => t.db.all('SELECT * FROM price_rules WHERE is_active = 1').map(r => parseJson(r, ['outlet_ids']));

/**
 * Mutasi stok satu judul di satu outlet + baris kartu stok. qty bertanda (+ masuk, − keluar). Mengembalikan saldo baru.
 * updated_at = waktu server (dipakai sinkron katalog tablet), created_at kartu stok = waktu kejadian.
 */
export function moveStock(t, m) {
    const at = m.at || now();
    const qty = Math.round(Number(m.qty) || 0);
    const row = t.db.one(`INSERT INTO product_stock (outlet_id, product_id, qty, updated_at, last_sold_at, last_in_at) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(outlet_id, product_id) DO UPDATE SET qty = qty + excluded.qty, updated_at = excluded.updated_at,
            last_sold_at = NULLIF(MAX(COALESCE(last_sold_at, 0), COALESCE(excluded.last_sold_at, 0)), 0),
            last_in_at = NULLIF(MAX(COALESCE(last_in_at, 0), COALESCE(excluded.last_in_at, 0)), 0)
        RETURNING qty`, m.outlet_id, m.product_id, qty, now(), m.sold ? at : null, m.received ? at : null);
    t.db.exec('INSERT INTO product_moves (outlet_id, product_id, type, qty, balance, unit_cost, ref, doc_id, note, by_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        m.outlet_id, m.product_id, m.type, qty, row.qty, Math.round(Number(m.unit_cost) || 0), m.ref || null, m.doc_id || null, String(m.note || '').slice(0, 200), m.by || null, at);
    return row.qty;
}

/** Tahan (+) / lepas (−) stok untuk pesanan website yang belum dibayar. Stok fisik tidak berubah, stok tersedia berkurang. */
export function holdStock(t, outletId, productId, qty) {
    t.db.exec(`INSERT INTO product_stock (outlet_id, product_id, qty, reserved, updated_at) VALUES (?, ?, 0, MAX(0, ?), ?)
        ON CONFLICT(outlet_id, product_id) DO UPDATE SET reserved = MAX(0, reserved + ?), updated_at = excluded.updated_at`, outletId, productId, qty, now(), qty);
}
/** Stok yang boleh dijual/dipindah: stok fisik dikurangi yang ditahan pesanan website. */
export const freeQty = s => (s ? s.qty - (s.reserved || 0) : 0);
export const heldNote = s => (s && s.reserved > 0 ? ` (${s.reserved} ditahan pesanan website)` : '');

/** HPP rata-rata tertimbang (semua outlet) sebelum barang masuk dicatat. */
export function receiveCost(t, productId, qtyIn, unitCost) {
    const p = t.db.one('SELECT cost FROM products WHERE id = ?', productId);
    if (!p || !(qtyIn > 0) || !(unitCost >= 0)) return;
    const onHand = Math.max(0, Number(t.db.val('SELECT COALESCE(SUM(qty), 0) FROM product_stock WHERE product_id = ?', productId)) || 0);
    const cost = onHand + qtyIn > 0 ? (onHand * p.cost + qtyIn * unitCost) / (onHand + qtyIn) : unitCost;
    t.db.exec('UPDATE products SET cost = ? WHERE id = ?', Math.round(cost * 100) / 100, productId);
}

// ---------------------------------------------------------------- transaksi kasir
/** Konteks harga untuk sekumpulan item buku dalam satu operasi. */
export function retailCtx(t, outlet, items) {
    const ids = items.filter(i => i.product_id).map(i => i.product_id);
    return { products: productsByIds(t, ids), stock: stockByIds(t, outlet.id, ids), rules: priceRules(t) };
}

/** Harga & data item buku dari katalog (server acuan). Offline: tetap diterima & selisih harga dicatat. */
export function priceProduct(t, outlet, order, it, ctx, offline, a, today) {
    if (!outlet.has_books && !offline) throw OpError('dept_disabled', `Outlet ${outlet.name} tidak menjual buku/ritel`);
    const p = ctx.products.get(Number(it.product_id));
    if (!p) throw OpError('product_not_found', 'Produk tidak ditemukan: ' + (it.name || it.product_id));
    if (!p.is_active && !offline) throw OpError('menu_unavailable', `${p.name} sudah tidak aktif di katalog`);
    const s = ctx.stock.get(p.id);
    const pr = Retail.priceOf({ ...p, outlet_price: s ? s.price : null }, ctx.rules, outlet.id, today);
    if (!offline && !settings(t).allow_negative_stock) {
        const inOrder = (order.items || []).filter(i => i.status !== 'void' && Number(i.product_id) === p.id).reduce((x, i) => x + i.qty, 0);
        const have = freeQty(s);
        if (inOrder + it.qty > have) throw OpError('stock_insufficient', `Stok "${p.name}" di outlet ini ${Math.max(0, have)}${heldNote(s)} — tidak cukup untuk ${inOrder + it.qty}. Cek stok cabang lain atau minta manajer menyesuaikan stok.`);
    }
    it.name = p.name;
    it.dept = 'book';
    it.station = 'Ritel';
    it.category_id = null;
    it.taxable = !!p.taxable;
    it.barcode = p.barcode || p.isbn || p.sku || '';
    if (offline) {
        if (Number(it.price) !== pr.price) audit(t, outlet.id, 'price_mismatch', order.order_no, a, { product: p.name, device_price: it.price, server_price: pr.price });
    } else {
        it.price = pr.price;
        it.base_price = pr.price;
        it.list_price = pr.list_price;
        it.mods = [];
        if (pr.rule) it.promo = pr.rule.name;
    }
    return it;
}

/** Cek ulang stok saat bayar online (item bisa ditambah jumlahnya setelah dipilih). */
export function checkStockOnPay(t, o) {
    if (settings(t).allow_negative_stock) return;
    const need = new Map();
    for (const i of o.items) if (i.status !== 'void' && i.product_id) need.set(i.product_id, (need.get(i.product_id) || 0) + i.qty);
    if (!need.size) return;
    const stock = stockByIds(t, o.outlet_id, [...need.keys()]);
    const products = productsByIds(t, [...need.keys()]);
    for (const [id, q] of need) {
        const have = freeQty(stock.get(id));
        if (q > have) throw OpError('stock_insufficient', `Stok "${(products.get(id) || {}).name || id}" tinggal ${Math.max(0, have)}${heldNote(stock.get(id))}, di keranjang ${q}. Kurangi jumlahnya atau minta manajer menyesuaikan stok.`);
    }
}

/**
 * Efek pembayaran untuk item buku: potong stok (kartu stok), HPP (rata-rata; konsinyasi = hak supplier), ledger konsinyasi.
 * Stok menjadi minus (transaksi offline) → ditandai konflik untuk dicek pemilik. Mengisi costByItem.
 */
export function retailOnPaid(t, o, a, costByItem) {
    const items = o.items.filter(i => i.status !== 'void' && i.product_id);
    if (!items.length) return { consign_sales: 0, consign_share: 0 };
    const sp = Money.split(o, o.totals);
    const products = productsByIds(t, items.map(i => i.product_id));
    const suppliers = new Map(t.db.all('SELECT * FROM suppliers').map(s => [s.id, s]));
    const conflicts = [];
    let sumSales = 0, sumShare = 0;
    for (const it of items) {
        const p = products.get(Number(it.product_id));
        if (!p) { costByItem.set(it.id, 0); continue; }
        const bal = moveStock(t, { outlet_id: o.outlet_id, product_id: p.id, qty: -it.qty, type: 'sale', unit_cost: p.cost, ref: o.order_no, doc_id: o.id, by: actorName(a), at: o.closed_at, sold: true });
        if (bal < 0) conflicts.push({ product_id: p.id, name: p.name, qty: it.qty, balance: bal });
        let cost;
        if (p.ownership === 'consign' && p.supplier_id) {
            const sup = suppliers.get(p.supplier_id);
            const cfg = consignConfig(p, sup);
            const net = sp.lines[it.id] || 0;
            const sh = consignShare(cfg, { qty: it.qty, gross: it.price * it.qty, net });
            t.db.exec(`INSERT INTO consign_ledger (outlet_id, supplier_id, product_id, order_id, order_no, item_id, business_date, qty, gross, net, supplier_share, store_commission, scheme, scheme_value, status, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`, o.outlet_id, p.supplier_id, p.id, o.id, o.order_no, it.id, o.business_date, it.qty, it.price * it.qty, net, sh.supplier_share, sh.store_commission, cfg.scheme, cfg.value, now());
            cost = sh.supplier_share;
            sumSales += net; sumShare += sh.supplier_share;
            it.consign = 1;
        } else cost = Math.round(p.cost * it.qty);
        it.cost = cost; // HPP tersimpan di item (dipakai retur sebagian)
        costByItem.set(it.id, cost);
    }
    if (conflicts.length) {
        o.stock_conflict = conflicts;
        audit(t, o.outlet_id, 'stock_conflict', o.order_no, a, { items: conflicts, offline: !!o.offline }, o.closed_at);
    }
    return { consign_sales: sumSales, consign_share: sumShare };
}

/** Refund penuh: buku kembali ke stok, ledger konsinyasi dibalik. */
export function retailOnRefund(t, o, a) {
    const items = o.items.filter(i => i.status !== 'void' && i.product_id);
    for (const it of items) {
        const q = it.qty - (it.returned_qty || 0);
        if (q > 0) moveStock(t, { outlet_id: o.outlet_id, product_id: it.product_id, qty: q, type: 'refund', ref: o.order_no, doc_id: o.id, by: actorName(a) });
    }
    reverseConsign(t, o, null);
}

/** Balik ledger konsinyasi order (semua, atau sebagian: Map item_id → qty). Yang belum dibayar ke supplier → reversed; yang sudah → baris minus. */
export function reverseConsign(t, o, partial) {
    const rows = t.db.all("SELECT * FROM consign_ledger WHERE order_id = ? AND qty > 0 AND status != 'reversed'", o.id);
    for (const r of rows) {
        const q = partial ? Math.min(partial.get(r.item_id) || 0, r.qty) : r.qty;
        if (!q) continue;
        if (!partial && r.status === 'pending' && !r.settlement_id) { t.db.exec("UPDATE consign_ledger SET status = 'reversed' WHERE id = ?", r.id); continue; }
        const f = q / r.qty;
        t.db.exec(`INSERT INTO consign_ledger (outlet_id, supplier_id, product_id, order_id, order_no, item_id, business_date, qty, gross, net, supplier_share, store_commission, scheme, scheme_value, status, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`, r.outlet_id, r.supplier_id, r.product_id, r.order_id, r.order_no, r.item_id, o.refund_date || o.business_date,
            -q, -Math.round(r.gross * f), -Math.round(r.net * f), -Math.round(r.supplier_share * f), -Math.round(r.store_commission * f), r.scheme, r.scheme_value, now());
    }
}

/** Bagian bill (neto, pajak, total, HPP) dari sebagian jumlah satu item buku — untuk retur sebagian. */
export function returnPart(o, it, q) {
    const sp = Money.split(o, o.totals);
    const lineNet = sp.lines[it.id] || 0;
    const f = q / it.qty;
    const net = Math.round(lineNet * f);
    const tax = sp.book.net > 0 && it.taxable ? Math.round(sp.book.tax * lineNet / sp.book.net * f) : 0;
    const gross = Math.round(it.price * it.qty * f);
    const amount = net + (o.totals.tax_included ? 0 : tax);
    return { gross, discount: gross - net, net, tax, amount, cost: Math.round((it.cost || 0) * f) };
}
