// Katalog buku/ritel di tablet kasir: disimpan di IndexedDB (puluhan ribu judul), sinkron bertahap (delta), cari lokal,
// scan barcode (pemindai keyboard), harga promo/coret dihitung lokal dengan aturan yang sama dengan server.
const Catalog = {
    items: [],              // produk aktif & tidak aktif (untuk struk lama); tampil hanya yang aktif
    byId: new Map(),
    byCode: new Map(),      // barcode / ISBN / SKU → produk
    since: 0,
    syncing: false,
    ready: false,

    get enabled() { return !!(POS.boot && POS.outlet.has_books); },

    async load() {
        if (!this.enabled) return;
        const key = 'catalog_since:' + POS.outlet.id;
        const meta = await IDB.get('kv', key);
        this.since = meta || 0;
        const all = await IDB.all('catalog');
        this.items = all.filter(p => p.outlet === POS.outlet.id);
        this.reindex();
        this.ready = true;
        this.sync().catch(() => { });
    },

    reindex() {
        this.byId = new Map(this.items.map(p => [p.id, p]));
        this.byCode = new Map();
        for (const p of this.items) for (const c of [p.b, p.i, p.k]) if (c) this.byCode.set(String(c).toUpperCase(), p);
        for (const p of this.items) p._s = [p.n, p.a, p.pb, p.b, p.i, p.k].filter(Boolean).join(' ').toLowerCase();
    },

    /** Sinkron delta: ulangi per halaman sampai selesai. Katalog besar pertama kali ±10–30 detik di latar belakang. */
    async sync() {
        if (!this.enabled || this.syncing || !POS.online) return;
        this.syncing = true;
        const key = 'catalog_since:' + POS.outlet.id;
        let changed = 0;
        try {
            for (let i = 0; i < 200; i++) {
                const r = await API.get(`/t/catalog?outlet=${POS.outlet.id}&since=${this.since}`);
                if (r.items.length) {
                    const rows = r.items.map(p => ({ ...p, outlet: POS.outlet.id, key: POS.outlet.id + ':' + p.id }));
                    await IDB.putMany('catalog', rows);
                    for (const p of rows) {
                        const old = this.byId.get(p.id);
                        if (old) Object.assign(old, p); else this.items.push(p);
                    }
                    changed += rows.length;
                }
                this.since = r.next;
                await IDB.set('kv', key, this.since);
                if (r.done) break;
            }
        } finally {
            this.syncing = false;
            if (changed) { this.reindex(); if (POS.staff && POS.view === 'order') OrderView.renderGrid(); }
        }
        return changed;
    },

    /** Kosongkan & unduh ulang (mis. setelah impor besar) */
    async resync() {
        const rows = await IDB.all('catalog');
        for (const p of rows.filter(x => x.outlet === POS.outlet.id)) await IDB.del('catalog', p.key);
        this.items = []; this.since = 0; this.reindex();
        await IDB.set('kv', 'catalog_since:' + POS.outlet.id, 0);
        return this.sync();
    },

    find(code) {
        const c = String(code || '').trim().toUpperCase();
        if (!c) return null;
        const digits = c.replace(/[^0-9X]/g, '');
        const isbn = digits.length === 10 || digits.length === 13 ? Retail.isbn13(digits) : '';
        return this.byCode.get(c) || (isbn && this.byCode.get(isbn)) || null;
    },

    /** Cari lokal: semua kata harus cocok (judul, pengarang, penerbit, kode). */
    search(q, cat, limit = 80) {
        const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
        const out = [];
        for (const p of this.items) {
            if (!p.on) continue;
            if (cat && String(p.c) !== String(cat)) continue;
            if (words.length && !words.every(w => p._s.includes(w))) continue;
            out.push(p);
            if (out.length >= limit * 4) break;
        }
        // tersedia dulu, lalu judul
        out.sort((x, y) => (y.q > 0) - (x.q > 0) || x.n.localeCompare(y.n));
        return out.slice(0, limit);
    },

    today() { return businessDate(Date.now(), POS.outlet.tz_offset_min, POS.outlet.day_cutoff_hour); },

    price(p) {
        return Retail.priceOf({ price: p.p, compare_price: p.cp, outlet_price: p.op, category_id: p.c, publisher: p.pb, author: p.a, supplier_id: p.sp }, POS.boot.price_rules || [], POS.outlet.id, this.today());
    },

    /** Stok lokal dikurangi saat item dibayar (perkiraan hingga sinkron berikutnya). */
    adjustLocal(order, sign = -1) {
        let touched = false;
        for (const it of order.items || []) {
            if (!it.product_id || it.status === 'void') continue;
            const p = this.byId.get(it.product_id);
            if (p) { p.q += sign * it.qty; touched = true; }
        }
        if (touched) IDB.putMany('catalog', [...new Set((order.items || []).map(i => this.byId.get(i.product_id)).filter(Boolean))]).catch(() => { });
    },

    /** Jumlah judul ini yang sudah ada di order (untuk cek stok). */
    inOrder(order, pid) {
        return order ? order.items.filter(i => i.status !== 'void' && i.product_id === pid).reduce((s, i) => s + i.qty, 0) : 0;
    },

    /** Stok di semua cabang (butuh online) */
    async availability(p) {
        if (!POS.online) return errorDialog(new Error('Cek stok cabang lain butuh koneksi internet'));
        try {
            const r = await API.get(`/t/products/${p.id}/availability`);
            POS.modal({
                title: esc(p.n),
                body: `<div class="text-sm text-stone-500 mb-3">${esc([p.a, p.pb].filter(Boolean).join(' · '))}${p.b ? ' · ' + esc(p.b) : ''}</div>
                    <div class="space-y-2">${r.outlets.map(o => `<div class="flex items-center justify-between p-3 rounded-xl border ${o.id === POS.outlet.id ? 'border-brand-300 bg-brand-50' : 'border-stone-200'}">
                        <div><b>${esc(o.name)}</b>${o.id === POS.outlet.id ? ' <span class="badge bg-brand-500 text-white">Outlet ini</span>' : ''}<div class="text-xs text-stone-500">${esc(o.address || '')}${o.phone ? ' · ' + esc(o.phone) : ''}${o.shelf ? ' · Rak ' + esc(o.shelf) : ''}</div></div>
                        <div class="text-lg font-extrabold ${o.qty > 0 ? 'text-emerald-600' : 'text-stone-400'}">${o.qty}</div></div>`).join('')}</div>
                    <p class="text-xs text-stone-500 mt-3">Untuk memindahkan stok, minta manajer membuat Transfer Stok di Back Office.</p>`
            });
        } catch (e) { errorDialog(e); }
    },

    /** Pemindai barcode (keyboard wedge): ketikan cepat diakhiri Enter saat tidak sedang mengetik di kolom isian. */
    bindScanner() {
        if (this._bound) return;
        this._bound = true;
        let buf = '', last = 0;
        document.addEventListener('keydown', e => {
            if (!this.enabled || !POS.staff || POS.view !== 'order') return;
            const tag = (e.target && e.target.tagName) || '';
            if (/INPUT|TEXTAREA|SELECT/.test(tag) || !$('#pos-modal').classList.contains('hidden')) return;
            const now = Date.now();
            if (now - last > 80) buf = '';
            last = now;
            if (e.key === 'Enter') { if (buf.length >= 4) { e.preventDefault(); OrderView.scan(buf); } buf = ''; return; }
            if (e.key.length === 1 && /[0-9A-Za-z-]/.test(e.key)) buf += e.key;
        });
    }
};

/** Bunyi pendek saat scan berhasil (pemindai tanpa bunyi). */
function beepOk() {
    try {
        const ctx = beepOk._ac || (beepOk._ac = new AudioContext());
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = 1320; o.connect(g); g.connect(ctx.destination);
        g.gain.setValueAtTime(0.08, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.08);
        o.start(); o.stop(ctx.currentTime + 0.08);
    } catch { /* tanpa suara */ }
}
