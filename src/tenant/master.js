import '../../public/js/shared/bundle.js';
import { bad, forbidden, notFound, HttpError, readJson, json, unauthorized } from '../lib/http.js';
import { pick } from '../lib/validate.js';
import { hashSecret, verifySecret, randomToken } from '../lib/crypto.js';
import { signJwt } from '../lib/jwt.js';
import { businessDate } from '../lib/time.js';
import { mediaUrl, mediaBase, putMedia } from '../lib/media.js';
import { parseJson, requirePerm, requireOutlet, outletInScope, scopeOutlets, isOwner, staffPerms, actorName, can, features, requireFeature } from './base.js';
import { approvalPublicKey } from './approval.js';
import { exportStream } from './backup.js';
import { DEFAULT_CHANNELS, DEFAULT_PAYMENT_METHODS, DEFAULT_SETTINGS, ROLE_PERMS, ALL_STAFF_PERMS } from './schema.js';

const PIN_ITER = 10000;
// Verifier untuk tablet: salt & iterasi berbeda dari hash server, sehingga hash server tidak pernah keluar.
// 100.000 = batas PBKDF2 di Workers; menebak PIN dari verifier ini jauh lebih mahal daripada dari hash server.
const PIN_CHECK_ITER = 100000;
const now = () => Date.now();

// ---------------------------------------------------------------- util
/**
 * Catat audit. `at` = waktu kejadian (mis. transaksi offline yang baru disinkron jam/hari kemudian) — dipakai untuk
 * pencarian per tanggal & laporan diskon pusat; waktu sinkron disimpan sebagai data.synced_at bila berbeda.
 */
