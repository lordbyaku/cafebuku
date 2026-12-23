// Toko online: pesanan dari website (cek bukti transfer → siapkan → siap diambil/dikirim → selesai) & pengaturan toko.
BO.page('webshop', {
    title: 'Toko Online',
    tab: 'orders', status: 'open',
    async render(view) {
        view.innerHTML = '<div class="flex flex-wrap items-center gap-2 mb-4"><div id="w-tabs"></div><div id="w-tools" class="ml-auto flex flex-wrap gap-2"></div></div><div id="w-body"></div>';
        const tabs = [['orders', 'Pesanan'], ...(BO.isOwner && BO.has('webshop') ? [['look', 'Tampilan website'], ['config', 'Pengaturan toko']] : [])];
        if (!tabs.some(t => t[0] === this.tab)) this.tab = 'orders';
        BO.tabs($('#w-tabs'), tabs, this.tab, t => { this.tab = t; this.load(); });
        const live = BO.live(() => { if (this.tab === 'orders') this.orders(); }, 5000);
        BO.on('web.order', live); BO.on('web.updated', live);
        await this.load();
    },
    async load() {
        $('#w-tools').innerHTML = '';
        try { await this[this.tab](); } catch (e) { $('#w-body').innerHTML = `<div class="card p-6 text-red-600">${esc(e.message)}</div>`; }
    },
    shop() { return (this.cfg && this.cfg.name) || BO.meta.tenant.name; },

    // ---------------------------------------------------------------- pesanan
    async orders() {
        if (!this.cfg) { const r = await API.get('/t/web-shop/config'); this.cfg = r.config; this.site = r.site_url; }
        if (!$('#w-q')) {
            $('#w-tools').innerHTML = `<select id="w-st" class="input !w-auto">${[['open', 'Perlu ditangani'], ['unpaid', 'Menunggu pembayaran'], ['process', 'Disiapkan'], ['sent', 'Siap diambil / dikirim'], ['done', 'Selesai'], ['cancelled', 'Batal & tidak dibayar'], ['all', 'Semua']].map(([k, l]) => `<option value="${k}" ${this.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select><input id="w-q" class="input !w-52" placeholder="Cari no. / nama / HP">`;
            $('#w-st').onchange = e => { this.status = e.target.value; this.orders(); };
            $('#w-q').onkeydown = e => { if (e.key === 'Enter') this.orders(); };
        }
        const { items, counts } = await API.get(`/t/web-orders?status=${this.status}&q=${encodeURIComponent($('#w-q').value.trim())}`);
        if (this.tab !== 'orders') return;
        const n = k => counts[k] || 0;
        const body = $('#w-body');
        body.innerHTML = `${this.cfg.open ? '' : `<div class="mb-4 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-4 py-2"><i class="fas fa-circle-info mr-1"></i>Website belum menerima pesanan. ${BO.isOwner ? 'Lengkapi lalu buka di tab <b>Pengaturan toko</b>.' : 'Pemilik bisa membukanya di Pengaturan toko.'}</div>`}
            <div class="grid grid-cols-2 xl:grid-cols-4 gap-4 mb-4">${BO.kpi('Cek bukti transfer', n('verifying'), 'cocokkan dengan mutasi rekening', 'fa-magnifying-glass-dollar', n('verifying') ? 'text-amber-600' : '')}${BO.kpi('Perlu disiapkan', n('paid') + n('packing'), 'sudah dibayar', 'fa-box-open', n('paid') ? 'text-sky-700' : '')}${BO.kpi('Siap diambil / dikirim', n('ready') + n('shipped'), 'menunggu selesai', 'fa-truck')}${BO.kpi('Belum dibayar', n('waiting'), 'stok ditahan sampai batas waktu', 'fa-hourglass-half')}</div>
            <div class="card overflow-hidden"><div class="overflow-x-auto"><table class="tbl"><thead><tr><th>Pesanan</th><th>Pembeli</th><th>Buku</th><th>Cara terima</th><th class="text-right">Total</th><th>Status</th><th></th></tr></thead><tbody>
            ${items.map(o => `<tr class="cursor-pointer hover:bg-stone-50" data-o="${esc(o.id)}"><td class="font-mono text-xs whitespace-nowrap">${esc(o.doc_no)}<div class="text-stone-400">${fmtDateTime(o.created_at)}</div></td><td class="min-w-[140px]"><b>${esc(o.customer_name)}</b><div class="text-xs text-stone-500">${esc(o.phone)}</div></td>
                <td class="text-sm min-w-[200px]">${o.items.slice(0, 3).map(i => `${i.qty}× ${esc(i.name)}`).join('<br>')}${o.items.length > 3 ? `<div class="text-xs text-stone-400">+${o.items.length - 3} judul lain</div>` : ''}</td><td class="text-sm">${o.delivery === 'ship' ? `Kirim<div class="text-xs text-stone-500">${esc(o.address ? o.address.city : '')}</div>` : 'Ambil di toko'}</td>
                <td class="text-right whitespace-nowrap font-semibold">${rp(o.total)}</td><td>${WebOrder.badge(o.status)}${o.status === 'waiting' ? `<div class="text-xs text-stone-400">s/d ${fmtDateTime(o.expires_at)}</div>` : ''}</td><td><button class="btn-light !py-1 text-xs">Buka</button></td></tr>`).join('') || `<tr><td colspan="7" class="text-center text-stone-400 py-10">${this.status === 'open' ? 'Tidak ada pesanan yang perlu ditangani' : 'Tidak ada pesanan'}</td></tr>`}
            </tbody></table></div></div>`;
        $$('[data-o]', body).forEach(r => r.onclick = () => this.detail(r.dataset.o));
    },

    async detail(id) {
        let o;
        try { o = (await API.get('/t/web-orders/' + id)).item; } catch (e) { return errorDialog(e); }
        const line = (k, v) => (v ? `<div class="flex justify-between gap-3 py-1"><span class="text-stone-500">${k}</span><span class="text-right">${v}</span></div>` : '');
        $('#bo-drawer-title').textContent = o.doc_no;
        $('#bo-drawer-body').innerHTML = `<div class="flex items-center gap-2 mb-3">${WebOrder.badge(o.status)}<span class="text-xs text-stone-500">${fmtDateTime(o.created_at)}</span></div>
            ${o.status === 'verifying' ? `<div class="p-3 rounded-xl bg-amber-50 text-amber-900 mb-3"><b>Cek mutasi rekening dulu.</b> Uang ${rp(o.total)} harus benar-benar masuk; foto bukti saja bisa dipalsukan.</div>` : ''}
            ${o.proof_id ? '<div id="w-proof" class="mb-3 rounded-xl border border-stone-200 min-h-[120px] flex items-center justify-center text-stone-400"><i class="fas fa-spinner fa-spin"></i></div>' : ''}
            <div class="card p-3 mb-3"><b>${esc(o.customer_name)}</b><div>${esc(o.phone)}${o.email ? ' · ' + esc(o.email) : ''}</div>${o.delivery === 'ship' ? `<div class="mt-2">${esc(WebOrder.address(o))}</div>` : '<div class="mt-2">Ambil di toko</div>'}${o.note ? `<div class="mt-2 p-2 rounded-lg bg-stone-100">Catatan: ${esc(o.note)}</div>` : ''}</div>
            <div class="card p-3 mb-3">${o.items.map(i => `<div class="flex justify-between gap-3 py-1"><span>${i.qty}× ${esc(i.name)}${i.barcode ? `<div class="text-xs text-stone-400 font-mono">${esc(i.barcode)}</div>` : ''}</span><span class="whitespace-nowrap">${rp(i.qty * i.price)}</span></div>`).join('')}<div class="border-t border-stone-200 mt-2 pt-2">${line('Subtotal', rp(o.subtotal))}${o.tax ? line('Pajak', rp(o.tax)) : ''}${o.delivery === 'ship' ? line(`Ongkir (${Math.max(1, Math.ceil(o.weight / 1000))} kg)`, rp(o.shipping)) : ''}${line('<b class="text-stone-900">Total</b>', `<b>${rp(o.total)}</b>`)}</div></div>
            <div class="card p-3">${line('Pembayaran', WebOrder.PAY[o.pay_method])}${line('Dibayar', o.paid_at ? fmtDateTime(o.paid_at) : '')}${line('Dikonfirmasi oleh', esc(o.confirmed_by || ''))}${line('No. referensi', esc(o.pay_ref || ''))}${line('Kurir', esc(o.delivery === 'ship' ? o.courier || '' : ''))}${line('Resi', esc(o.resi || ''))}${line('Alasan batal', esc(o.cancel_reason || ''))}${line('Selesai', o.done_at ? fmtDateTime(o.done_at) : '')}</div>`;
        const nx = WebOrder.next(o), foot = $('#bo-drawer-foot');
        foot.className = 'p-4 border-t border-stone-200 flex flex-wrap gap-2';
        foot.innerHTML = `${['verifying', 'waiting', 'expired'].includes(o.status) ? '<button data-a="confirm" class="btn-primary"><i class="fas fa-check"></i>Uang sudah masuk</button>' : ''}${o.status === 'verifying' ? '<button data-a="reject" class="btn-light">Tolak bukti</button>' : ''}${nx ? `<button data-a="next" class="btn-primary"><i class="fas ${nx[2]}"></i>${nx[1]}</button>` : ''}${o.status === 'shipped' ? '<button data-a="resi" class="btn-light">Ubah resi</button>' : ''}
            <a class="btn-light" target="_blank" rel="noopener" href="${esc(WebOrder.waText(o, this.shop()))}"><i class="fab fa-whatsapp text-emerald-600"></i>Kabari</a>${o.order_id || o.delivery === 'ship' ? '<button data-a="print" class="btn-light"><i class="fas fa-print"></i>Label</button>' : ''}
            ${['waiting', 'verifying', 'paid', 'packing', 'ready', 'shipped', 'done'].includes(o.status) ? `<button data-a="cancel" class="btn-light text-red-600">${o.order_id ? 'Batal & refund' : 'Batalkan'}</button>` : ''}`;
        $('#bo-drawer').classList.remove('hidden');
        if (o.proof_id) API.get(`/t/web-orders/${o.id}/proof`).then(b => {
            const u = URL.createObjectURL(b), el = $('#w-proof');
            if (!el) return URL.revokeObjectURL(u);
            el.innerHTML = `<a href="${u}" target="_blank" title="Buka ukuran penuh"><img src="${u}" alt="Bukti transfer" class="max-h-96 rounded-xl"></a>`;
        }).catch(e => { const el = $('#w-proof'); if (el) el.textContent = e.message; });
        const done = msg => { toast(msg, 'success'); this.detail(o.id); this.orders(); };
        const act = { confirm: () => this.confirm(o, done), reject: () => this.reject(o, done), next: () => this.step(o, nx[0], done), resi: () => this.step(o, 'shipped', done), print: () => this.label(o), cancel: () => this.cancel(o, done) };
        $$('[data-a]', foot).forEach(b => b.onclick = () => act[b.dataset.a]());
    },
    confirm(o, done) {
        BO.form({
            title: `Pembayaran ${o.doc_no}`, submitText: 'Uang sudah masuk',
            fields: [{ type: 'html', html: `<p class="text-sm">Pastikan <b>${rp(o.total)}</b> dari ${esc(o.customer_name)} sudah masuk ke rekening. Setelah dikonfirmasi, penjualan tercatat di laporan dan stok dipotong.</p>` }, { name: 'ref', label: 'Catatan mutasi (opsional)', maxlength: 60, placeholder: 'mis. BCA 22/12 14:05' }],
            onSubmit: async f => { await API.post(`/t/web-orders/${o.id}/confirm`, f); done('Pembayaran diterima. Siapkan bukunya.'); }
        });
    },
    reject(o, done) {
        BO.form({
            title: 'Tolak bukti transfer', submitText: 'Tolak bukti',
            fields: [{ name: 'reason', label: 'Alasan (dilihat pembeli)', required: true, maxlength: 200, placeholder: 'mis. Uang belum masuk, atau nominal kurang Rp10.000' }],
            onSubmit: async f => { await API.post(`/t/web-orders/${o.id}/reject-proof`, f); done('Pembeli diminta mengirim ulang bukti'); }
        });
    },
    async step(o, to, done) {
        if (to === 'shipped') return BO.form({
            title: 'Kirim ' + o.doc_no, submitText: 'Simpan',
            fields: [{ name: 'courier', label: 'Kurir', required: true, maxlength: 60, value: o.courier || '' }, { name: 'resi', label: 'Nomor resi', maxlength: 60, value: o.resi || '', help: 'Tampil di halaman lacak pembeli' }],
            onSubmit: async f => { await API.post(`/t/web-orders/${o.id}/status`, { status: 'shipped', ...f }); done('Tersimpan. Kabari pembeli lewat WhatsApp.'); }
        });
        try { await API.post(`/t/web-orders/${o.id}/status`, { status: to }); done(to === 'ready' ? 'Siap diambil. Kabari pembeli lewat WhatsApp.' : 'Status diperbarui'); } catch (e) { errorDialog(e); }
    },
    cancel(o, done) {
        BO.form({
            title: `Batalkan ${o.doc_no}`, submitText: o.order_id ? 'Batalkan & catat refund' : 'Batalkan pesanan',
            fields: [{ type: 'html', html: `<p class="text-sm">${o.order_id ? `Pesanan ini sudah dibayar. Penjualan dibatalkan di laporan dan buku kembali ke stok. <b>Transfer balik ${rp(o.total)} ke pembeli dilakukan sendiri</b> dari rekening toko${o.pay_method === 'gateway' ? ' atau lewat dashboard Midtrans' : ''}.` : 'Buku yang ditahan akan dilepas dan bisa dijual lagi.'}</p>` }, { name: 'reason', label: 'Alasan (dilihat pembeli)', required: true, maxlength: 120 }],
            onSubmit: async f => { await API.post(`/t/web-orders/${o.id}/cancel`, f); done('Pesanan dibatalkan'); }
        });
    },
    label(o) {
        const c = this.cfg, w = window.open('', '_blank', 'width=520,height=700');
        if (!w) return toast('Izinkan pop-up untuk mencetak', 'error');
        w.document.write(`<!doctype html><title>${esc(o.doc_no)}</title><style>body{font:14px/1.45 system-ui,sans-serif;margin:14px;max-width:420px}h1{font-size:18px;margin:0 0 8px}hr{border:0;border-top:1px dashed #000;margin:10px 0}td{padding:2px 8px 2px 0;vertical-align:top}</style><h1>${esc(o.doc_no)}</h1><b>Kepada</b><br><b>${esc(o.customer_name)}</b><br>${esc(o.phone)}<br>${o.delivery === 'ship' ? esc(WebOrder.address(o)) : 'AMBIL DI TOKO'}<hr><b>Dari</b><br>${esc(c.name)}<br>${esc(c.wa || '')}<br>${esc(c.address || '')}<hr><table>${o.items.map(i => `<tr><td>${i.qty}×</td><td>${esc(i.name)}<br><small>${esc(i.barcode || '')}</small></td></tr>`).join('')}</table>${o.note ? `<hr>Catatan: ${esc(o.note)}` : ''}${o.courier && o.delivery === 'ship' ? `<hr>${esc(o.courier)} ${esc(o.resi || '')}` : ''}`);
        w.document.close(); w.focus(); setTimeout(() => w.print(), 250);
    },

    // ---------------------------------------------------------------- tampilan website
    // Isian disimpan di this.lk (draf) sampai tombol Simpan ditekan, jadi tidak hilang saat pindah tab.
    async look() {
        const r = await API.get('/t/web-shop/look');
        if (!this.lk) this.lk = this.lookDraft(r);
        const L = this.lk, body = $('#w-body'), src = id => mediaSrc(BO.meta.media_url, BO.me.tenant.id, id);
        const dirty = (on = true) => { L.dirty = on; const s = $('#wl-state'); if (s) s.textContent = on ? 'Ada perubahan yang belum disimpan' : 'Semua perubahan tersimpan'; };
        const text = (k, label, max, ph) => `<div><label class="label" for="wl-${k}">${label}</label><input id="wl-${k}" data-l="${k}" class="input" maxlength="${max}" value="${esc(L[k])}" placeholder="${esc(ph)}"></div>`;
        const site = r.site_url;
        body.innerHTML = `<div class="grid xl:grid-cols-2 gap-4 items-start">
            <section class="card p-4 space-y-3"><h3 class="font-bold">Tema warna</h3><div class="grid grid-cols-2 sm:grid-cols-3 gap-2" role="radiogroup" aria-label="Tema warna">${r.themes.map(x => `<label class="cursor-pointer"><input type="radio" name="wl-theme" value="${x.id}" class="peer sr-only" ${L.theme === x.id ? 'checked' : ''}><span class="block rounded-xl border-2 border-stone-200 peer-checked:border-brand-500 peer-focus-visible:ring-2 p-2"><span class="flex h-12 rounded-lg overflow-hidden items-end" style="background:${x.sky}">${x.colors.map((c, i) => `<span class="flex-1" style="background:${c};height:${[90, 60, 75][i]}%"></span>`).join('')}</span><span class="block text-sm font-semibold mt-1.5">${esc(x.name)}</span></span></label>`).join('')}</div>
                <h3 class="font-bold pt-2">Logo</h3><div class="flex items-center gap-3"><div id="wl-logo" class="w-28 h-16 rounded-xl border border-stone-200 bg-stone-50 grid place-items-center overflow-hidden p-1"></div><div class="flex flex-wrap gap-2"><label class="btn-light cursor-pointer text-sm"><i class="fas fa-upload"></i>Unggah logo<input type="file" accept="image/*" class="hidden" id="wl-logo-f"></label><button type="button" id="wl-logo-x" class="btn-light text-sm">Hapus</button></div></div>
                <p class="text-xs text-stone-500">Paling baik PNG latar transparan. Tanpa logo, website memakai gambar gunting.</p>
                <label class="flex items-center gap-2 text-sm"><input type="checkbox" id="wl-logo-n" class="w-5 h-5 accent-orange-500" ${L.logo_name ? 'checked' : ''}>Tampilkan nama toko di samping logo</label></section>
            <section class="card p-4 space-y-3"><h3 class="font-bold">Teks beranda</h3>${text('hero_title', 'Judul besar', 80, r.defaults.hero_title)}${text('tagline', 'Kalimat di bawah judul', 120, r.defaults.tagline)}${text('announcement', 'Pengumuman di atas semua halaman', 200, 'mis. Libur 25 Desember')}<p class="text-xs text-stone-500">Judul dan kalimat yang kosong memakai teks bawaan (yang tampak abu-abu). Pengumuman kosong tidak ditampilkan. Nama toko diubah di Pengaturan toko.</p></section>
            <section class="card p-4 xl:col-span-2"><div class="flex flex-wrap items-center gap-2 mb-1"><h3 class="font-bold">Banner promo</h3><button type="button" id="wl-badd" class="btn-light text-sm ml-auto"><i class="fas fa-plus"></i>Banner</button></div><p class="text-xs text-stone-500 mb-3">Tampil di beranda, di bawah pencarian. Paling banyak 6. Isi tanggal bila promonya terbatas; di luar tanggal itu banner hilang sendiri.</p><div id="wl-banners" class="space-y-3"></div></section>
            <section class="card p-4 space-y-3"><h3 class="font-bold">Rak buku pilihan</h3><div><label class="label" for="wl-ptitle">Judul rak</label><input id="wl-ptitle" class="input" maxlength="60" value="${esc(L.picks_title)}" placeholder="${esc(r.defaults.picks_title)}"></div><div class="relative"><label class="label" for="wl-pq">Tambah buku</label><input id="wl-pq" class="input" placeholder="Cari judul, penulis, atau ISBN" autocomplete="off"><div id="wl-pres" class="mt-1"></div></div><ol id="wl-picks" class="divide-y divide-stone-100"></ol></section>
            <section class="card p-4 space-y-3"><h3 class="font-bold">Halaman info</h3><div class="flex flex-wrap gap-2" id="wl-ptabs">${Object.entries(r.defaults.pages).map(([k, p]) => `<button type="button" class="btn-light !py-1.5 text-sm" data-pg="${k}">${esc(p.title)}</button>`).join('')}</div>
                <div class="flex flex-wrap gap-1.5 text-xs" id="wl-fmt"><button type="button" class="btn-light !py-1" data-f="## ">Subjudul</button><button type="button" class="btn-light !py-1" data-f="- ">Poin</button><button type="button" class="btn-light !py-1" data-f="1. ">Langkah</button><button type="button" class="btn-light !py-1" data-f="**">Tebal</button><select class="input !w-auto !py-1 !text-xs" id="wl-tok" aria-label="Sisipkan data toko"><option value="">Sisipkan data toko…</option>${r.tokens.map(([k, l]) => `<option value="{${k}}">${esc(l)}</option>`).join('')}</select></div>
                <textarea id="wl-page" class="input font-mono text-sm" rows="14" maxlength="8000" aria-label="Isi halaman"></textarea>
                <div class="flex justify-between gap-2 text-xs text-stone-500"><span>Kosongkan satu baris untuk paragraf baru. Data toko seperti {whatsapp} terisi otomatis.</span><button type="button" id="wl-preset" class="text-brand-600 font-semibold whitespace-nowrap">Pakai teks bawaan</button></div></section>
        </div>
        <div class="sticky bottom-0 mt-4 card p-3 flex flex-wrap items-center gap-2 z-10"><span id="wl-state" class="text-sm text-stone-500" role="status"></span><div class="ml-auto flex gap-2">${site ? `<a id="wl-open" class="btn-light" href="${esc(site)}/?lihat=1" target="_blank" rel="noopener"><i class="fas fa-up-right-from-square"></i>Lihat website</a>` : ''}<button type="button" id="wl-undo" class="btn-light">Batalkan perubahan</button><button type="button" id="wl-save" class="btn-primary"><i class="fas fa-check"></i>Simpan tampilan</button></div></div>`;
        dirty(!!L.dirty);
        $$('[data-l]', body).forEach(i => i.oninput = () => { L[i.dataset.l] = i.value; dirty(); });
        $$('[name=wl-theme]', body).forEach(i => i.onchange = () => { L.theme = i.value; dirty(); });

        const upload = async (input, sizes) => {
            const f = input.files[0]; input.value = '';
            if (!f) return null;
            try {
                let img;
                for (const [max, q] of sizes) { img = await compressImage(f, max, q); if (img.size <= 300000) break; }
                if (img.size > 300000) throw new Error('Gambar masih terlalu besar setelah dikompres. Pakai gambar yang lebih sederhana.');
                return (await API.post('/t/files', { mime: img.mime, data: img.data })).id;
            } catch (e) { errorDialog(e, 'Gagal unggah gambar'); return null; }
        };
        const logo = () => { $('#wl-logo').innerHTML = L.logo ? `<img src="${src(L.logo)}" alt="Logo" class="max-w-full max-h-full object-contain">` : '<i class="fas fa-scissors text-stone-300 text-xl"></i>'; $('#wl-logo-x').classList.toggle('hidden', !L.logo); };
        logo();
        $('#wl-logo-f').onchange = async e => { const id = await upload(e.target, [[480, 0.9], [320, 0.85]]); if (id) { L.logo = id; logo(); dirty(); } };
        $('#wl-logo-x').onclick = () => { L.logo = null; logo(); dirty(); };
        $('#wl-logo-n').onchange = e => { L.logo_name = e.target.checked; dirty(); };

        // ---- banner
        const cats = (BO.meta.product_categories || []).map(c => ['/kategori/' + c.id, 'Kategori: ' + c.name]);
        const links = [['', 'Tanpa link'], ['/katalog', 'Semua buku'], ['/katalog?urut=terlaris', 'Buku terlaris'], ['/katalog?urut=terbaru', 'Buku terbaru'], ...cats];
        const banners = () => {
            $('#wl-badd').disabled = L.banners.length >= 6;
            $('#wl-banners').innerHTML = L.banners.map((b, i) => {
                const custom = b.custom || !links.some(x => x[0] === b.link);
                const f = (k, label, attr) => `<div><label class="label" for="wb-${i}-${k}">${label}</label><input id="wb-${i}-${k}" data-bk="${k}" class="input" value="${esc(b[k])}" ${attr}></div>`;
                return `<div class="border border-stone-200 rounded-xl p-3" data-bn="${i}"><div class="flex flex-wrap items-center gap-2 mb-3"><b class="text-sm">Banner ${i + 1}</b><label class="flex items-center gap-2 text-sm ml-2"><input type="checkbox" data-bk="on" class="w-5 h-5 accent-orange-500" ${b.on ? 'checked' : ''}>Tampilkan</label><div class="ml-auto flex gap-1"><button type="button" class="btn-light !py-1.5" data-up title="Naikkan" aria-label="Naikkan banner ${i + 1}" ${i ? '' : 'disabled'}><i class="fas fa-arrow-up"></i></button><button type="button" class="btn-light !py-1.5" data-rm title="Hapus" aria-label="Hapus banner ${i + 1}"><i class="fas fa-trash text-red-500"></i></button></div></div>
                    <div class="grid md:grid-cols-[14rem_1fr] gap-3"><div><div class="aspect-video rounded-lg bg-stone-100 grid place-items-center overflow-hidden">${b.image ? `<img src="${src(b.image)}" alt="" class="w-full h-full object-cover">` : '<span class="text-xs text-stone-500">Belum ada gambar</span>'}</div><div class="flex gap-2 mt-2"><label class="btn-light !py-1.5 text-xs cursor-pointer"><i class="fas fa-upload"></i>Gambar<input type="file" accept="image/*" class="hidden" data-img></label>${b.image ? '<button type="button" class="btn-light !py-1.5 text-xs" data-noimg>Hapus</button>' : ''}</div><label class="flex items-start gap-2 text-xs mt-2"><input type="checkbox" data-bk="only_image" class="w-4 h-4 mt-0.5 accent-orange-500" ${b.only_image ? 'checked' : ''}><span>Tampilkan gambarnya saja (teks sudah ada di gambar)</span></label></div>
                    <div class="grid sm:grid-cols-2 gap-3 content-start">${f('title', 'Judul (wajib)', 'maxlength="80" placeholder="mis. Diskon akhir tahun"')}${f('button', 'Tulisan tombol', 'maxlength="30" placeholder="Lihat"')}<div class="sm:col-span-2">${f('text', 'Keterangan', 'maxlength="200" placeholder="mis. Hemat 20% untuk semua novel"')}</div>
                        <div class="sm:col-span-2 grid sm:grid-cols-2 gap-3"><div><label class="label" for="wb-${i}-to">Saat diklik, buka</label><select id="wb-${i}-to" data-to class="input">${links.map(([v, l]) => `<option value="${esc(v)}" ${!custom && v === b.link ? 'selected' : ''}>${esc(l)}</option>`).join('')}<option value="*" ${custom ? 'selected' : ''}>Alamat lain…</option></select></div>${custom ? f('link', 'Alamat', 'maxlength="300" placeholder="https://…"') : ''}</div>
                        ${f('start', 'Mulai tampil', 'type="date"')}${f('end', 'Terakhir tampil', 'type="date"')}</div></div></div>`;
            }).join('') || '<p class="text-sm text-stone-500 py-2">Belum ada banner.</p>';
            $$('#wl-banners [data-bn]').forEach(el => {
                const i = Number(el.dataset.bn), b = L.banners[i];
                const redo = () => { banners(); dirty(); };
                $$('[data-bk]', el).forEach(x => { x[x.type === 'checkbox' || x.type === 'date' ? 'onchange' : 'oninput'] = () => { b[x.dataset.bk] = x.type === 'checkbox' ? x.checked : x.value; dirty(); }; });
                $('[data-to]', el).onchange = e => { b.custom = e.target.value === '*'; b.link = b.custom ? '' : e.target.value; redo(); };
                $('[data-img]', el).onchange = async e => { const id = await upload(e.target, [[1600, 0.82], [1280, 0.78], [1000, 0.7]]); if (id) { b.image = id; redo(); } };
                const no = $('[data-noimg]', el); if (no) no.onclick = () => { b.image = null; redo(); };
                $('[data-up]', el).onclick = () => { L.banners.splice(i - 1, 0, ...L.banners.splice(i, 1)); redo(); };
                $('[data-rm]', el).onclick = async () => { if ((b.title || b.image) && !(await confirmDialog('Hapus banner ini?', b.title || 'Banner tanpa judul', 'Hapus', true))) return; L.banners.splice(i, 1); redo(); };
            });
        };
        banners();
        $('#wl-badd').onclick = () => { L.banners.push({ on: true, image: null, only_image: false, title: '', text: '', button: '', link: '', start: '', end: '' }); banners(); dirty(); $(`#wb-${L.banners.length - 1}-title`).focus(); };

        // ---- buku pilihan
        const picks = () => {
            $('#wl-picks').innerHTML = L.picks.map((p, i) => `<li class="flex items-center gap-2 py-2"><span class="w-6 text-sm text-stone-500 text-right">${i + 1}</span><span class="flex-1 min-w-0"><b class="block truncate text-sm">${esc(p.name)}</b><span class="text-xs ${p.shown ? 'text-stone-500' : 'text-amber-700'}">${p.shown ? esc(p.author || '') : 'Tidak tampil: stok habis atau buku disembunyikan'}</span></span><button type="button" class="btn-light !py-1.5" data-pu="${i}" aria-label="Naikkan" ${i ? '' : 'disabled'}><i class="fas fa-arrow-up"></i></button><button type="button" class="btn-light !py-1.5" data-px="${i}" aria-label="Keluarkan"><i class="fas fa-xmark"></i></button></li>`).join('') || '<li class="text-sm text-stone-500 py-2">Belum ada buku pilihan. Rak ini baru tampil di website setelah diisi.</li>';
            $$('[data-pu]', body).forEach(b => b.onclick = () => { const i = Number(b.dataset.pu); L.picks.splice(i - 1, 0, ...L.picks.splice(i, 1)); picks(); dirty(); });
            $$('[data-px]', body).forEach(b => b.onclick = () => { L.picks.splice(Number(b.dataset.px), 1); picks(); dirty(); });
        };
        picks();
        $('#wl-ptitle').oninput = e => { L.picks_title = e.target.value; dirty(); };
        let timer, seq = 0;
        $('#wl-pq').oninput = e => {
            clearTimeout(timer);
            const q = e.target.value.trim(), box = $('#wl-pres'), me = ++seq;
            if (q.length < 2) { box.innerHTML = ''; return; }
            timer = setTimeout(async () => {
                try {
                    const d = await API.get('/t/products?' + new URLSearchParams({ q, kind: 'book', limit: 8 }));
                    if (me !== seq || !box.isConnected) return;
                    box.innerHTML = `<div class="border border-stone-200 rounded-xl overflow-hidden">${d.items.slice(0, 8).map(p => { const on = L.picks.some(x => x.id === p.id); return `<button type="button" data-pa="${p.id}" class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-stone-50 disabled:opacity-50" ${on ? 'disabled' : ''}><span class="flex-1 min-w-0"><b class="block truncate">${esc(p.name)}</b><span class="text-xs text-stone-500">${esc(p.author || '')}</span></span><span class="text-xs text-stone-500">${on ? 'Sudah dipilih' : 'Tambah'}</span></button>`; }).join('') || '<p class="px-3 py-2 text-sm text-stone-500">Tidak ada buku yang cocok.</p>'}</div>`;
                    $$('[data-pa]', box).forEach(b => b.onclick = () => {
                        if (L.picks.length >= 12) return toast('Buku pilihan paling banyak 12', 'error');
                        const p = d.items.find(x => x.id === Number(b.dataset.pa));
                        L.picks.push({ id: p.id, name: p.name, author: p.author, shown: true });
                        b.disabled = true; b.lastElementChild.textContent = 'Sudah dipilih'; picks(); dirty();
                    });
                } catch (x) { if (me === seq) box.innerHTML = `<p class="text-sm text-red-600">${esc(x.message)}</p>`; }
            }, 300);
        };

        // ---- halaman info
        const ta = $('#wl-page');
        const open = k => { L.page = k; ta.value = L.pages[k] || r.defaults.pages[k].text; $$('[data-pg]', body).forEach(b => { b.classList.toggle('!bg-brand-500', b.dataset.pg === k); b.classList.toggle('!text-white', b.dataset.pg === k); b.setAttribute('aria-pressed', String(b.dataset.pg === k)); }); };
        open(L.page || 'cara-belanja');
        $$('[data-pg]', body).forEach(b => b.onclick = () => open(b.dataset.pg));
        const typed = () => { L.pages[L.page] = ta.value; dirty(); };
        ta.oninput = typed;
        $$('[data-f]', body).forEach(b => b.onclick = () => {
            const f = b.dataset.f, [s, e] = [ta.selectionStart, ta.selectionEnd];
            if (f === '**') { ta.setRangeText('**' + (ta.value.slice(s, e) || 'teks tebal') + '**', s, e, 'select'); }
            else { const at = ta.value.lastIndexOf('\n', s - 1) + 1; ta.setRangeText(f, at, at, 'end'); ta.setSelectionRange(e + f.length, e + f.length); }
            ta.focus(); typed();
        });
        $('#wl-tok').onchange = e => { if (e.target.value) { ta.setRangeText(e.target.value, ta.selectionStart, ta.selectionEnd, 'end'); ta.focus(); typed(); } e.target.value = ''; };
        $('#wl-preset').onclick = async () => { if (L.pages[L.page] && !(await confirmDialog('Pakai teks bawaan?', 'Isi halaman ini diganti teks bawaan setelah disimpan.', 'Pakai'))) return; L.pages[L.page] = ''; open(L.page); dirty(); };

        const view = $('#wl-open'); if (view) view.onclick = () => { view.href = site + '/?lihat=' + Date.now(); };
        $('#wl-undo').onclick = async () => { if (L.dirty && !(await confirmDialog('Batalkan perubahan?', 'Isian kembali ke yang terakhir disimpan.', 'Batalkan perubahan', true))) return; this.lk = null; this.load(); };
        $('#wl-save').onclick = async () => {
            const b = $('#wl-save'); b.disabled = true;
            try {
                const d = await API.put('/t/web-shop/look', { theme: L.theme, logo: L.logo, logo_name: L.logo_name, hero_title: L.hero_title, tagline: L.tagline, announcement: L.announcement, banners: L.banners, picks: { title: L.picks_title, ids: L.picks.map(p => p.id) }, pages: L.pages });
                const page = L.page; this.lk = this.lookDraft(d); this.lk.page = page; this.cfg = null;
                toast(site ? 'Tersimpan. Klik "Lihat website" untuk melihat hasilnya.' : 'Tersimpan. Website ikut berubah paling lama 5 menit.', 'success');
                const y = scrollY; await this.load(); scrollTo(0, y);
            } catch (x) { errorDialog(x); } finally { b.disabled = false; }
        };
    },
    lookDraft(r) {
        const { look } = r;
        return { theme: look.theme, logo: look.logo, logo_name: look.logo_name, hero_title: look.hero_title, tagline: r.tagline || '', announcement: r.announcement || '', banners: look.banners.map(b => ({ ...b })), picks_title: look.picks.title, picks: r.picks, pages: { ...look.pages } };
    },

    // ---------------------------------------------------------------- pengaturan
    async config() {
        const r = await API.get('/t/web-shop/config');
        const c = this.cfg = r.config, body = $('#w-body');
        const inp = (k, label, attr = '', help = '') => `<div><label class="label" for="wc-${k}">${label}</label><input id="wc-${k}" data-c="${k}" class="input" value="${esc(c[k] ?? '')}" ${attr}>${help ? `<p class="text-xs text-stone-500 mt-1">${help}</p>` : ''}</div>`;
        const tog = (k, label, help) => `<label class="flex items-start gap-3 p-3 rounded-xl border border-stone-200 cursor-pointer"><input type="checkbox" data-c="${k}" class="w-5 h-5 mt-0.5 accent-orange-500" ${c[k] ? 'checked' : ''}><span><b class="text-sm">${label}</b><span class="block text-xs text-stone-500">${help}</span></span></label>`;
        const bank = b => `<div class="grid grid-cols-12 gap-2 mb-2" data-bank><input class="input col-span-12 sm:col-span-3" data-b="bank" placeholder="Bank" value="${esc(b.bank || '')}"><input class="input col-span-6 sm:col-span-4" data-b="number" placeholder="Nomor rekening" value="${esc(b.number || '')}"><input class="input col-span-5 sm:col-span-4" data-b="holder" placeholder="Atas nama" value="${esc(b.holder || '')}"><button type="button" data-del class="btn-light col-span-1 !px-0 justify-center" title="Hapus rekening"><i class="fas fa-xmark"></i></button></div>`;
        body.innerHTML = `<form id="wc" class="grid xl:grid-cols-2 gap-4 items-start">
            <div class="card p-4 space-y-3 xl:col-span-2">${tog('open', 'Website menerima pesanan', 'Matikan kapan saja, misalnya saat libur. Koleksi tetap bisa dilihat dan pesanan yang sudah masuk tetap berjalan.')}${r.site_url ? `<a class="text-sm text-brand-600 font-semibold" href="${esc(r.site_url)}" target="_blank" rel="noopener">Buka website</a>` : ''}</div>
            <div class="card p-4 space-y-3"><h3 class="font-bold">Identitas toko</h3>${inp('name', 'Nama toko', 'maxlength="60"')}${inp('wa', 'WhatsApp toko', 'inputmode="tel" placeholder="081234567890"')}${inp('instagram', 'Instagram (opsional)', 'maxlength="60"')}${inp('address', 'Alamat', 'maxlength="300" placeholder="Kosong = alamat outlet"')}${inp('hours', 'Jam buka', 'maxlength="120" placeholder="Senin–Minggu 09.00–21.00"')}</div>
            <div class="space-y-4"><div class="card p-4 space-y-3"><h3 class="font-bold">Pembayaran</h3>${tog('pay_transfer', 'Transfer bank', 'Pembeli mengirim bukti, staf mencocokkan dengan mutasi rekening')}<div id="wc-banks">${(c.banks.length ? c.banks : [{}]).map(bank).join('')}</div><button type="button" id="wc-addbank" class="btn-light text-sm"><i class="fas fa-plus"></i>Rekening lain</button>
                ${tog('pay_gateway', 'Payment gateway (Midtrans)', 'QRIS, e-wallet, virtual account, dan kartu, terkonfirmasi otomatis. Baru tampil di website setelah kunci Midtrans dipasang admin (lihat Panduan).')}${inp('hold_hours', 'Batas waktu bayar (jam)', 'type="number" min="1" max="168"', 'Selama itu stok ditahan. Pembayaran online paling lama 2 jam.')}</div>
            <div class="card p-4 space-y-3"><h3 class="font-bold">Stok</h3><div><label class="label">Stok website diambil dari</label><select data-c="outlet_id" class="input">${BO.outlets.filter(o => o.has_books && o.is_active).map(o => `<option value="${o.id}" ${o.id === c.outlet_id ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select></div>${inp('max_qty', 'Maksimal per judul dalam satu pesanan', 'type="number" min="1" max="500"')}<p class="text-xs text-stone-500">Semua judul buku aktif tampil otomatis. Untuk menyembunyikan satu judul: Katalog Buku → Ubah → matikan <b>Tampil di website</b>.</p></div></div>
            <div class="card p-4 space-y-3 xl:col-span-2"><h3 class="font-bold">Pengiriman</h3><div class="grid md:grid-cols-2 gap-3">${tog('pickup', 'Ambil di toko', 'Tanpa ongkir')}${tog('ship', 'Kirim ke alamat', 'Ongkir = tarif zona × berat (dibulatkan ke atas per kg)')}</div><div class="grid md:grid-cols-3 gap-3">${inp('courier', 'Kurir yang dipakai', 'maxlength="60" placeholder="mis. JNE REG"')}${inp('default_weight', 'Berat buku bila belum diisi (gram)', 'type="number" min="1"')}${inp('packing_weight', 'Berat kemasan (gram)', 'type="number" min="0"')}</div>
                <p class="text-sm text-stone-600">Isi tarif per kg dari kurirmu. Zona yang tarifnya kosong tidak dilayani.</p><div class="overflow-x-auto"><table class="tbl"><thead><tr><th>Zona</th><th>Provinsi</th><th>Tarif per kg (Rp)</th><th>Perkiraan tiba</th><th></th></tr></thead><tbody id="wc-zones"></tbody></table></div><button type="button" id="wc-addzone" class="btn-light text-sm"><i class="fas fa-plus"></i>Zona baru</button></div>
            <div class="xl:col-span-2 flex justify-end"><button class="btn-primary" id="wc-save"><i class="fas fa-check"></i>Simpan pengaturan</button></div></form>`;
        const wireBank = () => $$('#wc-banks [data-del]').forEach(b => b.onclick = () => b.closest('[data-bank]').remove());
        wireBank();
        $('#wc-addbank').onclick = () => { $('#wc-banks').insertAdjacentHTML('beforeend', bank({})); wireBank(); };
        const zones = c.zones.map(z => ({ ...z }));
        const readZones = () => $$('#wc-zones tr').forEach((tr, i) => { zones[i].name = $('[data-z=name]', tr).value; zones[i].price = $('[data-z=price]', tr).value; zones[i].eta = $('[data-z=eta]', tr).value; });
        const draw = () => {
            $('#wc-zones').innerHTML = zones.map((z, i) => `<tr><td><input data-z="name" class="input !w-44" value="${esc(z.name)}"></td><td class="text-xs min-w-[220px]">${esc(z.provinces.join(', ')) || '<span class="text-red-600">Belum ada provinsi</span>'} <button type="button" data-prov="${i}" class="text-brand-600 font-semibold">Ubah</button></td><td><input data-z="price" class="input !w-32" type="number" min="0" value="${z.price ?? ''}" placeholder="Tidak dilayani"></td><td><input data-z="eta" class="input !w-32" value="${esc(z.eta)}" placeholder="2–4 hari"></td><td><button type="button" data-zdel="${i}" class="btn-light !py-1" title="Hapus zona"><i class="fas fa-trash text-red-500"></i></button></td></tr>`).join('');
            $$('[data-zdel]', body).forEach(b => b.onclick = () => { readZones(); zones.splice(Number(b.dataset.zdel), 1); draw(); });
            $$('[data-prov]', body).forEach(b => b.onclick = () => {
                readZones(); const i = Number(b.dataset.prov), used = zones.flatMap((z, k) => k === i ? [] : z.provinces);
                BO.form({ title: 'Provinsi di zona ' + zones[i].name, submitText: 'Pakai', fields: [{ type: 'html', html: `<div class="grid grid-cols-2 gap-1 text-sm col-span-2">${r.provinces.map(p => `<label class="flex gap-2 py-1 ${used.includes(p) ? 'opacity-40' : ''}"><input type="checkbox" data-p="${esc(p)}" class="accent-orange-500" ${zones[i].provinces.includes(p) ? 'checked' : ''} ${used.includes(p) ? 'disabled' : ''}>${esc(p)}</label>`).join('')}</div>` }], onSubmit: async () => { zones[i].provinces = $$('#bo-modal-form [data-p]:checked').map(x => x.dataset.p); draw(); } });
            });
        };
        draw();
        $('#wc-addzone').onclick = () => { readZones(); zones.push({ name: 'Zona baru', provinces: [], price: '', eta: '' }); draw(); };
        $('#wc').onsubmit = async e => {
            e.preventDefault(); readZones();
            const d = { zones, banks: $$('#wc-banks [data-bank]').map(x => Object.fromEntries($$('[data-b]', x).map(i => [i.dataset.b, i.value.trim()]))) };
            $$('#wc [data-c]').forEach(i => { d[i.dataset.c] = i.type === 'checkbox' ? i.checked : i.value.trim(); });
            const b = $('#wc-save'); b.disabled = true;
            try { this.cfg = (await API.put('/t/web-shop/config', d)).config; toast('Tersimpan. Website ikut berubah paling lama 5 menit.', 'success'); } catch (x) { errorDialog(x); } finally { b.disabled = false; }
        };
    }
});
