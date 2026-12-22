// Fitur per tenant yang bisa diaktifkan/dinonaktifkan superadmin. Dipakai Worker, Durable Object, dan semua halaman.
// ReLa POS - Buku & Cafe: modul toko buku (katalog, stok & pembelian, laporan) selalu aktif; konsinyasi bisa dimatikan.
// Disimpan sebagai JSON { kunci: true|false } — kunci yang tidak ada memakai nilai default (aktif),
// sehingga tenant lama & fitur baru otomatis aktif.
(function (root) {
    const LIST = [
        { key: 'kds', icon: 'fa-fire-burner', label: 'Layar Dapur (KDS)', desc: 'Tablet/TV dapur menampilkan pesanan. Jika nonaktif: perangkat KDS tidak bisa dipasangkan & dibuka. Tiket dapur tetap bisa dicetak dari kasir.' },
        { key: 'tables', icon: 'fa-chair', label: 'Meja & denah', desc: 'Area, meja, pindah meja. Jika nonaktif: dine-in tanpa nomor meja (cukup nama pemesan).' },
        { key: 'consign', icon: 'fa-handshake', label: 'Konsinyasi (buku titipan)', desc: 'Barang titipan penerbit/penulis, hak supplier per penjualan, settlement. Jika nonaktif: menu Konsinyasi tersembunyi & tidak bisa menerima/membuat barang titipan baru (penjualan stok titipan yang sudah ada tetap tercatat).' },
        { key: 'preorder', icon: 'fa-clipboard-list', label: 'Pre-order buku (DP)', desc: 'Pesan buku yang belum ada di toko dengan uang muka (DP); kabari pelanggan saat datang, DP dipotong saat diambil, batal = DP dikembalikan/hangus. Jika nonaktif: menu & metode bayar DP Pre-order tersembunyi.' },
        { key: 'giftcard', icon: 'fa-gift', label: 'Voucher & gift card', desc: 'Jual voucher/gift card bernilai (saldo bisa dipakai bertahap) dan buat voucher promo gratis. Jika nonaktif: penjualan & pemakaian voucher ditutup.' },
        { key: 'inventory', icon: 'fa-boxes-stacked', label: 'Bahan baku kafe & resep', desc: 'Bahan baku, resep, stok bahan otomatis, HPP menu kafe. Jika nonaktif: penjualan kafe tidak memotong stok bahan. Stok buku tidak terpengaruh.' },
        { key: 'marketing', icon: 'fa-tags', label: 'Promo, pelanggan & poin', desc: 'Promo otomatis/manual, data pelanggan, poin loyalitas. Diskon manual kasir tetap ada.' },
        { key: 'selforder', icon: 'fa-qrcode', label: 'Pesan mandiri (QR meja)', desc: 'Tamu memindai QR di meja, memilih menu, lalu mengirim pesanan; kasir menerima/menolak. Pembayaran tetap di kasir. Butuh fitur Meja.' },
        { key: 'webshop', icon: 'fa-globe', label: 'Toko online (website)', off: true, desc: 'Website belanja buku yang memakai katalog, harga & stok POS; pesanan masuk ke Back Office dan tablet. Bawaan mati: aktifkan setelah Worker website dipasang. Jika dimatikan: website tutup, pesanan yang sudah masuk tetap bisa diselesaikan.' },
        { key: 'ai', icon: 'fa-robot', label: 'Mode AI panduan', desc: 'Mode AI di halaman panduan. Jika nonaktif: hanya pencarian panduan.' }
    ];
    const KEYS = LIST.map(f => f.key);

    /** JSON/objek tersimpan → objek lengkap { kds: true, ... } */
    function resolve(stored) {
        let v = stored;
        if (typeof v === 'string') { try { v = JSON.parse(v); } catch { v = null; } }
        const out = {};
        // fitur bertanda off: bawaan mati, aktif hanya bila dinyalakan admin
        for (const f of LIST) out[f.key] = f.off ? !!(v && v[f.key] === true) : !(v && v[f.key] === false);
        return out;
    }

    /** Yang disimpan ke database: hanya fitur yang berbeda dari bawaannya */
    const diff = full => { const base = resolve(null), v = resolve(full); return Object.fromEntries(KEYS.filter(k => v[k] !== base[k]).map(k => [k, v[k]])); };

    /** Hanya simpan kunci yang dikenal, nilai boolean. */
    function sanitize(input) {
        const out = {};
        for (const k of KEYS) if (input && typeof input[k] === 'boolean') out[k] = input[k];
        return out;
    }

    /** Paket langganan (harga per outlet aktif). Trial memakai semua fitur. */
    const PLANS = {
        basic: { key: 'basic', label: 'Basic', monthly: 100000, yearly: 1000000, excludes: ['kds', 'inventory', 'selforder'] },
        pro: { key: 'pro', label: 'Pro', monthly: 200000, yearly: 2000000, excludes: [] }
    };
    const planOf = p => PLANS[p] || PLANS.pro;

    /** Fitur yang berlaku = pengaturan manual superadmin DAN yang termasuk paket (kecuali masa trial). */
    function effective(stored, plan, licenseState) {
        const out = resolve(stored);
        if (licenseState !== 'trial') for (const k of planOf(plan).excludes) out[k] = false;
        return out;
    }

    /** Harga: jumlah outlet × (12 bulan = harga tahunan, selain itu harga bulanan × bulan) */
    function price(plan, packs, months) {
        const p = planOf(plan);
        const m = Math.max(1, Number(months) || 1), n = Math.max(1, Number(packs) || 1);
        return n * (Math.floor(m / 12) * p.yearly + (m % 12) * p.monthly);
    }

    root.Features = { LIST, KEYS, PLANS, planOf, resolve, diff, sanitize, effective, price };
})(typeof globalThis !== 'undefined' ? globalThis : window);
