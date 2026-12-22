// Toko online: pesanan dari website (cek bukti transfer → siapkan → siap diambil/dikirim → selesai) & pengaturan toko.
BO.page('webshop', {
    title: 'Toko Online',
    tab: 'orders', status: 'open',
    async render(view) {
        view.innerHTML = '<div class="flex flex-wrap items-center gap-2 mb-4"><div id="w-tabs"></div><div id="w-tools" class="ml-auto flex flex-wrap gap-2"></div></div><div id="w-body"></div>';
        const tabs = [['orders', 'Pesanan'], ...(BO.isOwner && BO.has('webshop') ? [['config', 'Pengaturan toko']] : [])];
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

    // ---------------------------------------------------------------- pengaturan
    async config() {
        const r = await API.get('/t/web-shop/config');
        const c = this.cfg = r.config, body = $('#w-body');
        const inp = (k, label, attr = '', help = '') => `<div><label class="label" for="wc-${k}">${label}</label><input id="wc-${k}" data-c="${k}" class="input" value="${esc(c[k] ?? '')}" ${attr}>${help ? `<p class="text-xs text-stone-500 mt-1">${help}</p>` : ''}</div>`;
        const tog = (k, label, help) => `<label class="flex items-start gap-3 p-3 rounded-xl border border-stone-200 cursor-pointer"><input type="checkbox" data-c="${k}" class="w-5 h-5 mt-0.5 accent-orange-500" ${c[k] ? 'checked' : ''}><span><b class="text-sm">${label}</b><span class="block text-xs text-stone-500">${help}</span></span></label>`;
        const bank = b => `<div class="grid grid-cols-12 gap-2 mb-2" data-bank><input class="input col-span-12 sm:col-span-3" data-b="bank" placeholder="Bank" value="${esc(b.bank || '')}"><input class="input col-span-6 sm:col-span-4" data-b="number" placeholder="Nomor rekening" value="${esc(b.number || '')}"><input class="input col-span-5 sm:col-span-4" data-b="holder" placeholder="Atas nama" value="${esc(b.holder || '')}"><button type="button" data-del class="btn-light col-span-1 !px-0 justify-center" title="Hapus rekening"><i class="fas fa-xmark"></i></button></div>`;
        body.innerHTML = `<form id="wc" class="grid xl:grid-cols-2 gap-4 items-start">
            <div class="card p-4 space-y-3 xl:col-span-2">${tog('open', 'Website menerima pesanan', 'Matikan kapan saja, misalnya saat libur. Koleksi tetap bisa dilihat dan pesanan yang sudah masuk tetap berjalan.')}${r.site_url ? `<a class="text-sm text-brand-600 font-semibold" href="${esc(r.site_url)}" target="_blank" rel="noopener">Buka website</a>` : ''}</div>
            <div class="card p-4 space-y-3"><h3 class="font-bold">Identitas toko</h3>${inp('name', 'Nama toko', 'maxlength="60"')}${inp('tagline', 'Kalimat pembuka di beranda', 'maxlength="120" placeholder="Kosong = kalimat bawaan"')}${inp('announcement', 'Pengumuman di atas halaman', 'maxlength="200" placeholder="mis. Libur 25 Desember"')}${inp('wa', 'WhatsApp toko', 'inputmode="tel" placeholder="081234567890"')}${inp('instagram', 'Instagram (opsional)', 'maxlength="60"')}${inp('address', 'Alamat', 'maxlength="300" placeholder="Kosong = alamat outlet"')}${inp('hours', 'Jam buka', 'maxlength="120" placeholder="Senin–Minggu 09.00–21.00"')}</div>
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