export function audit(t, outletId, action, ref, a, data, at) {
    const ts = Number(at) > 0 ? Math.min(Number(at), now()) : now();
    if (now() - ts > 60000) data = { ...(data || {}), synced_at: now() };
    t.db.exec('INSERT INTO audit_logs (outlet_id, action, ref, actor, data, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        outletId || null, action, ref || null, actorName(a), data ? JSON.stringify(data) : null, ts);
}

export function getOutlet(t, id) {
    const o = t.db.one('SELECT * FROM outlets WHERE id = ?', Number(id));
    if (!o) throw notFound('Outlet tidak ditemukan');
    o.tax_on_service = !!o.tax_on_service;
    o.tax_inclusive = !!o.tax_inclusive;
    return o;
}

/** Channel & metode bayar milik toko online: tidak bisa dipilih kasir (active: false), hanya untuk laporan. */
export const WEB_CHANNEL = { code: 'website', name: 'Website', type: 'online', markup_pct: 0, commission_pct: 0, active: false, system: true };
export const GATEWAY_METHOD = { code: 'gateway', name: 'Payment Gateway', type: 'noncash', active: false, system: true };
const hasWebshop = t => features(t).webshop || t.db.getMeta('webshop') !== null;
export const channels = t => {
    const list = t.db.getMeta('channels', DEFAULT_CHANNELS);
    return hasWebshop(t) ? [...list.filter(c => c.code !== 'website'), WEB_CHANNEL] : list;
};
const SYSTEM_METHODS = DEFAULT_PAYMENT_METHODS.filter(m => m.system);
/** Metode bayar tersimpan + metode sistem (Tukar barang, Voucher, DP Pre-order) yang selalu ada & tidak bisa diubah. */
export const paymentMethods = t => {
    const list = t.db.getMeta('payment_methods', DEFAULT_PAYMENT_METHODS).map(m => {
        const s = SYSTEM_METHODS.find(x => x.code === m.code);
        return s ? { ...m, type: 'noncash', system: true } : m;
    });
    for (const s of SYSTEM_METHODS) if (!list.some(m => m.code === s.code)) list.push(s);
    return hasWebshop(t) ? [...list.filter(m => m.code !== 'gateway'), GATEWAY_METHOD] : list;
};
/** Metode bayar untuk kasir: metode sistem mengikuti fitur & jenis outlet. */
/**
 * Saldo yang masih harus diselesaikan walau fiturnya dimatikan admin: DP pre-order aktif, voucher bersaldo,
 * penjualan titipan belum di-settle. Selama ada, menu & metode bayarnya tetap muncul (hanya untuk menyelesaikan).
 */
export function pendingBalances(t, outletId = null) {
    const o = outletId ? ' AND outlet_id = ' + Number(outletId) : '';
    return {
        // pre-order terbuka (dengan/tanpa DP) tetap harus diselesaikan: dikabari, diambil, atau dibatalkan
        preorder: t.db.val(`SELECT COUNT(*) FROM preorders WHERE status IN ('open','ready')${o}`) || 0,
        webshop: t.db.val(`SELECT COUNT(*) FROM web_orders WHERE status IN ('waiting','verifying','paid','packing','ready','shipped')${o}`) || 0,
        // voucher kedaluwarsa tidak bisa dipakai lagi → bukan alasan menahan menu
        giftcard: t.db.val("SELECT COUNT(*) FROM gift_cards WHERE status = 'active' AND balance > 0 AND (expires_on IS NULL OR expires_on >= ?)", businessDate(Date.now(), 420, 0)) || 0,
        // hak penitip belum dibayar ATAU buku titipan masih ada di rak (perlu dijual/ditarik) — 0/1, dibaca lewat indeks parsial
        consign: (t.db.val("SELECT EXISTS (SELECT 1 FROM consign_ledger WHERE status = 'pending')") || 0)
            || (t.db.val("SELECT EXISTS (SELECT 1 FROM products p JOIN product_stock s ON s.product_id = p.id WHERE p.ownership = 'consign' AND s.qty > 0)") || 0)
    };
}
const posMethods = (t, outlet, pend = pendingBalances(t, outlet.id)) => {
    const f = features(t);
    return paymentMethods(t).filter(m => m.active && (m.code !== 'voucher' || f.giftcard || pend.giftcard) && (m.code !== 'deposit' || ((f.preorder || pend.preorder) && outlet.has_books)) && (m.code !== 'exchange' || outlet.has_books));
};
export const settings = t => ({ ...DEFAULT_SETTINGS, ...t.db.getMeta('settings', {}) });

function hasCol(t, table, col) {
    return t.db.all(`PRAGMA table_info(${table})`).some(c => c.name === col);
}

// ---------------------------------------------------------------- inisialisasi tenant
export function initTenant(t, body) {
    const existing = t.db.getMeta('tenant_id');
    if (existing) {
        // Penyimpanan ini sudah milik tenant lain: jangan pernah dipakai ulang
        if (Number(existing) !== Number(body.tenant_id)) throw new HttpError(409, 'Penyimpanan tenant bentrok', 'tenant_conflict');
        return { ok: true, already: true };
    }
    t.ctx.storage.transactionSync(() => {
        t.db.setMeta('tenant_id', body.tenant_id);
        t.db.setMeta('tenant_name', body.business_name);
        t.db.setMeta('channels', DEFAULT_CHANNELS);
        t.db.setMeta('payment_methods', DEFAULT_PAYMENT_METHODS);
        t.db.setMeta('settings', DEFAULT_SETTINGS);
        const o = t.db.insert('outlets', { code: 'OUT1', name: body.outlet_name || 'Toko Utama', phone: body.phone || '', receipt_header: body.business_name, cash_rounding: 0, has_books: 1, has_cafe: 1, created_at: now() });
        const area = t.db.insert('areas', { outlet_id: o.id, name: 'Indoor', sort: 0 });
        for (let i = 1; i <= 6; i++) t.db.insert('tables', { outlet_id: o.id, area_id: area.id, name: 'A' + i, capacity: 4, sort: i });
        for (const [i, c] of [['Makanan', 'Dapur', '#f97316'], ['Minuman', 'Bar', '#0ea5e9']].entries()) {
            t.db.insert('categories', { name: c[0], station: c[1], color: c[2], sort: i });
        }
        // Kategori toko buku bawaan (bisa diubah di Back Office → Katalog Buku)
        const pcats = [['Fiksi', 'book', '#6366f1'], ['Nonfiksi', 'book', '#0ea5e9'], ['Anak', 'book', '#f59e0b'], ['Pelajaran', 'book', '#10b981'], ['Agama', 'book', '#14b8a6'], ['Komik', 'book', '#ec4899'], ['Alat Tulis', 'merch', '#78716c']];
        pcats.forEach(([name, kind, color], i) => t.db.insert('product_categories', { name, kind, color, taxable: kind === 'merch' ? 1 : 0, sort: i }));
    });
    return { ok: true };
}

// ---------------------------------------------------------------- CRUD generik
const RESOURCES = {
    categories: {
        perm: 'master', order: 'sort, name',
        spec: {
            name: { type: 'str', required: true, max: 60, label: 'Nama kategori' },
            color: { type: 'str', max: 20, default: '#f97316' },
            station: { type: 'str', max: 30, default: 'Dapur' },
            sort: { type: 'int', default: 0 },
            is_active: { type: 'bool', default: 1 }
        }
    },
    'modifier-groups': {
        table: 'modifier_groups', perm: 'master', order: 'name', json: ['options'],
        spec: {
            name: { type: 'str', required: true, max: 60, label: 'Nama grup' },
            min_select: { type: 'int', min: 0, max: 20, default: 0 },
            max_select: { type: 'int', min: 1, max: 20, default: 1 },
            options: { type: 'json', array: true, default: '[]' },
            is_active: { type: 'bool', default: 1 }
        },
        clean(d) {
            if (d.options !== undefined) {
                const opts = JSON.parse(d.options).filter(o => o && String(o.name || '').trim()).slice(0, 40).map(o => ({
                    id: String(o.id || randomToken(6)), name: String(o.name).trim().slice(0, 60), price: Math.round(Number(o.price) || 0),
                    recipe: Array.isArray(o.recipe) ? o.recipe.filter(r => r.ingredient_id && Number(r.qty) > 0).map(r => ({ ingredient_id: Number(r.ingredient_id), qty: Number(r.qty) })) : []
                }));
                if (!opts.length) throw bad('Minimal satu pilihan');
                d.options = JSON.stringify(opts);
            }
            if (d.min_select !== undefined && d.max_select !== undefined && d.min_select > d.max_select) throw bad('Minimal pilihan tidak boleh melebihi maksimal');
            return d;
        }
    },
    menus: {
        perm: 'master', order: 'sort, name', json: ['modifier_group_ids', 'recipe'],
        where: 'bundle IS NULL', // Paket Promo dikelola di /bundles
        spec: {
            category_id: { type: 'idnull', default: null },
            name: { type: 'str', required: true, max: 80, label: 'Nama menu' },
            sku: { type: 'str', max: 40, default: '' },
            description: { type: 'str', max: 300, default: '' },
            price: { type: 'int', min: 0, max: 100000000, required: true, label: 'Harga' },
            station: { type: 'str', max: 30, default: null },
            taxable: { type: 'bool', default: 1 },
            image_id: { type: 'str', max: 60, default: null },
            color: { type: 'str', max: 20, default: null },
            modifier_group_ids: { type: 'json', array: true, default: '[]' },
            recipe: { type: 'json', array: true, default: '[]' },
            is_active: { type: 'bool', default: 1 },
            sort: { type: 'int', default: 0 }
        },
        clean(d) {
            if (d.recipe !== undefined) d.recipe = JSON.stringify(JSON.parse(d.recipe).filter(r => r.ingredient_id && Number(r.qty) > 0).map(r => ({ ingredient_id: Number(r.ingredient_id), qty: Number(r.qty) })));
            if (d.modifier_group_ids !== undefined) d.modifier_group_ids = JSON.stringify(JSON.parse(d.modifier_group_ids).map(Number).filter(Boolean));
            if (d.station === '') d.station = null;
            d.updated_at = now();
            return d;
        }
    },
    promos: {
        feature: 'marketing',
        perm: 'master', order: 'name', json: ['days', 'outlet_ids', 'channels'],
        spec: {
            name: { type: 'str', required: true, max: 60, label: 'Nama promo' },
            type: { type: 'str', enum: ['percent', 'amount'], default: 'percent' },
            value: { type: 'int', min: 1, required: true, label: 'Nilai' },
            min_subtotal: { type: 'int', min: 0, default: 0 },
            days: { type: 'json', array: true, default: '[]' },
            start_time: { type: 'str', max: 5, default: '', pattern: /^(\d{2}:\d{2})?$/ },
            end_time: { type: 'str', max: 5, default: '', pattern: /^(\d{2}:\d{2})?$/ },
            start_date: { type: 'str', max: 10, default: '' },
            end_date: { type: 'str', max: 10, default: '' },
            outlet_ids: { type: 'json', array: true, default: '[]' },
            channels: { type: 'json', array: true, default: '[]' },
            auto_apply: { type: 'bool', default: 1 },
            is_active: { type: 'bool', default: 1 }
        },
        clean(d) { if (d.type === 'percent' && d.value > 100) throw bad('Diskon persen maksimal 100'); return d; }
    },
    customers: {
        readPerm: 'order',
        feature: 'marketing',
        perm: 'order', order: 'name',
        spec: {
            name: { type: 'str', required: true, max: 80, label: 'Nama pelanggan' },
            phone: { type: 'str', max: 30, default: '' },
            email: { type: 'str', max: 120, default: '' },
            note: { type: 'str', max: 200, default: '' }
        },
        extra: () => ({ created_at: now() })
    },
    suppliers: {
        // dipakai bahan kafe & toko buku (penerbit/distributor/penitip konsinyasi)
        readPerm: 'inventory',
        perm: 'inventory', order: 'name',
        spec: {
            name: { type: 'str', required: true, max: 80, label: 'Nama supplier' }, phone: { type: 'str', max: 30, default: '' }, note: { type: 'str', max: 200, default: '' },
            email: { type: 'str', max: 120, default: '' }, address: { type: 'str', max: 200, default: '' }, bank: { type: 'str', max: 120, default: '' },
            pay_terms: { type: 'int', min: 0, max: 365, default: 30, label: 'Termin bayar (hari)' },
            kind: { type: 'str', enum: ['regular', 'consign', 'both'], default: 'regular', label: 'Jenis supplier' },
            dept: { type: 'str', enum: ['book', 'cafe', 'both'], default: 'both', label: 'Dipakai untuk' },
            consign_scheme: { type: 'str', enum: ['percent_revenue', 'fixed_fee', 'net_price'], default: 'percent_revenue' },
            consign_value: { type: 'num', min: 0, max: 100000000, default: 70, label: 'Nilai skema konsinyasi' },
            discount_mode: { type: 'str', enum: ['store', 'proportional'], default: 'store' },
            is_active: { type: 'bool', default: 1 }
        },
        clean(d, t, cur) {
            if ((d.consign_scheme || (cur && cur.consign_scheme)) === 'percent_revenue' && (d.consign_value ?? (cur && cur.consign_value)) > 100) throw bad('Persen hak supplier maksimal 100');
            if ((d.dept ?? (cur && cur.dept)) === 'cafe') {
                if ((d.kind ?? (cur && cur.kind) ?? 'regular') !== 'regular') throw bad('Supplier konsinyasi hanya untuk toko buku. Pilih "Kafe & toko buku" atau ubah jenisnya dulu.');
                if (cur && cur.dept !== 'cafe' && t.db.one('SELECT 1 AS x FROM products WHERE supplier_id = ? UNION ALL SELECT 1 FROM stock_docs WHERE supplier_id = ? LIMIT 1', cur.id, cur.id)) throw bad(`"${cur.name}" sudah dipakai di toko buku. Pilih "Kafe & toko buku" agar tampil di keduanya.`, 'supplier_dept_in_use');
            }
            // Ubah jenis di tengah jalan: tolak bila masih ada judul/PO yang bergantung pada jenis lama
            if (cur && d.kind && d.kind !== cur.kind) {
                const stop = [];
                if (d.kind === 'regular') {
                    const n = t.db.val("SELECT COUNT(*) FROM products WHERE supplier_id = ? AND ownership = 'consign'", cur.id);
                    const pend = t.db.val("SELECT COUNT(*) FROM consign_ledger WHERE supplier_id = ? AND status = 'pending'", cur.id);
                    if (n) stop.push(`${n} judul titipan masih terhubung ke supplier ini`);
                    if (pend) stop.push(`${pend} penjualan titipan belum di-settle`);
                    const po = t.db.val("SELECT COUNT(*) FROM stock_docs WHERE type = 'po' AND supplier_id = ? AND ownership = 'consign' AND status IN ('ordered','partial')", cur.id);
                    if (po) stop.push(`${po} PO titipan masih terbuka`);
                }
                if (d.kind === 'consign') {
                    const n = t.db.val("SELECT COUNT(*) FROM products WHERE supplier_id = ? AND ownership = 'owned'", cur.id);
                    const po = t.db.val("SELECT COUNT(*) FROM stock_docs WHERE type = 'po' AND supplier_id = ? AND ownership = 'owned' AND status IN ('ordered','partial')", cur.id);
                    if (n) stop.push(`${n} judul beli putus masih memakai supplier ini`);
                    if (po) stop.push(`${po} PO beli putus masih terbuka`);
                }
                if (stop.length) throw bad(`Jenis supplier "${cur.name}" belum bisa diubah: ${stop.join('; ')}. Pilih "Beli putus & konsinyasi" (Keduanya) agar semuanya tetap berjalan, atau selesaikan/pindahkan dulu.`, 'supplier_kind_in_use');
            }
            return d;
        }
    },
    'product-categories': {
        table: 'product_categories', perm: 'inventory', order: 'sort, name',
        spec: {
            name: { type: 'str', required: true, max: 60, label: 'Nama kategori' },
            kind: { type: 'str', enum: ['book', 'merch'], default: 'book' },
            color: { type: 'str', max: 20, default: '#0ea5e9' },
            taxable: { type: 'bool', default: 0 },
            sort: { type: 'int', default: 0 },
            is_active: { type: 'bool', default: 1 }
        }
    },
    'price-rules': {
        // Promo harga buku/ATK: diskon % per penerbit/kategori/pengarang/supplier/semua, harga coret otomatis
        table: 'price_rules', perm: 'master', order: 'is_active DESC, name', json: ['outlet_ids'],
        spec: {
            name: { type: 'str', required: true, max: 60, label: 'Nama promo' },
            scope: { type: 'str', enum: ['all', 'category', 'publisher', 'author', 'supplier'], default: 'publisher' },
            target: { type: 'str', max: 80, default: '' },
            pct: { type: 'num', min: 0.5, max: 90, required: true, label: 'Diskon (%)' },
            start_date: { type: 'str', max: 10, default: '', pattern: /^(\d{4}-\d{2}-\d{2})?$/ },
            end_date: { type: 'str', max: 10, default: '', pattern: /^(\d{4}-\d{2}-\d{2})?$/ },
            outlet_ids: { type: 'json', array: true, default: '[]' },
            is_active: { type: 'bool', default: 1 }
        },
        clean(d) {
            if (d.scope && d.scope !== 'all' && d.target !== undefined && !String(d.target).trim()) throw bad('Pilih/isi target promo (penerbit, kategori, pengarang, atau supplier)');
            if (d.start_date && d.end_date && d.end_date < d.start_date) throw bad('Tanggal selesai sebelum tanggal mulai');
            d.updated_at = now();
            return d;
        }
    },
    ingredients: {
        readPerm: 'inventory',
        feature: 'inventory',
        perm: 'inventory', order: 'name',
        spec: {
            name: { type: 'str', required: true, max: 80, label: 'Nama bahan' },
            unit: { type: 'str', max: 12, default: 'gr' },
            cost: { type: 'num', min: 0, default: 0 },
            min_stock: { type: 'num', min: 0, default: 0 },
            is_active: { type: 'bool', default: 1 }
        }
    },
    areas: {
        feature: 'tables',
        perm: 'outlet', outletScoped: true, order: 'sort, name',
        spec: { outlet_id: { type: 'int', required: true, label: 'Outlet' }, name: { type: 'str', required: true, max: 40, label: 'Nama area' }, sort: { type: 'int', default: 0 } }
    },
    tables: {
        feature: 'tables',
        perm: 'outlet', outletScoped: true, order: 'sort, name',
        spec: {
            outlet_id: { type: 'int', required: true, label: 'Outlet' }, area_id: { type: 'idnull', default: null },
            name: { type: 'str', required: true, max: 20, label: 'Nama meja' }, capacity: { type: 'int', min: 1, max: 100, default: 4 },
            sort: { type: 'int', default: 0 }, is_active: { type: 'bool', default: 1 }
        }
    }
};

function registerCrud(router, name, res) {
    const table = res.table || name;
    const jsonCols = res.json || [];
    const where = res.where ? ` AND ${res.where}` : '';
    const load = (t, id) => {
        const row = t.db.one(`SELECT * FROM ${table} WHERE id = ?${where}`, Number(id));
        if (!row) throw notFound();
        return row;
    };
    const checkWrite = (a, row, t) => {
        if (res.feature) requireFeature(t, res.feature);
        requirePerm(a, res.perm === 'order' ? 'order' : res.perm);
        if (res.outletScoped) requireOutlet(a, row.outlet_id);
    };

    router.on('GET', '/' + name, (t, req, a, p, url) => {
        // Data pelanggan (nama, no. HP), bahan & supplier tidak boleh dibaca sembarang perangkat/staf
        if (res.readPerm && a.kind === 'device') requirePerm(a, res.readPerm);
        let rows;
        if (res.outletScoped) {
            const outlet = Number(url.searchParams.get('outlet'));
            requireOutlet(a, outlet);
            rows = t.db.all(`SELECT * FROM ${table} WHERE outlet_id = ? ORDER BY ${res.order}`, outlet);
        } else if (name === 'customers') {
            const q = (url.searchParams.get('q') || '').trim();
            rows = q ? t.db.all('SELECT * FROM customers WHERE name LIKE ? OR phone LIKE ? ORDER BY name LIMIT 50', `%${q}%`, `%${q}%`)
                : t.db.all('SELECT * FROM customers ORDER BY last_visit_at DESC NULLS LAST, name LIMIT 500');
        } else {
            rows = t.db.all(`SELECT * FROM ${table}${res.where ? ' WHERE ' + res.where : ''} ORDER BY ${res.order}`);
        }
        return { items: rows.map(r => parseJson(r, jsonCols)) };
    });

    router.on('POST', '/' + name, async (t, req, a) => {
        let d = pick(await readJson(req), res.spec);
        checkWrite(a, d, t);
        if (res.clean) d = res.clean(d, t);
        if (res.extra) Object.assign(d, res.extra());
        const row = t.db.insert(table, d);
        return json({ item: parseJson(row, jsonCols) }, 201);
    });

    router.on('PATCH', '/' + name + '/:id', async (t, req, a, p) => {
        const row = load(t, p.id);
        checkWrite(a, row, t);
        let d = pick(await readJson(req), res.spec, { partial: true });
        if (res.outletScoped && d.outlet_id !== undefined && Number(d.outlet_id) !== row.outlet_id) throw bad('Outlet tidak bisa diubah');
        if (res.clean) d = res.clean(d, t, row);
        const out = t.db.update(table, row.id, d);
        return { item: parseJson(out, jsonCols) };
    });

    router.on('DELETE', '/' + name + '/:id', (t, req, a, p) => {
        const row = load(t, p.id);
        checkWrite(a, row, t);
        if (name === 'areas') {
            if (t.db.val('SELECT COUNT(*) FROM tables WHERE area_id = ? AND is_active = 1', row.id)) throw bad('Pindahkan/hapus meja di area ini dulu');
            t.db.exec('DELETE FROM areas WHERE id = ?', row.id);
        } else if (name === 'customers' || name === 'promos' || name === 'price-rules') {
            t.db.exec(`DELETE FROM ${table} WHERE id = ?`, row.id);
        } else if (hasCol(t, table, 'is_active')) {
            t.db.exec(`UPDATE ${table} SET is_active = 0 WHERE id = ?`, row.id);
        } else {
            t.db.exec(`DELETE FROM ${table} WHERE id = ?`, row.id);
        }
        return { ok: true };
    });
}

/**
 * Simpan fitur yang berlaku (objek lengkap {kds: bool, ...}) ke penyimpanan tenant.
 * Selama inventori nonaktif penjualan tidak memotong stok → ingatkan stock opname saat diaktifkan lagi.
 */
export function applyFeatures(t, full) {
    const F = globalThis.Features;
    const before = features(t);
    const target = F.resolve(F.sanitize(full));
    const stored = F.diff(target);
    t.db.setMeta('features', stored);
    const after = features(t);
    if (before.inventory && !after.inventory) t.db.setMeta('inventory_paused_at', now());
    if (!before.inventory && after.inventory) {
        t.db.setMeta('inventory_resumed_at', now()); // opname pertama sesudah ini = penyesuaian stok awal, bukan laba/rugi
        const from = t.db.getMeta('inventory_paused_at');
        if (from) {
            const prev = t.db.getMeta('inventory_gap');
            t.db.setMeta('inventory_gap', { from: prev ? prev.from : from, to: now() });
            t.db.exec("DELETE FROM meta WHERE key = 'inventory_paused_at'");
        }
    }
    return after;
}

// ---------------------------------------------------------------- bootstrap perangkat
/** Pindahkan foto lama dari SQLite tenant ke R2 (bertahap; dipanggil alarm harian & panel superadmin). */
export async function migrateMedia(t, limit = 100) {
    if (!t.env.MEDIA) return { moved: 0, left: 0 };
    const tid = t.db.getMeta('tenant_id');
    const rows = t.db.all('SELECT id, mime, data FROM files LIMIT ?', limit);
    for (const f of rows) {
        await putMedia(t.env, tid, f.id, f.mime, new Uint8Array(f.data));
        t.db.exec('DELETE FROM files WHERE id = ?', f.id);
    }
    return { moved: rows.length, left: t.db.val('SELECT COUNT(*) FROM files') };
}

export function menuData(t, outletId) {
    const o = outletId ? getOutlet(t, outletId) : null;
    const today = o ? businessDate(now(), o.tz_offset_min, o.day_cutoff_hour) : null;
    const om = outletId ? Object.fromEntries(t.db.all('SELECT * FROM outlet_menus WHERE outlet_id = ?', outletId).map(r => [r.menu_id, r])) : {};
    const cp = {};
    for (const r of t.db.all('SELECT * FROM channel_prices')) (cp[r.menu_id] ||= {})[r.channel] = r.price;
    const all = t.db.all('SELECT * FROM menus WHERE is_active = 1 ORDER BY sort, name').map(m => {
        parseJson(m, ['modifier_group_ids', 'recipe', 'bundle']);
        const o = om[m.id];
        m.outlet_price = o && o.price !== null ? o.price : null;
        m.available = o ? !!o.is_available : true;
        m.sold_out = !!(o && o.sold_out_date && o.sold_out_date === today);
        m.channel_prices = cp[m.id] || {};
        delete m.recipe;
        return m;
    }).filter(m => m.available);
    const plain = all.filter(m => !m.bundle);
    const bundles = all.filter(m => m.bundle);
    if (!bundles.length) return { menus: plain, today };
    // Paket Promo: ikut fitur promo; isi harus menu aktif yang dijual di outlet ini
    const on = features(t).marketing;
    const cats = Object.fromEntries(t.db.all('SELECT id, station FROM categories').map(c => [c.id, c.station]));
    const byId = new Map(plain.map(m => [m.id, m]));
    const info = id => { const m = byId.get(Number(id)); return m && { menu_id: m.id, name: m.name, station: m.station || cats[m.category_id] || 'Dapur', category_id: m.category_id, sold_out: m.sold_out }; };
    const out = [];
    for (const m of on ? bundles : []) {
        const b = m.bundle;
        if (outletId && b.outlet_ids && b.outlet_ids.length && !b.outlet_ids.map(Number).includes(Number(outletId))) continue;
        const items = (b.items || []).map(x => ({ ...info(x.menu_id), qty: x.qty }));
        if (!items.length && !(b.choices || []).length) continue;
        if (items.some(x => !x.menu_id)) continue; // isi tetap nonaktif / tidak dijual di outlet ini
        let soldOut = m.sold_out || items.some(x => x.sold_out);
        const choices = (b.choices || []).map(c => {
            const options = c.options.map(o => ({ ...o, ...info(o.menu_id) })).filter(o => o.menu_id && !o.sold_out);
            if (options.length < c.min) soldOut = true;
            return { ...c, options };
        });
        const comps = items.map(({ sold_out, ...x }) => x);
        out.push({
            ...m, category_id: globalThis.Bundle.CATEGORY_ID, modifier_group_ids: [], sold_out: soldOut, color: m.color || '#f97316',
            station: globalThis.Bundle.stations(comps),
            bundle: { ...b, items: comps, choices: choices.map(c => ({ ...c, options: c.options.map(({ sold_out, ...o }) => o) })) }
        });
    }
    for (const m of out) m.modifier_group_ids = globalThis.Bundle.groups(m).map(g => g.id);
    return { menus: [...out, ...plain], today };
}

/** Grup pilihan isi Paket Promo (format grup modifier) untuk kasir & halaman tamu */
export const bundleGroups = menus => menus.filter(m => m.bundle).flatMap(m => globalThis.Bundle.groups(m));

export function activePromos(t, outletId) {
    if (!features(t).marketing) return [];
    return t.db.all('SELECT * FROM promos WHERE is_active = 1').map(p => parseJson(p, ['days', 'outlet_ids', 'channels']))
        .filter(p => !p.outlet_ids.length || p.outlet_ids.map(Number).includes(Number(outletId)));
}

function bootstrap(t, a, outletId) {
    requireOutlet(a, outletId);
    const outlet = getOutlet(t, outletId);
    const md = menuData(t, outletId);
    const today = md.today;
    const menus = outlet.has_cafe ? md.menus : []; // outlet khusus buku: tanpa menu kafe
    const staff = t.db.all('SELECT id, name, role, pin_check, permissions, outlet_ids, locked_until FROM staff WHERE is_active = 1 ORDER BY name')
        .map(s => parseJson(s, ['outlet_ids']))
        .filter(s => s.outlet_ids.map(Number).includes(Number(outletId)))
        // pin_check null (staff lama sebelum login online pertama) → login offline belum tersedia untuk staff itu
        .map(s => ({ id: s.id, name: s.name, role: s.role, pin_check: s.pin_check || null, perms: staffPerms(s) }));
    const openOrders = t.db.all("SELECT data FROM orders WHERE outlet_id = ? AND status = 'open' ORDER BY opened_at", outletId).map(r => JSON.parse(r.data));
    const openShift = a.kind === 'device' ? t.db.one("SELECT * FROM shifts WHERE device_id = ? AND status = 'open' ORDER BY opened_at DESC", a.device_id) : null;
    const pending = pendingBalances(t, outletId);
    return {
        server_time: now(),
        business_date: today,
        tenant: { id: t.db.getMeta('tenant_id'), name: t.db.getMeta('tenant_name') },
        license: a.lic,
        outlet,
        channels: channels(t).filter(c => c.active),
        payment_methods: posMethods(t, outlet, pending),
        settings: settings(t),
        categories: outlet.has_cafe ? t.db.all('SELECT * FROM categories WHERE is_active = 1 ORDER BY sort, name') : [],
        // Toko Buku: katalog lengkap disinkron terpisah (/catalog) ke IndexedDB tablet
        product_categories: outlet.has_books ? t.db.all('SELECT * FROM product_categories WHERE is_active = 1 ORDER BY sort, name') : [],
        price_rules: outlet.has_books ? t.db.all('SELECT * FROM price_rules WHERE is_active = 1').map(r => parseJson(r, ['outlet_ids'])).filter(r => !r.outlet_ids.length || r.outlet_ids.map(Number).includes(Number(outletId))) : [],
        modifier_groups: t.db.all('SELECT id, name, min_select, max_select, options FROM modifier_groups WHERE is_active = 1').map(g => {
            parseJson(g, ['options']);
            g.options = g.options.map(({ recipe, ...o }) => o);
            return g;
        }).concat(bundleGroups(menus)),
        menus,
        areas: t.db.all('SELECT * FROM areas WHERE outlet_id = ? ORDER BY sort, name', outletId),
        tables: t.db.all('SELECT * FROM tables WHERE outlet_id = ? AND is_active = 1 ORDER BY sort, name', outletId),
        staff,
        promos: activePromos(t, outletId),
        pending,
        open_orders: openOrders,
        open_shift: openShift,
        features: features(t),
        devices_online: t.devicesOnline(outletId),
        media_url: mediaBase(t.env)
    };
}

// ---------------------------------------------------------------- staff
export async function verifyStaffPin(t, staffId, pin, outletId) {
    const s = t.db.one('SELECT * FROM staff WHERE id = ? AND is_active = 1', Number(staffId));
    if (!s) throw unauthorized('Staff tidak ditemukan', 'staff_invalid');
    parseJson(s, ['outlet_ids']);
    if (outletId && !s.outlet_ids.map(Number).includes(Number(outletId))) throw forbidden('Staff tidak terdaftar di outlet ini');
    if (s.locked_until && s.locked_until > now()) throw new HttpError(429, 'PIN terkunci sementara karena terlalu banyak salah. Coba lagi beberapa menit lagi.', 'pin_locked');
    const ok = await verifySecret(String(pin || ''), s.pin_hash);
    if (!ok) {
        const failed = s.failed + 1;
        t.db.exec('UPDATE staff SET failed = ?, locked_until = ? WHERE id = ?', failed >= 5 ? 0 : failed, failed >= 5 ? now() + 15 * 60000 : null, s.id);
        if (failed >= 5) audit(t, outletId || null, 'pin_locked', s.name, { kind: 'system' }, { staff_id: s.id });
        throw unauthorized(failed >= 5 ? 'PIN salah 5 kali. Dikunci 15 menit.' : 'PIN salah', 'pin_invalid');
    }
    if (s.failed || s.locked_until) t.db.exec('UPDATE staff SET failed = 0, locked_until = NULL WHERE id = ?', s.id);
    // Staff lama: buat verifier tablet saat PIN terbukti benar (PIN asli hanya ada di momen ini)
    if (!s.pin_check) t.db.exec('UPDATE staff SET pin_check = ? WHERE id = ?', await hashSecret(String(pin), PIN_CHECK_ITER), s.id);
    return { ...s, perms: staffPerms(s) };
}

const staffSpec = {
    name: { type: 'str', required: true, max: 60, label: 'Nama staff' },
    role: { type: 'str', enum: ['manager', 'cashier', 'waiter', 'kitchen'], default: 'cashier' },
    outlet_ids: { type: 'raw', default: [] },
    permissions: { type: 'raw', default: null },
    is_active: { type: 'bool', default: 1 }
};

async function cleanStaff(t, a, d, pin) {
    if (d.outlet_ids !== undefined) {
        const ids = (Array.isArray(d.outlet_ids) ? d.outlet_ids : []).map(Number).filter(Boolean);
        if (!ids.length) throw bad('Pilih minimal satu outlet');
        for (const id of ids) requireOutlet(a, id);
        d.outlet_ids = JSON.stringify(ids);
    }
    if (d.permissions !== undefined) {
        d.permissions = Array.isArray(d.permissions) && d.permissions.length ? JSON.stringify(d.permissions.filter(p => ALL_STAFF_PERMS.includes(p))) : null;
    }
    if (pin !== undefined && pin !== null && pin !== '') {
        if (!/^\d{4,6}$/.test(String(pin))) throw bad('PIN harus 4–6 digit angka');
        if (d.role === 'manager' && String(pin).length < 6) throw bad('PIN manager wajib 6 digit');
        d.pin_hash = await hashSecret(String(pin), PIN_ITER);
        d.pin_check = await hashSecret(String(pin), PIN_CHECK_ITER);
        d.failed = 0; d.locked_until = null;
    }
    return d;
}

// ---------------------------------------------------------------- export
const userTables = t => t.db.all("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_%' ESCAPE '\\' AND name NOT IN ('files', 'ops', 'sqlite_sequence')").map(r => r.name);

/**
 * Ekspor data tenant. Unduhan pemilik: tanpa rahasia & foto.
 * Backup (secrets): termasuk hash PIN, kunci persetujuan, dan foto menu (base64) agar bisa dipulihkan utuh.
 */
export function exportAll(t, { secrets = false } = {}) {
    const tables = userTables(t);
    const out = { format: 1, exported_at: new Date().toISOString(), tenant_id: t.db.getMeta('tenant_id'), schema_version: t.db.getMeta('schema_version'), tables: {} };
    for (const name of tables) out.tables[name] = t.db.all(`SELECT * FROM ${name}`);
    if (secrets) {
        out.files = t.db.all('SELECT id, mime, data, created_at FROM files').map(f => ({ ...f, data: bytesToB64(new Uint8Array(f.data)) }));
    } else {
        out.tables.meta = (out.tables.meta || []).filter(m => !['approval_key'].includes(m.key));
    }
    if (!secrets) for (const s of out.tables.staff || []) { delete s.pin_hash; delete s.pin_check; }
    return out;
}

function bytesToB64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
}

