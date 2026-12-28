// Pre-order (DP) & voucher / gift card: ringkasan titipan pelanggan (kewajiban), daftar pre-order & voucher,
// voucher promo gratis, pembatalan (DP/voucher dikembalikan non-tunai atau hangus).
const DEP_TYPE = { in: 'Uang diterima', redeem: 'Dipakai bayar', restore: 'Kembali (refund order)', refund: 'Dikembalikan', forfeit: 'DP hangus', void: 'Voucher dibatalkan', promo: 'Voucher promo terbit' };
const PO_ST = { open: ['Menunggu barang', 'bg-amber-50 text-amber-700'], ready: ['Sudah datang', 'bg-emerald-50 text-emerald-700'], done: ['Selesai', 'bg-stone-100'], cancelled: ['Batal', 'bg-red-50 text-red-600'] };

BO.page('deposits', {
    title: 'Pre-order & Voucher',
    tab: 'summary', poStatus: 'active', gcStatus: 'active',
    async render(view) {
        BO.filters({ outlet: 'multi', date: true, onChange: () => this.load() });
        view.innerHTML = `<div class="flex flex-wrap items-center gap-2 mb-4"><div id="d-tabs"></div><div id="d-actions" class="ml-auto flex flex-wrap gap-2"></div></div><div id="d-body"></div>`;
        const tabs = [['summary', 'Ringkasan'], ...(BO.active('preorder') ? [['preorder', 'Pre-order']] : []), ...(BO.active('giftcard') ? [['voucher', 'Voucher']] : [])];
        if (!tabs.some(t => t[0] === this.tab)) this.tab = 'summary';
        BO.tabs($('#d-tabs'), tabs, this.tab, t => { this.tab = t; this.load(); });
        await this.load();
    },
    async load() {
        $('#d-actions').innerHTML = '';
        const body = $('#d-body');
        body.innerHTML = '<div class="py-16 text-center text-stone-400"><i class="fas fa-spinner fa-spin text-2xl"></i></div>';
        try { await this['tab_' + this.tab](body); } catch (e) { body.innerHTML = `<div class="card p-6 text-red-600">${esc(e.message)}</div>`; }
    },
    methods() { return BO.meta.payment_methods.filter(m => !m.system && m.type !== 'cash' && !['compliment', 'ar'].includes(m.code)); },

    async tab_summary(body) {
        const d = await API.get('/t/deposits/summary?' + BO.qs());
        const sum = (kind, type) => (d.periods.find(p => p.kind === kind && p.type === type) || { amount: 0 }).amount;
        const liability = d.gift.active + d.preorder.balance;
        body.innerHTML = `<div class="grid grid-cols-2 2xl:grid-cols-4 gap-4 mb-4">
                ${BO.kpi('Titipan pelanggan', rp(liability), 'saldo voucher aktif + DP pre-order', 'fa-vault')}
                ${BO.kpi('DP pre-order tersimpan', rp(d.preorder.balance), `${d.preorder.n} pesanan aktif · ${d.preorder.ready} sudah datang`, 'fa-clipboard-list')}
                ${BO.kpi('Saldo voucher aktif', rp(d.gift.active), `${d.gift.cards} voucher · promo ${rp(d.gift.promo_balance)}`, 'fa-ticket')}
                ${BO.kpi('Voucher kedaluwarsa', rp(d.gift.expired), 'saldo tidak bisa dipakai lagi', 'fa-hourglass-end', 'text-stone-500')}</div>
            <div class="card p-4 mb-4"><h3 class="font-bold mb-2">${esc(BO.rangeLabel())} · ${esc(BO.outletLabel())}</h3><div class="overflow-x-auto"><table class="tbl"><thead><tr><th></th><th class="text-right">Pre-order (DP)</th><th class="text-right">Voucher</th></tr></thead><tbody>
                <tr><td>Uang diterima (bukan penjualan)</td><td class="text-right">${rp(sum('preorder', 'in'))}</td><td class="text-right">${rp(sum('gift', 'in'))}</td></tr>
                <tr><td>Voucher promo diterbitkan (gratis)</td><td class="text-right">-</td><td class="text-right">${rp(sum('gift', 'promo'))}</td></tr>
                <tr><td>Dipakai bayar (masuk penjualan)</td><td class="text-right">${rp(sum('preorder', 'redeem') - sum('preorder', 'restore'))}</td><td class="text-right">${rp(sum('gift', 'redeem') - sum('gift', 'restore'))}</td></tr>
                <tr><td>Dikembalikan ke pelanggan</td><td class="text-right">${rp(sum('preorder', 'refund'))}</td><td class="text-right">${rp(sum('gift', 'refund'))}</td></tr>
                <tr><td>DP hangus / voucher dibatalkan (pendapatan lain-lain)</td><td class="text-right">${rp(sum('preorder', 'forfeit'))}</td><td class="text-right">${rp(sum('gift', 'void'))}</td></tr>
            </tbody></table></div>
            <p class="text-xs text-stone-500 mt-2">DP & penjualan voucher adalah uang titipan pelanggan, tidak masuk penjualan/laba sampai dipakai bayar. Pemakaian voucher <b>promo</b> tercatat sebagai pembayaran "Voucher" dan menjadi potongan pendapatan di Laba-Rugi. Tunai DP/voucher ikut dihitung di kas seharusnya shift kasir.</p></div>
            <div class="card overflow-hidden"><div class="px-4 pt-4 font-bold">Mutasi</div><div class="overflow-x-auto"><table class="tbl"><thead><tr><th>Waktu</th><th>Jenis</th><th>No./kode</th><th>Pelanggan</th><th>Mutasi</th><th>Cara bayar</th><th class="text-right">Nominal</th><th>Oleh</th></tr></thead><tbody>
            ${d.moves.map(m => `<tr><td class="whitespace-nowrap text-xs">${fmtDateTime(m.created_at)}</td><td>${m.kind === 'gift' ? 'Voucher' : 'Pre-order'}</td><td class="font-mono text-xs">${esc(m.label || '')}</td><td>${esc(m.customer || '')}</td><td>${DEP_TYPE[m.type] || m.type}${m.order_no ? ` <span class="text-xs text-stone-400">${esc(m.order_no)}</span>` : ''}</td><td class="text-xs">${esc((BO.meta.payment_methods.find(x => x.code === m.method) || {}).name || '')}</td><td class="text-right whitespace-nowrap ${['redeem', 'refund'].includes(m.type) ? 'text-red-600' : ''}">${['redeem', 'refund'].includes(m.type) ? '−' : ''}${rp(m.amount)}</td><td class="text-xs">${esc(m.by_name || '')}</td></tr>`).join('') || '<tr><td colspan="8" class="text-center text-stone-400 py-6">Belum ada mutasi di periode ini</td></tr>'}
            </tbody></table></div></div>`;
    },

    // ---------------------------------------------------------------- pre-order
    async tab_preorder(body) {
        $('#d-actions').innerHTML = `<select id="dp-st" class="input !w-auto">${[['active', 'Aktif'], ['ready', 'Sudah datang'], ['open', 'Menunggu barang'], ['done', 'Selesai'], ['cancelled', 'Batal'], ['all', 'Semua']].map(([k, l]) => `<option value="${k}" ${this.poStatus === k ? 'selected' : ''}>${l}</option>`).join('')}</select><input id="dp-q" class="input !w-48" placeholder="Cari nama / no. / judul">`;
        $('#dp-st').onchange = e => { this.poStatus = e.target.value; this.load(); };
        $('#dp-q').onkeydown = e => { if (e.key === 'Enter') this.loadPo(body, e.target.value.trim()); };
        await this.loadPo(body);
    },
    async loadPo(body, q = '') {
        const outlet = BO.outletIds.length === 1 ? BO.outletIds[0] : '';
        const { items } = await API.get(`/t/preorders?status=${this.poStatus}${outlet ? '&outlet=' + outlet : ''}${q ? '&q=' + encodeURIComponent(q) : ''}`);
        body.innerHTML = `<div class="card overflow-hidden"><div class="overflow-x-auto"><table class="tbl"><thead><tr><th>No.</th><th>Pemesan</th><th>Buku</th><th>Outlet</th><th>Status</th><th class="text-right">DP tersimpan</th><th></th></tr></thead><tbody>
            ${items.map(po => `<tr><td class="font-mono text-xs whitespace-nowrap">${esc(po.doc_no)}<div class="text-stone-400">${fmtDateTime(po.created_at)}</div></td><td class="min-w-[140px]"><b>${esc(po.customer_name)}</b><div class="text-xs text-stone-500">${esc(po.phone)}</div></td>
                <td class="text-sm min-w-[220px]">${po.items.map(i => `${i.qty}× ${esc(i.title)}`).join("<br>")}${po.note ? `<div class="text-xs text-stone-400">${esc(po.note)}</div>` : ''}</td><td class="text-xs">${esc(BO.outletName(po.outlet_id))}</td>
                <td><span class="badge whitespace-nowrap ${PO_ST[po.status][1]}">${PO_ST[po.status][0]}</span>${po.due_date ? `<div class="text-xs text-stone-400">perkiraan ${fmtDay(po.due_date)}</div>` : ''}${po.order_no ? `<div class="text-xs text-stone-400">${esc(po.order_no)}</div>` : ''}${po.cancel_reason ? `<div class="text-xs text-stone-400">${po.cancel_mode === 'forfeit' ? 'DP hangus' : po.cancel_mode === 'refund' ? 'DP dikembalikan' : ''} · ${esc(po.cancel_reason)}</div>` : ''}</td>
                <td class="text-right whitespace-nowrap"><b>${rp(po.balance)}</b><div class="text-xs text-stone-400">dari ${rp(po.deposit)}</div></td>
                <td class="whitespace-nowrap">${['open', 'ready'].includes(po.status) ? `${po.status === 'open' ? `<button data-ready="${po.id}" class="btn-light !py-1 text-xs" title="Barang datang"><i class="fas fa-box-open"></i></button>` : ''}${po.balance === 0 ? `<button data-done="${po.id}" class="btn-light !py-1 text-xs" title="Tandai selesai"><i class="fas fa-check"></i></button>` : ''}${po.used > 0 && po.balance > 0 ? `<button data-settle="${po.id}" class="btn-light !py-1 text-xs"><i class="fas fa-hand-holding-dollar"></i>Kembalikan sisa DP</button>` : ''}<button data-cancel="${po.id}" class="btn-light !py-1 text-xs text-red-600" title="Batalkan"><i class="fas fa-ban"></i></button>` : ''}</td></tr>`).join('') || '<tr><td colspan="7" class="text-center text-stone-400 py-8">Tidak ada pre-order</td></tr>'}
            </tbody></table></div></div><p class="text-xs text-stone-500 mt-2">Pre-order baru, tambah DP & pengambilan dilakukan di kasir (tablet) → Order → <b>Pre-order & Voucher</b>.</p>`;
        const find = id => items.find(x => x.id === id);
        $$('#d-body [data-ready]').forEach(b => b.onclick = () => this.poStatusSet(find(b.dataset.ready), 'ready'));
        $$('#d-body [data-done]').forEach(b => b.onclick = () => this.poStatusSet(find(b.dataset.done), 'done'));
        $$('#d-body [data-settle]').forEach(b => b.onclick = () => this.settlePo(find(b.dataset.settle)));
        $$('#d-body [data-cancel]').forEach(b => b.onclick = () => this.cancelPo(find(b.dataset.cancel)));
    },
    async poStatusSet(po, status) {
        try { await API.post(`/t/preorders/${po.id}/status`, { status }); toast(status === 'ready' ? 'Ditandai sudah datang — kabari pelanggan dari kasir/WA' : 'Pre-order selesai', 'success'); this.load(); } catch (e) { errorDialog(e); }
    },
    /** Buku sudah diambil, DP lebih besar dari harganya: kembalikan sisanya (non-tunai) */
    settlePo(po) {
        BO.form({
            title: `Kembalikan sisa DP ${po.doc_no}`,
            fields: [
                { type: 'html', html: `<p class="text-sm">Sisa DP <b>${rp(po.balance)}</b> (DP ${rp(po.deposit)}, terpakai ${rp(po.used)}). Pre-order ditandai selesai.</p>` },
                { name: 'method', label: 'Dikembalikan lewat', type: 'select', options: this.methods().map(x => ({ value: x.code, label: x.name })), help: 'Pengembalian tunai dilakukan dari kasir (tablet) agar tercatat di laci shift.' }
            ],
            submitText: 'Kembalikan',
            onSubmit: async f => { await API.post(`/t/preorders/${po.id}/settle`, { ...f, id: uuid() }); toast('Sisa DP dicatat kembali ke pelanggan', 'success'); this.load(); }
        });
    },
    cancelPo(po) {
        const m = this.methods();
        BO.form({
            title: `Batalkan ${po.doc_no}`,
            fields: [
                { name: 'reason', label: 'Alasan', required: true, maxlength: 200 },
                ...(po.balance > 0 ? [
                    { name: 'mode', label: `DP ${rp(po.balance)}`, type: 'select', options: [{ value: 'refund', label: 'Dikembalikan (non-tunai, mis. transfer)' }, { value: 'forfeit', label: 'Hangus (sesuai kesepakatan)' }], value: 'refund' },
                    { name: 'amount', label: 'Nominal dikembalikan', type: 'number', min: 1, max: po.balance, value: po.balance, help: 'Bila kurang dari DP, selisihnya dicatat hangus. Diabaikan bila memilih Hangus.' },
                    { name: 'method', label: 'Dikembalikan lewat', type: 'select', options: m.map(x => ({ value: x.code, label: x.name })), help: 'Pengembalian tunai dilakukan dari kasir (tablet) agar tercatat di laci shift.' }
                ] : [])
            ],
            submitText: 'Batalkan pre-order',
            onSubmit: async f => { await API.post(`/t/preorders/${po.id}/cancel`, f); toast('Pre-order dibatalkan', 'success'); this.load(); }
        });
    },

    // ---------------------------------------------------------------- voucher
    async tab_voucher(body) {
        $('#d-actions').innerHTML = `<select id="dv-st" class="input !w-auto">${[['active', 'Aktif (ada saldo)'], ['empty', 'Habis terpakai'], ['void', 'Dibatalkan'], ['all', 'Semua']].map(([k, l]) => `<option value="${k}" ${this.gcStatus === k ? 'selected' : ''}>${l}</option>`).join('')}</select><input id="dv-q" class="input !w-44" placeholder="Cari kode / nama">
            ${BO.has('giftcard') ? '<button id="dv-promo" class="btn-light"><i class="fas fa-bullhorn"></i>Voucher promo</button><button id="dv-sell" class="btn-primary"><i class="fas fa-plus"></i>Gift card (non-tunai)</button>' : '<span class="text-xs text-amber-700 bg-amber-50 rounded-lg px-2 py-1">Fitur dimatikan admin — hanya menyelesaikan voucher yang tersisa</span>'}`;
        $('#dv-st').onchange = e => { this.gcStatus = e.target.value; this.load(); };
        $('#dv-q').onkeydown = e => { if (e.key === 'Enter') this.loadGc(body, e.target.value.trim()); };
        if (BO.has('giftcard')) { $('#dv-promo').onclick = () => this.issue('promo'); $('#dv-sell').onclick = () => this.issue('gift'); }
        await this.loadGc(body);
    },
    async loadGc(body, q = '') {
        const { items } = await API.get(`/t/gift-cards?status=${this.gcStatus}${q ? '&q=' + encodeURIComponent(q) : ''}`);
        this.gcItems = items;
        body.innerHTML = `<div class="card overflow-hidden"><div class="overflow-x-auto"><table class="tbl"><thead><tr><th>Kode</th><th>Jenis</th><th>Untuk</th><th>Berlaku s/d</th><th class="text-right">Nilai</th><th class="text-right">Saldo</th><th>Diterbitkan</th><th></th></tr></thead><tbody>
            ${items.map(g => `<tr class="${g.status !== 'active' ? 'opacity-60' : ''}"><td class="font-mono font-semibold whitespace-nowrap">${esc(g.code_fmt)}</td><td><span class="badge ${g.kind === 'promo' ? 'bg-violet-50 text-violet-700' : 'bg-sky-50 text-sky-700'}">${g.kind === 'promo' ? 'Promo' : 'Gift card'}</span></td>
                <td class="min-w-[150px]">${esc(g.customer_name || "-")}<div class="text-xs text-stone-500">${esc(g.phone || '')}</div></td><td class="whitespace-nowrap ${g.expired ? 'text-red-600' : ''}">${g.expires_on ? fmtDay(g.expires_on) : '-'}</td>
                <td class="text-right whitespace-nowrap">${rp(g.amount)}</td><td class="text-right whitespace-nowrap font-semibold">${g.status === 'active' ? rp(g.balance) : 'Batal'}</td><td class="text-xs">${fmtDateTime(g.created_at)}<div class="text-stone-400">${esc(BO.outletName(g.outlet_id) || '')} · ${esc(g.by_name || '')}</div></td>
                <td>${g.status === 'active' && g.balance > 0 ? `<button data-void="${esc(g.code)}" class="btn-light !py-1 text-xs text-red-600" title="Batalkan"><i class="fas fa-ban"></i></button>` : ''}</td></tr>`).join('') || '<tr><td colspan="8" class="text-center text-stone-400 py-8">Tidak ada voucher</td></tr>'}
            </tbody></table></div></div><p class="text-xs text-stone-500 mt-2">Gift card tunai dijual dari kasir (tablet) → Order → <b>Pre-order & Voucher</b>. Kode berupa 12 karakter acak; pelanggan membayar dengan metode <b>Voucher</b>.</p>`;
        $$('#d-body [data-void]').forEach(b => b.onclick = () => this.voidGc(items.find(g => g.code === b.dataset.void)));
    },
    issue(kind) {
        const exp = new Date(); exp.setMonth(exp.getMonth() + (kind === 'promo' ? 3 : 12));
        const outlets = BO.outlets.filter(o => o.is_active);
        BO.form({
            title: kind === 'promo' ? 'Voucher promo (gratis)' : 'Jual gift card (non-tunai)',
            fields: [
                { name: 'amount', label: 'Nilai per voucher', type: 'money', required: true, col: 1 },
                ...(kind === 'promo' ? [{ name: 'count', label: 'Jumlah voucher', type: 'number', min: 1, max: 200, value: 1, col: 1 }] : [{ name: 'method', label: 'Dibayar lewat', type: 'select', options: this.methods().map(x => ({ value: x.code, label: x.name })), col: 1 }]),
                { name: 'outlet_id', label: 'Outlet penerbit', type: 'select', options: outlets.map(o => ({ value: o.id, label: o.name })), col: 1 },
                { name: 'expires_on', label: 'Berlaku sampai', type: 'date', value: exp.toISOString().slice(0, 10), col: 1 },
                { name: 'customer_name', label: kind === 'promo' ? 'Untuk (opsional, mis. nama event)' : 'Untuk / pembeli', maxlength: 80, col: 1 },
                { name: 'phone', label: 'No. HP', maxlength: 30, col: 1 },
                { name: 'note', label: 'Catatan', maxlength: 200 }
            ],
            submitText: 'Terbitkan',
            onSubmit: async f => {
                const r = await API.post('/t/gift-cards', { ...f, kind, id: uuid() });
                this.load();
                this.showCodes(r.items);
            }
        });
    },
    showCodes(items) {
        setTimeout(() => BO.modal({
            title: `${items.length} voucher terbit`,
            body: `<p class="text-sm text-stone-500 mb-2">Bagikan kode ini ke pelanggan. Kode juga bisa dilihat lagi di daftar voucher.</p><div class="grid sm:grid-cols-2 gap-2">${items.map(g => `<div class="p-3 rounded-xl border border-stone-200"><div class="font-mono font-bold tracking-wider select-all">${esc(g.code_fmt)}</div><div class="text-sm">${rp(g.amount)}${g.expires_on ? ' · s/d ' + fmtDay(g.expires_on) : ''}</div></div>`).join('')}</div>
                <textarea class="input mt-3 font-mono text-xs" rows="3" readonly>${items.map(g => g.code_fmt).join('\n')}</textarea>`
        }), 250);
    },
    voidGc(g) {
        BO.form({
            title: `Batalkan voucher ${g.code_fmt}`,
            fields: [
                { name: 'reason', label: 'Alasan', required: true, maxlength: 200 },
                ...(g.kind === 'gift' ? [{ name: 'refund', label: `Kembalikan sisa saldo ${rp(g.balance)} ke pelanggan (non-tunai)`, type: 'checkbox', value: 0 },
                    { name: 'method', label: 'Dikembalikan lewat', type: 'select', options: this.methods().map(x => ({ value: x.code, label: x.name })), help: 'Tanpa centang: sisa saldo hangus (pendapatan lain-lain).' }] : [])
            ],
            submitText: 'Batalkan voucher',
            onSubmit: async f => { await API.post(`/t/gift-cards/${g.code}/void`, f); toast('Voucher dibatalkan', 'success'); this.load(); }
        });
    }
});
