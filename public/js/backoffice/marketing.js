// Promo otomatis (jadwal, hari, minimal belanja, channel, outlet), Paket Promo (bundle menu) & pelanggan (poin loyalti)
const DAY_NAMES = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

BO.page('marketing', {
    title: 'Promo & Pelanggan',
    tab: 'promos',
    async render(view) {
        view.innerHTML = `<div class="flex flex-wrap items-center gap-2 mb-4"><div id="mk-tabs"></div><div id="mk-actions" class="ml-auto flex gap-2"></div></div><div id="mk-body"></div>`;
        BO.tabs($('#mk-tabs'), [['promos', 'Promo'], ['bundles', 'Paket Promo'], ['customers', 'Pelanggan']], this.tab, t => { this.tab = t; this.load(); });
        await this.load();
    },
    async load() {
        $('#mk-actions').innerHTML = '';
        const body = $('#mk-body');
        return this.tab === 'promos' ? this.promos(body) : this.tab === 'bundles' ? this.bundles(body) : this.customers(body);
    },

    /** Jadwal berlaku (hari, jam, outlet, channel, tanggal) → teks singkat */
    schedule(p) {
        return [
            p.days.length ? p.days.map(x => DAY_NAMES[x]).join(', ') : 'Setiap hari',
            p.start_time || p.end_time ? `${p.start_time || '00:00'}–${p.end_time || '23:59'}` : '',
            p.min_subtotal ? `min. ${rp(p.min_subtotal)}` : '',
            p.channels.length ? p.channels.map(c => BO.channelName(c)).join('/') : '',
            p.outlet_ids.length ? p.outlet_ids.map(id => BO.outletName(id)).join(', ') : 'Semua outlet',
            p.start_date || p.end_date ? `${p.start_date || '…'} s/d ${p.end_date || '…'}` : ''
        ].filter(Boolean).join(' · ');
    },
    scheduleFields(p) {
        return [
            { name: 'days', label: 'Hari berlaku (kosong = setiap hari)', type: 'checks', numeric: true, value: p.days, options: DAY_NAMES.map((n, i) => ({ value: i, label: n })) },
            { name: 'start_time', label: 'Jam mulai', type: 'time', value: p.start_time, col: 1 }, { name: 'end_time', label: 'Jam selesai', type: 'time', value: p.end_time, col: 1 },
            { name: 'start_date', label: 'Tanggal mulai', type: 'date', value: p.start_date, col: 1 }, { name: 'end_date', label: 'Tanggal selesai', type: 'date', value: p.end_date, col: 1 },
            { name: 'outlet_ids', label: 'Outlet (kosong = semua)', type: 'checks', numeric: true, value: p.outlet_ids, options: BO.outlets.map(o => ({ value: o.id, label: o.name })) },
            { name: 'channels', label: 'Channel (kosong = semua)', type: 'checks', value: p.channels, options: BO.meta.channels.map(c => ({ value: c.code, label: c.name })) }
        ];
    },

    async promos(body) {
        const d = await API.get('/t/promos');
        if (BO.isOwner) { $('#mk-actions').innerHTML = '<button id="pr-add" class="btn-primary"><i class="fas fa-plus"></i>Promo</button>'; $('#pr-add').onclick = () => this.editPromo(); }
        const desc = p => this.schedule(p);
        body.innerHTML = `<p class="text-sm text-stone-500 mb-3"><i class="fas fa-circle-info mr-1"></i>Promo "otomatis" langsung diterapkan kasir saat syarat terpenuhi (diskon terbesar dipilih). Promo manual dapat dipilih kasir dari daftar.</p>
            <div class="grid md:grid-cols-2 xl:grid-cols-3 gap-3">${d.items.map(p => `<div class="card p-4 ${p.is_active ? '' : 'opacity-50'}">
                <div class="flex items-start justify-between gap-2"><div><b>${esc(p.name)}</b><div class="text-2xl font-extrabold text-brand-600">${p.type === 'percent' ? p.value + '%' : rp(p.value)}</div></div>
                <div class="text-right">${p.auto_apply ? '<span class="badge bg-emerald-50 text-emerald-700">Otomatis</span>' : '<span class="badge bg-stone-100">Manual</span>'}${BO.isOwner ? `<button class="btn-light !py-1.5 ml-1" data-p="${p.id}"><i class="fas fa-pen"></i></button>` : ''}</div></div>
                <div class="text-xs text-stone-500 mt-2">${esc(desc(p))}</div></div>`).join('') || BO.empty('fa-tags', 'Belum ada promo')}</div>`;
        $$('[data-p]').forEach(b => b.onclick = () => this.editPromo(d.items.find(p => p.id === Number(b.dataset.p))));
    },
    editPromo(p) {
        p = p || { name: '', type: 'percent', value: 10, min_subtotal: 0, days: [], start_time: '', end_time: '', start_date: '', end_date: '', outlet_ids: [], channels: [], auto_apply: 1, is_active: 1 };
        BO.form({
            title: p.id ? 'Ubah Promo' : 'Promo Baru', size: 'max-w-2xl',
            fields: [
                { name: 'name', label: 'Nama promo', required: true, value: p.name, maxlength: 60, placeholder: 'mis. Happy Hour Kopi' },
                { name: 'type', label: 'Jenis', type: 'select', value: p.type, col: 1, options: [{ value: 'percent', label: 'Persen (%)' }, { value: 'amount', label: 'Nominal (Rp)' }] },
                { name: 'value', label: 'Nilai', type: 'number', min: 1, required: true, value: p.value, col: 1 },
                { name: 'min_subtotal', label: 'Minimal belanja', type: 'money', value: p.min_subtotal, col: 1 },
                { name: 'auto_apply', label: 'Terapkan otomatis', type: 'checkbox', value: p.auto_apply, col: 1 },
                ...this.scheduleFields(p),
                { name: 'is_active', label: 'Aktif', type: 'checkbox', value: p.is_active }
            ],
            extraButtons: p.id ? '<button type="button" id="pr-del" class="btn-danger mr-auto"><i class="fas fa-trash"></i></button>' : '',
            onSubmit: async d => { if (p.id) await API.patch('/t/promos/' + p.id, d); else await API.post('/t/promos', d); this.load(); }
        });
        const del = $('#pr-del');
        if (del) del.onclick = async () => { if (await confirmDialog('Hapus promo ini?', '', 'Hapus', true)) { await API.del('/t/promos/' + p.id); closeModal('bo-modal'); this.load(); } };
    },

    // ---------------------------------------------------------------- PAKET PROMO (bundle menu)
    /** Harga normal (isi tetap + pilihan wajib termurah, harga dasar menu) */
    normalPrice(b, menus) {
        const price = id => { const m = menus.find(x => x.id === Number(id)); return m ? m.price : 0; };
        let n = (b.items || []).reduce((s, it) => s + price(it.menu_id) * it.qty, 0);
        for (const c of b.choices || []) if (c.min > 0 && c.options.length) n += c.min * Math.min(...c.options.map(o => price(o.menu_id) * (o.qty || 1)));
        return n;
    },
    bundleText(b, menus) {
        const name = id => { const m = menus.find(x => x.id === Number(id)); return m ? m.name : '(menu dihapus)'; };
        return [...(b.items || []).map(it => (it.qty > 1 ? it.qty + '× ' : '') + name(it.menu_id)), ...(b.choices || []).map(c => `${c.name} (${c.options.map(o => name(o.menu_id)).join('/')})`)].join(' + ');
    },

    async bundles(body) {
        const [d, mn] = await Promise.all([API.get('/t/bundles'), API.get('/t/menus')]);
        const menus = mn.items;
        if (BO.isOwner) { $('#mk-actions').innerHTML = '<button id="bd-add" class="btn-primary"><i class="fas fa-plus"></i>Paket Promo</button>'; $('#bd-add').onclick = () => this.editBundle(null, menus); }
        const tid = BO.me.tenant.id;
        const inactive = b => [...b.bundle.items.map(i => i.menu_id), ...b.bundle.choices.flatMap(c => c.options.map(o => o.menu_id))].map(id => menus.find(m => m.id === id)).filter(m => !m || !m.is_active);
        body.innerHTML = `<p class="text-sm text-stone-500 mb-3"><i class="fas fa-circle-info mr-1"></i>Paket Promo = beberapa menu dijual dengan satu harga. Tampil di kasir & pesan QR pada kategori <b>Paket Promo</b> sesuai jadwal; isi paket dikirim ke dapur/bar masing-masing dan memotong stok sesuai resep tiap isi.</p>
            <div class="grid md:grid-cols-2 xl:grid-cols-3 gap-3">${d.items.map(p => {
                const normal = this.normalPrice(p.bundle, menus), off = inactive(p);
                return `<div class="card p-4 ${p.is_active ? '' : 'opacity-50'}">
                <div class="flex items-start gap-3">${p.image_id ? `<img src="${mediaSrc(BO.meta.media_url, tid, p.image_id)}" class="w-14 h-14 rounded-xl object-cover">` : '<div class="w-14 h-14 rounded-xl bg-brand-50 text-brand-500 grid place-items-center text-xl"><i class="fas fa-box-open"></i></div>'}
                <div class="flex-1 min-w-0"><b>${esc(p.name)}</b><div class="text-xl font-extrabold text-brand-600">${rp(p.price)}</div>
                ${normal > p.price ? `<div class="text-xs"><span class="line-through text-stone-400">${rp(normal)}</span> <span class="badge bg-emerald-50 text-emerald-700">Hemat ${rp(normal - p.price)}</span></div>` : ''}</div>
                ${BO.isOwner ? `<button class="btn-light !py-1.5" data-b="${p.id}"><i class="fas fa-pen"></i></button>` : ''}</div>
                <div class="text-sm text-stone-600 mt-2">${esc(this.bundleText(p.bundle, menus))}</div>
                <div class="text-xs text-stone-500 mt-1">${esc(this.schedule(p.bundle))}</div>
                ${off.length ? `<div class="text-xs text-red-600 mt-2"><i class="fas fa-triangle-exclamation mr-1"></i>Isi nonaktif: ${esc(off.map(m => m ? m.name : 'menu dihapus').join(', '))} — paket tidak tampil di kasir</div>` : ''}
                ${p.is_active ? '' : '<span class="badge bg-stone-100 mt-2">Nonaktif</span>'}</div>`;
            }).join('') || BO.empty('fa-box-open', 'Belum ada Paket Promo')}</div>`;
        $$('[data-b]').forEach(b => b.onclick = () => this.editBundle(d.items.find(p => p.id === Number(b.dataset.b)), menus));
    },

    editBundle(p, menus) {
        p = p || { name: '', description: '', price: 0, taxable: 1, is_active: 1, sort: 0, image_id: null, channel_prices: {}, bundle: { items: [], choices: [], days: [], start_time: '', end_time: '', start_date: '', end_date: '', outlet_ids: [], channels: [] } };
        const b = p.bundle;
        const active = menus.filter(m => m.is_active || [...b.items.map(i => i.menu_id), ...b.choices.flatMap(c => c.options.map(o => o.menu_id))].includes(m.id)).sort((x, y) => x.name.localeCompare(y.name));
        const opts = sel => `<option value="">— pilih menu —</option>${active.map(m => `<option value="${m.id}" ${m.id === Number(sel) ? 'selected' : ''}>${esc(m.name)} — ${rp(m.price)}${m.is_active ? '' : ' (nonaktif)'}</option>`).join('')}`;
        const itemRow = it => `<div class="flex gap-2 bi-row"><select class="input flex-1" data-menu>${opts(it && it.menu_id)}</select><input type="number" min="1" max="20" class="input !w-20" data-qty value="${it ? it.qty : 1}" title="Jumlah"><button type="button" class="btn-light" data-del><i class="fas fa-xmark"></i></button></div>`;
        const optRow = o => `<div class="flex gap-2 bc-opt"><select class="input flex-1" data-menu>${opts(o && o.menu_id)}</select><input type="number" min="1" max="20" class="input !w-16" data-qty value="${o ? o.qty : 1}" title="Jumlah"><div class="relative !w-32"><span class="absolute left-2 top-1/2 -translate-y-1/2 text-stone-400 text-xs">+Rp</span><input type="number" step="1" class="input pl-9" data-price value="${o ? o.price || 0 : 0}" title="Tambahan harga"></div><input type="hidden" data-id value="${esc(o ? o.id : '')}"><button type="button" class="btn-light" data-del><i class="fas fa-xmark"></i></button></div>`;
        const groupBox = c => `<div class="bc-group border border-stone-200 rounded-xl p-3 space-y-2">
            <div class="flex gap-2"><input class="input flex-1" data-name maxlength="60" placeholder="Nama pilihan, mis. Pilih minuman" value="${esc(c ? c.name : '')}">
            <label class="text-xs text-stone-500 flex items-center gap-1">Min<input type="number" min="0" max="15" class="input !w-16" data-min value="${c ? c.min : 1}"></label>
            <label class="text-xs text-stone-500 flex items-center gap-1">Maks<input type="number" min="1" max="15" class="input !w-16" data-max value="${c ? c.max : 1}"></label>
            <button type="button" class="btn-light" data-delg title="Hapus pilihan"><i class="fas fa-trash text-red-500"></i></button></div>
            <div class="space-y-2" data-opts>${(c ? c.options : [null]).map(optRow).join('')}</div>
            <button type="button" class="btn-light !py-1.5 text-xs" data-addopt><i class="fas fa-plus"></i>Menu pilihan</button></div>`;
        let imageId = p.image_id;
        const photo = `<label class="label">Foto (opsional)</label><div class="flex items-center gap-3"><div id="ph-prev" class="w-20 h-20 rounded-xl bg-stone-100 grid place-items-center overflow-hidden">${imageId ? `<img src="${mediaSrc(BO.meta.media_url, BO.me.tenant.id, imageId)}" class="w-full h-full object-cover">` : '<i class="fas fa-box-open text-stone-300 text-2xl"></i>'}</div>
            <div class="space-y-1"><input type="file" id="ph-file" accept="image/*" class="text-xs"><button type="button" id="ph-del" class="text-xs text-red-500 ${imageId ? '' : 'hidden'}">Hapus foto</button><p class="text-[11px] text-stone-400">Dikompres otomatis (WebP, maks. 600px)</p></div></div>`;
        const editor = `<label class="label">Isi tetap</label><p class="text-[11px] text-stone-400 mb-2">Selalu ada di paket, mis. 1× Burger + 1× Kentang.</p>
            <div id="bi-rows" class="space-y-2">${(b.items.length ? b.items : [null]).map(itemRow).join('')}</div>
            <button type="button" id="bi-add" class="btn-light mt-2 !py-1.5 text-xs"><i class="fas fa-plus"></i>Isi tetap</button>
            <label class="label mt-4">Pilihan (opsional)</label><p class="text-[11px] text-stone-400 mb-2">Tamu/kasir memilih isi, mis. "Pilih minuman": Es Teh / Es Jeruk (+Rp 3.000). Min 1 = wajib dipilih.</p>
            <div id="bc-groups" class="space-y-3">${b.choices.map(groupBox).join('')}</div>
            <button type="button" id="bc-add" class="btn-light mt-2 !py-1.5 text-xs"><i class="fas fa-plus"></i>Grup pilihan</button>
            <div id="bd-normal" class="mt-4 p-3 rounded-xl bg-stone-50 text-sm"></div>`;
        const chans = `<label class="label">Harga per channel (opsional)</label><p class="text-[11px] text-stone-400 mb-2">Kosong = harga paket (+ markup channel bila ada).</p><div class="grid grid-cols-2 gap-2">${BO.meta.channels.map(c => `<label class="text-xs text-stone-500">${esc(c.name)}<input type="number" min="0" step="1" class="input" data-chprice="${esc(c.code)}" value="${p.channel_prices[c.code] ?? ''}" placeholder="otomatis"></label>`).join('')}</div>`;
        const read = () => ({
            items: $$('#bi-rows .bi-row').map(r => ({ menu_id: Number(r.querySelector('[data-menu]').value), qty: Number(r.querySelector('[data-qty]').value) || 1 })).filter(x => x.menu_id),
            choices: $$('#bc-groups .bc-group').map(g => ({
                name: g.querySelector('[data-name]').value.trim(), min: Number(g.querySelector('[data-min]').value), max: Number(g.querySelector('[data-max]').value),
                options: $$('.bc-opt', g).map(r => ({ id: r.querySelector('[data-id]').value || undefined, menu_id: Number(r.querySelector('[data-menu]').value), qty: Number(r.querySelector('[data-qty]').value) || 1, price: Number(r.querySelector('[data-price]').value) || 0 })).filter(x => x.menu_id)
            }))
        });
        const form = BO.form({
            title: p.id ? 'Ubah Paket Promo' : 'Paket Promo Baru', size: 'max-w-3xl',
            fields: [
                { name: 'name', label: 'Nama paket', required: true, value: p.name, maxlength: 80, col: 1, placeholder: 'mis. Paket Hemat A' },
                { name: 'price', label: 'Harga paket', type: 'money', required: true, value: p.price, col: 1 },
                { name: 'description', label: 'Deskripsi (opsional)', type: 'textarea', value: p.description || '', rows: 2, help: 'Kosong = isi paket ditampilkan otomatis di halaman pesan QR' },
                { type: 'html', html: editor },
                { type: 'html', html: photo },
                { type: 'section', label: 'Jadwal berlaku' },
                ...this.scheduleFields(b),
                { type: 'html', html: chans },
                { name: 'sort', label: 'Urutan', type: 'number', value: p.sort, col: 1 },
                { name: 'taxable', label: 'Kena pajak', type: 'checkbox', value: p.taxable, col: 1 },
                { name: 'is_active', label: 'Aktif dijual', type: 'checkbox', value: p.is_active }
            ],
            extraButtons: p.id ? '<button type="button" id="bd-del" class="btn-danger mr-auto"><i class="fas fa-trash"></i></button>' : '',
            onSubmit: async d => {
                const isi = read();
                if (!isi.items.length && !isi.choices.some(c => c.min > 0)) throw new Error('Isi paket kosong: tambahkan isi tetap atau pilihan wajib');
                const channel_prices = Object.fromEntries($$('[data-chprice]').map(i => [i.dataset.chprice, i.value === '' ? null : Number(i.value)]));
                const body = { ...d, ...isi, image_id: imageId, channel_prices };
                if (p.id) await API.patch('/t/bundles/' + p.id, body); else await API.post('/t/bundles', body);
                toast('Paket Promo tersimpan', 'success');
                this.load();
            }
        });
        const normal = () => {
            const n = this.normalPrice(read(), menus), price = Number(form.elements.price.value) || 0;
            $('#bd-normal').innerHTML = n ? `Harga normal isi: <b>${rp(n)}</b>${n > price ? ` · pelanggan <b class="text-emerald-600">hemat ${rp(n - price)}</b>` : price > n ? ' · <span class="text-amber-600">harga paket lebih mahal dari harga normal</span>' : ''}` : 'Pilih isi paket untuk melihat harga normal.';
        };
        const wire = () => {
            $$('#bi-rows [data-del], #bc-groups .bc-opt [data-del]').forEach(x => x.onclick = () => { x.closest('.bi-row, .bc-opt').remove(); normal(); });
            $$('#bc-groups [data-delg]').forEach(x => x.onclick = () => { x.closest('.bc-group').remove(); normal(); });
            $$('#bc-groups [data-addopt]').forEach(x => x.onclick = () => { x.closest('.bc-group').querySelector('[data-opts]').insertAdjacentHTML('beforeend', optRow(null)); wire(); });
            $$('#bd-normal').length && normal();
        };
        $('#bi-add').onclick = () => { if ($$('#bi-rows .bi-row').length >= 10) return toast('Isi tetap maksimal 10 menu'); $('#bi-rows').insertAdjacentHTML('beforeend', itemRow(null)); wire(); };
        $('#bc-add').onclick = () => { if ($$('#bc-groups .bc-group').length >= 5) return toast('Pilihan maksimal 5 grup'); $('#bc-groups').insertAdjacentHTML('beforeend', groupBox(null)); wire(); };
        form.addEventListener('change', normal);
        form.elements.price.addEventListener('input', normal);
        wire();
        $('#ph-file').onchange = async e => {
            const f = e.target.files[0];
            if (!f) return;
            try {
                const img = await compressImage(f);
                if (img.size > 300000) throw new Error('Gambar masih terlalu besar setelah dikompres');
                const res = await API.post('/t/files', { mime: img.mime, data: img.data });
                imageId = res.id;
                $('#ph-prev').innerHTML = `<img src="${res.url}" class="w-full h-full object-cover">`;
                $('#ph-del').classList.remove('hidden');
            } catch (err) { errorDialog(err, 'Gagal unggah foto'); }
        };
        $('#ph-del').onclick = () => { imageId = null; $('#ph-prev').innerHTML = '<i class="fas fa-box-open text-stone-300 text-2xl"></i>'; $('#ph-del').classList.add('hidden'); };
        const del = $('#bd-del');
        if (del) del.onclick = async () => {
            if (!(await confirmDialog('Hapus Paket Promo ini?', 'Paket tidak tampil lagi di kasir & pesan QR. Riwayat penjualan tetap tersimpan.', 'Hapus', true))) return;
            await API.del('/t/bundles/' + p.id);
            closeModal('bo-modal'); toast('Paket Promo dihapus'); this.load();
        };
    },

    async customers(body) {
        $('#mk-actions').innerHTML = '<button id="cu-csv" class="btn-outline"><i class="fas fa-file-excel text-emerald-600"></i>Export Excel</button><button id="cu-add" class="btn-primary"><i class="fas fa-plus"></i>Pelanggan</button>';
        const loy = BO.meta.settings.loyalty;
        body.innerHTML = `<div class="flex gap-2 mb-3"><div class="relative flex-1"><i class="fas fa-search absolute left-3 top-1/2 -translate-y-1/2 text-stone-400"></i><input id="cu-q" placeholder="Cari nama / no. HP…" class="input pl-9"></div></div>
            <p class="text-sm text-stone-500 mb-3"><i class="fas fa-star text-amber-400 mr-1"></i>Program poin: ${loy.enabled ? `<b>aktif</b> — 1 poin setiap ${rp(loy.amount_per_point)}` : '<b>nonaktif</b> (atur di Pengaturan)'}</p>
            <div class="card overflow-hidden"><div class="overflow-x-auto"><table class="tbl whitespace-nowrap"><thead><tr><th>Nama</th><th>No. HP</th><th class="text-right">Kunjungan</th><th class="text-right">Total belanja</th><th class="text-right">Poin</th><th>Terakhir datang</th><th></th></tr></thead><tbody id="cu-rows"></tbody></table></div></div>`;
        let items = [];
        const draw = async () => {
            const q = $('#cu-q').value.trim();
            items = (await API.get('/t/customers' + (q ? '?q=' + encodeURIComponent(q) : ''))).items;
            $('#cu-rows').innerHTML = items.map(c => `<tr><td><b>${esc(c.name)}</b>${c.note ? `<div class="text-xs text-stone-400">${esc(c.note)}</div>` : ''}</td><td>${esc(c.phone)}</td><td class="text-right">${c.visits}</td><td class="text-right">${rp(c.total_spent)}</td><td class="text-right font-semibold">${c.points}</td><td>${timeAgo(c.last_visit_at)}</td>
                <td class="text-right"><button class="btn-light !py-1.5" data-c="${c.id}"><i class="fas fa-pen"></i></button></td></tr>`).join('') || '<tr><td colspan="7" class="text-center text-stone-400 py-8">Belum ada pelanggan</td></tr>';
            $$('[data-c]').forEach(b => b.onclick = () => edit(items.find(c => c.id === Number(b.dataset.c))));
        };
        const edit = c => {
            c = c || { name: '', phone: '', email: '', note: '' };
            BO.form({
                title: c.id ? 'Ubah Pelanggan' : 'Pelanggan Baru',
                fields: [{ name: 'name', label: 'Nama', required: true, value: c.name, maxlength: 80 }, { name: 'phone', label: 'No. HP', value: c.phone, col: 1 }, { name: 'email', label: 'Email', type: 'email', value: c.email, col: 1 }, { name: 'note', label: 'Catatan', type: 'textarea', value: c.note, rows: 2 }],
                extraButtons: c.id ? '<button type="button" id="cu-del" class="btn-danger mr-auto"><i class="fas fa-trash"></i></button>' : '',
                onSubmit: async f => { if (c.id) await API.patch('/t/customers/' + c.id, f); else await API.post('/t/customers', f); draw(); }
            });
            const del = $('#cu-del');
            if (del) del.onclick = async () => { if (await confirmDialog('Hapus pelanggan ' + c.name + '?', '', 'Hapus', true)) { await API.del('/t/customers/' + c.id); closeModal('bo-modal'); draw(); } };
        };
        $('#cu-add').onclick = () => edit();
        $('#cu-q').oninput = debounce(draw, 350);
        $('#cu-csv').onclick = () => XlsxReport.download('pelanggan.xlsx', {
            title: 'Daftar Pelanggan', meta: [`Usaha: ${BO.me.tenant.name}`],
            sheets: [{ name: 'Pelanggan', freezeCols: 1, rows: items, cols: [{ label: 'Nama', key: 'name' }, { label: 'No HP', key: 'phone' }, { label: 'Email', key: 'email' }, { label: 'Kunjungan', key: 'visits', type: 'int', sum: true }, { label: 'Total belanja', key: 'total_spent', type: 'money', sum: true }, { label: 'Poin', key: 'points', type: 'int', sum: true }] }]
        }).catch(errorDialog);
        await draw();
    }
});