/**
 * Pulihkan dari backup: semua tabel diganti isi backup dalam satu transaksi.
 * Hanya kolom yang ada di skema sekarang yang diisi (backup lama tetap bisa dipulihkan setelah migrasi).
 */
export function importAll(t, data) {
    if (!data || data.format !== 1 || !data.tables) throw bad('Berkas backup tidak dikenali');
    if (String(data.tenant_id) !== String(t.db.getMeta('tenant_id'))) throw forbidden('Backup ini milik tenant lain');
    const tables = userTables(t);
    const counts = {};
    t.ctx.storage.transactionSync(() => {
        for (const name of tables) {
            const rows = data.tables[name];
            if (!Array.isArray(rows)) continue;
            const cols = t.db.all(`PRAGMA table_info(${name})`).map(c => c.name);
            if (name === 'meta') {
                // versi skema tetap milik penyimpanan sekarang
                for (const r of rows) if (r.key !== 'schema_version') t.db.exec('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)', r.key, r.value);
                counts[name] = rows.length;
                continue;
            }
            t.db.exec(`DELETE FROM ${name}`);
            for (const r of rows) {
                const keys = Object.keys(r).filter(k => cols.includes(k));
                if (keys.length) t.db.exec(`INSERT INTO ${name} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`, ...keys.map(k => r[k]));
            }
            counts[name] = rows.length;
        }
        if (Array.isArray(data.files)) {
            t.db.exec('DELETE FROM files');
            for (const f of data.files) {
                const bin = atob(f.data);
                const bytes = new Uint8Array(bin.length);
                for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
                t.db.exec('INSERT INTO files (id, mime, data, created_at) VALUES (?, ?, ?, ?)', f.id, f.mime, bytes, f.created_at);
            }
            counts.files = data.files.length;
        }
        // Operasi yang sudah tercatat tidak boleh dianggap duplikat setelah data diganti
        t.db.exec('DELETE FROM ops');
    });
    return counts;
}

