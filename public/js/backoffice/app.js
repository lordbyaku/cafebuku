// Back Office: kerangka aplikasi, router, form modal generik, filter outlet & tanggal, realtime
const BO = {
    pages: {},
    meta: null,
    me: null,
    listeners: {},
    rt: null,
    range: Store.get('bo_range') || { preset: 'today' },
    outletIds: Store.get('bo_outlets') || [],

    get isOwner() { return this.me && this.me.user.role === 'owner'; },
    /** Admin (superadmin): membuat & mengaktifkan/menonaktifkan outlet, mengatur fitur */
    get isAdmin() { return !!(this.me && this.me.user.superadmin); },
    get outlets() { return this.meta ? this.meta.outlets : []; },
    /** Keterangan outlet terpilih untuk judul laporan/ekspor */
    outletLabel() { const ids = this.outletIds; return !ids.length || ids.length === this.outlets.length ? 'Semua outlet (' + this.outlets.map(o => o.name).join(', ') + ')' : ids.map(id => this.outletName(id)).join(', '); },
    outletName(id) { const o = this.outlets.find(x => x.id === Number(id)); return o ? o.name : '-'; },
    channelName(code) { const c = this.meta && this.meta.channels.find(x => x.code === code); return c ? c.name : code; },

    page(name, def) { this.pages[name] = def; },
    /** Fitur tenant aktif? (diatur superadmin) */
    has(key) { return !this.meta || !this.meta.features || this.meta.features[key] !== false; },
    /** Fitur aktif, atau dimatikan tetapi masih ada saldo yang harus diselesaikan (DP, voucher, hak supplier titipan) */
    active(key) { return this.has(key) || !!(this.meta && this.meta.pending && this.meta.pending[key]); },
    featureOff(view, label, key) {
        const lic = this.meta && this.meta.license;
        const proOnly = ['kds', 'inventory'].includes(key) && lic && (lic.p || lic.plan) === 'basic';
        const msg = proOnly ? 'Fitur ini termasuk <b>paket Pro</b> (Rp 200.000/bulan per outlet). Hubungi admin ReLa untuk upgrade.' : 'Fitur ini dinonaktifkan untuk usaha Anda. Hubungi admin ReLa jika ingin memakainya.';
        view.innerHTML = `<div class="card p-10 text-center max-w-lg mx-auto"><i class="fas fa-toggle-off text-4xl text-stone-300"></i><h3 class="font-bold mt-3">Fitur ${esc(label)} tidak aktif</h3><p class="text-sm text-stone-500 mt-1">${msg}</p></div>`;
    },

    // ---------------------------------------------------------------- start
    async start() {
        if (!Auth.user) { location.href = '/'; return; }
        API.mode = 'user';
        API.onAuthLost = () => { Auth.user = null; location.href = '/'; };
        try {
            this.me = await API.get('/auth/me');
            if (!this.me.tenant) { location.href = this.me.user.superadmin ? '/admin.html' : '/'; return; }
            this.meta = await API.get('/t/meta');
        } catch (e) {
            if (e.status === 401) { Auth.user = null; location.href = '/'; return; }
            document.getElementById('view').innerHTML = `<div class="card p-8 text-center"><i class="fas fa-wifi text-4xl text-stone-300"></i><p class="mt-3">${esc(e.message)}</p><button class="btn-primary mt-4" onclick="location.reload()">Coba lagi</button></div>`;
            return;
        }
        this.outletIds = this.outletIds.filter(id => this.outlets.some(o => o.id === id));
        this.renderShell();
        this.connectRealtime();
        window.addEventListener('hashchange', () => this.route());
        this.route();
        Pwa.init();
    },

    renderShell() {
        const u = this.me.user, t = this.me.tenant;
        $('#tenant-name').textContent = t.name;
        $('#user-role').textContent = `${u.name} · ${ROLE_LABEL[u.role] || u.role}`;
        $('#user-avatar').textContent = u.name.split(' ').map(s => s[0]).join('').slice(0, 2).toUpperCase();
        const books = this.outlets.some(o => o.has_books), cafe = this.outlets.some(o => o.has_cafe);
        const nav = [
            ['UTAMA'], ['dashboard', 'fa-chart-line', 'Dashboard'], ['transactions', 'fa-receipt', 'Transaksi'], ['reports', 'fa-file-lines', 'Laporan Penjualan'], ['finance', 'fa-scale-balanced', 'Keuangan Departemen'],
            ...(books ? [['TOKO BUKU'], ['books', 'fa-book', 'Katalog Buku'], ['bookstock', 'fa-boxes-stacked', 'Stok & Pembelian'], ['consign', 'fa-handshake', 'Konsinyasi'], ['bookreports', 'fa-chart-column', 'Laporan Buku']] : []),
            ...(cafe ? [['KAFE'], ['menu', 'fa-utensils', 'Menu & Harga'], ['inventory', 'fa-wheat-awn', 'Bahan Baku Kafe']] : []),
            ['PELANGGAN'], ['marketing', 'fa-tags', 'Promo & Pelanggan'], ...(this.active('preorder') || this.active('giftcard') ? [['deposits', 'fa-ticket', 'Pre-order & Voucher']] : []), ...(books ? [['webshop', 'fa-globe', 'Toko Online']] : []),
            ['OUTLET'], ['outlets', 'fa-store', this.has('tables') ? 'Outlet & Meja' : 'Outlet'], ['devices', 'fa-tablet-screen-button', 'Perangkat'], ['staff', 'fa-users', 'Staff & Akses'],
            ['LAINNYA'], ['settings', 'fa-gear', 'Pengaturan'], ['tutorial', 'fa-graduation-cap', 'Panduan & Training', '/tutorial.html']
        ].filter(n => !this.PAGE_FEATURE[n[0]] || this.active(this.PAGE_FEATURE[n[0]][0]))
            .filter((n, i, all) => n.length > 1 || (all[i + 1] && all[i + 1].length > 1)); // judul grup tanpa isi disembunyikan
        if (u.superadmin) nav.push(['admin', 'fa-user-shield', 'Superadmin', '/admin.html']);
        $('#nav').innerHTML = nav.map(n => n.length === 1
            ? `<div class="px-3 pt-4 pb-1 text-[10px] uppercase tracking-wider text-stone-500">${n[0]}</div>`
            : `<a href="${n[3] || '#' + n[0]}" data-page="${n[0]}" class="nav-item"><i class="fas ${n[1]} w-4"></i>${n[2]}</a>`).join('');
        const lic = t.license;
        $('#license-box').innerHTML = lic.max_outlets >= 999
            ? `<div class="text-stone-400">ReLa POS - Buku & Cafe</div><div class="text-white font-semibold">Edisi pemilik</div><div class="text-stone-500">${this.outlets.filter(o => o.is_active).length} outlet aktif</div>`
            : `<div class="text-stone-400">Langganan</div><div class="text-white font-semibold">${esc(licenseText(lic))}</div><div class="text-stone-500">${this.outlets.filter(o => o.is_active).length}/${lic.max_outlets} outlet aktif</div>`;
        const banner = $('#license-banner');
        const daysLeft = Math.ceil((lic.until - Date.now()) / 86400000);
        if (lic.state === 'expired' || lic.state === 'suspended') {
            banner.className = 'bg-red-600 text-white text-sm px-4 py-2';
            banner.innerHTML = `<i class="fas fa-triangle-exclamation mr-2"></i>Langganan ${lic.state === 'suspended' ? 'ditangguhkan' : 'berakhir'}. Kasir tidak dapat membuat transaksi baru. Hubungi admin untuk memperpanjang.`;
        } else if (lic.state === 'grace' || (lic.state === 'trial' && daysLeft <= 5) || (lic.state === 'active' && daysLeft <= 7)) {
            banner.className = 'bg-amber-500 text-white text-sm px-4 py-2';
            banner.innerHTML = `<i class="fas fa-clock mr-2"></i>${lic.state === 'grace' ? 'Masa tenggang' : lic.state === 'trial' ? 'Trial' : 'Langganan'} berakhir ${lic.state === 'grace' ? fmtDate(lic.grace_until) : 'dalam ' + Math.max(0, daysLeft) + ' hari'}. Perpanjang agar kasir tetap berjalan.`;
        }
        $('#btn-logout').onclick = async () => { if (await confirmDialog('Keluar dari Back Office?')) { Auth.logoutUser(); location.href = '/'; } };
        $('#btn-menu').onclick = () => this.toggleSidebar(true);
        $('#sidebar-backdrop').onclick = () => this.toggleSidebar(false);
        $$('#bo-modal [data-close]').forEach(b => b.onclick = () => closeModal('bo-modal'));
        $$('#bo-drawer [data-close]').forEach(b => b.onclick = () => $('#bo-drawer').classList.add('hidden'));
        $('#bo-drawer').addEventListener('click', e => { if (e.target.id === 'bo-drawer') $('#bo-drawer').classList.add('hidden'); });
    },

    toggleSidebar(open) {
        $('#sidebar').classList.toggle('-translate-x-full', !open);
        $('#sidebar-backdrop').classList.toggle('hidden', !open);
    },

    // ---------------------------------------------------------------- router
    PAGE_FEATURE: { marketing: ['marketing', 'Promo & Pelanggan'], inventory: ['inventory', 'Bahan Baku Kafe'], consign: ['consign', 'Konsinyasi'], webshop: ['webshop', 'Toko Online'] },

    async route() {
        const name = (location.hash.slice(1) || 'dashboard').split('/')[0];
        const page = this.pages[name] || this.pages.dashboard;
        this.listeners = {};
        this.routeSeq = (this.routeSeq || 0) + 1;
        $$('#nav [data-page]').forEach(a => a.classList.toggle('active', a.dataset.page === name));
        this.toggleSidebar(false);
        $('#page-title').textContent = page.title;
        $('#header-tools').innerHTML = '';
        const view = $('#view');
        view.innerHTML = '<div class="py-20 text-center text-stone-400"><i class="fas fa-spinner fa-spin text-2xl"></i></div>';
        const pf = this.PAGE_FEATURE[name];
        if (pf && !this.active(pf[0])) return this.featureOff(view, pf[1], pf[0]);
        try {
            await page.render(view);
            if (pf && !this.has(pf[0])) view.insertAdjacentHTML('afterbegin', `<div class="mb-3 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-4 py-2"><i class="fas fa-circle-info"></i> Fitur <b>${esc(pf[1])}</b> dimatikan admin. Halaman ini tetap terbuka hanya untuk menyelesaikan saldo yang tersisa.</div>`);
        }
        catch (e) { view.innerHTML = `<div class="card p-8 text-center text-red-600">${esc(e.message)}</div>`; console.error(e); }
    },
    refresh() { this.route(); },

    // ---------------------------------------------------------------- realtime
    connectRealtime() {
        this.rt = new Realtime(async () => wsUrl({ token: await API.userToken() }));
        this.rt.onStatus(s => {
            const el = $('#rt-status');
            el.className = 'badge ' + (s === 'online' ? 'bg-emerald-50 text-emerald-700' : 'bg-stone-100 text-stone-500');
            el.innerHTML = `<i class="fas fa-circle text-[7px] mr-1 ${s === 'online' ? 'blink' : ''}"></i>${s === 'online' ? 'Live' : s === 'connecting' ? 'Menyambung…' : 'Offline'}`;
        });
        this.rt.on('*', msg => (this.listeners[msg.type] || []).forEach(f => f(msg.data)));
        this.rt.on('web.order', w => { if (['waiting', 'verifying', 'paid'].includes(w.status)) toast(w.status === 'waiting' ? `Pesanan website baru: ${w.doc_no}` : w.status === 'verifying' ? `Bukti transfer ${w.doc_no} perlu dicek` : `${w.doc_no} sudah dibayar`, 'info', 5000); });
        this.rt.connect();
        window.addEventListener('online', () => this.rt.reconnectNow());
    },
    on(type, fn) { (this.listeners[type] ||= []).push(fn); },
    /**
     * Muat ulang data karena event realtime, dihemat: paling sering sekali per `gap` ms dan hanya saat tab terlihat
     * (tab di latar belakang menunggu sampai dibuka lagi). Mencegah ribuan muat ulang per hari pada outlet ramai.
     */
    live(fn, gap = 60000) {
        const seq = this.routeSeq;
        let last = 0, timer = null, pending = false;
        const run = () => {
            timer = null;
            if (seq !== this.routeSeq) return;
            if (document.hidden) { pending = true; return; }
            pending = false; last = Date.now(); fn();
        };
        document.addEventListener('visibilitychange', () => { if (!document.hidden && pending && seq === this.routeSeq) run(); });
        return () => {
            if (timer) return;
            const wait = Math.max(1500, gap - (Date.now() - last));
            timer = setTimeout(run, wait);
        };
    },

    // ---------------------------------------------------------------- filter
    /** Aturan hari bisnis outlet terpilih: zona waktu + jam pergantian hari (default 04:00) */
    dayRule() {
        const o = this.outlets.find(x => this.outletIds.includes(x.id)) || this.outlets[0] || {};
        return { tz: o.tz_offset_min != null ? o.tz_offset_min : 420, cutoff: o.day_cutoff_hour != null ? o.day_cutoff_hour : 4 };
    },
    /** "Hari ini" = hari bisnis (transaksi pukul 01:00 masih masuk hari kemarin bila pergantian hari 04:00) */
    businessToday() { const r = this.dayRule(); return businessDate(Date.now(), r.tz, r.cutoff); },

    rangeDates() {
        const today = this.businessToday();
        const p = this.range.preset;
        if (p === 'today') return { from: today, to: today };
        if (p === 'yesterday') return { from: addDays(today, -1), to: addDays(today, -1) };
        if (p === '7d') return { from: addDays(today, -6), to: today };
        if (p === '30d') return { from: addDays(today, -29), to: today };
        if (p === 'month') return { from: today.slice(0, 8) + '01', to: today };
        if (p === 'lastmonth') { const end = addDays(today.slice(0, 8) + '01', -1); return { from: end.slice(0, 8) + '01', to: end }; }
        return { from: this.range.from || today, to: this.range.to || today };
    },
    /** Periode lengkap dengan tahun untuk ekspor, mis. 01/10/2026 – 13/10/2026 */
    periodText() { const r = this.rangeDates(), f = d => d.split('-').reverse().join('/'); return r.from === r.to ? f(r.from) : f(r.from) + ' – ' + f(r.to); },
    rangeLabel() { const r = this.rangeDates(); return r.from === r.to ? fmtDay(r.from) : `${fmtDay(r.from)} – ${fmtDay(r.to)}`; },
    /** Keterangan kecil saat hari bisnis belum berganti (lewat tengah malam, sebelum jam pergantian) */
    dayHint() {
        const r = this.dayRule();
        if (!r.cutoff) return '';
        const cal = businessDate(Date.now(), r.tz, 0);
        return cal !== this.businessToday() ? `Hari bisnis masih ${fmtDay(this.businessToday())} sampai pukul ${String(r.cutoff).padStart(2, '0')}:00` : '';
    },

    /** Kontrol tanggal + outlet di header. opts: {outlet:'multi'|'single'|false, date:true, onChange} */
    filters(opts) {
        const tools = $('#header-tools');
        const presets = [['today', 'Hari ini'], ['yesterday', 'Kemarin'], ['7d', '7 hari'], ['30d', '30 hari'], ['month', 'Bulan ini'], ['lastmonth', 'Bulan lalu'], ['custom', 'Pilih tanggal…']];
        let html = '';
        if (opts.outlet) {
            html += `<div class="relative"><button id="f-outlet" class="btn-outline !py-2"><i class="fas fa-store text-brand-500"></i><span id="f-outlet-label"></span><i class="fas fa-chevron-down text-xs text-stone-400"></i></button>
                <div id="f-outlet-dd" class="hidden absolute top-11 left-0 z-30 w-64 card shadow-xl p-2"></div></div>`;
        }
        if (opts.date) {
            html += `<button id="f-prev" class="btn-light !py-2 !px-2.5" title="Periode sebelumnya"><i class="fas fa-chevron-left"></i></button><select id="f-range" class="input !w-auto !py-2">${presets.map(p => `<option value="${p[0]}" ${this.range.preset === p[0] ? 'selected' : ''}>${p[1]}</option>`).join('')}</select>
                <span id="f-custom" class="${this.range.preset === 'custom' ? 'flex' : 'hidden'} items-center gap-1"><input type="date" id="f-from" class="input !w-auto !py-2" value="${this.rangeDates().from}"><span>–</span><input type="date" id="f-to" class="input !w-auto !py-2" value="${this.rangeDates().to}"></span><button id="f-next" class="btn-light !py-2 !px-2.5" title="Periode berikutnya"><i class="fas fa-chevron-right"></i></button>`;
            const hint = this.dayHint();
            if (hint) html += `<span class="text-[11px] text-stone-500" title="Transaksi sebelum jam pergantian hari masuk ke hari bisnis sebelumnya (atur di Outlet → Pengaturan)"><i class="fas fa-moon mr-1"></i>${esc(hint)}</span>`;
        }
        tools.innerHTML = html;
        const fire = () => opts.onChange && opts.onChange();
        if (opts.date) {
            $('#f-range').onchange = e => {
                this.range = { ...this.rangeDates(), preset: e.target.value };
                Store.set('bo_range', this.range);
                $('#f-custom').classList.toggle('hidden', e.target.value !== 'custom');
                $('#f-custom').classList.toggle('flex', e.target.value === 'custom');
                fire();
            };
            const onDate = () => { this.range = { preset: 'custom', from: $('#f-from').value, to: $('#f-to').value < $('#f-from').value ? $('#f-from').value : $('#f-to').value }; Store.set('bo_range', this.range); fire(); };
            $('#f-from').onchange = onDate; $('#f-to').onchange = onDate;
            // ◀ ▶ geser periode sepanjang rentangnya (1 hari, 7 hari, 1 bulan…)
            const shift = dir => {
                const r = this.rangeDates(), p = this.range.preset;
                let from, to;
                if (p === 'month' || p === 'lastmonth' || (r.from.endsWith('-01') && addDays(r.to, 1).endsWith('-01'))) {
                    const base = dir < 0 ? addDays(r.from, -1) : addDays(r.to, 1);
                    from = base.slice(0, 8) + '01';
                    to = addDays((Number(base.slice(5, 7)) === 12 ? (Number(base.slice(0, 4)) + 1) + '-01' : base.slice(0, 5) + String(Number(base.slice(5, 7)) + 1).padStart(2, '0')) + '-01', -1);
                } else {
                    const len = Math.round((Date.parse(r.to) - Date.parse(r.from)) / 86400000) + 1;
                    from = addDays(r.from, dir * len); to = addDays(r.to, dir * len);
                }
                if (dir > 0 && from > this.businessToday()) return toast('Sudah periode terbaru');
                this.range = { preset: 'custom', from, to };
                Store.set('bo_range', this.range);
                $('#f-range').value = 'custom';
                $('#f-custom').classList.remove('hidden'); $('#f-custom').classList.add('flex');
                $('#f-from').value = from; $('#f-to').value = to;
                fire();
            };
            $('#f-prev').onclick = () => shift(-1);
            $('#f-next').onclick = () => shift(1);
        }
        if (opts.outlet) {
            const multi = opts.outlet === 'multi';
            if (!multi && this.outletIds.length !== 1) this.outletIds = [this.outlets[0] && this.outlets[0].id].filter(Boolean);
            const renderDD = () => {
                const ids = this.outletIds;
                $('#f-outlet-label').textContent = !ids.length || ids.length === this.outlets.length ? (multi ? `Semua Outlet (${this.outlets.length})` : this.outletName(ids[0])) : ids.length === 1 ? this.outletName(ids[0]) : `${ids.length} outlet`;
                $('#f-outlet-dd').innerHTML = (multi ? `<label class="flex items-center gap-2 px-2 py-2 rounded-lg hover:bg-stone-50 font-semibold"><input type="checkbox" data-all ${!ids.length ? 'checked' : ''} class="accent-orange-500 w-4 h-4">Semua outlet</label><div class="border-t border-stone-100 my-1"></div>` : '') +
                    this.outlets.map(o => `<label class="flex items-center gap-2 px-2 py-2 rounded-lg hover:bg-stone-50"><input type="${multi ? 'checkbox' : 'radio'}" name="f-o" value="${o.id}" ${ids.includes(o.id) ? 'checked' : ''} class="accent-orange-500 w-4 h-4"><span class="flex-1">${esc(o.name)}</span>${o.is_active ? '' : '<span class="badge bg-stone-100 text-stone-400">nonaktif</span>'}</label>`).join('');
                $$('#f-outlet-dd input').forEach(inp => inp.onchange = () => {
                    if (inp.dataset.all !== undefined) this.outletIds = [];
                    else if (multi) this.outletIds = $$('#f-outlet-dd input[name=f-o]:checked').map(x => Number(x.value));
                    else { this.outletIds = [Number(inp.value)]; $('#f-outlet-dd').classList.add('hidden'); }
                    if (multi && this.outletIds.length === this.outlets.length) this.outletIds = [];
                    Store.set('bo_outlets', this.outletIds);
                    renderDD(); fire();
                });
            };
            renderDD();
            $('#f-outlet').onclick = e => { e.stopPropagation(); $('#f-outlet-dd').classList.toggle('hidden'); };
            document.addEventListener('click', e => { const dd = $('#f-outlet-dd'); if (dd && !dd.contains(e.target)) dd.classList.add('hidden'); });
        }
    },
    /** Query string outlet+tanggal */
    qs(extra = {}) {
        const r = this.rangeDates();
        const p = { from: r.from, to: r.to, ...extra };
        if (this.outletIds.length) p.outlets = this.outletIds.join(',');
        return new URLSearchParams(p).toString();
    },
    singleOutlet() { return this.outletIds[0] || (this.outlets[0] && this.outlets[0].id); },

    // ---------------------------------------------------------------- form modal generik
    /**
     * fields: [{name, label, type, options, value, required, help, placeholder, min, max, step, col}]
     * type: text|email|password|number|money|textarea|select|checkbox|checks|color|time|date|html|section
     */
    /** Modal isi bebas (tanpa form field generik) */
    modal({ title, body, size = 'max-w-lg' }) {
        $('#bo-modal-title').textContent = title;
        $('#bo-modal-box').className = `bg-white rounded-2xl w-full ${size} max-h-[92vh] flex flex-col overflow-hidden`;
        const form = $('#bo-modal-form');
        form.innerHTML = body;
        form.onsubmit = e => e.preventDefault();
        $('#bo-modal-foot').innerHTML = '<button type="button" data-close class="btn-light">Tutup</button>';
        $$('#bo-modal-foot [data-close]').forEach(b => b.onclick = () => closeModal('bo-modal'));
        openModal('bo-modal');
        return form;
    },

    form({ title, fields, submitText = 'Simpan', size = 'max-w-lg', onSubmit, extraButtons = '' }) {
        $('#bo-modal-title').textContent = title;
        $('#bo-modal-box').className = `bg-white rounded-2xl w-full ${size} max-h-[92vh] flex flex-col overflow-hidden`;
        const form = $('#bo-modal-form');
        form.innerHTML = `<div class="grid grid-cols-2 gap-3">${fields.map(f => this.fieldHtml(f)).join('')}</div><button type="submit" class="hidden"></button>`;
        $('#bo-modal-foot').innerHTML = `${extraButtons}<button type="button" data-close class="btn-light">Batal</button><button type="button" id="bo-modal-submit" class="btn-primary">${esc(submitText)}</button>`;
        $$('#bo-modal-foot [data-close]').forEach(b => b.onclick = () => closeModal('bo-modal'));
        const submit = async () => {
            if (!form.reportValidity()) return;
            const btn = $('#bo-modal-submit');
            btn.disabled = true;
            try {
                await onSubmit(this.readForm(fields), form);
                closeModal('bo-modal');
            } catch (e) { errorDialog(e); } finally { btn.disabled = false; }
        };
        $('#bo-modal-submit').onclick = submit;
        form.onsubmit = e => { e.preventDefault(); submit(); };
        openModal('bo-modal');
        const first = form.querySelector('input:not([type=checkbox]),select,textarea');
        if (first) setTimeout(() => first.focus(), 50);
        return form;
    },
    fieldHtml(f) {
        const col = f.col === 1 ? 'col-span-2 sm:col-span-1' : 'col-span-2';
        const v = f.value ?? '';
        const req = f.required ? 'required' : '';
        const help = f.help ? `<p class="text-[11px] text-stone-400 mt-1">${f.help}</p>` : '';
        const lab = f.label ? `<label class="label">${esc(f.label)}${f.required ? ' *' : ''}</label>` : '';
        const attrs = `name="${f.name}" ${req} ${f.placeholder ? `placeholder="${esc(f.placeholder)}"` : ''} ${f.min !== undefined ? `min="${f.min}"` : ''} ${f.max !== undefined ? `max="${f.max}"` : ''} ${f.maxlength ? `maxlength="${f.maxlength}"` : ''} ${f.pattern ? `pattern="${f.pattern}"` : ''}`;
        switch (f.type) {
            case 'section': return `<div class="col-span-2 pt-2 text-xs font-bold uppercase tracking-wider text-stone-400">${esc(f.label)}</div>`;
            case 'html': return `<div class="${col}">${f.html}</div>`;
            case 'textarea': return `<div class="${col}">${lab}<textarea ${attrs} rows="${f.rows || 3}" class="input">${esc(v)}</textarea>${help}</div>`;
            case 'select': return `<div class="${col}">${lab}<select ${attrs} class="input">${f.options.map(o => `<option value="${esc(o.value)}" ${String(o.value) === String(v) ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>${help}</div>`;
            case 'checkbox': return `<div class="${col}"><label class="flex items-start gap-2 text-sm py-1"><input type="checkbox" name="${f.name}" ${v ? 'checked' : ''} class="mt-0.5 accent-orange-500 w-4 h-4"><span>${esc(f.label)}${help}</span></label></div>`;
            case 'checks': return `<div class="${col}">${lab}<div class="grid grid-cols-2 gap-1 max-h-48 overflow-y-auto thin-scroll border border-stone-200 rounded-xl p-2">${f.options.map(o => `<label class="flex items-center gap-2 text-sm py-1"><input type="checkbox" data-checks="${f.name}" value="${esc(o.value)}" ${(v || []).map(String).includes(String(o.value)) ? 'checked' : ''} class="accent-orange-500 w-4 h-4">${esc(o.label)}</label>`).join('') || '<span class="text-xs text-stone-400">Belum ada pilihan</span>'}</div>${help}</div>`;
            case 'money': return `<div class="${col}">${lab}<div class="relative"><span class="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 text-sm">Rp</span><input type="number" step="1" min="0" ${attrs} value="${esc(v)}" class="input pl-9"></div>${help}</div>`;
            default: return `<div class="${col}">${lab}<input type="${f.type || 'text'}" ${f.step ? `step="${f.step}"` : ''} ${attrs} value="${esc(v)}" class="input ${f.type === 'color' ? 'h-11 p-1' : ''}">${help}</div>`;
        }
    },
    readForm(fields) {
        const form = $('#bo-modal-form');
        const out = {};
        for (const f of fields) {
            if (!f.name || f.type === 'section' || f.type === 'html') continue;
            if (f.type === 'checkbox') { out[f.name] = form.elements[f.name].checked; continue; }
            if (f.type === 'checks') {
                out[f.name] = $$(`[data-checks="${f.name}"]:checked`, form).map(x => (f.numeric ? Number(x.value) : x.value));
                continue;
            }
            const el = form.elements[f.name];
            if (!el) continue;
            const raw = el.value;
            out[f.name] = ['number', 'money'].includes(f.type) ? (raw === '' ? (f.nullable ? null : 0) : Number(raw)) : raw;
        }
        return out;
    },

    drawer(title, body, foot = '', wide = false) {
        const panel = $('#bo-drawer-title').closest('.bg-white');
        panel.classList.toggle('max-w-md', !wide); panel.classList.toggle('max-w-3xl', !!wide);
        $('#bo-drawer-title').textContent = title;
        $('#bo-drawer-body').innerHTML = body;
        $('#bo-drawer-foot').innerHTML = foot;
        $('#bo-drawer-foot').classList.toggle('hidden', !foot);
        $('#bo-drawer').classList.remove('hidden');
    },

    /** Tab sederhana di dalam halaman */
    tabs(el, tabs, active, onChange) {
        el.innerHTML = `<div class="inline-flex flex-wrap bg-stone-200/70 rounded-xl p-1 gap-1">${tabs.map(t => `<button data-tab="${t[0]}" class="tab ${t[0] === active ? 'active' : ''}">${t[1]}</button>`).join('')}</div>`;
        $$('[data-tab]', el).forEach(b => b.onclick = () => { $$('[data-tab]', el).forEach(x => x.classList.toggle('active', x === b)); onChange(b.dataset.tab); });
    },

    empty(icon, text, action = '') {
        return `<div class="card p-10 text-center text-stone-500"><i class="fas ${icon} text-4xl text-stone-300"></i><p class="mt-3">${text}</p>${action}</div>`;
    },

    kpi(label, value, sub = '', icon = '', tone = '') {
        return `<div class="card p-4"><div class="flex items-center justify-between text-sm text-stone-500">${esc(label)}${icon ? `<i class="fas ${icon} text-brand-500"></i>` : ''}</div>
            <div class="text-2xl font-extrabold mt-1 whitespace-nowrap">${value}</div>${sub ? `<div class="text-xs mt-1 ${tone}">${sub}</div>` : ''}</div>`;
    }
};

const OUTLET_COLORS = ['#f97316', '#0ea5e9', '#22c55e', '#a855f7', '#ef4444', '#eab308', '#14b8a6', '#ec4899', '#6366f1', '#84cc16'];
const outletColor = id => OUTLET_COLORS[(BO.outlets.findIndex(o => o.id === id) + OUTLET_COLORS.length) % OUTLET_COLORS.length];

/**
 * Chart bersama Back Office: tombol pilih tipe (Batang / Garis / Area, diingat per perangkat di localStorage "bo_chart_<key>")
 * + konfigurasi Chart.js yang seragam: angka format Indonesia, tooltip memuat semua seri (urut nilai terbesar) + Total.
 * Area TIDAK ditumpuk: tinggi tiap garis = nilai seri itu sendiri (seri kecil digambar paling depan).
 * Batang boleh ditumpuk (stacked) bila serinya bisa dijumlah (mis. per outlet / per departemen).
 */
const BOChart = {
    KINDS: [['bar', 'fa-chart-column', 'Batang'], ['line', 'fa-chart-line', 'Garis'], ['area', 'fa-chart-area', 'Area']],
    kind(key, def = 'bar') { const t = Store.get('bo_chart_' + key); return this.KINDS.some(k => k[0] === t) ? t : def; },
    toggle(key) {
        return `<div class="flex bg-stone-100 rounded-lg p-0.5 text-xs" data-chart-type="${key}">${this.KINDS.map(([k, ic, l]) => `<button type="button" data-t="${k}" class="px-2 py-1 rounded-md font-semibold" title="Tampilkan sebagai ${l.toLowerCase()}"><i class="fas ${ic}"></i><span class="hidden md:inline ml-1">${l}</span></button>`).join('')}</div>`;
    },
    bind(key, def, redraw) {
        const btns = $$(`[data-chart-type="${key}"] [data-t]`);
        const paint = () => btns.forEach(b => { const on = b.dataset.t === this.kind(key, def); b.classList.toggle('bg-white', on); b.classList.toggle('text-brand-600', on); b.classList.toggle('shadow-sm', on); b.classList.toggle('text-stone-500', !on); b.setAttribute('aria-pressed', String(on)); });
        paint();
        btns.forEach(b => b.onclick = () => { Store.set('bo_chart_' + key, b.dataset.t); paint(); redraw(); });
    },
    /**
     * Kartu chart yang bisa dibuka/diminimalkan (pilihan diingat per perangkat: "bo_chart_open_<key>"). Bawaan: diminimalkan.
     * kinds: tampilkan tombol Batang/Garis/Area. Setelah HTML terpasang, panggil BOChart.mount(key, …).
     */
    card(key, title, canvasId, { height = 'h-64', cls = 'mb-4', open = false, kinds = true, note = '' } = {}) {
        const on = this.isOpen(key, open);
        return `<div class="card p-4 ${cls}" data-chart-box="${key}"><div class="flex justify-between items-center gap-2 min-h-[2rem]"><h3 class="font-bold min-w-0"><button type="button" data-chart-fold aria-expanded="${on}" class="flex items-center gap-2 text-left"><i class="fas fa-chevron-right text-xs text-stone-400 transition-transform ${on ? 'rotate-90' : ''}"></i><span data-chart-title>${esc(title)}</span></button></h3>
            <div class="flex items-center gap-2 ${on ? '' : 'hidden'}" data-chart-part>${note ? `<span class="text-xs text-stone-500 hidden sm:inline">${esc(note)}</span>` : ''}${kinds ? this.toggle(key) : ''}</div><span class="text-xs text-stone-500 ${on ? 'hidden' : ''}" data-chart-hint>Klik untuk melihat chart</span></div>
            <div class="${height} mt-2 ${on ? '' : 'hidden'}" data-chart-part><canvas id="${canvasId}"></canvas></div></div>`;
    },
    isOpen(key, def = false) { const v = Store.get('bo_chart_open_' + key); return v === null ? def : !!v; },
    /** Pasang tombol kartu, lalu gambar bila terbuka. draw hanya dipanggil saat kartu terbuka. */
    mount(key, { def = 'bar', open = false } = {}, draw) {
        const box = $(`[data-chart-box="${key}"]`), btn = $('[data-chart-fold]', box);
        this.bind(key, def, draw);
        btn.onclick = () => {
            const on = !this.isOpen(key, open);
            Store.set('bo_chart_open_' + key, on);
            btn.setAttribute('aria-expanded', String(on));
            $('i', btn).classList.toggle('rotate-90', on);
            $$('[data-chart-part]', box).forEach(x => x.classList.toggle('hidden', !on));
            $('[data-chart-hint]', box).classList.toggle('hidden', on);
            if (on) draw();
        };
        if (this.isOpen(key, open)) draw();
    },
    /** Label sumbu ringkas: 1,5 jt · 250 rb · 2 M */
    short(v) {
        const f = x => x.toLocaleString('id-ID', { maximumFractionDigits: 1 }), a = Math.abs(v);
        return a >= 1e9 ? f(v / 1e9) + ' M' : a >= 1e6 ? f(v / 1e6) + ' jt' : a >= 1e3 ? f(v / 1e3) + ' rb' : f(v);
    },
    /** series: [{ label, data, color(hex), dash? }] · stacked: batang ditumpuk · total: tampilkan Total di tooltip · money: format Rupiah */
    make(canvas, { kind = 'bar', labels, series, stacked = false, total = false, money = true }) {
        const bar = kind === 'bar', area = kind === 'area';
        const fmt = v => money ? rp(v) : num(v);
        const sums = series.map(s => s.data.reduce((a, b) => a + (Number(b) || 0), 0));
        const rank = sums.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
        const datasets = series.map((s, i) => bar
            ? { label: s.label, data: s.data, backgroundColor: s.color, borderRadius: 4, order: i }
            : { label: s.label, data: s.data, borderColor: s.color, backgroundColor: area && !s.dash ? s.color + '33' : s.color, fill: area && !s.dash ? 'origin' : false, borderDash: s.dash ? [6, 4] : [], tension: 0.3, borderWidth: 2, pointRadius: s.dash || labels.length > 31 ? 0 : 2, pointHoverRadius: 4, order: area ? rank.indexOf(i) : i });
        return new Chart(canvas, {
            type: bar ? 'bar' : 'line',
            data: { labels, datasets },
            options: {
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                plugins: {
                    legend: { position: 'bottom', labels: { boxWidth: 10, sort: (a, b) => a.datasetIndex - b.datasetIndex } },
                    tooltip: { itemSort: (a, b) => (Number(b.raw) || 0) - (Number(a.raw) || 0), callbacks: { label: c => ` ${c.dataset.label}: ${fmt(c.raw)}`, footer: items => total && items.length > 1 ? 'Total: ' + fmt(items.reduce((t, x) => t + (Number(x.raw) || 0), 0)) : '' } }
                },
                scales: { x: { stacked: bar && stacked, grid: { display: false } }, y: { stacked: bar && stacked, beginAtZero: true, ticks: { callback: v => this.short(v) } } }
            }
        });
    }
};

const delta = (cur, prev) => {
    if (!prev) return cur ? '<span class="text-emerald-600"><i class="fas fa-arrow-up"></i> baru</span>' : '<span class="text-stone-400">—</span>';
    const p = ((cur - prev) / Math.abs(prev)) * 100;
    return `<span class="${p >= 0 ? 'text-emerald-600' : 'text-red-500'}"><i class="fas fa-arrow-${p >= 0 ? 'up' : 'down'}"></i> ${Math.abs(p).toFixed(1)}% vs periode sebelumnya</span>`;
};
