// Pesanan dari website di tablet kasir: siapkan buku, tandai siap/dikirim, serahkan ke pembeli.
// Konfirmasi uang masuk & pembatalan hanya untuk staf berizin refund (manajer) atau dari Back Office.
const WebOrders = {
    available() { return POS.outlet.has_books && POS.active('webshop') && POS.can('order'); },
    async open(q = '') {
        if (!POS.online) return errorDialog(new Error('Pesanan website butuh koneksi internet'));
        POS.modal({ title: 'Pesanan website', size: 'max-w-3xl', body: `<div class="flex gap-2 mb-3"><input id="wo-q" class="input" placeholder="Cari no. pesanan / nama / HP" value="${esc(q)}"><button id="wo-go" class="btn-light">Cari</button></div><div id="wo-body" class="py-10 text-center text-stone-400"><i class="fas fa-spinner fa-spin"></i></div>` });
        const find = () => this.open($('#wo-q').value.trim());
        $('#wo-go').onclick = find; $('#wo-q').onkeydown = e => { if (e.key === 'Enter') find(); };
        let items, shop;
        try { ({ items, shop } = await API.get(`/t/web-orders?status=${q ? 'all' : 'open'}&q=${encodeURIComponent(q)}`)); }
        catch (e) { const b = $('#wo-body'); if (b) b.innerHTML = `<div class="text-red-600 text-sm">${esc(e.message)}</div>`; return; }
        const body = $('#wo-body'); if (!body) return;
        const mgr = POS.can('refund');
        body.className = 'space-y-2';
        body.innerHTML = items.map(o => {
            const nx = WebOrder.next(o);
            return `<div class="p-3 rounded-xl border border-stone-200"><div class="flex flex-wrap items-start gap-2"><div class="flex-1 min-w-0"><div class="font-semibold">${esc(o.customer_name)} <span class="text-xs font-mono text-stone-500">${esc(o.doc_no)}</span> ${WebOrder.badge(o.status)}</div>
                <div class="text-xs text-stone-500">${esc(o.phone)} · ${o.delivery === 'ship' ? 'Kirim: ' + esc(WebOrder.address(o)) : 'Ambil di toko'}</div><div class="text-sm mt-1">${o.items.map(i => `${i.qty}× ${esc(i.name)}`).join('<br>')}</div>${o.note ? `<div class="text-xs mt-1 bg-stone-100 rounded-lg px-2 py-1">Catatan: ${esc(o.note)}</div>` : ''}</div><b>${rp(o.total)}</b></div>
                <div class="flex flex-wrap gap-2 mt-2"><a href="${esc(WebOrder.waText(o, shop))}" target="_blank" class="btn-light !py-1.5 text-xs"><i class="fab fa-whatsapp text-emerald-600"></i>Kabari</a>
                ${['waiting', 'verifying'].includes(o.status) ? (mgr ? `<button data-pay="${esc(o.id)}" class="btn-primary !py-1.5 text-xs ml-auto"><i class="fas fa-check"></i>Uang sudah masuk</button>` : '<span class="text-xs text-stone-500 self-center">Menunggu konfirmasi pembayaran oleh manajer</span>') : ''}
                ${nx ? `<button data-next="${esc(o.id)}" class="btn-primary !py-1.5 text-xs ml-auto"><i class="fas ${nx[2]}"></i>${nx[1]}</button>` : ''}</div></div>`;
        }).join('') || `<div class="py-12 text-center text-stone-400 text-sm">${q ? 'Tidak ditemukan' : 'Tidak ada pesanan website yang perlu ditangani'}</div>`;
        const get = id => items.find(o => o.id === id);
        const run = async (b, fn) => { b.disabled = true; try { await fn(); toast('Status diperbarui', 'success'); this.open(q); } catch (e) { b.disabled = false; errorDialog(e); } };
        $$('#wo-body [data-pay]').forEach(b => b.onclick = async () => { const o = get(b.dataset.pay); if (await confirmDialog(`${rp(o.total)} dari ${o.customer_name} sudah masuk ke rekening?`, 'Cek mutasi rekening dulu. Penjualan langsung tercatat setelah dikonfirmasi.', 'Uang sudah masuk')) run(b, () => API.post(`/t/web-orders/${o.id}/confirm`, {})); });
        $$('#wo-body [data-next]').forEach(b => b.onclick = async () => {
            const o = get(b.dataset.next), to = WebOrder.next(o)[0];
            if (to !== 'shipped') return run(b, () => API.post(`/t/web-orders/${o.id}/status`, { status: to }));
            const r = await SwalBase.fire({ title: 'Kirim ' + o.doc_no, html: `<label class="label text-left">Kurir</label><input id="wo-k" class="input mb-3" maxlength="60" value="${esc(o.courier || '')}"><label class="label text-left">Nomor resi</label><input id="wo-r" class="input" maxlength="60">`, showCancelButton: true, confirmButtonText: 'Sudah dikirim', focusConfirm: false, preConfirm: () => ({ courier: $('#wo-k').value.trim(), resi: $('#wo-r').value.trim() }) });
            if (r.isConfirmed) run(b, () => API.post(`/t/web-orders/${o.id}/status`, { status: 'shipped', ...r.value }));
        });
    },
    onNew(w) {
        if (!this.available() || Number(w.outlet_id) !== Number(POS.outlet.id)) return;
        if (w.status === 'paid') { POS.beep(); toast(`Pesanan website ${w.doc_no} sudah dibayar, siapkan bukunya`, 'success', 6000); }
        else if (w.status === 'verifying' && POS.can('refund')) toast(`Bukti transfer ${w.doc_no} perlu dicek`, 'info', 6000);
    }
};