// ---------------------------------------------------------------- Paket Promo
const bundleSpec = {
    name: { type: 'str', required: true, max: 80, label: 'Nama paket' },
    description: { type: 'str', max: 300, default: '' },
    price: { type: 'int', min: 0, max: 100000000, required: true, label: 'Harga paket' },
    taxable: { type: 'bool', default: 1 },
    image_id: { type: 'str', max: 60, default: null },
    color: { type: 'str', max: 20, default: null },
    is_active: { type: 'bool', default: 1 },
    sort: { type: 'int', default: 0 }
};
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/, YMD = /^\d{4}-\d{2}-\d{2}$/;

/** Validasi isi, pilihan & jadwal paket. Kembalikan JSON kolom bundle. */
function cleanBundle(t, body, prev) {
    const B = globalThis.Bundle.MAX;
    const menus = new Map(t.db.all('SELECT id, name, is_active FROM menus WHERE bundle IS NULL').map(m => [m.id, m]));
    const menuOk = (id, where) => {
        const m = menus.get(Number(id));
        if (!m) throw bad(`${where}: pilih menu`);
        if (!m.is_active) throw bad(`${where}: menu "${m.name}" nonaktif`);
        return m.id;
    };
    const qtyOk = (v, where) => {
        const q = Number(v ?? 1);
        if (!Number.isInteger(q) || q < 1 || q > B.qty) throw bad(`${where}: jumlah harus 1–${B.qty}`);
        return q;
    };
    const itemsIn = Array.isArray(body.items) ? body.items : [];
    if (itemsIn.length > B.items) throw bad(`Isi tetap maksimal ${B.items} menu`);
    const merged = new Map();
    itemsIn.forEach((x, i) => { const id = menuOk(x && x.menu_id, `Isi tetap #${i + 1}`); merged.set(id, (merged.get(id) || 0) + qtyOk(x.qty, `Isi tetap #${i + 1}`)); });
    const items = [...merged].map(([menu_id, qty]) => ({ menu_id, qty: Math.min(qty, B.qty) }));

    const prevIds = new Set(((prev && prev.choices) || []).flatMap(c => c.options.map(o => o.id)));
    const choicesIn = Array.isArray(body.choices) ? body.choices : [];
    if (choicesIn.length > B.choices) throw bad(`Pilihan maksimal ${B.choices} grup`);
    const usedIds = new Set();
    const choices = choicesIn.map((c, i) => {
        const name = String((c && c.name) || '').trim();
        if (!name) throw bad(`Pilihan #${i + 1}: nama wajib diisi (mis. "Pilih minuman")`);
        if (name.length > 60) throw bad(`Pilihan "${name.slice(0, 20)}…": nama maksimal 60 karakter`);
        const opts = Array.isArray(c.options) ? c.options : [];
        if (!opts.length) throw bad(`${name}: tambahkan minimal satu menu pilihan`);
        if (opts.length > B.options) throw bad(`${name}: maksimal ${B.options} menu pilihan`);
        const seen = new Set();
        const options = opts.map((o, j) => {
            const menu_id = menuOk(o && o.menu_id, `${name} #${j + 1}`);
            if (seen.has(menu_id)) throw bad(`${name}: menu "${menus.get(menu_id).name}" dobel`);
            seen.add(menu_id);
            const price = Math.round(Number(o.price) || 0);
            if (Math.abs(price) > 10000000) throw bad(`${name}: tambahan harga terlalu besar`);
            let id = /^[A-Za-z0-9_-]{4,20}$/.test(String(o.id || '')) && prevIds.has(String(o.id)) ? String(o.id) : randomToken(6);
            while (usedIds.has(id)) id = randomToken(6);
            usedIds.add(id);
            return { id, menu_id, qty: qtyOk(o.qty, `${name} #${j + 1}`), price };
        });
        const min = Number(c.min ?? 1), max = Number(c.max ?? 1);
        if (!Number.isInteger(min) || min < 0 || min > options.length) throw bad(`${name}: minimal pilih harus 0–${options.length}`);
        if (!Number.isInteger(max) || max < Math.max(1, min) || max > options.length) throw bad(`${name}: maksimal pilih harus ${Math.max(1, min)}–${options.length}`);
        return { name, min, max, options };
    });
    if (!items.length && !choices.some(c => c.min > 0)) throw bad('Isi paket kosong: tambahkan isi tetap atau pilihan wajib');

    const days = [...new Set((Array.isArray(body.days) ? body.days : []).map(Number))].filter(d => Number.isInteger(d) && d >= 0 && d <= 6).sort();
    const time = k => { const v = String(body[k] || '').trim(); if (v && !HHMM.test(v)) throw bad('Jam tidak valid (format 00:00)'); return v; };
    const date = k => { const v = String(body[k] || '').trim(); if (v && !YMD.test(v)) throw bad('Tanggal tidak valid'); return v; };
    const start_time = time('start_time'), end_time = time('end_time'), start_date = date('start_date'), end_date = date('end_date');
    if (start_date && end_date && end_date < start_date) throw bad('Tanggal selesai sebelum tanggal mulai');
    const outletIds = new Set(t.db.all('SELECT id FROM outlets').map(o => o.id));
    const outlet_ids = [...new Set((Array.isArray(body.outlet_ids) ? body.outlet_ids : []).map(Number))].filter(id => outletIds.has(id));
    const codes = new Set(channels(t).map(c => c.code));
    const chans = [...new Set((Array.isArray(body.channels) ? body.channels : []).map(String))].filter(c => codes.has(c));
    return { items, choices, days, start_time, end_time, start_date, end_date, outlet_ids, channels: chans };
}

