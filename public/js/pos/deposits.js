// Pre-order buku dengan DP & voucher / gift card dari kasir (butuh koneksi internet).
// DP & penjualan voucher = uang titipan pelanggan (bukan penjualan). Tunai masuk laci shift; saldo dipakai lewat
// metode bayar "DP Pre-order" / "Voucher" saat transaksi.
const Deposits = {
    tab: 'preorder',
    PO_STATUS: { open: ['Menunggu barang', 'bg-amber-50 text-amber-700'], ready: ['Sudah datang', 'bg-emerald-50 text-emerald-700'], done: ['Selesai', 'bg-stone-100'], cancelled: ['Batal', 'bg-red-50 text-red-600'] },

    available() { return (POS.outlet.has_books && POS.active('preorder')) || POS.active('giftcard'); },
    tabs() { return [...(POS.outlet.has_books && POS.active('preorder') ? [['preorder', 'Pre-order']] : []), ...(POS.active('giftcard') ? [['voucher', 'Voucher']] : [])]; },
    offNote: '<p class="text-xs text-amber-700 bg-amber-50 rounded-lg px-3 py-2 mb-2"><i class="fas fa-circle-info"></i> Fitur ini dimatikan admin — hanya untuk menyelesaikan saldo yang tersisa (diambil, dipakai bayar, atau dibatalkan).</p>',
    methods() { return POS.boot.payment_methods.filter(m => !m.system && !['compliment', 'ar', 'online'].includes(m.code)); },
    methodSelect(id) { return `<select id="${id}" class="input">${this.methods().map(m => `<option value="${esc(m.code)}">${esc(m.name)}</option>`).join('')}</select>`; },
    isCash(code) { return (POS.idx.method[code] || {}).type === 'cash'; },
    waLink(phone, text) {
        let p = String(phone || '').replace(/\D/g, '');
        if (p.startsWith('0')) p = '62' + p.slice(1);
        return `https://wa.me/${p}?text=${encodeURIComponent(text)}`;
    },

    open(tab) {
        if (!POS.online) return errorDialog(new Error('Pre-order & voucher butuh koneksi internet'));
        if (!POS.can('pay')) return toast('Anda tidak punya izin menerima pembayaran', 'error');
        const tabs = this.tabs();
        if (!tabs.length) return toast('Fitur pre-order & voucher tidak aktif');
        if (tab) this.tab = tab;
        if (!tabs.some(x => x[0] === this.tab)) this.tab = tabs[0][0];
        POS.modal({
            title: 'Pre-order & Voucher', size: 'max-w-3xl',
            body: `<div class="flex flex-wrap items-center gap-2 mb-3"><div class="inline-flex bg-stone-200/70 rounded-xl p-1">${tabs.map(([k, l]) => `<button data-dt="${k}" class="tab ${this.tab === k ? 'active' : ''}">${l}</button>`).join('')}</div><div id="dp-tools" class="ml-auto flex flex-wrap gap-2"></div></div><div id="dp-body" class="min-h-[320px]"></div>`
        });
        $$('#pos-modal [data-dt]').forEach(b => b.onclick = () => this.open(b.dataset.dt));
        this['tab_' + this.tab]().catch(e => { $('#dp-body').innerHTML = `<div class="text-red-600 text-sm">${esc(e.message)}</div>`; });
    },

    searchText(po) {
        const p = String(po.phone || '').replace(/\D/g, '');
        return [po.doc_no, po.customer_name, p, p.startsWith('62') ? '0' + p.slice(2) : '', ...po.items.map(i => `${i.title} ${i.author || ''}`)];
    },

    /** Saat bayar: pilih DP dari daftar pre-order aktif outlet ini (nama / HP / judul / nomor). Hasil: nomor PRE-… atau null. */
    async pick(order, used = []) {
        let all;
        try { all = (await API.get(`/t/preorders?status=active&outlet=${POS.outlet.id}`)).items; } catch (e) { errorDialog(e); return null; }
        const list = all.filter(po => po.balance > 0 && !used.includes(po.doc_no));
        const same = s => String(s || '').trim().toLowerCase();
        // Yang namanya atau judulnya sama dengan order ini tampil paling atas
        const titles = new Set(order.items.filter(i => i.status !== 'void').map(i => same(i.name)));
        const hit = po => (same(order.customer_name) && same(po.customer_name) === same(order.customer_name) ? 2 : 0) + (po.items.some(i => titles.has(same(i.title))) ? 1 : 0);
        list.sort((a, b) => hit(b) - hit(a));
        let shown = [];
        const r = await SwalBase.fire({
            titleText: 'Potong DP pre-order', showConfirmButton: false, showCancelButton: true, cancelButtonText: 'Tutup',
            html: `<input id="dk-q" class="input" autocomplete="off" placeholder="Cari nama, no. HP, judul, atau nomor"><div id="dk-list" class="mt-3 space-y-2 text-left max-h-[50vh] overflow-y-auto thin-scroll"></div>`,
            didOpen: () => {
                const inp = $('#dk-q'), box = $('#dk-list');
                const choose = no => Swal.close({ isConfirmed: true, value: no });
                const draw = () => {
                    const q = inp.value.trim();
                    shown = fuzzyFilter(list, q, po => this.searchText(po));
                    box.innerHTML = shown.slice(0, 50).map(po => `<button type="button" data-no="${esc(po.doc_no)}" class="w-full text-left p-3 rounded-xl border border-stone-200 hover:border-brand-500 flex items-start gap-3">
                        <span class="flex-1 min-w-0"><span class="block font-semibold text-stone-800">${esc(po.customer_name)}${hit(po) ? ' <span class="badge bg-emerald-50 text-emerald-700">Cocok</span>' : ''}</span>
                        <span class="block text-sm text-stone-600">${po.items.map(i => `${i.qty}× ${esc(i.title)}`).join(', ')}</span>
                        <span class="block text-xs text-stone-500">${esc(po.phone)} · ${esc(po.doc_no)}</span></span>
                        <span class="text-right shrink-0"><span class="block text-xs text-stone-500">Saldo DP</span><span class="block font-bold text-emerald-700">${rp(po.balance)}</span></span></button>`).join('')
                        + (shown.length > 50 ? `<p class="text-xs text-stone-500 text-center py-2">${shown.length - 50} lainnya. Ketik nama atau judul untuk mempersempit.</p>` : '')
                        + (shown.length ? '' : `<div class="py-6 text-center text-sm text-stone-500">${q ? 'Tidak ada DP yang cocok di outlet ini' : 'Belum ada DP aktif di outlet ini'}${q ? '<br><button type="button" id="dk-no" class="btn-light mt-3">Cek sebagai nomor pre-order</button>' : ''}</div>`);
                    $$('[data-no]', box).forEach(b => b.onclick = () => choose(b.dataset.no));
                    // Nomor yang sudah selesai / milik outlet lain: server memberi tahu alasannya
                    if ($('#dk-no')) $('#dk-no').onclick = () => choose(q);
                };
                inp.oninput = draw;
                // Enter hanya memilih bila hasilnya pasti satu (juga untuk scan nomor)
                inp.onkeydown = e => { if (e.key !== 'Enter') return; e.preventDefault(); e.stopPropagation(); if (inp.value.trim() && shown.length === 1) choose(shown[0].doc_no); };
                draw(); inp.focus();
            }
        });
        return r.isConfirmed ? r.value : null;
    },

    // ---------------------------------------------------------------- pre-order
    async tab_preorder(q = '') {
        const on = POS.has('preorder');
        $('#dp-tools').innerHTML = `<input id="dp-q" class="input !w-44" placeholder="Cari nama / HP / judul / no." value="${esc(q)}">${on ? '<button id="dp-new" class="btn-primary"><i class="fas fa-plus"></i>Pre-order baru</button>' : ''}`;
        if (on) $('#dp-new').onclick = () => this.newPreorder();
        const body = $('#dp-body');
        body.innerHTML = '<div class="py-10 text-center text-stone-400"><i class="fas fa-spinner fa-spin"></i></div>';
        const { items } = await API.get(`/t/preorders?status=active&outlet=${POS.outlet.id}`);
        const inp = $('#dp-q');
        if (!inp || !body.isConnected) return;
        inp.oninput = () => this.drawPreorders(items, inp.value.trim(), on);
        this.drawPreorders(items, inp.value.trim(), on);
    },

    drawPreorders(all, q, on) {
        const body = $('#dp-body'), items = fuzzyFilter(all, q, po => this.searchText(po));
        body.innerHTML = (on ? "" : this.offNote) + (items.length ? `<div class="space-y-2">${items.map(po => {
            const st = this.PO_STATUS[po.status];
            return `<div class="p-3 rounded-xl border border-stone-200"><div class="flex flex-wrap items-start gap-2">
                <div class="flex-1 min-w-0"><div class="font-semibold">${esc(po.customer_name)} <span class="text-xs font-mono text-stone-500">${esc(po.doc_no)}</span> <span class="badge ${st[1]}">${st[0]}</span></div>
                <div class="text-xs text-stone-500">${esc(po.phone)} · ${fmtDay(new Date(po.created_at).toISOString().slice(0, 10))}${po.due_date ? ' · perkiraan ' + fmtDay(po.due_date) : ''}</div>
                <div class="text-sm mt-1">${po.items.map(i => `${i.qty}× ${esc(i.title)}`).join(' · ')}</div></div>
                <div class="text-right"><div class="text-xs text-stone-500">Sisa DP</div><div class="font-bold text-emerald-700">${rp(po.balance)}</div>${po.total ? `<div class="text-[11px] text-stone-400">perkiraan ${rp(po.total)}</div>` : ''}</div></div>
                <div class="flex flex-wrap gap-2 mt-2">
                    ${po.status === 'open' ? `<button data-ready="${po.id}" class="btn-light !py-1.5 text-xs"><i class="fas fa-box-open"></i>Barang datang</button>` : `<a href="${this.waLink(po.phone, this.waText(po))}" target="_blank" class="btn-light !py-1.5 text-xs"><i class="fab fa-whatsapp text-emerald-600"></i>Kabari lagi</a>`}
                    ${POS.has('preorder') ? `<button data-dp="${po.id}" class="btn-light !py-1.5 text-xs"><i class="fas fa-plus"></i>Tambah DP</button>` : ''}
                    <button data-slip="${po.id}" class="btn-light !py-1.5 text-xs"><i class="fas fa-print"></i>Bukti</button>
                    ${po.used > 0 && po.balance > 0 ? `<button data-settle="${po.id}" class="btn-primary !py-1.5 text-xs ml-auto"><i class="fas fa-hand-holding-dollar"></i>Kembalikan sisa DP</button>` : `<button data-cancel="${po.id}" class="btn-light !py-1.5 text-xs text-red-600"><i class="fas fa-ban"></i>Batal</button>`}
                    <button data-pick="${po.id}" class="${po.used > 0 ? 'btn-light' : 'btn-primary ml-auto'} !py-1.5 text-xs"><i class="fas fa-bag-shopping"></i>${po.used > 0 ? 'Ambil lagi' : 'Diambil & bayar'}</button></div></div>`;
        }).join('')}</div>` : `<div class="py-12 text-center text-stone-400 text-sm">${q ? 'Tidak ditemukan' : 'Belum ada pre-order aktif di outlet ini'}</div>`);
        const find = id => items.find(x => x.id === id);
        $$('#dp-body [data-ready]').forEach(b => b.onclick = () => this.markReady(find(b.dataset.ready)));
        $$('#dp-body [data-dp]').forEach(b => b.onclick = () => this.addDeposit(find(b.dataset.dp)));
        $$('#dp-body [data-slip]').forEach(b => b.onclick = () => this.printPo(find(b.dataset.slip), 0));
        $$('#dp-body [data-cancel]').forEach(b => b.onclick = () => this.cancel(find(b.dataset.cancel)));
        $$('#dp-body [data-settle]').forEach(b => b.onclick = () => this.settle(find(b.dataset.settle), () => this.open('preorder')));
        $$('#dp-body [data-pick]').forEach(b => b.onclick = () => this.pickup(find(b.dataset.pick)));
    },

    waText(po) {
        return `Halo ${po.customer_name}, pesanan buku Anda di ${POS.boot.tenant.name} ${POS.outlet.name} (${po.doc_no}) sudah datang:\n${po.items.map(i => `- ${i.qty}x ${i.title}`).join('\n')}\n${po.balance ? `DP tersimpan ${rp(po.balance)}. ` : ''}Silakan diambil ya. Terima kasih!`;
    },

    newPreorder() {
        const rows = [{ title: '', author: '', isbn: '', qty: 1, price: '' }];
        const rowHtml = (r, i) => `<div class="grid grid-cols-12 gap-2 mb-2" data-row="${i}"><input data-f="title" class="input col-span-12 sm:col-span-5" placeholder="Judul buku *" value="${esc(r.title)}"><input data-f="author" class="input col-span-6 sm:col-span-3" placeholder="Pengarang/penerbit" value="${esc(r.author)}"><input data-f="qty" type="number" min="1" class="input col-span-2 sm:col-span-1" value="${r.qty}"><input data-f="price" type="number" min="0" class="input col-span-4 sm:col-span-3" placeholder="Perkiraan harga" value="${r.price}"></div>`;
        const draw = () => { $('#np-rows').innerHTML = rows.map(rowHtml).join(''); };
        const read = () => $$('#np-rows [data-row]').map(el => ({ title: $('[data-f=title]', el).value.trim(), author: $('[data-f=author]', el).value.trim(), qty: Number($('[data-f=qty]', el).value) || 1, price: Number($('[data-f=price]', el).value) || 0 }));
        POS.modal({
            title: 'Pre-order baru', size: 'max-w-2xl',
            body: `<div class="grid sm:grid-cols-2 gap-3"><div><label class="label">Nama pemesan *</label><input id="np-name" class="input" maxlength="80"></div><div><label class="label">No. HP/WA *</label><input id="np-phone" class="input" inputmode="tel" maxlength="30"></div></div>
                <label class="label mt-3">Buku yang dipesan</label><div id="np-rows"></div><button id="np-add" class="btn-light !py-1.5 text-xs"><i class="fas fa-plus"></i>Tambah judul</button>
                <div class="grid sm:grid-cols-3 gap-3 mt-3"><div><label class="label">Perkiraan datang</label><input id="np-due" type="date" class="input"></div><div><label class="label">DP diterima</label><input id="np-dp" type="number" min="0" class="input" value="0"></div><div><label class="label">Cara bayar DP</label>${this.methodSelect('np-method')}</div></div>
                <label class="label mt-3">Catatan</label><input id="np-note" class="input" maxlength="300" placeholder="mis. edisi hard cover">
                <p class="text-xs text-stone-500 mt-2">DP bukan penjualan: dicatat sebagai titipan pelanggan dan dipotong saat buku diambil (metode bayar <b>DP Pre-order</b>). Harga akhir mengikuti harga di katalog saat diambil.</p>`,
            foot: '<button data-back class="btn-light">Kembali</button><button id="np-save" class="btn-primary flex-1"><i class="fas fa-check"></i>Simpan pre-order</button>'
        });
        draw();
        $('#np-add').onclick = () => { rows.splice(0, rows.length, ...read(), { title: '', author: '', isbn: '', qty: 1, price: '' }); draw(); };
        $('#pos-modal [data-back]').onclick = () => this.open('preorder');
        $('#np-save').onclick = async () => {
            const items = read().filter(x => x.title);
            const body = { id: uuid(), customer_name: $('#np-name').value.trim(), phone: $('#np-phone').value.trim(), items, due_date: $('#np-due').value || null, deposit: Number($('#np-dp').value) || 0, method: $('#np-method').value, note: $('#np-note').value.trim(), shift_id: POS.shift ? POS.shift.id : null };
            if (!body.customer_name || !body.phone) return toast('Isi nama & no. HP pemesan', 'error');
            if (!items.length) return toast('Isi minimal satu judul', 'error');
            if (body.deposit && this.isCash(body.method) && !POS.shift) return Shift.openDialog();
            $('#np-save').disabled = true;
            try {
                const { item } = await API.post('/t/preorders', body);
                this.printPo(item, body.deposit, body.method);
                toast(`${item.doc_no} tersimpan`, 'success');
                this.open('preorder');
            } catch (e) { $('#np-save').disabled = false; errorDialog(e); }
        };
    },

    async askMoney(title, opts = {}) {
        const r = await SwalBase.fire({
            title, showCancelButton: true, confirmButtonText: opts.confirm || 'Simpan', focusConfirm: false,
            html: `${opts.note ? `<p class="text-sm text-stone-500 mb-3">${opts.note}</p>` : ''}<label class="label text-left">Nominal</label><input id="am-amt" type="number" min="0" class="input mb-3" value="${opts.value || ''}"><label class="label text-left">Cara bayar</label>${this.methodSelect('am-method')}`,
            preConfirm: () => { const amount = Number($('#am-amt').value) || 0; if (!amount) { Swal.showValidationMessage('Isi nominal'); return false; } return { amount, method: $('#am-method').value }; }
        });
        return r.isConfirmed ? r.value : null;
    },

    async addDeposit(po) {
        const v = await this.askMoney(`Tambah DP · ${po.doc_no}`, { note: `DP sekarang ${rp(po.deposit)}${po.total ? ` dari perkiraan ${rp(po.total)}` : ''}` });
        if (!v) return;
        if (this.isCash(v.method) && !POS.shift) return Shift.openDialog();
        try {
            const { item } = await API.post(`/t/preorders/${po.id}/deposit`, { id: uuid(), ...v, shift_id: POS.shift ? POS.shift.id : null });
            this.printPo(item, v.amount, v.method);
            toast('DP ditambahkan', 'success');
            this.open('preorder');
        } catch (e) { errorDialog(e); }
    },

    async markReady(po) {
        try {
            const { item } = await API.post(`/t/preorders/${po.id}/status`, { status: 'ready' });
            const r = await SwalBase.fire({ icon: 'success', title: 'Ditandai sudah datang', text: `Kabari ${po.customer_name} lewat WhatsApp?`, showCancelButton: true, confirmButtonText: 'Kirim WhatsApp', cancelButtonText: 'Nanti' });
            if (r.isConfirmed) window.open(this.waLink(item.phone, this.waText(item)), '_blank');
            this.open('preorder');
        } catch (e) { errorDialog(e); }
    },

    pickup(po) {
        POS.closeModal();
        OrderView.newOrder({ channel: POS.boot.channels.some(c => c.code === 'take_away') ? 'take_away' : undefined });
        OrderView.draft.customer_name = po.customer_name;
        infoDialog(`Pengambilan ${po.doc_no}`, `Scan buku yang diambil (${po.items.map(i => `${i.qty}× ${esc(i.title)}`).join(', ')}), lalu <b>Bayar</b> → pilih metode <b>DP Pre-order</b> dan ketuk <b>${esc(po.customer_name)}</b> (${esc(po.doc_no)}) di daftar. DP ${rp(po.balance)} otomatis dipotong; kekurangannya dibayar biasa. Kalau harganya lebih murah dari DP, tombol <b>Kembalikan sisa DP</b> muncul setelah pembayaran.`);
    },

    async cancel(po) {
        let ap = {};
        if (!POS.can('refund')) { ap = await POS.askApproval('refund', 'Persetujuan pembatalan'); if (!ap) return; }
        const r = await SwalBase.fire({
            title: `Batalkan ${po.doc_no}?`, showCancelButton: true, confirmButtonText: 'Batalkan pre-order', focusConfirm: false,
            html: `<label class="label text-left">Alasan</label><input id="pc-reason" class="input mb-3" maxlength="200" placeholder="mis. buku tidak tersedia di penerbit">
                ${po.balance > 0 ? `<label class="label text-left">DP ${rp(po.balance)}</label><select id="pc-mode" class="input mb-3"><option value="refund">Dikembalikan ke pelanggan</option><option value="forfeit">Hangus (sesuai kesepakatan)</option></select>
                <div id="pc-mbox"><label class="label text-left">Nominal dikembalikan</label><input id="pc-amt" type="number" min="1" max="${po.balance}" class="input" value="${po.balance}"><p class="text-xs text-stone-500 text-left mt-1 mb-3">Bila kurang dari ${rp(po.balance)}, selisihnya dicatat hangus.</p><label class="label text-left">Dikembalikan lewat</label>${this.methodSelect('pc-method')}</div>` : ''}`,
            didOpen: () => { const m = $('#pc-mode'); if (m) m.onchange = () => $('#pc-mbox').classList.toggle('hidden', m.value !== 'refund'); },
            preConfirm: () => { const reason = $('#pc-reason').value.trim(); if (!reason) { Swal.showValidationMessage('Alasan wajib'); return false; }
                const mode = $('#pc-mode') ? $('#pc-mode').value : 'refund', amount = $('#pc-amt') && mode === 'refund' ? Math.round(Number($('#pc-amt').value) || 0) : undefined;
                if (amount !== undefined && (amount < 1 || amount > po.balance)) { Swal.showValidationMessage(`Nominal harus Rp 1 sampai ${rp(po.balance)}`); return false; }
                return { reason, mode, amount, method: $('#pc-method') ? $('#pc-method').value : null }; }
        });
        if (!r.isConfirmed) return;
        const v = r.value;
        if (po.balance > 0 && v.mode === 'refund' && this.isCash(v.method) && !POS.shift) return Shift.openDialog();
        try {
            await API.post(`/t/preorders/${po.id}/cancel`, { ...v, shift_id: POS.shift ? POS.shift.id : null, ...(ap.staff_id ? { approval: { staff_id: ap.staff_id, pin: ap.pin } } : {}) });
            toast(po.balance > 0 ? (v.mode === 'refund' ? `Kembalikan ${rp(v.amount)} ke pelanggan` : 'DP hangus dicatat') : 'Pre-order dibatalkan', 'success', 5000);
            if (po.balance > 0 && v.mode === 'refund') this.printRefund(po, v.amount, v.method, { note: 'Batal: ' + v.reason, forfeit: po.balance - v.amount });
            this.open('preorder');
        } catch (e) { errorDialog(e); }
    },

    /** Buku sudah diambil, harganya lebih murah dari DP: kembalikan sisanya (tunai dari laci / non-tunai) dan selesaikan pre-order. */
    async settle(po, after) {
        if (!POS.online) return errorDialog(new Error('Pengembalian sisa DP butuh koneksi internet'));
        let ap = {};
        if (!POS.can('refund')) { ap = await POS.askApproval('refund', 'Persetujuan pengembalian DP'); if (!ap) return; }
        const r = await SwalBase.fire({
            title: `Kembalikan sisa DP ${rp(po.balance)}?`, showCancelButton: true, confirmButtonText: 'Kembalikan', cancelButtonText: 'Nanti', focusConfirm: false,
            html: `<p class="text-sm text-stone-500 mb-3">${esc(po.customer_name)} · ${esc(po.doc_no)}<br>DP ${rp(po.deposit)}, terpakai ${rp(po.used)}. Pre-order ditandai selesai.</p>${po.items.length > 1 ? `<p class="text-xs text-amber-700 bg-amber-50 rounded-lg px-3 py-2 mb-3 text-left">Pesanan ini berisi ${po.items.length} judul. Pastikan semuanya sudah diambil.</p>` : ''}<label class="label text-left">Dikembalikan lewat</label>${this.methodSelect('st-method')}`,
            didOpen: () => { const c = this.methods().find(m => m.type === 'cash'); if (c) $('#st-method').value = c.code; },
            preConfirm: () => ({ method: $('#st-method').value })
        });
        if (!r.isConfirmed) return;
        const method = r.value.method;
        if (this.isCash(method) && !POS.shift) return Shift.openDialog();
        try {
            const { amount } = await API.post(`/t/preorders/${po.id}/settle`, { id: uuid(), method, shift_id: POS.shift ? POS.shift.id : null, ...(ap.staff_id ? { approval: { staff_id: ap.staff_id, pin: ap.pin } } : {}) });
            toast(`Kembalikan ${rp(amount)} ke pelanggan`, 'success', 5000);
            this.printRefund(po, amount, method, { note: 'Harga buku lebih rendah dari DP' });
            if (after) after();
        } catch (e) { errorDialog(e); }
    },

    /** Setelah bayar dengan DP: tawarkan pengembalian bila DP lebih besar dari belanja. */
    async offerSettle(order, box) {
        const p = (order.payments || []).find(x => x.method === 'deposit' && x.ref);
        if (!p || !POS.online) return;
        try {
            const { item: po } = await API.get('/t/deposits/lookup?kind=deposit&code=' + encodeURIComponent(p.ref));
            if (!(po.balance > 0) || !['open', 'ready'].includes(po.status) || !box.isConnected) return;
            box.innerHTML = `<div class="mt-4 p-3 rounded-xl bg-amber-50 text-amber-900 text-sm w-full"><div>Sisa DP ${esc(po.doc_no)}</div><div class="text-xl font-extrabold">${rp(po.balance)}</div><button class="btn-primary w-full mt-2"><i class="fas fa-hand-holding-dollar"></i>Kembalikan sisa DP</button>${po.items.length > 1 ? '<div class="text-xs mt-2">Masih ada judul yang belum diambil? Biarkan, DP tetap tersimpan.</div>' : ''}</div>`;
            $('button', box).onclick = () => this.settle(po, () => { box.innerHTML = '<div class="mt-4 text-sm text-emerald-700"><i class="fas fa-check mr-1"></i>Sisa DP sudah dikembalikan</div>'; });
        } catch { /* tetap bisa dikembalikan dari daftar pre-order */ }
    },

    /** Bukti pengembalian DP dengan kolom tanda tangan. */
    printRefund(po, amount, method, { note = '', forfeit = 0 } = {}) {
        const L = this.head('BUKTI PENGEMBALIAN DP');
        L.push({ t: 'row', l: 'No.', r: po.doc_no }, { t: 'row', l: 'Pemesan', r: po.customer_name }, { t: 'row', l: 'HP', r: po.phone }, { t: 'row', l: 'Waktu', r: fmtDateTime(Date.now()) }, { t: 'row', l: 'Kasir', r: POS.staff.name }, { t: 'hr' });
        L.push({ t: 'row', l: 'DP diterima', r: rp(po.deposit) });
        if (po.used) L.push({ t: 'row', l: 'Terpakai belanja', r: rp(po.used) });
        if (forfeit) L.push({ t: 'row', l: 'Hangus', r: rp(forfeit) });
        L.push({ t: 'row', l: `Dikembalikan (${(POS.idx.method[method] || {}).name || method})`, r: rp(amount), bold: true });
        if (note) L.push({ t: 'text', s: note });
        L.push({ t: 'hr' }, { t: 'row', l: 'Penerima', r: 'Kasir' }, { t: 'feed' }, { t: 'feed' }, { t: 'row', l: '(..............)', r: '(..............)' }, { t: 'feed' });
        Printer.print({ label: 'Pengembalian DP ' + po.doc_no, lines: L, drawer: this.isCash(method) }).catch(e => toast('Gagal cetak: ' + e.message, 'error'));
    },

    /** Bukti pre-order (struk). paid = DP yang baru diterima. */
    printPo(po, paid, method) {
        const L = this.head('BUKTI PRE-ORDER');
        L.push({ t: 'row', l: 'No.', r: po.doc_no }, { t: 'row', l: 'Pemesan', r: po.customer_name }, { t: 'row', l: 'HP', r: po.phone }, { t: 'row', l: 'Waktu', r: fmtDateTime(Date.now()) }, { t: 'row', l: 'Kasir', r: POS.staff.name }, { t: 'hr' });
        for (const i of po.items) L.push({ t: 'row', l: `${i.qty}x ${i.title}`, r: i.price ? rp(i.price * i.qty).replace('Rp ', '') : '-' });
        L.push({ t: 'hr' });
        if (po.total) L.push({ t: 'row', l: 'Perkiraan total', r: rp(po.total) });
        if (paid) L.push({ t: 'row', l: 'DP diterima' + (method ? ` (${(POS.idx.method[method] || {}).name || method})` : ''), r: rp(paid), bold: true });
        L.push({ t: 'row', l: 'Total DP tersimpan', r: rp(po.balance), bold: true });
        if (po.due_date) L.push({ t: 'row', l: 'Perkiraan datang', r: fmtDay(po.due_date) });
        L.push({ t: 'text', s: 'Tunjukkan bukti ini saat mengambil.', align: 'center' }, { t: 'text', s: 'Harga akhir mengikuti harga saat diambil.', align: 'center' }, { t: 'feed' });
        Printer.print({ label: 'Pre-order ' + po.doc_no, lines: L, drawer: !!paid && this.isCash(method) }).catch(e => toast('Gagal cetak: ' + e.message, 'error'));
    },

    head(title) {
        return [{ t: 'text', s: POS.boot.tenant.name, align: 'center', bold: true }, { t: 'text', s: POS.outlet.name, align: 'center' }, { t: 'hr' }, { t: 'text', s: title, align: 'center', bold: true }];
    },

    // ---------------------------------------------------------------- voucher / gift card
    async tab_voucher() {
        const on = POS.has('giftcard');
        $('#dp-tools').innerHTML = `<button id="dv-check" class="btn-light"><i class="fas fa-magnifying-glass"></i>Cek saldo</button>${on ? '<button id="dv-sell" class="btn-primary"><i class="fas fa-plus"></i>Jual voucher</button>' : ''}`;
        $('#dv-check').onclick = () => this.checkVoucher();
        if (on) $('#dv-sell').onclick = () => this.sellVoucher();
        const { items } = await API.get('/t/gift-cards?status=active');
        const mine = items.slice(0, 50);
        $('#dp-body').innerHTML = `${on ? '' : this.offNote}<p class="text-xs text-stone-500 mb-2">Voucher aktif terbaru. Voucher dipakai lewat metode bayar <b>Voucher</b> (saldo bisa dipakai bertahap). Voucher promo gratis dibuat dari Back Office.</p>
            ${mine.length ? `<div class="divide-y divide-stone-100">${mine.map(g => `<div class="py-2 flex items-center gap-3 text-sm"><span class="font-mono font-semibold">${esc(g.code_fmt)}</span><span class="badge ${g.kind === 'promo' ? 'bg-violet-50 text-violet-700' : 'bg-sky-50 text-sky-700'}">${g.kind === 'promo' ? 'Promo' : 'Gift card'}</span><span class="flex-1 truncate text-stone-500">${esc(g.customer_name || '')}${g.expires_on ? ' · s/d ' + fmtDay(g.expires_on) : ''}</span><b>${rp(g.balance)}</b></div>`).join('')}</div>` : '<div class="py-12 text-center text-stone-400 text-sm">Belum ada voucher aktif</div>'}`;
    },

    async checkVoucher() {
        const code = await promptDialog('Cek saldo voucher', { label: 'Kode voucher', confirm: 'Cek', validate: v => !v.trim() && 'Isi kode' });
        if (!code) return;
        try {
            const { item: g } = await API.get('/t/deposits/lookup?kind=voucher&code=' + encodeURIComponent(code.trim()));
            infoDialog(g.code_fmt, `<div class="text-3xl font-extrabold ${g.status === 'active' && !g.expired ? 'text-emerald-600' : 'text-stone-400'}">${rp(g.balance)}</div><div class="text-sm text-stone-500 mt-1">dari ${rp(g.amount)} · ${g.kind === 'promo' ? 'voucher promo' : 'gift card'}${g.customer_name ? ' · ' + esc(g.customer_name) : ''}</div>
                ${g.status !== 'active' ? '<div class="text-red-600 mt-2">Dibatalkan</div>' : g.expired ? `<div class="text-red-600 mt-2">Kedaluwarsa sejak ${fmtDay(g.expires_on)}</div>` : g.expires_on ? `<div class="text-xs mt-2">Berlaku s/d ${fmtDay(g.expires_on)}</div>` : ''}`);
        } catch (e) { errorDialog(e); }
    },

    async sellVoucher() {
        const exp = new Date(); exp.setFullYear(exp.getFullYear() + 1);
        const r = await SwalBase.fire({
            title: 'Jual voucher / gift card', showCancelButton: true, confirmButtonText: 'Terima uang & terbitkan', focusConfirm: false,
            html: `<label class="label text-left">Nilai voucher</label><input id="sv-amt" type="number" min="1000" class="input mb-2"><div class="grid grid-cols-4 gap-2 mb-3">${[50000, 100000, 200000, 500000].map(v => `<button type="button" data-v="${v}" class="py-2 rounded-xl bg-brand-50 text-brand-700 text-sm font-semibold">${rp(v).replace('Rp ', '')}</button>`).join('')}</div>
                <div class="grid grid-cols-2 gap-3 mb-3"><div><label class="label text-left">Untuk / pembeli</label><input id="sv-name" class="input" maxlength="80"></div><div><label class="label text-left">No. HP</label><input id="sv-phone" class="input" maxlength="30"></div></div>
                <div class="grid grid-cols-2 gap-3"><div><label class="label text-left">Berlaku sampai</label><input id="sv-exp" type="date" class="input" value="${exp.toISOString().slice(0, 10)}"></div><div><label class="label text-left">Cara bayar</label>${this.methodSelect('sv-method')}</div></div>`,
            didOpen: () => $$('.swal2-html-container [data-v]').forEach(b => b.onclick = () => { $('#sv-amt').value = b.dataset.v; }),
            preConfirm: () => {
                const amount = Number($('#sv-amt').value) || 0;
                if (amount < 1000) { Swal.showValidationMessage('Isi nilai voucher'); return false; }
                return { amount, customer_name: $('#sv-name').value.trim(), phone: $('#sv-phone').value.trim(), expires_on: $('#sv-exp').value || null, method: $('#sv-method').value };
            }
        });
        if (!r.isConfirmed) return;
        if (this.isCash(r.value.method) && !POS.shift) return Shift.openDialog();
        try {
            const { items } = await API.post('/t/gift-cards', { id: uuid(), kind: 'gift', ...r.value, shift_id: POS.shift ? POS.shift.id : null });
            const g = items[0];
            const L = this.head('VOUCHER BELANJA');
            L.push({ t: 'text', s: rp(g.amount), align: 'center', bold: true }, { t: 'text', s: 'Kode:', align: 'center' }, { t: 'text', s: g.code_fmt, align: 'center', bold: true });
            if (g.customer_name) L.push({ t: 'row', l: 'Untuk', r: g.customer_name });
            if (g.expires_on) L.push({ t: 'row', l: 'Berlaku s/d', r: fmtDay(g.expires_on) });
            L.push({ t: 'row', l: 'Diterbitkan', r: fmtDateTime(Date.now()) }, { t: 'hr' }, { t: 'text', s: 'Berlaku di semua outlet. Saldo bisa dipakai bertahap, tidak bisa diuangkan.', align: 'center' }, { t: 'feed' });
            Printer.print({ label: 'Voucher ' + g.code_fmt, lines: L, drawer: this.isCash(r.value.method) }).catch(e => toast('Gagal cetak: ' + e.message, 'error'));
            infoDialog('Voucher terbit', `<div class="text-sm text-stone-500">Kode voucher</div><div class="font-mono text-2xl font-bold tracking-wider select-all mt-1">${esc(g.code_fmt)}</div><div class="text-3xl font-extrabold text-emerald-600 mt-2">${rp(g.amount)}</div>`, 'success');
            this.open('voucher');
        } catch (e) { errorDialog(e); }
    }
};
