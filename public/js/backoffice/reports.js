// Laporan (dikelompokkan): Penjualan (harian, bulanan, perbandingan, pembayaran, pajak) · Produk kafe & buku (rekap, kategori,
// item terjual + waktu dapur, item dibatalkan, modifier, menu tidak terjual, HPP) · Kasir & Kas · Kontrol (audit).
// Setiap kolom punya tipe → tampilan & ekspor Excel memakai definisi yang sama.
const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const STALE = new Error('Digantikan permintaan yang lebih baru');
const LINE_STATUS = { paid: 'Terjual', open: 'Belum dibayar', void: 'Item dibatalkan', order_void: 'Order dibatalkan', refunded: 'Refund' };

BO.page('reports', {
    title: 'Laporan',
    tab: 'daily',
    chart: null,
    GROUPS: [
        ['sales', 'Penjualan', 'fa-chart-column', [['daily', 'Harian'], ['monthly', 'Bulanan'], ['compare', 'Perbandingan'], ['payments', 'Pembayaran & Channel'], ['tax', 'Pajak & Service']]],
        ['menu', 'Produk', 'fa-box-open', [['items', 'Rekap Produk'], ['categories', 'Kategori'], ['lines', 'Item Terjual'], ['voids', 'Item Dibatalkan'], ['modifiers', 'Modifier & Varian'], ['unsold', 'Menu Tidak Terjual'], ['hpp', 'HPP & Margin']]],
        ['cash', 'Kasir & Kas', 'fa-cash-register', [['staff', 'Kasir'], ['shifts', 'Shift'], ['days', 'Tutup Hari']]],
        ['control', 'Kontrol', 'fa-shield-halved', [['audit', 'Audit']]]
    ],
    // Bagian produk: '' = semua, 'cafe', 'book' (buku & ATK). Tab khusus kafe disembunyikan saat 'book'.
    DEPTS: [['', 'Semua'], ['cafe', 'Kafe'], ['book', 'Buku & ATK']],
    CAFE_TABS: ['modifiers', 'unsold', 'hpp'],
    dept: '',
    has(d) { return BO.outlets.some(o => d === 'book' ? o.has_books : o.has_cafe); },
    deptText() { return this.dept ? this.DEPTS.find(x => x[0] === this.dept)[1] : ''; },
    tabsOf(g) { return g[0] === 'menu' && (this.dept === 'book' || !this.has('cafe')) ? g[3].filter(t => !this.CAFE_TABS.includes(t[0])) : g[3]; },
    groupOf(tab) { return this.GROUPS.find(g => g[3].some(t => t[0] === tab)) || this.GROUPS[0]; },
    tabLabel(tab) { return (this.groupOf(tab)[3].find(t => t[0] === tab) || [])[1] || tab; },

    async render(view) {
        if (!this.GROUPS.some(g => g[3].some(t => t[0] === this.tab))) this.tab = 'daily';
        if (!(this.has('cafe') && this.has('book'))) this.dept = '';
        if (!this.tabsOf(this.groupOf(this.tab)).some(t => t[0] === this.tab)) this.tab = 'items';
        BO.filters({ outlet: 'multi', date: true, onChange: () => { if (this.lf) this.lf.page = 1; this.load(); } });
        view.innerHTML = `<div class="flex flex-wrap items-center gap-2 mb-2"><div id="r-groups"></div><button id="r-export" class="btn-outline ml-auto"><i class="fas fa-file-excel text-emerald-600"></i>Export Excel</button></div>
            <div id="r-dept"></div><div id="r-tabs" class="mb-4"></div><div id="r-body"></div>`;
        const drawTabs = () => {
            const g = this.groupOf(this.tab);
            $('#r-groups').innerHTML = this.GROUPS.map(x => `<button data-g="${x[0]}" class="px-3 py-2 rounded-xl text-sm font-semibold mr-1 ${x[0] === g[0] ? 'bg-stone-900 text-white' : 'bg-white border border-stone-200 text-stone-600 hover:bg-stone-50'}"><i class="fas ${x[2]} mr-1.5"></i>${x[1]}</button>`).join('');
            const both = g[0] === 'menu' && this.has('cafe') && this.has('book');
            $('#r-dept').innerHTML = both ? `<div class="flex flex-wrap gap-2 mb-2" role="group" aria-label="Bagian">${this.DEPTS.map(([k, l]) => `<button type="button" data-dept="${k}" aria-pressed="${this.dept === k}" class="px-3 py-1.5 rounded-full text-sm font-semibold border ${this.dept === k ? 'bg-brand-50 border-brand-500 text-brand-700' : 'bg-white border-stone-200 text-stone-600 hover:bg-stone-50'}">${esc(l)}</button>`).join('')}</div>` : '';
            $$('#r-dept [data-dept]').forEach(b => b.onclick = () => {
                if (this.dept === b.dataset.dept) return;
                this.dept = b.dataset.dept;
                if (this.dept && this.catFilter && !this.catFilter.startsWith(this.dept + '|')) this.catFilter = '';
                if (this.lf) Object.assign(this.lf, { page: 1, category: this.dept && !this.lf.category.startsWith(this.dept + ':') ? '' : this.lf.category, menu: this.dept === 'book' ? '' : this.lf.menu });
                if (!this.tabsOf(g).some(t => t[0] === this.tab)) this.tab = 'items';
                drawTabs(); this.load(true);
            });
            BO.tabs($('#r-tabs'), this.tabsOf(g), this.tab, t => { this.tab = t; if (this.lf) this.lf.page = 1; drawTabs(); this.load(); });
            $$('#r-groups [data-g]').forEach(b => b.onclick = () => { const ng = this.GROUPS.find(x => x[0] === b.dataset.g); this.tab = ng[3][0][0]; drawTabs(); this.load(); });
        };
        drawTabs();
        $('#r-export').onclick = async () => {
            if (!this.export) return;
            const b = $('#r-export'); b.disabled = true; b.innerHTML = '<i class="fas fa-spinner fa-spin"></i>Menyiapkan…';
            try { await this.export(); } catch (e) { errorDialog(e); } finally { b.disabled = false; b.innerHTML = '<i class="fas fa-file-excel text-emerald-600"></i>Export Excel'; }
        };
        await this.load();
    },

    // ---------------------------------------------------------------- tabel & ekspor bersama
    fmt(c, r) {
        const v = c.x ? c.x(r) : r[c.key];
        if (v === null || v === undefined || v === '') return '-';
        switch (c.type) {
            case 'money': return rp(v);
            case 'int': return Number(v).toLocaleString('id-ID');
            case 'num': return Number(v).toLocaleString('id-ID', { maximumFractionDigits: 1 });
            case 'pct': return Number(v).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + '%';
            case 'min': return Number(v).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' mnt';
            case 'date': return fmtDay(v);
            case 'month': return MONTHS[Number(String(v).slice(5, 7)) - 1] + ' ' + String(v).slice(0, 4);
            case 'datetime': return fmtDateTime(v);
            case 'time': return fmtTime(v);
            default: return String(v);
        }
    },
    isNum: c => ['money', 'int', 'num', 'pct', 'min'].includes(c.type),
    // Urutkan & filter kategori (Rekap Produk, Kategori). Pilihan tetap dipakai saat periode/outlet diganti.
    sorts: {}, catFilter: '',
    catKey: r => r.dept + '|' + r.category,
    catMatch(r) { return (!this.dept || r.dept === this.dept) && (!this.catFilter || this.catFilter === this.catKey(r)); },
    catMeta() { return [...(this.dept ? ['Bagian: ' + this.deptText()] : []), ...(this.catFilter ? ['Filter kategori: ' + this.catFilter.split('|')[1]] : [])]; },
    catSelect(categories) {
        const f = this.catFilter, opt = (v, l) => `<option value="${esc(v)}" ${f === v ? 'selected' : ''}>${esc(l)}</option>`;
        const keys = new Set(categories.map(this.catKey));
        const list = (f && !keys.has(f) ? [...categories, { dept: f.split('|')[0], category: f.split('|')[1] }] : categories).filter(c => !this.dept || c.dept === this.dept);
        const group = (d, label) => {
            const l = list.filter(c => c.dept === d).sort((a, b) => a.category.localeCompare(b.category, 'id'));
            return l.length ? `<optgroup label="${label}">${l.map(c => opt(this.catKey(c), c.category)).join('')}</optgroup>` : '';
        };
        return `<div class="flex flex-wrap items-center gap-2 mb-3 text-sm"><label for="r-cat" class="text-stone-500">Kategori</label><select id="r-cat" class="input !w-auto !py-2 max-w-full"><option value="">Semua kategori</option>${group('cafe', 'Kafe')}${group('book', 'Buku &amp; ATK')}</select></div>`;
    },
    colVal: (c, r) => c.x ? c.x(r) : r[c.key],
    sortRows(cols, rows, st) {
        const c = cols.find(x => x.label === st.label);
        if (!c) return rows;
        const empty = v => v === null || v === undefined || v === '';
        return rows.slice().sort((a, b) => {
            const x = this.colVal(c, a), y = this.colVal(c, b);
            if (empty(x) || empty(y)) return empty(x) - empty(y); // kosong selalu di bawah
            return st.dir * (this.isNum(c) ? x - y : String(x).localeCompare(String(y), 'id', { numeric: true }));
        });
    },
    /** Tabel yang judul kolomnya bisa diketuk untuk mengurutkan. */
    sortTable(box, key, cols, rows, def) {
        const st = this.sorts[key] ||= { ...def };
        if (!cols.some(c => c.label === st.label)) Object.assign(st, def);
        box.innerHTML = this.table(cols, this.sortRows(cols, rows, st), { sort: st });
        $$('[data-sort]', box).forEach(b => b.onclick = () => {
            const label = b.dataset.sort, c = cols.find(x => x.label === label);
            Object.assign(st, { dir: st.label === label ? -st.dir : this.isNum(c) ? -1 : 1, label });
            const left = $('.overflow-x-auto', box).scrollLeft;
            this.sortTable(box, key, cols, rows, def);
            $('.overflow-x-auto', box).scrollLeft = left;
            const again = $$('[data-sort]', box).find(x => x.dataset.sort === label); if (again) again.focus({ preventScroll: true });
        });
    },
    sortNote(key) { const s = this.sorts[key]; return `Urutan: ${s.label} (${s.dir > 0 ? 'naik' : 'turun'})`; },
    table(cols, rows, { total = true, rowCls, sort } = {}) {
        const head = c => !sort ? esc(c.label) : `<button type="button" data-sort="${esc(c.label)}" class="inline-flex items-center gap-1.5 uppercase font-semibold hover:text-stone-900 ${sort.label === c.label ? 'text-brand-700' : ''}" title="Urutkan">${esc(c.label)}<i class="fas ${sort.label !== c.label ? 'fa-sort text-stone-300' : sort.dir > 0 ? 'fa-sort-up' : 'fa-sort-down'}"></i></button>`;
        const vis = cols.filter(c => !c.exportOnly);
        const sums = total && rows.length && vis.some(c => c.sum) ? Object.fromEntries(vis.filter(c => c.sum).map(c => [c.label, rows.reduce((s, r) => s + (Number(c.x ? c.x(r) : r[c.key]) || 0), 0)])) : null;
        return `<div class="card overflow-hidden"><div class="overflow-x-auto"><table class="tbl whitespace-nowrap"><thead><tr>${vis.map(c => `<th class="${this.isNum(c) ? 'text-right' : ''}"${sort && sort.label === c.label ? ` aria-sort="${sort.dir > 0 ? 'ascending' : 'descending'}"` : ''}>${head(c)}</th>`).join('')}</tr></thead>
            <tbody>${rows.map(r => `<tr class="${rowCls ? rowCls(r) || '' : ''}">${vis.map(c => `<td class="${this.isNum(c) ? 'text-right' : ''} ${c.cls || ''}">${c.html ? c.html(r) : esc(this.fmt(c, r))}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${vis.length}" class="text-center text-stone-400 py-8">Tidak ada data pada periode ini</td></tr>`}</tbody>
            ${sums ? `<tfoot><tr class="font-bold bg-stone-50">${vis.map((c, i) => `<td class="${this.isNum(c) ? 'text-right' : ''} border-t border-stone-200 px-3 py-2.5">${c.sum ? esc(this.fmt({ ...c, x: null, key: 'v' }, { v: sums[c.label] })) : i === 0 ? 'Total' : ''}</td>`).join('')}</tr></tfoot>` : ''}</table></div></div>`;
    },
    /** Ekspor Excel: sheets = [{name, cols, rows, title?, note?, rowStyle?}] */
    xlsx(file, sheets, extraMeta = []) {
        const r = BO.rangeDates();
        const yearly = extraMeta.some(m => m.startsWith('Tahun'));
        return XlsxReport.download(yearly ? `${file}.xlsx` : `${file}-${r.from}_${r.to}.xlsx`, {
            title: this.tabLabel(this.tab),
            meta: [`Usaha: ${BO.me.tenant.name}`, `Outlet: ${BO.outletLabel()}`, ...(yearly ? [] : [`Periode: ${BO.periodText()}`]), ...extraMeta],
            sheets: sheets.map(s => ({ ...s, cols: s.cols.filter(c => !c.uiOnly).map(c => ({ ...c, x: c.xx || c.x })) }))
        });
    },
    seq: 0,
    /** Ambil data laporan. Bila pengguna sudah berpindah tab/filter, jawaban lama dibuang supaya tidak menimpa tampilan baru. */
    async get(path) {
        const n = this.seq, d = await API.get(path);
        if (n !== this.seq) throw STALE;
        return d;
    },
    /** Rekap produk; dipakai ulang saat hanya bagian/kategori yang diganti (hemat pembacaan server). */
    async itemsReport() {
        const qs = BO.qs();
        if (!this.itemsData || this.itemsQs !== qs) { this.itemsData = await this.get('/t/reports/items?' + qs); this.itemsQs = qs; }
        return this.itemsData;
    },
    async load(keepItems) {
        const n = ++this.seq, body = $('#r-body');
        if (keepItems !== true) this.itemsData = null;
        body.innerHTML = '<div class="py-16 text-center text-stone-400"><i class="fas fa-spinner fa-spin text-2xl"></i></div>';
        if (this.chart) { this.chart.destroy(); this.chart = null; }
        this.export = null;
        try { await this['load_' + this.tab](body); } catch (e) { if (n === this.seq) body.innerHTML = `<div class="card p-6 text-red-600">${esc(e.message)}</div>`; }
    },
    kpis(list) { return `<div class="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">${list.map(([l, v, sub, tone]) => `<div class="card p-4"><div class="text-xs text-stone-500">${l}</div><div class="text-xl font-extrabold ${tone || ''}">${v}</div>${sub ? `<div class="text-xs text-stone-400">${sub}</div>` : ''}</div>`).join('')}</div>`; },
    salesCols() {
        return [
            { label: 'Transaksi', key: 'trx', type: 'int', sum: true }, { label: 'Tamu', key: 'guests', type: 'int', sum: true },
            { label: 'Penjualan kotor', key: 'gross', type: 'money', sum: true }, { label: 'Diskon', key: 'discount', type: 'money', sum: true },
            { label: 'Penjualan bersih', key: 'net', type: 'money', sum: true }, { label: 'Service', key: 'service', type: 'money', sum: true },
            { label: 'Pajak', key: 'tax', type: 'money', sum: true }, { label: 'Pembulatan', key: 'rounding', type: 'money', sum: true },
            { label: 'Total', key: 'total', type: 'money', sum: true, cls: 'font-semibold' }, { label: 'Komisi online', key: 'commission', type: 'money', sum: true },
            { label: 'HPP', key: 'cost', type: 'money', sum: true }, { label: 'Refund (trx)', key: 'refund_trx', type: 'int', sum: true }, { label: 'Refund (Rp)', key: 'refund_total', type: 'money', sum: true }
        ];
    },
    yearPicker(year, onChange) {
        const now = Number(BO.businessToday().slice(0, 4));
        return `<select id="r-year" class="input !w-auto !py-1.5">${Array.from({ length: 6 }, (_, i) => now - i).map(y => `<option ${y === year ? 'selected' : ''}>${y}</option>`).join('')}</select>`;
    },

    // ---------------------------------------------------------------- PENJUALAN
    async load_daily(body) {
        const d = await this.get('/t/reports/daily?' + BO.qs());
        const cols = [{ label: 'Tanggal', key: 'business_date', type: 'date' }, ...this.salesCols()];
        body.innerHTML = `${BOChart.card('daily', 'Chart penjualan harian', 'r-chart', { height: 'h-56' })}` + this.table(cols, d.items);
        const draw = () => { if (this.chart) this.chart.destroy(); this.chart = BOChart.make($('#r-chart'), { kind: BOChart.kind('daily'), labels: d.items.map(r => fmtDay(r.business_date)), series: [{ label: 'Total', data: d.items.map(r => r.total), color: '#f97316' }, { label: 'Bersih', data: d.items.map(r => r.net), color: '#fdba74' }] }); };
        BOChart.mount('daily', {}, draw);
        this.export = () => this.xlsx('penjualan-harian', [{ name: 'Penjualan Harian', cols, rows: d.items, freezeCols: 1 }]);
    },

    async monthlyData() {
        this.year ||= Number(BO.businessToday().slice(0, 4));
        return this.get(`/t/reports/monthly?year=${this.year}&` + BO.qs());
    },
    /** Gabungkan baris per bulan (semua outlet terpilih) */
    byMonth(rows, year) {
        const m = Object.fromEntries(Array.from({ length: 12 }, (_, i) => { const k = `${year}-${String(i + 1).padStart(2, '0')}`; return [k, { month: k, trx: 0, guests: 0, gross: 0, discount: 0, net: 0, service: 0, tax: 0, rounding: 0, total: 0, commission: 0, cost: 0, refund_trx: 0, refund_total: 0 }]; }));
        for (const r of rows) { const x = m[r.month]; if (!x) continue; for (const k of Object.keys(x)) if (k !== 'month') x[k] += r[k] || 0; }
        return Object.values(m);
    },
    async load_monthly(body) {
        const d = await this.monthlyData();
        const rows = this.byMonth(d.items, d.year), prev = this.byMonth(d.previous, d.year - 1);
        rows.forEach((r, i) => { r.prev_total = prev[i].total; r.growth = prev[i].total ? Math.round((r.total - prev[i].total) / prev[i].total * 1000) / 10 : null; r.avg = r.trx ? Math.round(r.total / r.trx) : 0; });
        const cols = [
            { label: 'Bulan', key: 'month', type: 'month' }, ...this.salesCols(),
            { label: 'Rata-rata/trx', key: 'avg', type: 'money' }, { label: `Total ${d.year - 1}`, key: 'prev_total', type: 'money', sum: true },
            { label: 'Pertumbuhan', key: 'growth', type: 'pct', html: r => r.growth === null ? '-' : `<span class="${r.growth < 0 ? 'text-red-600' : 'text-emerald-600'} font-semibold">${r.growth > 0 ? '+' : ''}${r.growth}%</span>` }
        ];
        const perOutlet = d.items.map(r => ({ ...r, outlet: (d.outlets.find(o => o.id === r.outlet_id) || {}).name || r.outlet_id }));
        const oCols = [{ label: 'Bulan', key: 'month', type: 'month' }, { label: 'Outlet', key: 'outlet' }, ...this.salesCols()];
        body.innerHTML = `<div class="flex items-center gap-2 mb-3 text-sm"><span class="text-stone-500">Tahun</span>${this.yearPicker(d.year)}<span class="text-xs text-stone-400">(filter tanggal di atas tidak dipakai di laporan ini)</span></div>
            ${BOChart.card('monthly', 'Chart penjualan bulanan', 'r-chart', { height: 'h-56' })}${this.table(cols, rows)}
            <h3 class="font-bold mt-6 mb-2">Per outlet</h3>${this.table(oCols, perOutlet)}`;
        $('#r-year').onchange = e => { this.year = Number(e.target.value); this.load(); };
        const draw = () => { if (this.chart) this.chart.destroy(); this.chart = BOChart.make($('#r-chart'), { kind: BOChart.kind('monthly'), labels: MONTHS.map(m => m.slice(0, 3)), series: [{ label: String(d.year), data: rows.map(r => r.total), color: '#f97316' }, { label: String(d.year - 1), data: prev.map(r => r.total), color: '#a8a29e' }] }); };
        BOChart.mount('monthly', {}, draw);
        this.export = () => this.xlsx(`ringkasan-bulanan-${d.year}`, [{ name: `Bulanan ${d.year}`, cols, rows, freezeCols: 1 }, { name: 'Per Outlet', cols: oCols, rows: perOutlet, freezeCols: 2 }], [`Tahun: ${d.year} (dibandingkan ${d.year - 1})`]);
    },

    async load_compare(body) {
        const d = await this.monthlyData();
        this.metric ||= 'total';
        const metrics = { total: 'Total penjualan', net: 'Penjualan bersih', trx: 'Jumlah transaksi', guests: 'Jumlah tamu', avg: 'Rata-rata per transaksi' };
        const val = (r, m) => m === 'avg' ? (r.trx ? Math.round(r.total / r.trx) : 0) : r[m] || 0;
        const type = this.metric === 'trx' || this.metric === 'guests' ? 'int' : 'money';
        const rows = Array.from({ length: 12 }, (_, i) => {
            const month = `${d.year}-${String(i + 1).padStart(2, '0')}`, pm = `${d.year - 1}-${String(i + 1).padStart(2, '0')}`;
            const row = { month };
            let tot = { total: 0, trx: 0, net: 0, guests: 0 }, ptot = { total: 0, trx: 0, net: 0, guests: 0 };
            for (const o of d.outlets) {
                const x = d.items.find(r => r.month === month && r.outlet_id === o.id) || {};
                row['o' + o.id] = val(x, this.metric);
                for (const k in tot) tot[k] += x[k] || 0;
            }
            for (const x of d.previous.filter(r => r.month === pm)) for (const k in ptot) ptot[k] += x[k] || 0;
            row.all = val(tot, this.metric); row.prev = val(ptot, this.metric);
            row.growth = row.prev ? Math.round((row.all - row.prev) / row.prev * 1000) / 10 : null;
            return row;
        });
        const sumable = this.metric !== 'avg';
        const cols = [{ label: 'Bulan', key: 'month', type: 'month' }, ...d.outlets.map(o => ({ label: o.name, key: 'o' + o.id, type, sum: sumable })),
            { label: 'Semua outlet', key: 'all', type, sum: sumable, cls: 'font-semibold' }, { label: `Tahun ${d.year - 1}`, key: 'prev', type, sum: sumable },
            { label: 'Pertumbuhan', key: 'growth', type: 'pct', html: r => r.growth === null ? '-' : `<span class="${r.growth < 0 ? 'text-red-600' : 'text-emerald-600'} font-semibold">${r.growth > 0 ? '+' : ''}${r.growth}%</span>` }];
        body.innerHTML = `<div class="flex flex-wrap items-center gap-2 mb-3 text-sm"><span class="text-stone-500">Tahun</span>${this.yearPicker(d.year)}<span class="text-stone-500 ml-2">Ukuran</span>
            <select id="r-metric" class="input !w-auto !py-1.5">${Object.entries(metrics).map(([k, v]) => `<option value="${k}" ${k === this.metric ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
            ${BOChart.card('compare', 'Chart perbandingan outlet', 'r-chart')}${this.table(cols, rows)}`;
        $('#r-year').onchange = e => { this.year = Number(e.target.value); this.load(); };
        $('#r-metric').onchange = e => { this.metric = e.target.value; this.load(); };
        const palette = ['#f97316', '#0ea5e9', '#22c55e', '#a855f7', '#e11d48', '#eab308', '#14b8a6', '#64748b', '#f43f5e', '#84cc16'];
        const draw = () => { if (this.chart) this.chart.destroy(); this.chart = BOChart.make($('#r-chart'), { kind: BOChart.kind('compare', 'line'), labels: MONTHS.map(m => m.slice(0, 3)), money: type === 'money', series: [...d.outlets.map((o, i) => ({ label: o.name, data: rows.map(r => r['o' + o.id]), color: palette[i % palette.length] })), { label: `Semua ${d.year - 1}`, data: rows.map(r => r.prev), color: '#a8a29e', dash: true }] }); };
        BOChart.mount('compare', { def: 'line' }, draw);
        this.export = () => this.xlsx(`perbandingan-${d.year}`, [{ name: 'Perbandingan', cols, rows, freezeCols: 1 }], [`Tahun: ${d.year} vs ${d.year - 1}`, `Ukuran: ${metrics[this.metric]}`]);
    },

    async load_payments(body) {
        const d = await this.get('/t/reports/summary?' + BO.qs());
        const totalPay = d.payments.reduce((s, x) => s + x.amount, 0) || 1;
        const payCols = [{ label: 'Metode', key: 'name' }, { label: 'Jumlah transaksi', key: 'count', type: 'int', sum: true }, { label: 'Nominal', key: 'amount', type: 'money', sum: true }, { label: 'Porsi', type: 'pct', x: r => Math.round(r.amount / totalPay * 1000) / 10 }];
        const chCols = [
            { label: 'Channel', key: 'channel', x: r => BO.channelName(r.channel) }, { label: 'Transaksi', key: 'trx', type: 'int', sum: true },
            { label: 'Total', key: 'total', type: 'money', sum: true }, { label: 'Komisi', key: 'commission', type: 'money', sum: true },
            { label: 'Neto setelah komisi', type: 'money', sum: true, x: r => r.total - r.commission }
        ];
        body.innerHTML = `<div class="grid xl:grid-cols-2 gap-4"><div><h3 class="font-bold mb-2">Metode Pembayaran</h3>${this.table(payCols, d.payments)}</div><div><h3 class="font-bold mb-2">Channel Penjualan</h3>${this.table(chCols, d.by_channel)}</div></div>`;
        this.export = () => this.xlsx('pembayaran-channel', [{ name: 'Metode Pembayaran', cols: payCols, rows: d.payments }, { name: 'Channel', cols: chCols, rows: d.by_channel }]);
    },

    async load_tax(body) {
        this.taxMode ||= 'daily';
        let rows, cols, extra = [];
        if (this.taxMode === 'monthly') {
            const d = await this.monthlyData();
            rows = this.byMonth(d.items, d.year).filter(r => r.trx || r.total);
            cols = [{ label: 'Bulan', key: 'month', type: 'month' }];
            extra = [`Tahun: ${d.year}`];
        } else {
            rows = (await this.get('/t/reports/daily?' + BO.qs())).items;
            cols = [{ label: 'Tanggal', key: 'business_date', type: 'date' }];
        }
        cols.push({ label: 'Transaksi', key: 'trx', type: 'int', sum: true }, { label: 'Penjualan bersih (DPP)', key: 'net', type: 'money', sum: true },
            { label: 'Service charge', key: 'service', type: 'money', sum: true }, { label: 'Pajak (PBJT)', key: 'tax', type: 'money', sum: true, cls: 'font-semibold' },
            { label: 'Total diterima', key: 'total', type: 'money', sum: true });
        body.innerHTML = `<div class="flex flex-wrap items-center gap-2 mb-3 text-sm"><select id="r-taxmode" class="input !w-auto !py-1.5"><option value="daily" ${this.taxMode === 'daily' ? 'selected' : ''}>Per hari (sesuai filter tanggal)</option><option value="monthly" ${this.taxMode === 'monthly' ? 'selected' : ''}>Per bulan</option></select>
            ${this.taxMode === 'monthly' ? '<span class="text-stone-500">Tahun</span>' + this.yearPicker(this.year) : ''}<span class="text-xs text-stone-500"><i class="fas fa-circle-info mr-1"></i>Untuk pelaporan pajak daerah (PBJT). Filter per outlet sesuai NPWPD masing-masing.</span></div>` + this.table(cols, rows);
        $('#r-taxmode').onchange = e => { this.taxMode = e.target.value; this.load(); };
        const y = $('#r-year'); if (y) y.onchange = e => { this.year = Number(e.target.value); this.load(); };
        this.export = () => this.xlsx(this.taxMode === 'monthly' ? `pajak-bulanan-${this.year}` : 'pajak-harian', [{ name: this.taxMode === 'monthly' ? 'Pajak Bulanan' : 'Pajak Harian', cols, rows }], extra);
    },

    // ---------------------------------------------------------------- MENU
    async load_items(body) {
        const d = await this.itemsReport();
        const promo = this.dept !== 'book' && d.items.some(r => r.bundle_qty);
        const cols = [
            { label: 'Produk', key: 'name' }, { label: 'Kategori', key: 'category' }, { label: 'Terjual', key: 'qty', type: 'int', sum: true },
            ...(promo ? [{ label: 'Lewat Paket Promo', key: 'bundle_qty', type: 'int', sum: true }] : []),
            { label: 'Penjualan', key: 'gross', type: 'money', sum: true }, { label: 'HPP', key: 'cost', type: 'money', sum: true },
            { label: 'Margin', key: 'margin', type: 'money', sum: true }, { label: 'Margin %', type: 'pct', x: r => r.gross ? Math.round(r.margin / r.gross * 1000) / 10 : null }
        ];
        body.innerHTML = (promo ? '<p class="text-sm text-stone-500 mb-3"><i class="fas fa-circle-info mr-1"></i><b>Lewat Paket Promo</b> = porsi menu yang terjual sebagai isi paket (penjualan & HPP-nya tercatat di baris paket). Total produksi dapur = Terjual + Lewat Paket Promo.</p>' : '') + this.catSelect(d.categories) + '<div id="r-table"></div>';
        const draw = () => this.sortTable($('#r-table'), 'items', cols, d.items.filter(r => this.catMatch(r)), { label: 'Penjualan', dir: -1 });
        $('#r-cat').onchange = e => { this.catFilter = e.target.value; draw(); };
        draw();
        this.export = () => this.xlsx('rekap-produk', [{ name: 'Rekap Produk', cols, rows: this.sortRows(cols, d.items.filter(r => this.catMatch(r)), this.sorts.items), freezeCols: 1 }], [...this.catMeta(), this.sortNote('items')]);
    },

    async load_categories(body) {
        const d = await this.itemsReport();
        const list = d.categories.filter(c => this.catMatch(c));
        const tq = list.reduce((s, c) => s + c.qty, 0) || 1, tg = list.reduce((s, c) => s + c.gross, 0) || 1;
        const counts = {};
        for (const i of d.items) counts[this.catKey(i)] = (counts[this.catKey(i)] || 0) + 1;
        const rows = list.map(c => ({ ...c, menus: counts[this.catKey(c)] || 0, qty_pct: Math.round(c.qty / tq * 10000) / 100, gross_pct: Math.round(c.gross / tg * 10000) / 100, margin: c.gross - c.cost, margin_pct: c.gross && c.cost ? Math.round((c.gross - c.cost) / c.gross * 1000) / 10 : null }));
        const cols = [
            { label: 'Kategori', key: 'category' }, { label: 'Jumlah produk', key: 'menus', type: 'int', sum: true }, { label: 'Produk terjual', key: 'qty', type: 'int', sum: true }, { label: 'Produk (%)', key: 'qty_pct', type: 'pct', sum: true },
            { label: 'Penjualan', key: 'gross', type: 'money', sum: true }, { label: 'Penjualan (%)', key: 'gross_pct', type: 'pct', sum: true },
            { label: 'HPP', key: 'cost', type: 'money', sum: true }, { label: 'Margin', key: 'margin', type: 'money', sum: true }, { label: 'Margin %', key: 'margin_pct', type: 'pct' }
        ];
        body.innerHTML = this.catSelect(d.categories) + this.kpis([['Jumlah kategori', rows.length], ['Total penjualan kategori', rp(tg === 1 && !list.length ? 0 : tg)], ['Produk terjual', (tq === 1 && !list.length ? 0 : tq).toLocaleString('id-ID')], ['Total HPP', rp(rows.reduce((s, c) => s + c.cost, 0))]]) +
            BOChart.card('category', 'Chart kategori', 'r-chart', { height: 'h-72', kinds: false }) + '<div id="r-table"></div>';
        this.sortTable($('#r-table'), 'categories', cols, rows, { label: 'Penjualan', dir: -1 });
        $('#r-cat').onchange = e => { this.catFilter = e.target.value; this.load(true); };
        const palette = ['#f97316', '#0ea5e9', '#22c55e', '#a855f7', '#e11d48', '#eab308', '#14b8a6', '#64748b', '#f43f5e', '#84cc16'];
        const draw = () => { if (this.chart) this.chart.destroy(); this.chart = new Chart($('#r-chart'), { type: 'doughnut', data: { labels: rows.map(r => r.category), datasets: [{ data: rows.map(r => r.gross), backgroundColor: rows.map((_, i) => palette[i % palette.length]) }] }, options: { maintainAspectRatio: false, plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { label: c => ` ${c.label}: ${rp(c.raw)}` } } } } }); };
        BOChart.mount('category', {}, draw);
        this.export = () => this.xlsx('penjualan-kategori', [{ name: 'Kategori', cols, rows: this.sortRows(cols, rows, this.sorts.categories) }], [...this.catMeta(), this.sortNote('categories')]);
    },

    /** Daftar item per baris (Item Terjual & Item Dibatalkan) */
    async lineTab(body, mode) {
        this.lf ||= { category: '', menu: '', channel: '', status: 'sold', q: '', page: 1 };
        const f = this.lf;
        if (mode === 'void') f.status = 'void'; else if (f.status === 'void') f.status = 'sold';
        if (!this.menuList) this.menuList = (await this.get('/t/menus')).items;
        const book = this.dept === 'book', cafe = this.dept === 'cafe' || !this.has('book');
        // Kategori disimpan sebagai "cafe:3" / "book:3" karena nomornya bisa sama
        const cats = [...(book ? [] : (BO.meta.categories || []).map(c => ({ id: 'cafe:' + c.id, name: c.name, group: 'Kafe' }))), ...(cafe ? [] : (BO.meta.product_categories || []).map(c => ({ id: 'book:' + c.id, name: c.name, group: 'Buku & ATK' })))];
        if (f.category && !cats.some(c => c.id === f.category)) f.category = '';
        const [catDept, catId] = f.category.split(':'), noMenu = book || catDept === 'book';
        if (noMenu) f.menu = '';
        const dept = this.dept || catDept || '';
        const catOpts = g => { const l = cats.filter(c => c.group === g); return l.length ? `<optgroup label="${esc(g)}">${l.map(c => `<option value="${c.id}" ${f.category === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</optgroup>` : ''; };
        const qs = extra => BO.qs({ ...(dept ? { dept } : {}), ...(catId ? { category: catId } : {}), ...(f.menu ? { menu: f.menu } : {}), ...(f.channel ? { channel: f.channel } : {}), status: f.status, ...(f.q ? { q: f.q } : {}), page: f.page, ...extra });
        const d = await this.get('/t/reports/item-lines?' + qs());
        const s = d.summary;
        const statusHtml = r => `<span class="badge ${r.status === 'paid' ? 'bg-emerald-50 text-emerald-700' : r.status === 'void' || r.status === 'order_void' ? 'bg-red-50 text-red-600' : r.status === 'refunded' ? 'bg-amber-50 text-amber-700' : 'bg-sky-50 text-sky-700'}">${LINE_STATUS[r.status] || r.status}</span>`;
        const cols = (mode === 'void' ? [
            { label: 'Waktu pesan', key: 'ordered_at', type: 'datetime' }, { label: 'No. Order', key: 'order_no', cls: 'font-mono text-xs' }, { label: 'Outlet', x: r => BO.outletName(r.outlet_id) },
            { label: 'Produk', key: 'name', cls: 'font-semibold' }, { label: 'Kategori', key: 'category' }, { label: 'Varian', key: 'mods', cafe: true }, { label: 'Qty', key: 'qty', type: 'int', sum: true }, { label: 'Nilai', key: 'subtotal', type: 'money', sum: true },
            { label: 'Jenis', key: 'status', x: r => LINE_STATUS[r.status], html: statusHtml }, { label: 'Alasan', key: 'void_reason', cls: 'whitespace-normal min-w-[180px]' },
            { label: 'Disetujui/oleh', key: 'void_by' }, { label: 'Kasir', key: 'staff' }, { label: 'Sudah ke dapur', type: 'text', cafe: true, x: r => r.dept === 'book' ? '' : r.sent_at ? 'Ya' : 'Belum' }
        ] : [
            { label: 'Waktu pesan', key: 'ordered_at', type: 'datetime' }, { label: 'Selesai dapur', key: 'done_at', type: 'datetime', cafe: true },
            { label: 'Durasi', key: 'prep_min', type: 'min', cafe: true, html: r => r.prep_min === null ? '<span class="text-stone-300">-</span>' : `<span class="${r.late ? 'text-red-600 font-semibold' : ''}">${r.prep_min} mnt${r.late ? ' (terlambat)' : ''}</span>` },
            { label: 'Target', key: 'target_min', type: 'int', exportOnly: true, cafe: true, x: r => r.dept === 'book' ? null : r.target_min }, { label: 'Terlambat', exportOnly: true, cafe: true, x: r => r.prep_min === null ? '' : r.late ? 'Ya' : 'Tidak' },
            { label: 'No. Order', key: 'order_no', cls: 'font-mono text-xs' }, { label: 'Outlet', x: r => BO.outletName(r.outlet_id) }, { label: 'Channel', x: r => BO.channelName(r.channel) },
            { label: 'Produk', key: 'name', cls: 'font-semibold' }, { label: 'Kategori', key: 'category' }, { label: 'Stasiun', key: 'station', exportOnly: true, cafe: true }, { label: 'Varian', key: 'mods', cafe: true }, { label: 'Catatan', key: 'note' },
            { label: 'Harga', key: 'price', type: 'money' }, { label: 'Qty', key: 'qty', type: 'int', sum: true },
            ...(cafe ? [] : [{ label: 'Diretur', key: 'returned_qty', type: 'int', sum: true, html: r => r.returned_qty ? `<span class="font-semibold text-red-600">${r.returned_qty}</span>` : '<span class="text-stone-300">-</span>' }]), { label: 'Subtotal', key: 'subtotal', type: 'money', sum: true },
            { label: 'Diskon item', key: 'discount', type: 'money', sum: true }, ...(cafe ? [] : [{ label: 'Nilai retur', key: 'returned_amount', type: 'money', sum: true, html: r => r.returned_amount ? rp(r.returned_amount) : '<span class="text-stone-300">-</span>' }]), { label: 'Total', key: 'total', type: 'money', sum: true },
            { label: 'Status', key: 'status', x: r => LINE_STATUS[r.status], html: statusHtml }, { label: 'Kasir', key: 'staff' },
            { label: 'Meja', key: 'table_name', exportOnly: true }, { label: 'Pelanggan', key: 'customer_name', exportOnly: true }
        ]).filter(c => !(c.cafe && book)); // kolom dapur & varian tidak berlaku untuk buku
        const pages = Math.max(1, Math.ceil(d.total_rows / d.per_page));
        body.innerHTML = (mode === 'void'
            ? this.kpis([['Item dibatalkan', s.lines.toLocaleString('id-ID')], ['Qty', s.qty.toLocaleString('id-ID')], ['Nilai', rp(d.items.length ? d.items.reduce((x, r) => x + r.subtotal, 0) : 0), d.total_rows > d.items.length ? 'halaman ini' : ''], ['Periode', BO.rangeLabel()]])
            : this.kpis([['Baris item', s.lines.toLocaleString('id-ID'), `${s.qty.toLocaleString('id-ID')} ${cafe ? 'porsi' : 'barang'}${s.returned ? ` · ${s.returned.toLocaleString('id-ID')} diretur` : ''}`], ['Penjualan (terjual)', rp(s.total)], ...(book ? [] : [['Rata-rata waktu dapur', s.avg_prep === null ? '-' : s.avg_prep + ' mnt', `${s.timed} item tercatat`], ['Terlambat', s.timed ? `${s.late} (${Math.round(s.late / s.timed * 100)}%)` : '-', 'melewati target stasiun', s.late ? 'text-red-600' : '']])])) +
            `<div class="flex flex-wrap gap-2 mb-3">
                <div class="relative flex-1 min-w-[180px]"><i class="fas fa-search absolute left-3 top-1/2 -translate-y-1/2 text-stone-400"></i><input id="lf-q" value="${esc(f.q)}" placeholder="${book ? 'Cari judul' : cafe ? 'Cari menu' : 'Cari produk'} / no. order…" class="input pl-9 !py-2"></div>
                <select id="lf-cat" class="input !w-auto !py-2"><option value="">Semua kategori</option>${catOpts('Kafe')}${catOpts('Buku & ATK')}</select>
                ${noMenu ? '' : `<select id="lf-menu" class="input !w-auto !py-2 max-w-[220px]"><option value="">${cafe ? 'Semua menu' : 'Pilih menu kafe…'}</option>${this.menuList.filter(m => !catId || String(m.category_id) === catId).map(m => `<option value="${m.id}" ${String(f.menu) === String(m.id) ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select>`}
                <select id="lf-ch" class="input !w-auto !py-2"><option value="">Semua channel / harga</option>${BO.meta.channels.map(c => `<option value="${esc(c.code)}" ${f.channel === c.code ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
                ${mode === 'void' ? '' : `<select id="lf-status" class="input !w-auto !py-2"><option value="sold" ${f.status === 'sold' ? 'selected' : ''}>Terjual (lunas)</option><option value="all" ${f.status === 'all' ? 'selected' : ''}>Semua (termasuk batal & belum bayar)</option></select>`}
            </div>` + this.table(cols, d.items, { total: false, rowCls: r => r.late ? 'bg-yellow-50' : '' }) +
            `<div class="flex items-center justify-between mt-3 text-sm"><span class="text-stone-500">${d.total_rows.toLocaleString('id-ID')} baris · ${BO.rangeLabel()} ${mode === 'void' || book ? '' : '· <span class="inline-block w-3 h-3 bg-yellow-100 border border-yellow-300 align-middle"></span> terlambat (atur target di Pengaturan)'}</span>
                <div class="flex items-center gap-2"><button class="btn-light !py-1.5" ${d.page <= 1 ? 'disabled' : ''} data-lp="${d.page - 1}"><i class="fas fa-chevron-left"></i></button><span>${d.page} / ${pages}</span><button class="btn-light !py-1.5" ${d.page >= pages ? 'disabled' : ''} data-lp="${d.page + 1}"><i class="fas fa-chevron-right"></i></button></div></div>`;
        const set = (k, v) => { f[k] = v; f.page = 1; if (k === 'category') f.menu = ''; this.load(); };
        $('#lf-q').oninput = debounce(e => set('q', e.target.value.trim()), 400);
        $('#lf-cat').onchange = e => set('category', e.target.value);
        if ($('#lf-menu')) $('#lf-menu').onchange = e => set('menu', e.target.value);
        $('#lf-ch').onchange = e => set('channel', e.target.value);
        const st = $('#lf-status'); if (st) st.onchange = e => set('status', e.target.value);
        $$('[data-lp]').forEach(b => b.onclick = () => { f.page = Number(b.dataset.lp); this.load(); });
        this.export = async () => {
            const all = await API.get('/t/reports/item-lines?' + qs({ all: 1, page: 1 }));
            const filt = [this.dept && 'Bagian: ' + this.deptText(), f.category && 'Kategori: ' + ((cats.find(c => c.id === f.category) || {}).name || ''), f.menu && 'Menu: ' + ((this.menuList.find(m => String(m.id) === String(f.menu)) || {}).name || ''), f.channel && 'Channel: ' + BO.channelName(f.channel), f.q && 'Cari: ' + f.q].filter(Boolean);
            const ex = cols.map(c => ({ ...c, html: null }));
            return this.xlsx(mode === 'void' ? 'item-dibatalkan' : 'item-terjual', [{
                name: mode === 'void' ? 'Item Dibatalkan' : 'Item Terjual', cols: ex, rows: all.items, freezeCols: mode === 'void' ? 2 : 3,
                note: mode === 'void' || book ? null : `Rata-rata waktu dapur ${s.avg_prep ?? '-'} mnt · terlambat ${s.late} dari ${s.timed} item · baris kuning = melewati target stasiun`,
                rowStyle: r => r.late ? { fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF08A' } } } : (r.status === 'void' || r.status === 'order_void') && mode !== 'void' ? { font: { color: { argb: 'FFDC2626' } } } : null
            }], filt.length ? ['Filter: ' + filt.join(' · ')] : []);
        };
    },
    load_lines(body) { return this.lineTab(body, 'sold'); },
    load_voids(body) { return this.lineTab(body, 'void'); },

    async load_modifiers(body) {
        const d = await this.get('/t/reports/modifiers?' + BO.qs());
        const cols = [
            { label: 'Grup', key: 'group', cls: 'font-semibold' }, { label: 'Pilihan', key: 'option' }, { label: 'Dipilih (porsi)', key: 'qty', type: 'int', sum: true },
            { label: 'Pendapatan tambahan', key: 'revenue', type: 'money', sum: true }, { label: 'Jumlah menu', key: 'menu_count', type: 'int' }, { label: 'Dipakai di menu', key: 'menus', cls: 'whitespace-normal min-w-[220px] text-xs text-stone-500' }
        ];
        body.innerHTML = `<p class="text-sm text-stone-500 mb-3"><i class="fas fa-circle-info mr-1"></i>Topping, level, ukuran & varian yang dipilih pada transaksi lunas. Pendapatan tambahan = harga pilihan × jumlah porsi.</p>` + this.table(cols, d.items);
        this.export = () => this.xlsx('modifier-varian', [{ name: 'Modifier & Varian', cols, rows: d.items, freezeCols: 2 }]);
    },

    async load_unsold(body) {
        const d = await this.get('/t/reports/unsold?' + BO.qs());
        const cols = [
            { label: 'Menu', key: 'name', cls: 'font-semibold' }, { label: 'SKU', key: 'sku' }, { label: 'Kategori', key: 'category' }, { label: 'Harga', key: 'price', type: 'money' },
            { label: 'Terakhir terjual', key: 'last_sold', type: 'date', html: r => r.last_sold ? fmtDay(r.last_sold) : '<span class="text-red-600">Belum pernah</span>' }
        ];
        body.innerHTML = `<p class="text-sm text-stone-500 mb-3"><i class="fas fa-circle-info mr-1"></i>${d.items.length} menu aktif tidak terjual pada periode & outlet terpilih. Pertimbangkan promo, perbaiki foto/nama, atau nonaktifkan.</p>` + this.table(cols, d.items);
        this.export = () => this.xlsx('menu-tidak-terjual', [{ name: 'Menu Tidak Terjual', cols, rows: d.items }]);
    },

    async load_hpp(body) {
        const d = await this.get('/t/reports/hpp');
        const cols = [
            { label: 'Menu', key: 'name' }, { label: 'Kategori', key: 'category' }, { label: 'Harga', key: 'price', type: 'money' },
            { label: 'HPP (resep)', key: 'cost', type: 'money', html: r => r.has_recipe ? rp(r.cost) : '<span class="text-stone-400">belum ada resep</span>' },
            { label: 'Margin', key: 'margin', type: 'money', x: r => r.has_recipe ? r.margin : null },
            { label: 'Margin %', key: 'margin_pct', type: 'pct', x: r => r.has_recipe ? r.margin_pct : null, html: r => r.has_recipe ? `<span class="font-semibold ${r.margin_pct < 50 ? 'text-red-600' : r.margin_pct < 65 ? 'text-amber-600' : 'text-emerald-600'}">${r.margin_pct}%</span>` : '-' }
        ];
        body.innerHTML = `<p class="text-sm text-stone-500 mb-3"><i class="fas fa-circle-info mr-1"></i>HPP dihitung dari resep × harga rata-rata bahan (diperbarui setiap pembelian). Atur resep di Menu & Harga. HPP Paket Promo = HPP isi tetap + pilihan termurah.</p>` + this.table(cols, d.items, { total: false });
        this.export = () => this.xlsx('hpp-menu', [{ name: 'HPP & Margin', cols, rows: d.items }], ['HPP per porsi berdasarkan resep saat ini']);
    },

    // ---------------------------------------------------------------- KASIR & KAS
    async load_staff(body) {
        const d = await this.get('/t/reports/staff?' + BO.qs());
        const cols = [
            { label: 'Kasir/Staff', key: 'name' }, { label: 'Peran', key: 'role', x: r => ROLE_LABEL[r.role] || r.role },
            { label: 'Transaksi', key: 'trx', type: 'int', sum: true }, { label: 'Total', key: 'total', type: 'money', sum: true },
            { label: 'Diskon', key: 'discount', type: 'money', sum: true },
            { label: 'Item void', key: 'void_items', type: 'int', sum: true, html: r => r.void_items ? `<span class="text-red-600 font-semibold">${r.void_items}</span>` : '0' },
            { label: 'Order batal', key: 'void_orders', type: 'int', sum: true }, { label: 'Refund', key: 'refunds', type: 'int', sum: true }
        ];
        body.innerHTML = this.table(cols, d.items);
        this.export = () => this.xlsx('laporan-kasir', [{ name: 'Kasir', cols, rows: d.items }]);
    },

    async load_shifts(body) {
        const d = await this.get('/t/reports/shifts?' + BO.qs());
        const cols = [
            { label: 'Outlet', key: 'outlet_id', x: r => BO.outletName(r.outlet_id) }, { label: 'Kasir', key: 'staff_name' },
            { label: 'Buka', key: 'opened_at', type: 'datetime' }, { label: 'Tutup', key: 'closed_at', type: 'datetime', html: r => r.closed_at ? fmtDateTime(r.closed_at) : '<span class="text-amber-600 font-semibold">Masih buka</span>' },
            { label: 'Modal', key: 'opening_cash', type: 'money', sum: true },
            { label: 'Penjualan', type: 'money', sum: true, x: r => r.summary ? r.summary.total : null },
            { label: 'Kas seharusnya', key: 'expected_cash', type: 'money', sum: true },
            { label: 'Kas aktual', key: 'closing_cash', type: 'money', sum: true },
            { label: 'Selisih', type: 'money', sum: true, x: r => r.summary ? r.summary.difference : null, html: r => { const x = r.summary ? r.summary.difference : null; return x === null || x === undefined ? '-' : `<span class="${x < 0 ? 'text-red-600' : x > 0 ? 'text-amber-600' : 'text-emerald-600'} font-semibold">${rp(x)}</span>`; } },
            { label: 'Catatan', key: 'note', exportOnly: true },
            // Shift yang masih buka bisa ditutup dari sini (tablet rusak/dicabut, kasir lupa tutup) agar tutup hari tidak terhambat
            { label: '', key: 'act', uiOnly: true, html: r => r.status === 'open' ? `<button class="btn-light !py-1 !px-2 text-xs" data-close-shift="${esc(r.id)}"><i class="fas fa-lock"></i>Tutup shift</button>` : '' }
        ];
        // Semua shift yang masih buka (apa pun filter tanggal) — shift lupa ditutup dari hari lalu tidak tersembunyi
        const open = (d.open || d.items.filter(s => s.status === 'open')).filter(s => !BO.outletIds.length || BO.outletIds.includes(s.outlet_id));
        const today = BO.businessToday();
        body.innerHTML = (open.length ? `<div class="mb-3 p-3 rounded-xl bg-amber-50 text-amber-900 text-sm"><i class="fas fa-circle-info mr-1"></i><b>${open.length} shift masih buka.</b> Tutup dari tablet kasir; bila tablet tidak tersedia atau kasir lupa, gunakan tombol <b>Tutup shift</b> (isi uang fisik di laci).
            <div class="mt-2 space-y-1">${open.map(s => `<div class="flex flex-wrap items-center gap-2">${s.business_date < today ? '<span class="badge bg-red-50 text-red-600">hari lalu</span>' : '<span class="badge bg-emerald-50 text-emerald-700">hari ini</span>'}<b>${esc(s.staff_name)}</b> · ${esc(BO.outletName(s.outlet_id))} · sejak ${fmtDateTime(s.opened_at)}<button class="btn-light !py-1 !px-2 text-xs ml-auto" data-close-shift="${esc(s.id)}"><i class="fas fa-lock"></i>Tutup shift</button></div>`).join('')}</div></div>` : '') + this.table(cols, d.items);
        this.export = () => this.xlsx('laporan-shift', [{ name: 'Shift', cols, rows: d.items }]);
        $$('[data-close-shift]', body).forEach(b => b.onclick = () => this.closeShift(b.dataset.closeShift));
    },

    async closeShift(id, after) {
        try {
            const d = await API.get('/t/shifts/' + encodeURIComponent(id));
            const s = d.shift, live = d.live || {};
            const r = await SwalBase.fire({
                title: 'Tutup shift ' + s.staff_name,
                html: `<div class="text-left text-sm space-y-1 mb-3"><div>Outlet: <b>${esc(BO.outletName(s.outlet_id))}</b> · dibuka ${fmtDateTime(s.opened_at)}</div>
                    <div>Kas seharusnya: <b>${rp(live.expected_cash || 0)}</b> (modal ${rp(s.opening_cash)} + tunai ${rp(live.cash_sales || 0)})</div></div>
                    <label class="label text-left">Uang fisik di laci (kas aktual)</label><input id="fc-cash" type="number" min="0" class="input mb-2" value="${live.expected_cash || 0}">
                    <label class="label text-left">Catatan</label><input id="fc-note" class="input" maxlength="150" placeholder="mis. tablet rusak, kasir lupa tutup">`,
                showCancelButton: true, confirmButtonText: 'Tutup shift',
                preConfirm: () => { const v = $('#fc-cash').value; if (v === '' || Number(v) < 0) { Swal.showValidationMessage('Isi kas aktual'); return false; } return { closing_cash: Number(v), note: $('#fc-note').value }; }
            });
            if (!r.isConfirmed) return;
            const res = await API.post(`/t/shifts/${encodeURIComponent(id)}/close`, r.value);
            const diff = res.shift.summary ? res.shift.summary.difference : 0;
            toast(`Shift ditutup${diff ? ' · selisih ' + rp(diff) : ''}`, diff ? 'info' : 'success');
            if (after) after(); else this.load();
        } catch (e) { errorDialog(e); }
    },

    async load_days(body) {
        const r = BO.rangeDates();
        const d = await this.get(`/t/days?from=${r.from}&to=${r.to}`);
        const items = d.items.filter(x => !BO.outletIds.length || BO.outletIds.includes(x.outlet_id));
        const cols = [
            { label: 'Tanggal', key: 'business_date', type: 'date' }, { label: 'Outlet', key: 'outlet_id', x: x => BO.outletName(x.outlet_id) },
            { label: 'Transaksi', type: 'int', sum: true, x: x => x.summary.trx }, { label: 'Penjualan bersih', type: 'money', sum: true, x: x => x.summary.net },
            { label: 'Pajak', type: 'money', sum: true, x: x => x.summary.tax }, { label: 'Total', type: 'money', sum: true, x: x => x.summary.total },
            { label: 'Ditutup oleh', key: 'closed_by' }, { label: 'Waktu', key: 'closed_at', type: 'datetime' },
            { label: '', key: 'print', uiOnly: true, html: x => `<button class="btn-light !py-1" data-day="${x.outlet_id}|${esc(x.business_date)}"><i class="fas fa-print"></i></button>` }
        ];
        // Hari yang belum ditutup (lupa tutup hari) bisa ditutup dari sini, berurutan dari yang terlama
        const attn = await Attention.load().catch(() => []);
        body.innerHTML = Attention.html(attn) + this.table(cols, items);
        Attention.bind(body, attn, () => this.load());
        $$('[data-day]').forEach(b => b.onclick = () => { const x = items.find(i => `${i.outlet_id}|${i.business_date}` === b.dataset.day); Printer.printHtml(Receipt.day(x.summary)); });
        this.export = () => this.xlsx('tutup-hari', [{ name: 'Tutup Hari', cols, rows: items }]);
    },

    // ---------------------------------------------------------------- KONTROL
    async load_audit(body) {
        const r = BO.rangeDates();
        const from = new Date(r.from + 'T00:00:00').getTime(), to = new Date(r.to + 'T23:59:59').getTime();
        const d = await this.get(`/t/audit?from_ms=${from}&to_ms=${to}${BO.outletIds.length ? '&outlets=' + BO.outletIds.join(',') : ''}`);
        const items = d.items;
        const label = { void_item: 'Void item', void_order: 'Batal order', refund: 'Refund', discount: 'Diskon', no_sale: 'Buka laci', cash_difference: 'Selisih kas', price_mismatch: 'Selisih harga (offline)', custom_item: 'Item custom', merge: 'Gabung bill', split: 'Split bill', close_day: 'Tutup hari', reprint_bill: 'Cetak ulang bill', stock_opname: 'Stok opname', stock_waste: 'Waste', stock_adjust: 'Penyesuaian stok', promo_mismatch: 'Promo tidak cocok', shift_force_close: 'Tutup shift (Back Office)', pin_locked: 'PIN terkunci', after_day_close: 'Transaksi setelah tutup hari', menu_import: 'Impor menu', payment_closed_shift: 'Bayar ke shift yang sudah tutup' };
        const tone = a => ['void_item', 'void_order', 'refund', 'cash_difference', 'no_sale', 'pin_locked', 'price_mismatch', 'after_day_close', 'payment_closed_shift'].includes(a) ? 'bg-red-50 text-red-600' : 'bg-stone-100 text-stone-600';
        // Transaksi offline dicatat pada waktu kejadian; waktu sinkron ditampilkan sebagai keterangan
        const synced = x => x.data && x.data.synced_at ? ` · disinkron ${new Date(x.data.synced_at).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}` : '';
        const detail = x => describe(x) + synced(x);
        const describe = x => {
            const { synced_at, ...v } = x.data || {};
            if (x.action === 'void_item') return `${v.qty || ''}× ${v.item || ''} — ${v.reason || ''}${v.approved_by ? ' (disetujui ' + v.approved_by + (v.approval_offline ? ', offline' : '') + ')' : ''}`;
            if (x.action === 'cash_difference') return `Seharusnya ${rp(v.expected)}, aktual ${rp(v.actual)}, selisih ${rp(v.difference)}`;
            if (x.action === 'price_mismatch') return `${v.menu}: perangkat ${rp(v.device_price)}, server ${rp(v.server_price)}`;
            if (x.action === 'discount') return `${v.discount && v.discount.name || ''} ${rp(v.amount)}`;
            if (x.action === 'refund' || x.action === 'void_order') return `${v.reason || ''} · ${rp(v.total)}${v.approved_by ? ' (disetujui ' + v.approved_by + (v.approval_offline ? ', offline' : '') + ')' : ''}`;
            return Object.entries(v).map(([k, val]) => `${k}: ${typeof val === 'object' ? JSON.stringify(val) : val}`).join(', ');
        };
        const cols = [
            { label: 'Waktu', key: 'created_at', type: 'datetime' }, { label: 'Outlet', key: 'outlet_id', x: x => x.outlet_id ? BO.outletName(x.outlet_id) : '-' },
            { label: 'Aksi', key: 'action', x: x => label[x.action] || x.action, html: x => `<span class="badge ${tone(x.action)}">${esc(label[x.action] || x.action)}</span>` },
            { label: 'Referensi', key: 'ref' }, { label: 'Oleh', key: 'actor' }, { label: 'Detail', key: 'data', x: detail, cls: 'whitespace-normal min-w-[240px]' }
        ];
        body.innerHTML = (d.truncated ? `<div class="mb-2 text-xs text-amber-700 bg-amber-50 rounded-lg px-3 py-2">Menampilkan ${d.limit} catatan terbaru. Persempit rentang tanggal atau pilih outlet untuk melihat sisanya.</div>` : '') + this.table(cols, items);
        this.export = () => this.xlsx('audit-log', [{ name: 'Audit', cols, rows: items, rowStyle: x => tone(x.action).includes('red') ? { font: { color: { argb: 'FFB91C1C' } } } : null }]);
    }
});
