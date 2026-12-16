// Pesan mandiri (QR meja) di kasir: pop-up pesanan baru (berbunyi), lencana jumlah di header, Terima / Tolak.
// Terima = klaim atomik di server (hanya satu tablet), lalu tablet ini membuat order meja lewat operasi biasa
// (buka meja → tambah item → kirim dapur), sehingga harga, tiket dapur, KDS & offline sama seperti input kasir.
const SelfOrders = {
    list: [],
    seen: new Set(),

    enabled() { return !!(POS.boot && POS.has('selforder') && POS.has('tables') && POS.can('order')); },
    pending() { return this.list.filter(x => x.status === 'pending'); },

    async load() {
        if (!this.enabled() || !POS.online) { this.list = []; this.render(); return; }
        try {
            const r = await API.get('/t/self-orders?outlet=' + POS.outlet.id);
            this.list = r.items.filter(x => x.status === 'pending');
            this.render();
            const fresh = this.pending().filter(x => !this.seen.has(x.id));
            if (fresh.length) this.notify(fresh[0]);
        } catch { /* coba lagi saat tersambung */ }
    },
    onNew(r) {
        if (!this.enabled() || r.outlet_id !== POS.outlet.id) return;
        this.list = [...this.list.filter(x => x.id !== r.id), r];
        this.render();
        this.notify(r);
    },
    onUpdated(r) {
        if (r.outlet_id !== POS.outlet.id) return;
        const was = this.list.some(x => x.id === r.id);
        this.list = r.status === 'pending' ? [...this.list.filter(x => x.id !== r.id), r] : this.list.filter(x => x.id !== r.id);
        this.render();
        // Ditangani tablet lain → tutup pop-up yang sama di tablet ini
        if (was && this.openId === r.id && r.status !== 'pending' && !this.busy) { POS.closeModal(); toast(`Pesanan QR Meja ${r.table_name} ${r.status === 'accepted' ? 'diterima' : 'ditolak'} oleh ${r.handled_by || 'kasir lain'}`, 'info'); }
    },

    render() {
        const btn = $('#hdr-qr');
        if (!btn) return;
        const n = this.pending().length;
        btn.classList.toggle('hidden', !this.enabled() || !n);
        btn.innerHTML = `<i class="fas fa-qrcode mr-1"></i>Pesanan QR <b class="ml-1">${n}</b>`;
        btn.className = 'badge cursor-pointer bg-orange-500 text-white animate-pulse' + (this.enabled() && n ? '' : ' hidden');
        btn.onclick = () => this.openList();
    },
    notify(r) {
        this.seen.add(r.id);
        POS.beep(); setTimeout(() => POS.beep(), 600);
        toast(`🔔 Pesanan QR baru · Meja ${r.table_name}`, 'info', 5000);
        // Jangan menimpa dialog yang sedang dipakai kasir
        if ($('#pos-modal').classList.contains('hidden') && POS.staff) this.popup(r);
    },

    openList() {
        const list = this.pending();
        if (list.length === 1) return this.popup(list[0]);
        POS.modal({
            title: '<i class="fas fa-qrcode mr-2 text-orange-500"></i>Pesanan QR menunggu',
            body: list.map(r => `<button data-qr="${esc(r.id)}" class="w-full text-left p-3 mb-2 rounded-xl border border-stone-200 hover:bg-stone-50">
                <div class="flex justify-between"><b>Meja ${esc(r.table_name)}</b><span class="text-xs text-stone-500">${timeAgo(r.created_at)}</span></div>
                <div class="text-sm text-stone-600">${r.items.map(i => `${i.qty}× ${esc(i.name)}`).join(', ')}</div></button>`).join('') || '<p class="text-stone-400 text-center py-6">Tidak ada pesanan menunggu</p>'
        });
        $$('#pos-modal [data-qr]').forEach(b => b.onclick = () => this.popup(this.list.find(x => x.id === b.dataset.qr)));
    },
    popup(r) {
        if (!r) return;
        this.openId = r.id;
        POS.modal({
            title: `<i class="fas fa-qrcode mr-2 text-orange-500"></i>Pesanan QR · Meja ${esc(r.table_name)}`,
            body: `<div class="space-y-3">
                <div class="flex flex-wrap gap-2 text-sm">${r.guest_name ? `<span class="badge bg-stone-100"><i class="fas fa-user mr-1"></i>${esc(r.guest_name)}</span>` : ''}<span class="badge bg-stone-100"><i class="fas fa-clock mr-1"></i>${fmtTime(r.created_at)}</span>
                    ${TablesView.orderAt(r.table_id) ? '<span class="badge bg-sky-50 text-sky-700">Ditambahkan ke order meja yang sedang terbuka</span>' : '<span class="badge bg-emerald-50 text-emerald-700">Order meja baru</span>'}</div>
                <div class="divide-y divide-stone-100 border border-stone-200 rounded-xl">${r.items.map(i => `<div class="p-3 flex gap-3"><b class="w-8">${i.qty}×</b><div class="flex-1"><div class="font-semibold">${esc(i.name)}</div>
                    ${i.mods.length ? `<div class="text-xs text-stone-500">${i.mods.map(m => esc(m.name)).join(', ')}</div>` : ''}${i.note ? `<div class="text-xs text-amber-700"><i class="fas fa-pen mr-1"></i>${esc(i.note)}</div>` : ''}</div><span class="text-sm">${rp(i.price * i.qty)}</span></div>`).join('')}</div>
                ${r.note ? `<div class="p-3 rounded-xl bg-amber-50 text-amber-900 text-sm"><i class="fas fa-comment mr-1"></i>${esc(r.note)}</div>` : ''}
                <div class="flex justify-between font-bold"><span>Perkiraan total</span><span>${rp(r.total)}</span></div>
                <p class="text-xs text-stone-500">Tamu sudah diberi tahu bahwa pembayaran dilakukan di kasir. Harga dihitung ulang saat diterima.</p></div>`,
            foot: `<div class="flex gap-2 w-full"><button id="qr-reject" class="btn-light flex-1"><i class="fas fa-xmark"></i>Tolak</button><button id="qr-accept" class="btn-primary flex-[2]"><i class="fas fa-check"></i>Terima & kirim ke dapur</button></div>`,
            onClose: () => { this.openId = null; }
        });
        $('#qr-accept').onclick = () => this.accept(r);
        $('#qr-reject').onclick = () => this.reject(r);
    },

    async accept(r) {
        if (this.busy) return;
        if (!POS.online) return errorDialog(new Error('Menerima pesanan QR butuh koneksi internet'));
        this.busy = true;
        const btn = $('#qr-accept'); if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>Memproses…'; }
        let claimed = null;
        const prev = { id: POS.currentId, draft: OrderView.draft };
        try {
            const res = await API.post(`/t/self-orders/${encodeURIComponent(r.id)}/accept`, {});
            claimed = res.item;
            const tb = POS.idx.table[claimed.table_id];
            if (!tb) throw new Error(`Meja ${claimed.table_name} belum ada di tablet ini. Buka menu → Sinkronisasi → Muat ulang data, lalu coba lagi.`);
            // Menu habis / tidak dijual lagi sejak tamu memesan → jangan diproses (kasir bisa menolak dengan alasan "Menu sedang habis")
            for (const it of claimed.items) {
                const m = POS.idx.menu[it.menu_id];
                if (!m) throw new Error(`Menu "${it.name}" tidak tersedia di tablet ini. Muat ulang data, atau tolak pesanan.`);
                if (m.sold_out) throw new Error(`${it.name} sedang habis. Tolak pesanan dengan alasan "Menu sedang habis" atau hubungi tamu.`);
            }
            const dine = POS.boot.channels.find(c => c.code === 'dine_in') || POS.boot.channels.find(c => c.type === 'dine_in');
            // Meja mungkin baru dibuka tablet lain: pakai versi server agar tidak membuka meja dua kali
            if (res.open_order && !POS.orders.has(res.open_order.id)) await POS.acceptServerOrder(res.open_order, false);
            let o = TablesView.orderAt(tb.id);
            if (o) POS.currentId = o.id;
            else {
                if (!dine) throw new Error('Channel Dine-in tidak aktif. Aktifkan di Back Office → Pengaturan.');
                POS.currentId = null;
                OrderView.draft = { channel: dine.code, table_id: tb.id, guests: 2, customer_name: claimed.guest_name || '', customer_id: null };
                o = await OrderView.ensureOrder();
            }
            const items = claimed.items.map(it => {
                const m = POS.idx.menu[it.menu_id];
                if (!m) throw new Error(`Menu "${it.name}" tidak tersedia di tablet ini. Muat ulang data lalu coba lagi.`);
                const mods = it.mods.map(md => {
                    const g = POS.idx.group[md.group_id], op = g && g.options.find(x => x.id === md.option_id);
                    if (!op) throw new Error(`Pilihan "${md.name}" untuk ${it.name} sudah berubah. Muat ulang data lalu coba lagi.`);
                    return { group: g.name, group_id: g.id, option_id: op.id, name: op.name, price: op.price };
                });
                return OrderView.itemOf(m, mods, it.qty, it.note);
            });
            await POS.exec('order.add_items', o.id, { items }, { render: false });
            const cur = POS.orders.get(o.id);
            await OrderView.send(cur, true);
            await API.post(`/t/self-orders/${encodeURIComponent(r.id)}/link`, { order_id: cur.id, order_no: cur.order_no }).catch(() => { });
            this.list = this.list.filter(x => x.id !== r.id);
            POS.closeModal();
            toast(`Pesanan QR Meja ${tb.name} diterima & dikirim ke dapur (${cur.order_no})`, 'success', 4000);
        } catch (e) {
            // Gagal setelah klaim → kembalikan ke antrean agar bisa diproses lagi
            if (claimed && !claimed.order_id) await API.post(`/t/self-orders/${encodeURIComponent(r.id)}/release`, {}).catch(() => { });
            errorDialog(e);
            this.load();
        } finally {
            this.busy = false;
            POS.currentId = prev.id; OrderView.draft = prev.draft;
            POS.renderAll();
            this.render();
        }
    },

    async reject(r) {
        const res = await SwalBase.fire({
            title: `Tolak pesanan Meja ${esc(r.table_name)}?`, input: 'select', inputValue: 'Menu sedang habis',
            inputOptions: { 'Menu sedang habis': 'Menu sedang habis', 'Meja tidak sesuai, silakan hubungi pelayan': 'Meja tidak sesuai', 'Pesanan ganda': 'Pesanan ganda', 'Dapur sudah tutup': 'Dapur sudah tutup', 'Silakan hubungi kasir/pelayan': 'Lainnya' },
            text: 'Alasan ditampilkan ke tamu.', showCancelButton: true, confirmButtonText: 'Tolak pesanan', confirmButtonColor: '#ef4444'
        });
        if (!res.isConfirmed) return this.popup(r);
        try {
            await API.post(`/t/self-orders/${encodeURIComponent(r.id)}/reject`, { reason: res.value });
            this.list = this.list.filter(x => x.id !== r.id);
            this.render();
            toast(`Pesanan QR Meja ${r.table_name} ditolak`, 'info');
        } catch (e) { errorDialog(e); this.load(); }
    }
};