function saveBundleChannelPrices(t, menuId, input) {
    if (!input || typeof input !== 'object') return;
    for (const c of channels(t)) {
        if (!(c.code in input)) continue;
        const v = input[c.code];
        if (v === null || v === '' || v === undefined) t.db.exec('DELETE FROM channel_prices WHERE channel = ? AND menu_id = ?', c.code, menuId);
        else {
            const price = Math.round(Number(v));
            if (!Number.isFinite(price) || price < 0 || price > 100000000) throw bad(`Harga ${c.name} tidak valid`);
            t.db.exec('INSERT INTO channel_prices (channel, menu_id, price) VALUES (?, ?, ?) ON CONFLICT(channel, menu_id) DO UPDATE SET price = excluded.price', c.code, menuId, price);
        }
    }
}

function bundleView(t, row) {
    const m = parseJson(row, ['bundle']);
    m.channel_prices = Object.fromEntries(t.db.all('SELECT channel, price FROM channel_prices WHERE menu_id = ?', m.id).map(r => [r.channel, r.price]));
    delete m.recipe; delete m.modifier_group_ids;
    return m;
}

function registerBundles(router) {
    const load = (t, id) => {
        const row = t.db.one('SELECT * FROM menus WHERE id = ? AND bundle IS NOT NULL', Number(id));
        if (!row || JSON.parse(row.bundle).deleted) throw notFound('Paket Promo tidak ditemukan');
        return row;
    };
    const guard = (t, a) => { requireFeature(t, 'marketing'); requirePerm(a, 'master'); };
    router.on('GET', '/bundles', t => ({
        items: t.db.all('SELECT * FROM menus WHERE bundle IS NOT NULL ORDER BY sort, name').map(r => bundleView(t, r)).filter(m => !m.bundle.deleted)
    }));
    router.on('POST', '/bundles', async (t, req, a) => {
        guard(t, a);
        const body = await readJson(req);
        const d = pick(body, bundleSpec);
        let row;
        t.ctx.storage.transactionSync(() => {
            row = t.db.insert('menus', { ...d, category_id: null, sku: '', station: null, modifier_group_ids: '[]', recipe: '[]', bundle: JSON.stringify(cleanBundle(t, body)), updated_at: now() });
            saveBundleChannelPrices(t, row.id, body.channel_prices);
        });
        return json({ item: bundleView(t, row) }, 201);
    });
    router.on('PATCH', '/bundles/:id', async (t, req, a, p) => {
        guard(t, a);
        const cur = load(t, p.id);
        const body = await readJson(req);
        const d = pick(body, bundleSpec, { partial: true });
        if (['items', 'choices', 'days', 'start_time', 'end_time', 'start_date', 'end_date', 'outlet_ids', 'channels'].some(k => body[k] !== undefined)) d.bundle = JSON.stringify(cleanBundle(t, { ...JSON.parse(cur.bundle), ...body }, JSON.parse(cur.bundle)));
        d.updated_at = now();
        let row;
        t.ctx.storage.transactionSync(() => {
            row = t.db.update('menus', cur.id, d);
            saveBundleChannelPrices(t, cur.id, body.channel_prices);
        });
        return { item: bundleView(t, row) };
    });
    // Hapus = nonaktif & disembunyikan (transaksi offline yang masih membawa paket ini tetap bisa diterima)
    router.on('DELETE', '/bundles/:id', (t, req, a, p) => {
        guard(t, a);
        const cur = load(t, p.id);
        t.db.update('menus', cur.id, { is_active: 0, bundle: JSON.stringify({ ...JSON.parse(cur.bundle), deleted: true }), updated_at: now() });
        return { ok: true };
    });
}

