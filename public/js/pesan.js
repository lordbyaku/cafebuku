// Pesan mandiri tamu (QR meja): menu → keranjang → kirim → status. Pembayaran di kasir.
// Alamat QR: /pesan.html#<id usaha>.<kode meja>  (kode di hash agar tidak ikut tercatat di log server/Referer)
const Guest = {
    tid: null, token: null, data: null, cat: 'all', q: '',
    cart: [], name: '', note: '', orders: [], timer: null,

    key: k => 'rp_qr_' + k,
    load(k, def) { try { const v = JSON.parse(localStorage.getItem(Guest.key(k + ':' + Guest.token))); return v ?? def; } catch { return def; } },
    save(k, v) { try { localStorage.setItem(Guest.key(k + ':' + Guest.token), JSON.stringify(v)); } catch { /* mode privat */ } },

    async api(method, path, body) {
        const sep = path.includes('?') ? '&' : '?';
        const url = `/api/public/${this.tid}${path}${method === 'GET' ? `${sep}token=${encodeURIComponent(this.token)}` : ''}`;
        const res = await fetch(url, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify({ ...body, token: this.token }) : undefined });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) { const e = new Error(data.error || (res.status === 429 ? 'Terlalu banyak permintaan. Tunggu sebentar.' : 'Gagal terhubung, coba lagi')); e.code = data.code; e.status = res.status; throw e; }
        return data;
    },

    async start() {
        const m = location.hash.slice(1).match(/^(\d{1,9})\.([A-Za-z0-9_-]{16,64})$/);
        if (!m) return this.fatal('QR tidak valid', 'Pindai ulang QR di meja Anda, atau minta bantuan pelayan.');
        [, this.tid, this.token] = m;
        this.cart = this.load('cart', []);
        this.name = this.load('name', '');
        this.orders = this.load('orders', []);
        try { this.data = await this.api('GET', '/menu'); }
        catch (e) { return this.fatal(e.code === 'feature_disabled' || e.code === 'selforder_unavailable' ? 'Pemesanan QR belum tersedia' : 'QR tidak bisa dipakai', e.message); }
        document.title = `Meja ${this.data.table.name} — ${this.data.business}`;
        this.menuIdx = new Map(this.data.menus.map(x => [x.id, x]));
        this.groupIdx = new Map(this.data.groups.map(g => [g.id, g]));
        // keranjang lama yang menunya sudah tidak ada/berubah dibuang
        this.cart = this.cart.filter(c => this.menuIdx.has(c.menu_id) && !this.menuIdx.get(c.menu_id).sold_out);
        // pesanan dari HP ini yang sudah lewat 3 jam tidak ditampilkan lagi
        this.orders = this.orders.filter(o => Date.now() - o.created_at < 3 * 3600000);
        this.render();
        this.poll();
        window.addEventListener('hashchange', () => location.reload());
    },

    fatal(title, msg) {
        $('#app').innerHTML = `<div class="px-6 py-24 text-center"><div class="w-16 h-16 mx-auto rounded-2xl bg-orange-100 text-orange-500 grid place-items-center text-2xl"><i class="fas fa-qrcode"></i></div>
            <h1 class="text-xl font-extrabold mt-4">${esc(title)}</h1><p class="text-stone-500 mt-2">${esc(msg)}</p></div>`;
        $('#cartbar').classList.add('hidden');
    },

    // ---------------------------------------------------------------- tampilan utama
    linePrice(c) {
        const m = this.menuIdx.get(c.menu_id);
        const mods = c.option_ids.map(id => this.optionOf(m, id)).filter(Boolean);
        return Pricing.unitPrice(m.price, mods) * c.qty;
    },
    optionOf(m, id) {
        for (const gid of m.group_ids) { const o = (this.groupIdx.get(gid) || { options: [] }).options.find(x => x.id === id); if (o) return o; }
        return null;
    },
    render() {
        const d = this.data;
        const cats = d.categories.filter(c => d.menus.some(m => m.category_id === c.id));
        const list = d.menus.filter(m => (this.cat === 'all' || m.category_id === Number(this.cat)) && (!this.q || m.name.toLowerCase().includes(this.q)));
        $('#app').innerHTML = `
            <header class="bg-white px-4 pt-5 pb-3 sticky top-0 z-20 border-b border-stone-200">
                <div class="flex items-center gap-3"><div class="w-11 h-11 rounded-2xl bg-orange-500 text-white grid place-items-center text-lg shrink-0"><i class="fas fa-utensils"></i></div>
                    <div class="min-w-0"><div class="font-extrabold truncate">${esc(d.business)}</div><div class="text-xs text-stone-500 truncate">${esc(d.outlet.name)} · <b class="text-orange-600">Meja ${esc(d.table.name)}</b></div></div></div>
                ${this.orders.length ? `<button id="g-status" class="mt-3 w-full text-left px-3 py-2 rounded-xl bg-sky-50 text-sky-800 text-sm"><i class="fas fa-receipt mr-1"></i>Lihat status pesanan Anda (${this.orders.length})</button>` : ''}
                <div class="relative mt-3"><i class="fas fa-search absolute left-3 top-1/2 -translate-y-1/2 text-stone-400"></i><input id="g-q" value="${esc(this.q)}" placeholder="Cari menu…" class="input pl-9 !py-2"></div>
                <div class="flex gap-2 overflow-x-auto mt-3 -mx-4 px-4 pb-1" style="scrollbar-width:none">${[['all', 'Semua'], ...cats.map(c => [c.id, c.name])].map(([id, n]) => `<button data-cat="${id}" class="shrink-0 px-3 py-1.5 rounded-full text-sm font-semibold ${String(this.cat) === String(id) ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-600'}">${esc(n)}</button>`).join('')}</div>
            </header>
            <main class="p-3 space-y-2">${list.map(m => `
                <button data-menu="${m.id}" class="w-full flex gap-3 p-2.5 bg-white rounded-2xl border border-stone-200 text-left ${m.sold_out ? 'opacity-50' : 'active:bg-stone-50'}" ${m.sold_out ? 'disabled' : ''}>
                    ${m.image ? `<img src="${esc(m.image)}" loading="lazy" alt="" class="w-20 h-20 rounded-xl object-cover shrink-0 bg-stone-100">` : `<div class="w-20 h-20 rounded-xl shrink-0 grid place-items-center text-white text-2xl font-bold" style="background:${esc(m.color || '#fdba74')}">${esc(m.name[0])}</div>`}
                    <div class="flex-1 min-w-0"><div class="font-bold leading-snug">${esc(m.name)}</div>
                        ${m.description ? `<div class="text-xs text-stone-500 line-clamp-2 mt-0.5">${esc(m.description)}</div>` : ''}
                        <div class="mt-1 font-extrabold text-orange-600">${m.sold_out ? '<span class="text-stone-400 font-semibold">Habis</span>' : rp(m.price)}</div></div>
                    ${this.qtyOf(m.id) ? `<span class="self-center px-2 py-1 rounded-lg bg-orange-500 text-white text-xs font-bold">${this.qtyOf(m.id)}</span>` : ''}
                </button>`).join('') || '<div class="py-16 text-center text-stone-400">Menu tidak ditemukan</div>'}</main>
            <p class="px-4 pb-6 text-center text-xs text-stone-400">Harga sudah sesuai menu outlet. Pajak & service dihitung di kasir. Pembayaran dilakukan di kasir.</p>`;
        $$('[data-cat]').forEach(b => b.onclick = () => { this.cat = b.dataset.cat; this.render(); });
        $$('[data-menu]').forEach(b => b.onclick = () => this.pick(this.menuIdx.get(Number(b.dataset.menu))));
        const q = $('#g-q');
        q.oninput = debounce(() => { this.q = q.value.trim().toLowerCase(); this.render(); const el = $('#g-q'); el.focus(); el.setSelectionRange(el.value.length, el.value.length); }, 250);
        const st = $('#g-status'); if (st) st.onclick = () => this.showStatus();
        this.renderBar();
    },
    qtyOf(id) { return this.cart.filter(c => c.menu_id === id).reduce((s, c) => s + c.qty, 0); },
    renderBar() {
        const n = this.cart.reduce((s, c) => s + c.qty, 0);
        const bar = $('#cartbar');
        bar.classList.toggle('hidden', !n);
        if (!n) return;
        bar.innerHTML = `<button id="g-cart" class="w-full flex items-center justify-between px-5 py-4 rounded-2xl bg-orange-500 text-white font-bold shadow-xl"><span><i class="fas fa-basket-shopping mr-2"></i>${n} item</span><span>Lihat pesanan · ${rp(this.cart.reduce((s, c) => s + this.linePrice(c), 0))}</span></button>`;
        $('#g-cart').onclick = () => this.showCart();
    },

    // ---------------------------------------------------------------- lembar bawah
    openSheet(html) {
        $('#sheet-body').innerHTML = html;
        $('#sheet').classList.remove('hidden');
        $$('#sheet [data-close]').forEach(b => b.onclick = () => this.closeSheet());
    },
    closeSheet() { $('#sheet').classList.add('hidden'); },

    pick(m) {
        const groups = m.group_ids.map(id => this.groupIdx.get(id)).filter(Boolean);
        let qty = 1;
        const sel = new Map(groups.map(g => [g.id, new Set()]));
        const total = () => Pricing.unitPrice(m.price, [...sel.values()].flatMap(s => [...s]).map(id => this.optionOf(m, id)).filter(Boolean)) * qty;
        this.openSheet(`
            ${m.image ? `<img src="${esc(m.image)}" alt="" class="w-full h-48 object-cover rounded-t-3xl">` : ''}
            <div class="p-5 space-y-4">
                <div class="flex justify-between gap-3"><div><h2 class="text-lg font-extrabold">${esc(m.name)}</h2>${m.description ? `<p class="text-sm text-stone-500 mt-1">${esc(m.description)}</p>` : ''}</div><button data-close class="w-9 h-9 shrink-0 rounded-full bg-stone-100"><i class="fas fa-xmark"></i></button></div>
                ${groups.map(g => `<div><div class="flex justify-between items-baseline"><b>${esc(g.name)}</b><span class="text-xs ${g.min_select ? 'text-orange-600 font-semibold' : 'text-stone-400'}">${g.min_select ? 'Wajib' : 'Opsional'}${g.max_select > 1 ? ` · maks. ${g.max_select}` : ''}</span></div>
                    <div class="mt-2 space-y-1.5">${g.options.map(o => `<label class="flex items-center gap-3 p-3 rounded-xl border border-stone-200"><input type="${g.max_select > 1 ? 'checkbox' : 'radio'}" name="g${g.id}" value="${esc(o.id)}" data-g="${g.id}" class="w-5 h-5 accent-orange-500"><span class="flex-1">${esc(o.name)}</span>${o.price ? `<span class="text-sm text-stone-500">${o.price > 0 ? '+' : ''}${rp(o.price)}</span>` : ''}</label>`).join('')}</div></div>`).join('')}
                <div><b>Catatan</b><input id="pk-note" maxlength="100" placeholder="Mis. tanpa bawang, es sedikit" class="input mt-2"></div>
                <div class="flex items-center gap-3"><button id="pk-min" class="w-11 h-11 rounded-xl bg-stone-100 text-lg font-bold">−</button><b id="pk-qty" class="w-8 text-center text-lg">1</b><button id="pk-plus" class="w-11 h-11 rounded-xl bg-stone-100 text-lg font-bold">+</button>
                    <button id="pk-add" class="flex-1 py-3.5 rounded-xl bg-orange-500 text-white font-bold">Tambah · <span id="pk-total"></span></button></div>
                <div id="pk-err" class="text-sm text-red-600"></div>
            </div>`);
        const upd = () => { $('#pk-qty').textContent = qty; $('#pk-total').textContent = rp(total()); };
        $$('#sheet [data-g]').forEach(inp => inp.onchange = () => {
            const g = this.groupIdx.get(Number(inp.dataset.g)), s = sel.get(g.id);
            if (g.max_select > 1) {
                if (inp.checked && s.size >= g.max_select) { inp.checked = false; $('#pk-err').textContent = `${g.name} maksimal ${g.max_select} pilihan`; return; }
                inp.checked ? s.add(inp.value) : s.delete(inp.value);
            } else { s.clear(); s.add(inp.value); }
            $('#pk-err').textContent = '';
            upd();
        });
        $('#pk-min').onclick = () => { qty = Math.max(1, qty - 1); upd(); };
        $('#pk-plus').onclick = () => { qty = Math.min(50, qty + 1); upd(); };
        $('#pk-add').onclick = () => {
            const miss = groups.find(g => sel.get(g.id).size < g.min_select);
            if (miss) { $('#pk-err').textContent = `Pilih ${miss.name} dulu`; return; }
            const option_ids = groups.flatMap(g => [...sel.get(g.id)]);
            const note = $('#pk-note').value.trim().slice(0, 100);
            const same = this.cart.find(c => c.menu_id === m.id && c.note === note && JSON.stringify(c.option_ids) === JSON.stringify(option_ids));
            if (same) same.qty = Math.min(50, same.qty + qty);
            else this.cart.push({ key: uuid(), menu_id: m.id, qty, option_ids, note });
            this.save('cart', this.cart);
            this.closeSheet();
            this.render();
        };
        upd();
    },

    showCart() {
        const draw = () => {
            if (!this.cart.length) { this.closeSheet(); this.render(); return; }
            const sub = this.cart.reduce((s, c) => s + this.linePrice(c), 0);
            this.openSheet(`<div class="p-5 space-y-4">
                <div class="flex justify-between items-center"><h2 class="text-lg font-extrabold">Pesanan Meja ${esc(this.data.table.name)}</h2><button data-close class="w-9 h-9 rounded-full bg-stone-100"><i class="fas fa-xmark"></i></button></div>
                <div class="divide-y divide-stone-100">${this.cart.map(c => { const m = this.menuIdx.get(c.menu_id); const mods = c.option_ids.map(id => this.optionOf(m, id)).filter(Boolean); return `
                    <div class="py-3 flex gap-3"><div class="flex-1 min-w-0"><div class="font-semibold">${esc(m.name)}</div>${mods.length ? `<div class="text-xs text-stone-500">${mods.map(o => esc(o.name)).join(', ')}</div>` : ''}${c.note ? `<div class="text-xs text-amber-700"><i class="fas fa-pen mr-1"></i>${esc(c.note)}</div>` : ''}<div class="text-sm font-bold mt-1">${rp(this.linePrice(c))}</div></div>
                        <div class="flex items-center gap-2 self-center"><button data-dec="${c.key}" class="w-9 h-9 rounded-lg bg-stone-100 font-bold">${c.qty === 1 ? '<i class="fas fa-trash text-red-500 text-xs"></i>' : '−'}</button><b class="w-6 text-center">${c.qty}</b><button data-inc="${c.key}" class="w-9 h-9 rounded-lg bg-stone-100 font-bold">+</button></div></div>`; }).join('')}</div>
                <div><label class="label">Nama Anda <span class="text-stone-400 font-normal">(agar kasir mudah memanggil)</span></label><input id="ct-name" maxlength="40" value="${esc(this.name)}" placeholder="Mis. Budi" class="input"></div>
                <div><label class="label">Catatan untuk kasir <span class="text-stone-400 font-normal">(opsional)</span></label><input id="ct-note" maxlength="200" value="${esc(this.note)}" class="input"></div>
                <div class="flex justify-between font-bold text-lg"><span>Subtotal</span><span>${rp(sub)}</span></div>
                <p class="text-xs text-stone-500 -mt-2">Total akhir (termasuk pajak/service bila ada) dihitung di kasir.</p>
                <div class="p-3 rounded-xl bg-amber-50 text-amber-900 text-sm"><i class="fas fa-cash-register mr-1"></i>Setelah pesanan dikonfirmasi, <b>pembayaran dilakukan di kasir</b>.</div>
                <button id="ct-send" class="w-full py-4 rounded-2xl bg-orange-500 text-white font-bold text-lg">Kirim pesanan</button>
                <div id="ct-err" class="text-sm text-red-600 text-center"></div></div>`);
            $$('#sheet [data-inc]').forEach(b => b.onclick = () => { const c = this.cart.find(x => x.key === b.dataset.inc); c.qty = Math.min(50, c.qty + 1); this.save('cart', this.cart); draw(); });
            $$('#sheet [data-dec]').forEach(b => b.onclick = () => { const c = this.cart.find(x => x.key === b.dataset.dec); c.qty--; if (c.qty < 1) this.cart = this.cart.filter(x => x !== c); this.save('cart', this.cart); draw(); });
            $('#ct-send').onclick = () => this.send();
        };
        draw();
    },

    async send() {
        const btn = $('#ct-send');
        this.name = $('#ct-name').value.trim().slice(0, 40);
        this.note = $('#ct-note').value.trim().slice(0, 200);
        this.save('name', this.name);
        btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin mr-2"></i>Mengirim…';
        // client_id sama bila tombol ditekan ulang setelah koneksi putus → server tidak membuat pesanan dobel
        this._clientId = this._clientId || uuid();
        try {
            const r = await this.api('POST', '/orders', { client_id: this._clientId, guest_name: this.name, note: this.note, items: this.cart.map(c => ({ menu_id: c.menu_id, qty: c.qty, option_ids: c.option_ids, note: c.note })) });
            this._clientId = null;
            this.cart = []; this.note = '';
            this.save('cart', []);
            this.orders = [r, ...this.orders.filter(o => o.id !== r.id)].slice(0, 5);
            this.save('orders', this.orders);
            this.render();
            this.showStatus();
            this.poll();
        } catch (e) {
            btn.disabled = false; btn.textContent = 'Kirim pesanan';
            $('#ct-err').textContent = e.message;
            if (['menu_unavailable', 'sold_out', 'modifier_invalid'].includes(e.code)) { try { this.data = await this.api('GET', '/menu'); this.menuIdx = new Map(this.data.menus.map(x => [x.id, x])); this.groupIdx = new Map(this.data.groups.map(g => [g.id, g])); } catch { } }
        }
    },

    // ---------------------------------------------------------------- status
    STATUS: {
        pending: ['fa-hourglass-half', 'bg-sky-50 text-sky-800', 'Menunggu konfirmasi kasir', 'Pesanan sudah terkirim. Mohon tunggu sebentar, kasir akan mengonfirmasi.'],
        accepted: ['fa-circle-check', 'bg-emerald-50 text-emerald-800', 'Pesanan diterima & sedang disiapkan', 'Silakan lakukan pembayaran di kasir dengan menyebut nomor meja Anda.'],
        rejected: ['fa-circle-xmark', 'bg-red-50 text-red-700', 'Pesanan tidak dapat diproses', 'Silakan hubungi pelayan atau pesan ulang.']
    },
    showStatus() {
        if (!this.orders.length) return;
        this.openSheet(`<div class="p-5 space-y-3">
            <div class="flex justify-between items-center"><h2 class="text-lg font-extrabold">Status pesanan · Meja ${esc(this.data.table.name)}</h2><button data-close class="w-9 h-9 rounded-full bg-stone-100"><i class="fas fa-xmark"></i></button></div>
            ${this.orders.map(o => { const [icon, tone, title, msg] = this.STATUS[o.status] || this.STATUS.pending; return `
                <div class="rounded-2xl p-4 ${tone}"><div class="flex items-center gap-2 font-bold"><i class="fas ${icon}"></i>${title}</div>
                    <p class="text-sm mt-1">${msg}${o.status === 'rejected' && o.reason ? `<br><b>Alasan:</b> ${esc(o.reason)}` : ''}${o.order_no ? `<br>No. pesanan: <b>${esc(o.order_no)}</b>` : ''}</p>
                    <div class="mt-2 text-xs opacity-80">${o.items.map(i => `${i.qty}× ${esc(i.name)}`).join(', ')} · ${fmtTime(o.created_at)}</div></div>`; }).join('')}
            <div class="p-3 rounded-xl bg-amber-50 text-amber-900 text-sm"><i class="fas fa-cash-register mr-1"></i>Pembayaran dilakukan di <b>kasir</b>.</div>
            <button data-close class="w-full py-3 rounded-xl bg-stone-100 font-semibold">Pesan menu lain</button></div>`);
    },
    /** Perbarui status pesanan yang masih menunggu (berhenti otomatis setelah selesai/1 jam) */
    poll() {
        clearTimeout(this.timer);
        const waiting = this.orders.filter(o => o.status === 'pending' || (o.status === 'accepted' && !o.order_no));
        if (!waiting.length || document.hidden) { if (waiting.length) document.addEventListener('visibilitychange', () => this.poll(), { once: true }); return; }
        this.timer = setTimeout(async () => {
            let changed = false;
            for (const o of waiting) {
                if (Date.now() - o.created_at > 3600000) continue;
                try {
                    const r = await this.api('GET', `/orders/${encodeURIComponent(o.id)}`);
                    if (r.status !== o.status || r.order_no !== o.order_no) { Object.assign(o, r); changed = true; }
                } catch { /* coba lagi nanti */ }
            }
            if (changed) { this.save('orders', this.orders); this.render(); if (!$('#sheet').classList.contains('hidden')) this.showStatus(); if (navigator.vibrate) navigator.vibrate(200); }
            this.poll();
        }, 8000);
    }
};
Guest.start();
