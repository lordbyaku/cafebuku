// Superadmin: daftar tenant, status lisensi, perpanjang langganan, paket outlet, trial, suspend, reset password
const STATE_TONE = { trial: 'bg-sky-50 text-sky-700', active: 'bg-emerald-50 text-emerald-700', grace: 'bg-amber-50 text-amber-700', expired: 'bg-red-50 text-red-600', suspended: 'bg-stone-200 text-stone-600' };
const STATE_LABEL = { trial: 'Trial', active: 'Aktif', grace: 'Masa tenggang', expired: 'Kedaluwarsa', suspended: 'Ditangguhkan' };

const Admin = {
    data: null,
    async start() {
        const u = Auth.user;
        if (!u) { location.href = '/'; return; }
        API.mode = 'user';
        API.onAuthLost = () => { Auth.user = null; location.href = '/'; };
        $('#a-user').textContent = u.user.email;
        if (!u.tenant) $('#a-bo').classList.add('hidden');
        $('#a-logout').onclick = () => { Auth.logoutUser(); location.href = '/'; };
        $$('#a-drawer [data-close]').forEach(b => b.onclick = () => $('#a-drawer').classList.add('hidden'));
        $$('.a-tab').forEach(b => b.onclick = () => this.tab(b.dataset.tab));
        $('#a-q').oninput = () => this.renderRows();
        $('#a-state').onchange = () => this.renderRows();
        $('#a-new').onclick = () => this.create();
        try { await this.load(); } catch (e) {
            document.querySelector('#tab-tenants').innerHTML = `<div class="card p-8 text-center text-red-600">${esc(e.status === 403 ? 'Akun ini bukan superadmin. Tambahkan email ke variabel SUPERADMIN_EMAILS.' : e.message)}</div>`;
        }
    },
    tab(name) {
        $$('.a-tab').forEach(b => {
            const on = b.dataset.tab === name;
            b.classList.toggle('border-brand-500', on); b.classList.toggle('text-brand-600', on);
            b.classList.toggle('border-transparent', !on); b.classList.toggle('text-stone-500', !on);
        });
        $('#tab-tenants').classList.toggle('hidden', name !== 'tenants');
        $('#tab-ai').classList.toggle('hidden', name !== 'ai');
        $('#tab-system').classList.toggle('hidden', name !== 'system');
        if (name === 'ai') AdminAI.load().catch(errorDialog);
        if (name === 'system') AdminSystem.load().catch(errorDialog);
    },
    async load() {
        this.data = await API.get('/admin/overview');
        const s = this.data.summary;
        const card = (l, v, tone = '') => `<div class="card p-4"><div class="text-xs text-stone-500">${l}</div><div class="text-2xl font-extrabold ${tone}">${v}</div></div>`;
        const off = this.data.tenants.filter(t => t.status === 'suspended').length;
        $('#a-summary').innerHTML = card('Usaha', s.tenants) + card('Aktif', s.tenants - off, 'text-emerald-600') + card('Nonaktif', off, off ? 'text-red-600' : 'text-stone-400') + card('Trx 30 hari', s.trx_30d.toLocaleString('id-ID')) + card('Omzet 30 hari', rp(s.sales_30d));
        this.renderRows();
    },
    async backups(id, t) {
        const box = $('#a-backups');
        try {
            const r = await API.get(`/admin/tenants/${id}/backups`);
            if (!r.enabled) { box.innerHTML = '<span class="text-amber-700"><i class="fas fa-triangle-exclamation mr-1"></i>Penyimpanan backup (R2) belum diaktifkan. Lihat README → Backup.</span>'; $('#a-backup').disabled = true; return; }
            box.innerHTML = r.items.length ? r.items.slice(0, 40).map(b => `<div class="flex items-center gap-2 py-1 border-b border-stone-100"><span class="flex-1 font-mono">${esc(b.key.split('/')[1])}</span><span>${Math.ceil(b.size / 1024)} KB · ${fmtDateTime(b.uploaded)}</span><button data-restore="${esc(b.key)}" class="btn-light !py-1 !px-2 text-xs"><i class="fas fa-clock-rotate-left"></i>Pulihkan</button></div>`).join('')
                : 'Belum ada backup. Backup otomatis berjalan setiap malam (03:30 WIB) bila ada perubahan data.';
            $$('#a-backups [data-restore]').forEach(b => b.onclick = async () => {
                const v = await promptDialog('Pulihkan data dari backup?', { label: `Semua data ${t.name} akan diganti isi ${b.dataset.restore.split('/')[1]}. Keadaan sekarang dicadangkan dulu. Ketik nama usaha untuk melanjutkan:`, placeholder: t.name });
                if (v === null) return;
                try {
                    const res = await API.post(`/admin/tenants/${id}/restore`, { key: b.dataset.restore, confirm: v });
                    infoDialog('Data dipulihkan', `<p class="text-sm">${Object.entries(res.counts).filter(([, n]) => n).map(([k, n]) => `${esc(k)}: ${n}`).join(', ')}</p><p class="text-xs text-stone-500 mt-2">Cadangan sebelum pulih: ${esc(res.safety.split('/')[1])}. Minta tablet outlet memuat ulang data.</p>`, 'success');
                    this.backups(id, t);
                } catch (e) { errorDialog(e); }
            });
        } catch (e) { box.textContent = e.message; }
    },
    planBadge(t) {
        const pl = Features.planOf(t.plan);
        return `<span class="badge ${pl.key === 'pro' ? 'bg-violet-50 text-violet-700' : 'bg-stone-100 text-stone-600'}">${pl.label}</span>`;
    },
    offFeatures(t) {
        const off = Features.LIST.filter(f => !t.features[f.key]);
        return off.length ? `<div class="text-[11px] text-amber-700"><i class="fas fa-toggle-off mr-1"></i>Nonaktif: ${off.map(f => esc(f.label)).join(', ')}</div>` : '';
    },
    renderRows() {
        const q = $('#a-q').value.toLowerCase(), st = $('#a-state').value;
        const rows = this.data.tenants.filter(t => (!st || (st === 'off') === (t.status === 'suspended')) && (!q || t.name.toLowerCase().includes(q) || (t.owner && t.owner.email.toLowerCase().includes(q))));
        $('#a-rows').innerHTML = rows.map(t => `<tr class="cursor-pointer hover:bg-stone-50" data-t="${t.id}">
            <td class="text-stone-400">${t.id}</td><td><b>${esc(t.name)}</b><div class="text-xs text-stone-400">${t.phone ? esc(t.phone) + ' · ' : ''}dibuat ${fmtDate(t.created_at)}</div>${this.offFeatures(t)}</td>
            <td>${t.owner ? `${esc(t.owner.name)}<div class="text-xs text-stone-400">${esc(t.owner.email)}</div>` : '-'}</td>
            <td>${t.status === 'suspended' ? '<span class="badge bg-stone-200 text-stone-600">Nonaktif</span>' : '<span class="badge bg-emerald-50 text-emerald-700">Aktif</span>'}</td>
            <td class="text-right">${t.outlets_active ?? '-'}</td><td class="text-right">${t.devices}</td>
            <td class="text-right">${t.trx_30d.toLocaleString('id-ID')}</td><td class="text-right">${rp(t.sales_30d)}</td><td><i class="fas fa-chevron-right text-stone-300"></i></td></tr>`).join('') || '<tr><td colspan="9" class="text-center text-stone-400 py-8">Tidak ada usaha</td></tr>';
        $$('#a-rows [data-t]').forEach(tr => tr.onclick = () => this.open(Number(tr.dataset.t)));
    },
    showTemp(title, email, temp) {
        return SwalBase.fire({ icon: 'success', title, html: `<p class="text-sm text-stone-600 mb-2">Berikan ke pemilik. Password sementara hanya ditampilkan sekali — minta pemilik menggantinya setelah login (Pengaturan → Akun Saya → Ganti password).</p>
            <div class="text-left text-sm p-3 rounded-xl bg-stone-50"><div>Email: <b>${esc(email)}</b></div><div>Password sementara: <span class="font-mono font-bold text-lg">${esc(temp)}</span></div></div>` });
    },
    /** Form usaha baru / ubah usaha */
    tenantForm(t = null, owner = null) {
        return SwalBase.fire({
            title: t ? 'Ubah data usaha' : 'Usaha baru',
            html: `<div class="text-left space-y-3">
                <div><label class="label">Nama usaha</label><input id="tf-name" class="input" maxlength="80" value="${esc(t ? t.name : '')}" placeholder="mis. Toko Buku & Kafe Aksara"></div>
                <div class="grid grid-cols-2 gap-3"><div><label class="label">Nama pemilik</label><input id="tf-owner" class="input" maxlength="80" value="${esc(owner ? owner.name : '')}"></div>
                <div><label class="label">Telepon usaha</label><input id="tf-phone" class="input" maxlength="30" value="${esc(t ? t.phone || '' : '')}"></div></div>
                <div><label class="label">Email login pemilik</label><input id="tf-email" type="email" class="input" maxlength="120" value="${esc(owner ? owner.email : '')}">${t ? '<p class="text-xs text-stone-500 mt-1">Bila diganti, pemilik harus login ulang dengan email baru.</p>' : ''}</div>
                ${t ? `<label class="flex items-center gap-2 text-sm"><input id="tf-active" type="checkbox" class="w-4 h-4 accent-orange-500" ${t.status !== 'suspended' ? 'checked' : ''}>Usaha aktif <span class="text-xs text-stone-500">(nonaktif = kasir & back office tidak bisa membuat transaksi baru; data tetap tersimpan)</span></label>` : `
                <div><label class="label">Nama outlet pertama</label><input id="tf-outlet" class="input" maxlength="80" value="Toko Utama"></div>
                <div class="text-sm space-y-1"><label class="flex items-center gap-2"><input id="tf-books" type="checkbox" checked class="w-4 h-4 accent-orange-500">Toko buku & ritel</label><label class="flex items-center gap-2"><input id="tf-cafe" type="checkbox" checked class="w-4 h-4 accent-orange-500">Kafe (menu, dapur/bar, meja)</label></div>`}
            </div>`,
            showCancelButton: true, confirmButtonText: t ? 'Simpan' : 'Buat usaha', focusConfirm: false,
            preConfirm: () => {
                const v = { name: $('#tf-name').value.trim(), owner_name: $('#tf-owner').value.trim(), phone: $('#tf-phone').value.trim(), email: $('#tf-email').value.trim() };
                if (!v.name || !v.owner_name || !v.email) { SwalBase.showValidationMessage('Nama usaha, nama pemilik & email wajib diisi'); return false; }
                if (t) v.active = $('#tf-active').checked;
                else {
                    Object.assign(v, { outlet_name: $('#tf-outlet').value.trim() || 'Toko Utama', has_books: $('#tf-books').checked, has_cafe: $('#tf-cafe').checked });
                    if (!v.has_books && !v.has_cafe) { SwalBase.showValidationMessage('Pilih minimal satu departemen'); return false; }
                }
                return v;
            }
        });
    },
    async create() {
        const r = await this.tenantForm();
        if (!r.isConfirmed) return;
        const v = r.value;
        try {
            const res = await API.post('/admin/tenants', { business_name: v.name, owner_name: v.owner_name, email: v.email, phone: v.phone, outlet_name: v.outlet_name, has_books: v.has_books, has_cafe: v.has_cafe });
            await this.load();
            await this.showTemp(`${res.tenant.name} dibuat`, res.owner_email, res.temp_password);
            this.open(res.tenant.id);
        } catch (e) { errorDialog(e); }
    },
    async edit(id, t, owner) {
        const r = await this.tenantForm(t, owner);
        if (!r.isConfirmed) return;
        const v = r.value;
        if (owner && v.email.toLowerCase() !== owner.email && Auth.user.user.email === owner.email
            && !(await confirmDialog('Ganti email akun Anda sendiri?', 'Email ini dipakai untuk login admin. Setelah diganti Anda harus login dengan email baru — dan email baru juga harus didaftarkan di SUPERADMIN_EMAILS agar tetap menjadi admin.', 'Ganti', true))) return;
        if (!v.active && t.status !== 'suspended' && !(await confirmDialog(`Nonaktifkan ${t.name}?`, 'Kasir & back office tidak bisa membuat transaksi baru sampai diaktifkan kembali. Data tetap tersimpan.', 'Nonaktifkan', true))) return;
        try {
            await API.patch('/admin/tenants/' + id, { name: v.name, phone: v.phone, owner_name: v.owner_name, owner_email: v.email, active: v.active });
            toast('Data usaha tersimpan', 'success');
            await this.load(); this.open(id);
        } catch (e) { errorDialog(e); }
    },
    /** Daftar outlet usaha + saklar aktif (khusus admin) */
    async outlets(id) {
        const el = $('#a-outlets');
        try {
            const { items } = await API.get(`/admin/tenants/${id}/outlets`);
            el.innerHTML = items.map(o => `<label class="flex items-center gap-3 py-2 border-b border-stone-100 text-sm ${o.is_active ? '' : 'opacity-60'}">
                <span class="flex-1"><b>${esc(o.name)}</b> <span class="text-xs text-stone-400">${esc(o.code || '')}</span>
                <span class="block text-xs text-stone-500">${[o.has_books ? 'Buku' : '', o.has_cafe ? 'Kafe' : ''].filter(Boolean).join(' + ')}${o.address ? ' · ' + esc(o.address) : ''}</span></span>
                <span class="text-xs">${o.is_active ? 'Aktif' : 'Nonaktif'}</span><input type="checkbox" data-oa="${o.id}" class="w-5 h-5 accent-orange-500" ${o.is_active ? 'checked' : ''}></label>`).join('') || '<p class="text-stone-400">Belum ada outlet</p>';
            $$('#a-outlets [data-oa]').forEach(cb => cb.onchange = async () => {
                const o = items.find(x => x.id === Number(cb.dataset.oa));
                if (!cb.checked && !(await confirmDialog(`Nonaktifkan ${o.name}?`, 'Kasir & perangkat outlet ini tidak bisa bertransaksi. Data penjualan tetap tersimpan.', 'Nonaktifkan', true))) { cb.checked = true; return; }
                try { await API.patch(`/admin/tenants/${id}/outlets/${o.id}`, { is_active: cb.checked }); toast(`${o.name} ${cb.checked ? 'diaktifkan' : 'dinonaktifkan'}`, 'success'); this.outlets(id); } catch (e) { cb.checked = !cb.checked; errorDialog(e); }
            });
        } catch (e) { el.textContent = e.message; }
    },
    async open(id) {
        const d = await API.get('/admin/tenants/' + id);
        const t = d.tenant;
        $('#a-d-title').textContent = `#${t.id} ${t.name}`;
        const owner = t.license.max_outlets >= 999; // edisi satu pemilik: tanpa langganan & paket
        const ownerUser = d.users.find(u => u.id === t.owner_user_id) || d.users.find(u => u.role === 'owner') || null;
        $('#a-d-body').innerHTML = `<div class="flex items-start gap-3 mb-4 p-3 rounded-xl border border-stone-200">
                <div class="flex-1 text-sm"><div class="font-bold">${esc(t.name)} ${t.status === 'suspended' ? '<span class="badge bg-stone-200 text-stone-600">Nonaktif</span>' : '<span class="badge bg-emerald-50 text-emerald-700">Aktif</span>'}</div>
                <div class="text-xs text-stone-500">${esc(t.phone || '-')} · dibuat ${fmtDate(t.created_at)}</div>
                <div class="text-xs text-stone-500">Pemilik: ${ownerUser ? `${esc(ownerUser.name)} · ${esc(ownerUser.email)}` : '-'}</div></div>
                <button id="a-edit" class="btn-light !py-1.5 text-xs"><i class="fas fa-pen"></i>Ubah</button></div>
            ${owner ? '' : `
            <div class="grid grid-cols-2 gap-y-1.5"><span class="text-stone-500">Status</span><span><span class="badge ${STATE_TONE[t.license.state]}">${STATE_LABEL[t.license.state]}</span></span>
                <span class="text-stone-500">Trial sampai</span><b>${fmtDate(t.trial_ends_at)}</b><span class="text-stone-500">Aktif sampai</span><b>${t.paid_until ? fmtDate(t.paid_until) : '-'}</b>
                <span class="text-stone-500">Paket</span><span>${this.planBadge(t)} <b>× ${t.outlet_packs || 0} outlet</b> (maks. ${t.license.max_outlets} outlet aktif)</span>
                <span class="text-stone-500">Tagihan</span><b>${rp(Features.price(t.plan, Math.max(1, t.outlet_packs), 1))}/bln · ${rp(Features.price(t.plan, Math.max(1, t.outlet_packs), 12))}/thn</b></div>
            ${t.license.state === 'trial' ? '<p class="text-xs text-sky-700 bg-sky-50 rounded-lg p-2 mt-2"><i class="fas fa-circle-info mr-1"></i>Selama trial semua fitur aktif. Batas paket berlaku setelah langganan dibayar.</p>' : ''}
            <div class="grid grid-cols-2 gap-2 mt-4">
                <button data-a="extend" class="btn-primary"><i class="fas fa-calendar-plus"></i>Perpanjang langganan</button>
                <button data-a="plan" class="btn-light"><i class="fas fa-arrow-right-arrow-left"></i>Ubah ke ${Features.planOf(t.plan).key === 'pro' ? 'Basic' : 'Pro'}</button>
                <button data-a="packs" class="btn-light"><i class="fas fa-layer-group"></i>Ubah jumlah outlet</button>
                <button data-a="extend_trial" class="btn-light"><i class="fas fa-hourglass-half"></i>Perpanjang trial</button>
                ${t.status === 'suspended' ? '<button data-a="unsuspend" class="btn-success"><i class="fas fa-play"></i>Aktifkan kembali</button>' : '<button data-a="suspend" class="btn-danger"><i class="fas fa-ban"></i>Tangguhkan</button>'}
            </div>`}
            <div class="flex items-center mt-6 mb-1"><h4 class="font-bold flex-1">Outlet</h4><button id="a-outlet-add" class="btn-primary !py-1.5 text-xs"><i class="fas fa-plus"></i>Outlet baru</button></div>
            <p class="text-xs text-stone-500 mb-2">Hanya admin yang membuat outlet & mengaktifkan/menonaktifkan outlet. Pengaturan lain (alamat, pajak, struk) diatur pemilik di Back Office → Outlet.</p>
            <div id="a-outlets" class="text-xs text-stone-500">Memuat…</div>
            <h4 class="font-bold mt-6 mb-1">Fitur</h4>
            <p class="text-xs text-stone-500 mb-2">Matikan fitur yang tidak dibutuhkan usaha ini. Berlaku langsung di kasir, dapur & back office (perangkat menyesuaikan saat memuat ulang data).</p>
            <div class="space-y-2">${Features.LIST.map(f => {
                const locked = t.license.state !== 'trial' && Features.planOf(t.plan).excludes.includes(f.key);
                return `<label class="flex items-start gap-3 p-3 rounded-xl border ${t.features[f.key] ? 'border-emerald-200 bg-emerald-50/40' : 'border-stone-200'} ${locked ? 'opacity-70' : 'cursor-pointer'}">
                <i class="fas ${f.icon} w-5 mt-0.5 text-center ${t.features[f.key] ? 'text-emerald-600' : 'text-stone-400'}"></i>
                <span class="flex-1"><b>${esc(f.label)}</b>${locked ? ' <span class="badge bg-violet-50 text-violet-700">Paket Pro</span>' : ''}<span class="block text-xs text-stone-500">${esc(f.desc)}</span></span>
                <input type="checkbox" data-feat="${f.key}" class="mt-1 w-5 h-5 accent-orange-500" ${t.features[f.key] ? 'checked' : ''} ${locked ? 'disabled' : ''}></label>`;
            }).join('')}</div>
            <h4 class="font-bold mt-6 mb-1">Usaha demo</h4>
            <p class="text-xs text-stone-500 mb-2">Hanya untuk usaha <b>demo</b>, jangan untuk toko sungguhan. Server membuat transaksi buku & kafe setiap jam sesuai jam buka (±50 transaksi/hari): shift pagi & sore, kas pas, tutup hari otomatis. Memakai tablet kasir pertama tiap outlet & staf kasirnya.</p>
            <label class="flex items-start gap-3 p-3 rounded-xl border ${t.demo_daily ? 'border-emerald-200 bg-emerald-50/40' : 'border-stone-200'} cursor-pointer">
                <i class="fas fa-wand-magic-sparkles w-5 mt-0.5 text-center ${t.demo_daily ? 'text-emerald-600' : 'text-stone-400'}"></i>
                <span class="flex-1"><b>Transaksi demo harian</b><span id="a-demo-info" class="block text-xs text-stone-500">${t.demo_daily ? 'Aktif' : 'Mati'}</span></span>
                <input type="checkbox" id="a-demo" class="mt-1 w-5 h-5 accent-orange-500" ${t.demo_daily ? 'checked' : ''}></label>
            ${t.demo_daily ? '<button id="a-demo-run" class="btn-light !py-1.5 text-xs mt-2"><i class="fas fa-forward"></i>Isi transaksi sampai sekarang</button>' : ''}
            <div class="flex items-center mt-6 mb-2"><h4 class="font-bold flex-1">Backup</h4><button id="a-backup" class="btn-light !py-1.5 text-xs"><i class="fas fa-cloud-arrow-up"></i>Backup sekarang</button></div>
            <div id="a-backups" class="text-xs text-stone-500">Memuat…</div>
            <h4 class="font-bold mt-6 mb-2">Akun</h4>${d.users.map(u => `<div class="flex items-center justify-between py-2 border-b border-stone-100"><div><b>${esc(u.name)}</b> <span class="badge bg-stone-100">${ROLE_LABEL[u.role]}</span><div class="text-xs text-stone-500">${esc(u.email)} · login ${timeAgo(u.last_login_at)}</div></div><button data-rp="${u.id}" class="btn-light !py-1.5 text-xs"><i class="fas fa-key"></i>Reset</button></div>`).join('')}
            <h4 class="font-bold mt-6 mb-2">Perangkat (${d.devices.filter(x => !x.revoked_at).length} aktif)</h4>${d.devices.map(x => `<div class="text-xs py-1 ${x.revoked_at ? 'line-through text-stone-400' : ''}">${esc(x.name)} · ${x.type} · outlet #${x.outlet_id} · ${timeAgo(x.last_seen_at)}</div>`).join('') || '<p class="text-stone-400 text-xs">-</p>'}
            <div class="flex items-center mt-6 mb-2"><h4 class="font-bold flex-1">Statistik harian</h4><button id="a-stats" class="btn-light !py-1.5 text-xs"><i class="fas fa-arrows-rotate"></i>Perbarui statistik</button></div>${d.stats.map(s => `<div class="flex justify-between text-xs py-1 border-b border-stone-100"><span>${fmtDay(s.date)}</span><span>${s.trx} trx · ${rp(s.sales)}</span></div>`).join('') || '<p class="text-stone-400 text-xs">Belum ada (diisi otomatis setiap malam)</p>'}
            <h4 class="font-bold mt-6 mb-2">Riwayat perubahan</h4>${d.logs.map(l => `<div class="text-xs py-1"><span class="text-stone-400">${fmtDateTime(l.created_at)}</span> ${esc(l.detail || l.action)}</div>`).join('')}`;
        $('#a-drawer').classList.remove('hidden');
        const act = async (action, extra = {}) => {
            try { await API.post(`/admin/tenants/${id}/subscription`, { action, ...extra }); toast('Tersimpan', 'success'); await this.load(); this.open(id); } catch (e) { errorDialog(e); }
        };
        $$('#a-d-body [data-a]').forEach(b => b.onclick = async () => {
            const a = b.dataset.a;
            if (a === 'extend') {
                const r = await SwalBase.fire({
                    title: 'Perpanjang langganan',
                    html: `<label class="label text-left">Paket</label><select id="ex-plan" class="input mb-3">${Object.values(Features.PLANS).map(pl => `<option value="${pl.key}" ${pl.key === Features.planOf(t.plan).key ? 'selected' : ''}>${pl.label} — ${rp(pl.monthly)}/bln · ${rp(pl.yearly)}/thn per outlet</option>`).join('')}</select>
                        <div class="grid grid-cols-2 gap-3"><div><label class="label text-left">Lama</label><select id="ex-m" class="input"><option value="1">1 bulan</option><option value="3">3 bulan</option><option value="6">6 bulan</option><option value="12">1 tahun</option><option value="24">2 tahun</option></select></div>
                        <div><label class="label text-left">Jumlah outlet berlangganan</label><input id="ex-p" type="number" min="1" value="${Math.max(1, t.outlet_packs)}" class="input"></div></div>
                        <div class="mt-3 p-3 rounded-xl bg-stone-50 text-left text-sm">Tagihan: <b id="ex-total"></b></div>`,
                    didOpen: () => {
                        const upd = () => { $('#ex-total').textContent = rp(Features.price($('#ex-plan').value, Number($('#ex-p').value), Number($('#ex-m').value))); };
                        ['#ex-plan', '#ex-m', '#ex-p'].forEach(s => { $(s).oninput = upd; $(s).onchange = upd; });
                        upd();
                    },
                    showCancelButton: true, confirmButtonText: 'Sudah dibayar — perpanjang',
                    preConfirm: () => ({ plan: $('#ex-plan').value, months: Number($('#ex-m').value), packs: Number($('#ex-p').value) })
                });
                if (r.isConfirmed) act('extend', r.value);
            }
            if (a === 'plan') {
                const to = Features.planOf(t.plan).key === 'pro' ? 'basic' : 'pro';
                const info = to === 'basic' ? 'Layar Dapur (KDS) & Inventori akan nonaktif (setelah masa trial). Resep & data stok tetap tersimpan.' : 'Layar Dapur (KDS) & Inventori bisa digunakan.';
                if (await confirmDialog(`Ubah paket ke ${Features.PLANS[to].label}?`, info, 'Ubah paket')) act('plan', { plan: to });
            }
            if (a === 'packs') { const v = await promptDialog('Jumlah outlet berlangganan', { input: 'number', value: t.outlet_packs, label: 'Tagihan dihitung per outlet aktif' }); if (v !== null) act('packs', { packs: Number(v) }); }
            if (a === 'extend_trial') { const v = await promptDialog('Tambah hari trial', { input: 'number', value: 7 }); if (v !== null) act('extend_trial', { days: Number(v) }); }
            if (a === 'suspend') { const v = await promptDialog('Alasan penangguhan', { validate: x => !x.trim() && 'Wajib diisi' }); if (v) act('suspend', { reason: v }); }
            if (a === 'unsuspend') act('unsuspend');
        });
        $$('#a-d-body [data-feat]').forEach(cb => cb.onchange = async () => {
            const f = Features.LIST.find(x => x.key === cb.dataset.feat);
            if (!cb.checked && !(await confirmDialog(`Nonaktifkan ${f.label}?`, f.desc, 'Nonaktifkan', true))) { cb.checked = true; return; }
            try {
                await API.put(`/admin/tenants/${id}/features`, { features: { [f.key]: cb.checked } });
                toast(`${f.label} ${cb.checked ? 'diaktifkan' : 'dinonaktifkan'}`, 'success');
                await this.load(); this.open(id);
            } catch (e) { cb.checked = !cb.checked; errorDialog(e); }
        });
        this.outlets(id);
        $('#a-edit').onclick = () => this.edit(id, t, ownerUser);
        $('#a-outlet-add').onclick = async () => {
            const r = await SwalBase.fire({
                title: 'Outlet baru',
                html: `<label class="label text-left">Nama outlet</label><input id="ao-name" class="input mb-3" maxlength="60" placeholder="mis. Cabang 2">
                    <div class="grid grid-cols-2 gap-3 mb-3"><div><label class="label text-left">Kode</label><input id="ao-code" class="input" maxlength="10" placeholder="CB2"></div><div><label class="label text-left">Telepon</label><input id="ao-phone" class="input" maxlength="30"></div></div>
                    <label class="label text-left">Alamat</label><input id="ao-addr" class="input mb-3" maxlength="200">
                    <div class="text-left text-sm space-y-1"><label class="flex items-center gap-2"><input id="ao-books" type="checkbox" checked class="w-4 h-4 accent-orange-500">Toko buku & ritel</label><label class="flex items-center gap-2"><input id="ao-cafe" type="checkbox" class="w-4 h-4 accent-orange-500">Kafe (menu, dapur/bar, meja)</label></div>`,
                showCancelButton: true, confirmButtonText: 'Buat outlet',
                preConfirm: () => {
                    const v = { name: $('#ao-name').value.trim(), code: $('#ao-code').value.trim(), phone: $('#ao-phone').value.trim(), address: $('#ao-addr').value.trim(), has_books: $('#ao-books').checked, has_cafe: $('#ao-cafe').checked };
                    if (!v.name) { SwalBase.showValidationMessage('Nama outlet wajib diisi'); return false; }
                    if (!v.has_books && !v.has_cafe) { SwalBase.showValidationMessage('Pilih minimal satu departemen'); return false; }
                    return v;
                }
            });
            if (!r.isConfirmed) return;
            try { await API.post(`/admin/tenants/${id}/outlets`, r.value); toast('Outlet dibuat — pemilik bisa melengkapi pengaturannya di Back Office', 'success'); await this.load(); this.open(id); } catch (e) { errorDialog(e); }
        };
        this.backups(id, t);
        if (t.demo_daily) API.get(`/admin/tenants/${id}/demo`).then(r => {
            const st = r.state || {};
            const el = $('#a-demo-info');
            if (el) el.textContent = `Aktif · terisi sampai ${st.cursor ? fmtDateTime(st.cursor) : '-'}${st.last_result ? ` · terakhir +${st.last_result.orders} transaksi` : ''}`;
        }).catch(() => { });
        $('#a-demo').onchange = async e => {
            const on = e.target.checked;
            if (on && !(await confirmDialog(`Aktifkan transaksi demo harian untuk "${t.name}"? Server akan terus membuat transaksi palsu di usaha ini setiap jam. Hanya untuk usaha demo.`))) { e.target.checked = false; return; }
            try { await API.put(`/admin/tenants/${id}/demo`, { enabled: on }); toast(on ? 'Transaksi demo harian aktif' : 'Transaksi demo harian dimatikan', 'success'); this.open(id); }
            catch (err) { e.target.checked = !on; errorDialog(err); }
        };
        if ($('#a-demo-run')) $('#a-demo-run').onclick = async e => {
            const b = e.currentTarget; b.disabled = true; b.innerHTML = '<i class="fas fa-spinner fa-spin"></i>Mengisi…';
            try { const r = await API.post(`/admin/tenants/${id}/demo/run`); toast(`+${r.orders} transaksi, ${r.days_closed} hari ditutup`, 'success'); await this.load(); this.open(id); }
            catch (err) { errorDialog(err); b.disabled = false; b.innerHTML = '<i class="fas fa-forward"></i>Isi transaksi sampai sekarang'; }
        };
        $('#a-backup').onclick = async () => {
            try { const r = await API.post(`/admin/tenants/${id}/backup`); toast(`Backup tersimpan (${Math.ceil(r.size / 1024)} KB)`, 'success'); this.backups(id, t); } catch (e) { errorDialog(e); }
        };
        $('#a-stats').onclick = async () => { try { await API.post(`/admin/tenants/${id}/refresh-stats`); await this.load(); this.open(id); toast('Statistik diperbarui', 'success'); } catch (e) { errorDialog(e); } };
        $$('#a-d-body [data-rp]').forEach(b => b.onclick = async () => {
            if (!(await confirmDialog('Reset password akun ini?'))) return;
            const r = await API.post(`/admin/users/${b.dataset.rp}/reset-password`);
            SwalBase.fire({ icon: 'success', title: 'Password sementara', html: `<div class="text-2xl font-mono font-bold">${esc(r.temp_password)}</div>` });
        });
    }
};
Admin.start();