// ---------------------------------------------------------------- router
export function registerMaster(router) {
    registerBundles(router);
    // Impor menu massal (Excel/CSV dari Back Office, dibaca di browser) + grup varian (sheet "Varian").
    // dry_run → pratinjau tanpa menyimpan. Grup varian dicocokkan lewat nama; pilihan yang namanya sama mempertahankan
    // ID (dipakai tablet, termasuk transaksi offline) & resepnya.
    router.on('POST', '/menus/import', async (t, req, a) => {
        requirePerm(a, 'master');
        const body = await readJson(req);
        const rows = Array.isArray(body.rows) ? body.rows : [];
        const groupsIn = Array.isArray(body.groups) ? body.groups : [];
        if (!rows.length && !groupsIn.length) throw bad('Tidak ada baris untuk diimpor');
        if (rows.length > 1000) throw bad('Maksimal 1000 menu per impor');
        if (groupsIn.length > 200) throw bad('Maksimal 200 grup varian per impor');
        const cats = new Map(t.db.all('SELECT id, name FROM categories').map(c => [c.name.trim().toLowerCase(), c.id]));
        const bySku = new Map(t.db.all("SELECT id, sku FROM menus WHERE sku != '' AND bundle IS NULL").map(m => [m.sku.trim().toLowerCase(), m.id]));
        const byName = new Map(t.db.all('SELECT id, name FROM menus WHERE bundle IS NULL').map(m => [m.name.trim().toLowerCase(), m.id]));
        const existingGroups = new Map(t.db.all('SELECT * FROM modifier_groups').map(g => [g.name.trim().toLowerCase(), parseJson(g, ['options'])]));
        const errors = [], plan = [], newCats = new Map(), seen = new Set(); // kategori baru: kunci huruf kecil → nama pertama yang ditemukan

        // ---- grup varian
        const gplan = new Map(); // nama kecil → { id, name, min_select, max_select, options }
        for (const g of groupsIn) {
            const line = Math.max(2, Math.min(100000, Math.round(Number(g.line)) || 2));
            const err = msg => errors.push({ line, sheet: 'Varian', error: msg });
            const name = String(g.name || '').trim();
            if (!name) { err('Nama grup kosong'); continue; }
            if (name.length > 60) { err(`Nama grup lebih dari 60 karakter: ${name.slice(0, 30)}…`); continue; }
            const key = name.toLowerCase();
            if (gplan.has(key)) { err(`Grup "${name}" ditulis terpisah — kelompokkan semua pilihannya`); continue; }
            const min = g.min_select === '' || g.min_select == null ? 0 : Number(g.min_select);
            const max = g.max_select === '' || g.max_select == null ? 1 : Number(g.max_select);
            if (!Number.isInteger(min) || min < 0 || min > 20) { err(`${name}: Min pilih harus angka 0–20`); continue; }
            if (!Number.isInteger(max) || max < 1 || max > 20) { err(`${name}: Maks pilih harus angka 1–20`); continue; }
            if (min > max) { err(`${name}: Min pilih (${min}) lebih besar dari Maks pilih (${max})`); continue; }
            const opts = Array.isArray(g.options) ? g.options : [];
            if (!opts.length) { err(`${name}: belum ada pilihan`); continue; }
            if (opts.length > 40) { err(`${name}: maksimal 40 pilihan`); continue; }
            if (min > opts.length) { err(`${name}: Min pilih ${min} melebihi jumlah pilihan (${opts.length})`); continue; }
            const old = existingGroups.get(key);
            const oldOpts = new Map((old ? old.options : []).map(o => [String(o.name).trim().toLowerCase(), o]));
            const names = new Set(), options = [];
            let bad_ = false;
            for (const o of opts) {
                const oline = Math.max(2, Math.round(Number(o.line)) || line);
                const on = String(o.name || '').trim();
                const raw = String(o.price ?? '').trim();
                if (!on) { errors.push({ line: oline, sheet: 'Varian', error: `${name}: nama pilihan kosong` }); bad_ = true; continue; }
                if (on.length > 60) { errors.push({ line: oline, sheet: 'Varian', error: `${name}: nama pilihan lebih dari 60 karakter` }); bad_ = true; continue; }
                if (names.has(on.toLowerCase())) { errors.push({ line: oline, sheet: 'Varian', error: `${name}: pilihan "${on}" dobel` }); bad_ = true; continue; }
                names.add(on.toLowerCase());
                if (raw && !/^-?(rp\.?\s*)?\d[\d.,\s]*$/i.test(raw)) { errors.push({ line: oline, sheet: 'Varian', error: `${name} / ${on}: harga tambahan tidak valid "${raw.slice(0, 20)}"` }); bad_ = true; continue; }
                const price = (raw.startsWith('-') ? -1 : 1) * Number(raw.replace(/[.,]\d{1,2}$/, '').replace(/[^\d]/g, '') || 0);
                if (Math.abs(price) > 10000000) { errors.push({ line: oline, sheet: 'Varian', error: `${name} / ${on}: harga tambahan terlalu besar` }); bad_ = true; continue; }
                const prev = oldOpts.get(on.toLowerCase());
                options.push({ id: prev ? prev.id : randomToken(6), name: on, price, recipe: prev && Array.isArray(prev.recipe) ? prev.recipe : [] });
            }
            if (bad_) continue;
            gplan.set(key, { id: old ? old.id : null, name, min_select: min, max_select: max, options });
        }
        const groupId = n => { const k = n.toLowerCase(); return gplan.has(k) ? gplan.get(k) : existingGroups.has(k) ? { id: existingGroups.get(k).id } : null; };

        // ---- menu
        rows.forEach((r, i) => {
            const line = Math.max(2, Math.min(100000, Math.round(Number(r._line)) || i + 2)); // nomor baris di berkas (baris 1 = judul kolom)
            const name = String(r.name || '').trim();
            // Harga harus angka: "12500", "12.500", "Rp 12.500", "12.500,00" (sen dibuang). Teks seperti "gratis" ditolak.
            const rawPrice = String(r.price ?? '').trim();
            const price = Number(rawPrice.replace(/[.,]\d{1,2}$/, '').replace(/[^\d]/g, ''));
            if (!name) return errors.push({ line, error: 'Nama kosong' });
            if (name.length > 80) return errors.push({ line, error: 'Nama lebih dari 80 karakter' });
            if (!/^(rp\.?\s*)?\d[\d.,\s]*$/i.test(rawPrice) || price > 100000000) return errors.push({ line, error: `Harga tidak valid: "${rawPrice.slice(0, 20)}"` });
            const sku = String(r.sku || '').trim().slice(0, 40);
            const key = (sku || name).toLowerCase();
            if (seen.has(key)) return errors.push({ line, error: `Duplikat di berkas: ${sku || name}` });
            seen.add(key);
            const category = String(r.category || '').trim().slice(0, 60);
            if (category && !cats.has(category.toLowerCase()) && !newCats.has(category.toLowerCase())) newCats.set(category.toLowerCase(), category);
            const id = (sku && bySku.get(sku.toLowerCase())) || byName.get(name.toLowerCase()) || null;
            const taxable = !/^(0|tidak|no|false|n)$/i.test(String(r.taxable ?? '').trim());
            // Varian: nama grup dipisah koma/titik koma. Kosong = tidak mengubah varian menu yang sudah ada.
            const modNames = [...new Set(String(r.modifiers ?? '').split(/[,;]/).map(x => x.trim()).filter(Boolean).map(x => x.toLowerCase()))];
            const missing = modNames.filter(n => !groupId(n));
            if (missing.length) return errors.push({ line, error: `Grup varian belum ada: ${missing.join(', ')} (tambahkan di sheet Varian)` });
            plan.push({ id, name, price, sku, category, station: String(r.station || '').trim().slice(0, 30) || null, description: String(r.description || '').trim().slice(0, 300), taxable, modifiers: modNames.length ? modNames : null });
        });
        const summary = {
            create: plan.filter(p => !p.id).length, update: plan.filter(p => p.id).length, categories: [...newCats.values()],
            groups_create: [...gplan.values()].filter(g => !g.id).length, groups_update: [...gplan.values()].filter(g => g.id).length, errors
        };
        if (errors.length || body.dry_run) return { ...summary, saved: false };
        t.ctx.storage.transactionSync(() => {
            for (const g of gplan.values()) {
                const d = { name: g.name, min_select: g.min_select, max_select: g.max_select, options: JSON.stringify(g.options), is_active: 1 };
                if (g.id) t.db.update('modifier_groups', g.id, d); else g.id = t.db.insert('modifier_groups', d).id;
            }
            let sort = Number(t.db.val('SELECT COALESCE(MAX(sort), 0) FROM categories'));
            for (const c of newCats.values()) cats.set(c.toLowerCase(), t.db.insert('categories', { name: c, color: '#f97316', station: 'Dapur', sort: ++sort, is_active: 1 }).id);
            let msort = Number(t.db.val('SELECT COALESCE(MAX(sort), 0) FROM menus'));
            for (const p of plan) {
                const d = { name: p.name, price: p.price, sku: p.sku, description: p.description, station: p.station, taxable: p.taxable ? 1 : 0, category_id: p.category ? cats.get(p.category.toLowerCase()) : null, is_active: 1, updated_at: now() };
                if (p.modifiers) d.modifier_group_ids = JSON.stringify(p.modifiers.map(n => groupId(n).id));
                // Perbarui: kolom kosong di berkas tidak menimpa data yang sudah ada
                if (p.id) { if (!p.category) delete d.category_id; if (!p.station) delete d.station; if (!p.description) delete d.description; if (!p.sku) delete d.sku; t.db.update('menus', p.id, d); }
                else t.db.insert('menus', { modifier_group_ids: '[]', ...d, recipe: '[]', sort: ++msort });
            }
        });
        audit(t, null, 'menu_import', null, a, { create: summary.create, update: summary.update, categories: summary.categories.length, groups: summary.groups_create + summary.groups_update });
        return { ...summary, saved: true };
    });
    for (const [name, res] of Object.entries(RESOURCES)) registerCrud(router, name, res);

    // Internal (dipanggil Worker)
    router.on('GET', '/internal/outlet/:id', (t, req, a, p) => ({ outlet: getOutlet(t, p.id) }), { internal: true });
    router.on('POST', '/internal/revoke-device', async (t, req) => {
        const { device_id } = await req.json();
        t.db.exec('INSERT OR REPLACE INTO revoked_devices (device_id, revoked_at) VALUES (?, ?)', device_id, now());
        for (const ws of t.ctx.getWebSockets()) {
            const att = ws.deserializeAttachment();
            if (att && att.device_id === device_id) { try { ws.close(4001, 'revoked'); } catch { } }
        }
        return { ok: true };
    }, { internal: true });
    router.on('POST', '/internal/tenant-name', async (t, req) => {
        const { name } = await req.json();
        t.db.setMeta('tenant_name', name);
        return { ok: true };
    }, { internal: true });

    router.on('POST', '/internal/features', async (t, req) => ({ features: applyFeatures(t, (await req.json()).features) }), { internal: true });

    // Meta back office
    router.on('GET', '/meta', (t, req, a) => {
        const scope = scopeOutlets(a);
        const outlets = t.db.all('SELECT * FROM outlets ORDER BY id').filter(o => scope === null || scope.includes(o.id));
        return {
            tenant: { id: t.db.getMeta('tenant_id'), name: t.db.getMeta('tenant_name') },
            outlets, channels: channels(t), payment_methods: paymentMethods(t), settings: settings(t),
            categories: t.db.all('SELECT * FROM categories ORDER BY sort, name'),
            product_categories: t.db.all('SELECT * FROM product_categories ORDER BY sort, name'),
            suppliers: t.db.all('SELECT id, name, kind, is_active, consign_scheme, consign_value, discount_mode, pay_terms FROM suppliers WHERE dept <> \'cafe\' ORDER BY name'), // hanya dipakai layar toko buku
            role_perms: ROLE_PERMS, license: a.lic, features: features(t), pending: pendingBalances(t), media_url: mediaBase(t.env),
            me: { kind: a.kind, role: a.role, name: a.name, outlet_ids: a.outlet_ids }
        };
    });

    router.on('GET', '/bootstrap', async (t, req, a, p, url) => ({ ...bootstrap(t, a, Number(url.searchParams.get('outlet') || a.outlet_id)), approval_key: await approvalPublicKey(t) }));

    // Login staff dengan PIN di perangkat outlet
    router.on('POST', '/staff-login', async (t, req, a) => {
        if (a.kind !== 'device') throw forbidden('Login PIN hanya dari perangkat outlet');
        const { staff_id, pin } = await readJson(req);
        const s = await verifyStaffPin(t, staff_id, pin, a.outlet_id);
        const perms = s.perms;
        const token = await signJwt({ typ: 'staff', sub: s.id, tid: t.db.getMeta('tenant_id'), did: a.device_id, name: s.name, role: s.role, perms }, t.env.JWT_SECRET, 16 * 3600);
        return { staff_token: token, staff: { id: s.id, name: s.name, role: s.role, perms } };
    });

    // Outlet
    router.on('GET', '/outlets', (t, req, a) => {
        const scope = scopeOutlets(a);
        return { items: t.db.all('SELECT * FROM outlets ORDER BY id').filter(o => scope === null || scope.includes(o.id)) };
    });
    const outletSpec = {
        name: { type: 'str', required: true, max: 60, label: 'Nama outlet' },
        code: { type: 'str', max: 10, pattern: /^[A-Za-z0-9-]*$/, label: 'Kode outlet' },
        address: { type: 'str', max: 200, default: '' },
        phone: { type: 'str', max: 30, default: '' },
        tz_offset_min: { type: 'int', min: 420, max: 540, default: 420 },
        day_cutoff_hour: { type: 'int', min: 0, max: 8, default: 4 },
        tax_rate: { type: 'num', min: 0, max: 20, default: 10 },
        tax_label: { type: 'str', max: 20, default: 'PBJT' },
        service_rate: { type: 'num', min: 0, max: 20, default: 0 },
        tax_on_service: { type: 'bool', default: 1 },
        tax_inclusive: { type: 'bool', default: 0 },
        cash_rounding: { type: 'int', min: 0, max: 1000, default: 0 }, // 0 = pembulatan tunai mati (default)
        require_shift: { type: 'bool', default: 1 }, // 0 = kasir boleh menerima pembayaran tanpa membuka shift
        receipt_header: { type: 'str', max: 300, default: '' },
        receipt_footer: { type: 'str', max: 300, default: 'Terima kasih' },
        self_order: { type: 'bool', default: 1 }, // terima pesanan mandiri (QR meja) bila fitur aktif
        has_books: { type: 'bool', default: 1 }, // departemen Toko Buku (katalog ritel)
        has_cafe: { type: 'bool', default: 1 }, // departemen Kafe (menu, dapur/bar)
        retail_tax_rate: { type: 'num', min: 0, max: 20, default: 0 }, // pajak item ritel kena pajak (mis. PPN ATK); buku umumnya 0
        retail_tax_label: { type: 'str', max: 20, default: 'PPN' },
        is_active: { type: 'bool', default: 1 }
    };
    const adminOnlyOutlets = (t, a) => String(t.env.SINGLE_OWNER || '') === '1' && !a.sa && a.kind !== 'system';
    const checkOutletQuota = (t, a, excludeId) => {
        const max = a.lic ? a.lic.mo : 1;
        const active = t.db.val('SELECT COUNT(*) FROM outlets WHERE is_active = 1 AND id != ?', excludeId || 0);
        if (active >= max) throw new HttpError(402, `Langganan Anda untuk ${max} outlet aktif. Hubungi admin ReLa untuk menambah outlet berlangganan.`, 'outlet_quota');
    };
    router.on('POST', '/outlets', async (t, req, a) => {
        requirePerm(a, 'master', 'Hanya pemilik yang dapat menambah outlet');
        // Edisi satu pemilik: outlet baru hanya dari admin (panel admin / akun admin)
        if (adminOnlyOutlets(t, a)) throw forbidden('Outlet baru hanya bisa dibuat oleh admin. Hubungi admin untuk menambah outlet.', 'admin_only');
        const d = pick(await readJson(req), outletSpec);
        if (!d.has_books && !d.has_cafe) throw bad('Aktifkan minimal satu departemen (Buku atau Kafe)');
        if (d.is_active) checkOutletQuota(t, a);
        d.code = (d.code || 'OUT' + (t.db.val('SELECT COUNT(*) FROM outlets') + 1)).toUpperCase();
        d.created_at = now();
        if (!d.receipt_header) d.receipt_header = t.db.getMeta('tenant_name');
        const o = t.db.insert('outlets', d);
        t.db.insert('areas', { outlet_id: o.id, name: 'Indoor', sort: 0 });
        return json({ item: o }, 201);
    });
    router.on('PATCH', '/outlets/:id', async (t, req, a, p) => {
        const o = getOutlet(t, p.id);
        requirePerm(a, 'outlet');
        requireOutlet(a, o.id);
        const d = pick(await readJson(req), outletSpec, { partial: true });
        if ((d.has_books ?? o.has_books) === 0 && (d.has_cafe ?? o.has_cafe) === 0) throw bad('Aktifkan minimal satu departemen (Buku atau Kafe)');
        if (d.code) d.code = d.code.toUpperCase();
        if (d.is_active !== undefined && d.is_active !== o.is_active && adminOnlyOutlets(t, a)) throw forbidden('Mengaktifkan/menonaktifkan outlet hanya bisa dilakukan admin.', 'admin_only');
        if (d.is_active === 1 && !o.is_active) checkOutletQuota(t, a, o.id);
        return { item: t.db.update('outlets', o.id, d) };
    });

    // Staff
    router.on('GET', '/staff', (t, req, a, p, url) => {
        requirePerm(a, 'outlet');
        const outlet = Number(url.searchParams.get('outlet') || 0);
        const scope = scopeOutlets(a);
        const rows = t.db.all('SELECT id, name, role, outlet_ids, permissions, is_active, locked_until, created_at FROM staff ORDER BY is_active DESC, name').map(s => parseJson(s, ['outlet_ids', 'permissions']));
        return {
            items: rows.filter(s => (!outlet || s.outlet_ids.includes(outlet)) && (scope === null || s.outlet_ids.some(id => scope.includes(id))))
                .map(s => ({ ...s, effective_perms: staffPerms(s) }))
        };
    });
    router.on('POST', '/staff', async (t, req, a) => {
        requirePerm(a, 'outlet');
        const body = await readJson(req);
        if (!body.pin) throw bad('PIN wajib diisi');
        const d = await cleanStaff(t, a, pick(body, staffSpec), body.pin);
        d.created_at = now();
        const s = t.db.insert('staff', d);
        delete s.pin_hash; delete s.pin_check;
        return json({ item: parseJson(s, ['outlet_ids', 'permissions']) }, 201);
    });
    router.on('PATCH', '/staff/:id', async (t, req, a, p) => {
        requirePerm(a, 'outlet');
        const s = t.db.one('SELECT * FROM staff WHERE id = ?', Number(p.id));
        if (!s) throw notFound('Staff tidak ditemukan');
        if (!JSON.parse(s.outlet_ids).every(id => outletInScope(a, id))) throw forbidden();
        const body = await readJson(req);
        // PIN lama mungkin < 6 digit: wajib PIN baru saat dinaikkan menjadi manager
        if (body.role === 'manager' && s.role !== 'manager' && !body.pin) throw bad('Masukkan PIN 6 digit baru untuk peran manager');
        const d = await cleanStaff(t, a, { role: body.role || s.role, ...pick(body, staffSpec, { partial: true }) }, body.pin);
        const out = t.db.update('staff', s.id, d);
        delete out.pin_hash; delete out.pin_check;
        return { item: parseJson(out, ['outlet_ids', 'permissions']) };
    });

    // Harga & ketersediaan per outlet
    router.on('GET', '/outlet-menus', (t, req, a, p, url) => {
        const outlet = Number(url.searchParams.get('outlet'));
        requireOutlet(a, outlet);
        return { items: t.db.all('SELECT * FROM outlet_menus WHERE outlet_id = ?', outlet) };
    });
    router.on('PUT', '/outlet-menus', async (t, req, a) => {
        requirePerm(a, 'outlet');
        const { outlet_id, items } = await readJson(req);
        requireOutlet(a, outlet_id);
        if (!Array.isArray(items)) throw bad('Data tidak valid');
        t.ctx.storage.transactionSync(() => {
            for (const it of items.slice(0, 2000)) {
                const price = it.price === null || it.price === '' || it.price === undefined ? null : Math.max(0, Math.round(Number(it.price)));
                const avail = it.is_available === false || it.is_available === 0 ? 0 : 1;
                if (price === null && avail === 1) t.db.exec('DELETE FROM outlet_menus WHERE outlet_id = ? AND menu_id = ? AND sold_out_date IS NULL', outlet_id, Number(it.menu_id));
                t.db.exec(`INSERT INTO outlet_menus (outlet_id, menu_id, price, is_available) VALUES (?, ?, ?, ?)
                    ON CONFLICT(outlet_id, menu_id) DO UPDATE SET price = excluded.price, is_available = excluded.is_available`, outlet_id, Number(it.menu_id), price, avail);
            }
            t.db.exec('DELETE FROM outlet_menus WHERE outlet_id = ? AND price IS NULL AND is_available = 1 AND sold_out_date IS NULL', outlet_id);
        });
        return { ok: true };
    });

    // Harga per channel
    router.on('GET', '/channel-prices', (t, req, a) => ({ items: t.db.all('SELECT * FROM channel_prices') }));
    router.on('PUT', '/channel-prices', async (t, req, a) => {
        requirePerm(a, 'master');
        const { channel, items } = await readJson(req);
        if (!channels(t).some(c => c.code === channel)) throw bad('Channel tidak dikenal');
        t.ctx.storage.transactionSync(() => {
            for (const it of (items || []).slice(0, 2000)) {
                if (it.price === null || it.price === '' || it.price === undefined) t.db.exec('DELETE FROM channel_prices WHERE channel = ? AND menu_id = ?', channel, Number(it.menu_id));
                else t.db.exec('INSERT OR REPLACE INTO channel_prices (channel, menu_id, price) VALUES (?, ?, ?)', channel, Number(it.menu_id), Math.max(0, Math.round(Number(it.price))));
            }
        });
        return { ok: true };
    });

    // Pengaturan tenant: channel, metode bayar, loyalti, dll.
    router.on('GET', '/settings', t => ({ channels: channels(t), payment_methods: paymentMethods(t), settings: settings(t) }));
    router.on('PUT', '/settings', async (t, req, a) => {
        requirePerm(a, 'master');
        const body = await readJson(req);
        if (Array.isArray(body.channels)) {
            const codes = new Set();
            const list = body.channels.map(c => {
                const code = String(c.code || '').toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 20);
                if (!code || codes.has(code)) throw bad('Kode channel kosong/duplikat');
                codes.add(code);
                return { code, name: String(c.name || code).slice(0, 30), type: ['dine_in', 'take_away', 'delivery', 'online'].includes(c.type) ? c.type : 'online', markup_pct: Math.max(0, Math.min(100, Number(c.markup_pct) || 0)), commission_pct: Math.max(0, Math.min(100, Number(c.commission_pct) || 0)), active: !!c.active };
            });
            if (!list.some(c => c.active)) throw bad('Minimal satu channel aktif');
            t.db.setMeta('channels', list);
        }
        if (Array.isArray(body.payment_methods)) {
            const codes = new Set();
            const list = body.payment_methods.map(m => {
                const code = String(m.code || '').toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 20);
                if (!code || codes.has(code)) throw bad('Kode metode bayar kosong/duplikat');
                codes.add(code);
                return { code, name: String(m.name || code).slice(0, 30), type: m.type === 'cash' ? 'cash' : 'noncash', active: !!m.active };
            });
            if (!list.some(m => m.active)) throw bad('Minimal satu metode bayar aktif');
            t.db.setMeta('payment_methods', list);
        }
        if (body.settings && typeof body.settings === 'object') {
            const cur = settings(t);
            const s = body.settings;
            const next = {
                ...cur,
                loyalty: s.loyalty ? { enabled: !!s.loyalty.enabled, amount_per_point: Math.max(1000, Math.round(Number(s.loyalty.amount_per_point) || 10000)) } : cur.loyalty,
                discount_limit_pct: s.discount_limit_pct !== undefined ? Math.max(0, Math.min(100, Number(s.discount_limit_pct) || 0)) : cur.discount_limit_pct,
                allow_negative_stock: s.allow_negative_stock !== undefined ? !!s.allow_negative_stock : cur.allow_negative_stock,
                expense_categories: Array.isArray(s.expense_categories) && s.expense_categories.length ? [...new Set(s.expense_categories.map(x => String(x).trim().slice(0, 30)).filter(Boolean))].slice(0, 30) : cur.expense_categories,
                stations: Array.isArray(s.stations) && s.stations.length ? s.stations.map(x => String(x).trim().slice(0, 20)).filter(Boolean).slice(0, 10) : cur.stations,
                // Target waktu dapur per stasiun (menit) untuk tanda "Terlambat" di laporan item
                kitchen_targets: s.kitchen_targets && typeof s.kitchen_targets === 'object'
                    ? Object.fromEntries(Object.entries(s.kitchen_targets).slice(0, 20).map(([k, v]) => [String(k).trim().slice(0, 20), Math.max(1, Math.min(180, Math.round(Number(v) || 15)))]).filter(([k]) => k))
                    : cur.kitchen_targets || {}
            };
            t.db.setMeta('settings', next);
        }
        return { channels: channels(t), payment_methods: paymentMethods(t), settings: settings(t) };
    });

    // Foto menu (maks. 300 KB): disimpan di R2 (MEDIA) bila tersedia, selain itu di SQLite tenant
    router.on('POST', '/files', async (t, req, a) => {
        requirePerm(a, 'master');
        const { mime, data } = await readJson(req, 600_000);
        if (!['image/webp', 'image/jpeg', 'image/png'].includes(mime)) throw bad('Format gambar harus WebP/JPEG/PNG');
        const bin = Uint8Array.from(atob(String(data || '')), c => c.charCodeAt(0));
        if (!bin.length || bin.length > 300_000) throw bad('Ukuran gambar maksimal 300 KB');
        const id = randomToken(12);
        const tid = t.db.getMeta('tenant_id');
        if (t.env.MEDIA) await putMedia(t.env, tid, id, mime, bin);
        else t.db.exec('INSERT INTO files (id, mime, data, created_at) VALUES (?, ?, ?, ?)', id, mime, bin, now());
        return json({ id, url: mediaUrl(t.env, tid, id) }, 201);
    });
    router.on('GET', '/files/:id', (t, req, a, p) => {
        const f = t.db.one('SELECT mime, data FROM files WHERE id = ?', p.id);
        if (!f) throw notFound('File tidak ditemukan');
        return new Response(f.data, { headers: { 'content-type': f.mime, 'cache-control': 'public, max-age=31536000, immutable' } });
    }, { public: true });

    // Ekspor seluruh data tenant (backup)
    router.on('GET', '/export', (t, req, a) => {
        if (!isOwner(a)) throw forbidden('Hanya pemilik yang dapat mengekspor data');
        // Dialirkan per bagian: aman untuk data besar (tanpa memuat semuanya ke memori)
        return new Response(exportStream(t), {
            headers: { 'content-type': 'application/json', 'content-disposition': `attachment; filename="relapos-backup-${new Date().toISOString().slice(0, 10)}.json"` }
        });
    });

    // Audit log
    router.on('GET', '/audit', (t, req, a, p, url) => {
        requirePerm(a, 'reports');
        const scope = scopeOutlets(a);
        const from = Number(url.searchParams.get('from_ms') || now() - 7 * 86400000);
        const to = Number(url.searchParams.get('to_ms') || now());
        // Filter outlet & hak akses di SQL (sebelum batas baris), agar outlet sepi tidak "tenggelam" oleh outlet ramai
        let ids = (url.searchParams.get('outlets') || url.searchParams.get('outlet') || '').split(',').map(Number).filter(Boolean);
        if (scope !== null) ids = ids.length ? ids.filter(id => scope.includes(id)) : scope;
        const LIMIT = 2000;
        const where = ids.length ? ` AND (outlet_id IS NULL OR outlet_id IN (${ids.map(() => '?').join(',')}))` : '';
        const rows = (scope !== null && !ids.length) ? [] : t.db.all(`SELECT * FROM audit_logs WHERE created_at BETWEEN ? AND ?${where} ORDER BY created_at DESC LIMIT ${LIMIT + 1}`, from, to, ...ids);
        return { items: rows.slice(0, LIMIT).map(r => parseJson(r, ['data'])), truncated: rows.length > LIMIT, limit: LIMIT };
    });
}
