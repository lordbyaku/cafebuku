// Aturan harga ritel (buku/ATK) — dipakai bersama kasir (termasuk offline) dan Worker.
// Harga dasar = harga khusus outlet ?? harga katalog. Promo per penerbit/kategori/pengarang/supplier/semua → harga diskon
// (harga coret = harga dasar). Bila tidak ada promo tetapi produk punya "harga coret" (compare_price) → ditampilkan sebagai coret.
(function (root) {
    const norm = s => String(s || '').trim().toLowerCase();

    /** Promo berlaku pada tanggal (YYYY-MM-DD) & outlet ini untuk produk p (persen terbesar yang menang). */
    function rule(p, rules, outletId, date) {
        let best = null;
        for (const r of rules || []) {
            if (!r || r.is_active === 0 || r.is_active === false || !(Number(r.pct) > 0)) continue;
            if (r.start_date && date < r.start_date) continue;
            if (r.end_date && date > r.end_date) continue;
            const outs = Array.isArray(r.outlet_ids) ? r.outlet_ids : [];
            if (outs.length && !outs.map(Number).includes(Number(outletId))) continue;
            const hit = r.scope === 'all'
                || (r.scope === 'category' && Number(r.target) === Number(p.category_id))
                || (r.scope === 'publisher' && norm(r.target) === norm(p.publisher))
                || (r.scope === 'author' && norm(r.target) === norm(p.author))
                || (r.scope === 'supplier' && Number(r.target) === Number(p.supplier_id));
            if (hit && (!best || Number(r.pct) > Number(best.pct))) best = r;
        }
        return best;
    }

    /**
     * Harga jual satuan. p: { price, compare_price, outlet_price, category_id, publisher, author, supplier_id }
     * Hasil: { price, list_price (0 = tanpa coret), base, rule: {id,name,pct}|null }
     */
    function priceOf(p, rules, outletId, date) {
        const base = p.outlet_price !== null && p.outlet_price !== undefined ? Number(p.outlet_price) : Number(p.price) || 0;
        const r = rule(p, rules, outletId, date);
        if (r) {
            const price = Math.max(0, Math.round(base * (100 - Math.min(100, Number(r.pct))) / 100 / 100) * 100);
            return { price, list_price: price < base ? base : 0, base, rule: { id: r.id, name: r.name, pct: Number(r.pct) } };
        }
        const cmp = Number(p.compare_price) || 0;
        return { price: base, list_price: cmp > base ? cmp : 0, base, rule: null };
    }

    /** Validasi & normalisasi ISBN/EAN-13: hanya angka (ISBN-10 → ISBN-13). Kosong bila tidak valid. */
    function isbn13(raw) {
        const s = String(raw || '').replace(/[^0-9Xx]/g, '').toUpperCase();
        if (s.length === 10) {
            let sum = 0;
            for (let i = 0; i < 9; i++) sum += (10 - i) * Number(s[i]);
            const chk = s[9] === 'X' ? 10 : Number(s[9]);
            if ((sum + chk) % 11 !== 0) return '';
            return ean13('978' + s.slice(0, 9));
        }
        if (s.length === 13 && /^\d{13}$/.test(s) && ean13(s.slice(0, 12)) === s) return s;
        return '';
    }

    /** Lengkapi 12 digit menjadi EAN-13 (digit cek). */
    function ean13(d12) {
        const s = String(d12);
        let sum = 0;
        for (let i = 0; i < 12; i++) sum += Number(s[i]) * (i % 2 ? 3 : 1);
        return s + ((10 - (sum % 10)) % 10);
    }

    /** Kode barcode internal toko (awalan 20 = kode dalam toko, tidak bentrok dengan ISBN/EAN pabrik). */
    const internalCode = n => ean13('20' + String(n).padStart(10, '0').slice(-10));

    /** Batas stok minimum yang berlaku (khusus outlet ?? katalog). */
    const minOf = (p, s) => (s && s.min_stock !== null && s.min_stock !== undefined ? Number(s.min_stock) : Number(p.min_stock) || 0);

    root.Retail = { rule, priceOf, isbn13, ean13, internalCode, minOf };
})(typeof globalThis !== 'undefined' ? globalThis : window);
