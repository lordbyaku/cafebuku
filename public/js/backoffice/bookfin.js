// Keuangan per departemen (Buku vs Kafe) & laporan ritel buku: Laba-Rugi, terlaris (judul/penerbit/pengarang/kategori/supplier),
// nilai persediaan, stok lambat, saran pemesanan ulang, konflik stok, konsinyasi (hak supplier & settlement), biaya operasional.
const DEPT_LABEL = { book: 'Buku & Ritel', cafe: 'Kafe', shared: 'Bersama (dibagi)' };

BO.page('finance', {
    title: 'Keuangan Departemen',
    tab: 'pnl',
    async render(view) {
        BO.filters({ outlet: 'multi', date: true, onChange: () => this.load() });
        view.innerHTML = `<div class="flex flex-wrap items-center gap-2 mb-4"><div id="f-tabs"></div><div id="f-actions" class="ml-auto flex flex-wrap gap-2"></div></div><div id="f-body"></div>`;
        BO.tabs($('#f-tabs'), [['pnl', 'Laba-Rugi'], ['dept', 'Penjualan per Departemen'], ['expenses', 'Biaya Operasional']], this.tab, t => { this.tab = t; this.load(); });
        await this.load();
    },
    async load() {
        $('#f-actions').innerHTML = '';
        const body = $('#f-body');
        body.innerHTML = '<div class="py-16 text-center text-stone-400"><i class="fas fa-spinner fa-spin text-2xl"></i></div>';
        try { await this['tab_' + this.tab](body); } catch (e) { body.innerHTML = `<div class="card p-6 text-red-600">${esc(e.message)}</div>`; }
    },

    async tab_pnl(body) {
        const d = await API.get('/t/reports/pnl?' + BO.qs({ by_outlet: 1 }));
        this.pnlData = d;
        $('#f-actions').innerHTML = '<button id="pl-xls" class="btn-outline"><i class="fas fa-file-excel text-emerald-600"></i>Export Excel</button>';
        $('#pl-xls').onclick = () => this.exportPnl(d).catch(errorDialog);
        const L = (label, b, c, opt = {}) => `<tr class="${opt.cls || ''}"><td class="${opt.indent ? 'pl-8 text-stone-500' : ''}">${label}</td><td class="text-right whitespace-nowrap">${opt.fmt ? opt.fmt(b) : rp(b)}</td><td class="text-right whitespace-nowrap">${opt.fmt ? opt.fmt(c) : rp(c)}</td><td class="text-right whitespace-nowrap font-semibold">${opt.noTotal ? '' : opt.fmt ? opt.fmt(b + c) : rp(b + c)}</td></tr>`;
        const B = d.book, C = d.cafe;
        // baris yang hanya tampil bila ada nilainya
        const opt = (label, k, sign) => B[k] || C[k] ? L(label, sign * B[k], sign * C[k], { indent: true }) : '';
        const cats = [...new Set([...Object.keys(B.expenses), ...Object.keys(C.expenses)])];
        body.innerHTML = `<div class="grid grid-cols-2 2xl:grid-cols-4 gap-4 mb-4">${BO.kpi('Laba bersih Buku', rp(B.net_profit), `margin kotor ${B.gross_margin}%`, 'fa-book', B.net_profit < 0 ? 'text-red-600' : 'text-emerald-600')}${BO.kpi('Laba bersih Kafe', rp(C.net_profit), `margin kotor ${C.gross_margin}%`, 'fa-mug-hot', C.net_profit < 0 ? 'text-red-600' : 'text-emerald-600')}${BO.kpi('Pendapatan total', rp(d.total.revenue), 'tanpa pajak', 'fa-sack-dollar')}${BO.kpi('Hak supplier titipan', rp(B.consign_share), 'dari penjualan ' + rp(B.consign_sales), 'fa-handshake', 'text-stone-500')}</div>
            <div class="card overflow-hidden"><div class="overflow-x-auto"><table class="tbl"><thead><tr><th>${esc(BO.rangeLabel())} · ${esc(BO.outletLabel())}</th><th class="text-right">Buku & Ritel</th><th class="text-right">Kafe</th><th class="text-right">Total</th></tr></thead><tbody>
            ${L('Penjualan kotor', B.sales_gross, C.sales_gross)}${L('Diskon', -B.discount, -C.discount, { indent: true })}${L('Penjualan bersih', B.net, C.net)}${B.tax_included || C.tax_included ? L('Pajak di dalam harga', -B.tax_included, -C.tax_included, { indent: true }) : ''}${opt('Potongan voucher promo', 'promo', -1)}${opt('Kompliment (tidak dibayar)', 'compliment', -1)}${L('Service', B.service, C.service, { indent: true })}${L('Pembulatan kas', B.rounding, C.rounding, { indent: true })}
            ${L('<b>Pendapatan</b>', B.revenue, C.revenue, { cls: 'bg-stone-50 font-semibold' })}
            ${L('HPP barang milik sendiri / resep', -B.cogs_owned, -C.cogs_owned, { indent: true })}${L('Hak supplier konsinyasi', -B.consign_cogs, 0, { indent: true })}
            ${L('<b>Laba kotor</b>', B.gross_profit, C.gross_profit, { cls: 'bg-stone-50 font-semibold' })}${L('Margin kotor', B.gross_margin, C.gross_margin, { fmt: v => v + '%', noTotal: true, indent: true })}
            ${L('Komisi channel (ojol)', -B.commission, -C.commission, { indent: true })}${opt('Beban promosi (HPP & pajak kompliment)', 'promo_cost', -1)}
            ${L('Selisih stok (opname/penyesuaian)', -B.stock_loss, -C.stock_loss, { indent: true })}${opt('Bahan terbuang (waste)', 'waste', -1)}${opt('Bahan terpakai pada refund', 'refund_cost', -1)}${opt('Buku titipan hilang/rusak (hak penitip)', 'consign_loss', -1)}
            ${B.other_income ? L('Pendapatan lain-lain (DP hangus, voucher dibatalkan)', B.other_income, 0, { indent: true }) : ''}
            ${cats.map(c => L(esc(c), -(B.expenses[c] || 0), -(C.expenses[c] || 0), { indent: true })).join('')}
            ${L('<b>Laba bersih</b>', B.net_profit, C.net_profit, { cls: 'bg-brand-50 font-bold text-base' })}
            ${L('Pajak dipungut (dititipkan ke negara)', B.tax, C.tax, { indent: true, cls: 'text-stone-400' })}${L('Refund', -B.refund_total, -C.refund_total, { indent: true, cls: 'text-stone-400' })}
            </tbody></table></div></div>
            <p class="text-xs text-stone-500 mt-2">Satu bill dibagi ke departemen per item (diskon bill & pembulatan dibagi proporsional). Biaya "Bersama" dialokasikan menurut porsi pendapatan: Buku ${d.shared_alloc_pct}% · Kafe ${Math.round((100 - d.shared_alloc_pct) * 10) / 10}%. Pajak tidak dihitung sebagai pendapatan, termasuk pajak yang sudah ada di dalam harga.</p>
            ${d.by_outlet && d.by_outlet.length > 1 ? `<h3 class="font-bold mt-6 mb-2">Per outlet</h3><div class="card overflow-hidden"><div class="overflow-x-auto"><table class="tbl whitespace-nowrap"><thead><tr><th>Outlet</th><th class="text-right">Pendapatan Buku</th><th class="text-right">Laba bersih Buku</th><th class="text-right">Pendapatan Kafe</th><th class="text-right">Laba bersih Kafe</th><th class="text-right">Laba bersih total</th></tr></thead><tbody>
            ${d.by_outlet.map(o => `<tr><td><b>${esc(o.name)}</b></td><td class="text-right">${rp(o.book.revenue)}</td><td class="text-right ${o.book.net_profit < 0 ? 'text-red-600' : ''}">${rp(o.book.net_profit)}</td><td class="text-right">${rp(o.cafe.revenue)}</td><td class="text-right ${o.cafe.net_profit < 0 ? 'text-red-600' : ''}">${rp(o.cafe.net_profit)}</td><td class="text-right font-bold">${rp(o.total.net_profit)}</td></tr>`).join('')}</tbody></table></div></div>` : ''}`;
    },
    async exportPnl(d) {
        const rows = [];
        const add = (label, k, sign = 1) => rows.push({ label, book: sign * d.book[k], cafe: sign * d.cafe[k], total: sign * (d.book[k] + d.cafe[k]) });
        add('Penjualan kotor', 'sales_gross'); add('Diskon', 'discount', -1); add('Penjualan bersih', 'net'); if (d.book.tax_included || d.cafe.tax_included) add('Pajak di dalam harga', 'tax_included', -1); add('Potongan voucher promo', 'promo', -1); add('Kompliment (tidak dibayar)', 'compliment', -1); add('Service', 'service'); add('Pembulatan', 'rounding'); add('Pendapatan', 'revenue');
        add('HPP milik sendiri / resep', 'cogs_owned', -1); add('Hak supplier konsinyasi', 'consign_cogs', -1); add('Laba kotor', 'gross_profit'); add('Komisi channel', 'commission', -1); add('Beban promosi (kompliment)', 'promo_cost', -1); add('Selisih stok', 'stock_loss', -1); add('Bahan terbuang', 'waste', -1); add('Bahan terpakai pada refund', 'refund_cost', -1); add('Buku titipan hilang/rusak', 'consign_loss', -1); if (d.book.other_income) add('Pendapatan lain-lain', 'other_income');
        for (const c of new Set([...Object.keys(d.book.expenses), ...Object.keys(d.cafe.expenses)])) rows.push({ label: 'Biaya: ' + c, book: -(d.book.expenses[c] || 0), cafe: -(d.cafe.expenses[c] || 0), total: -((d.book.expenses[c] || 0) + (d.cafe.expenses[c] || 0)) });
        add('Laba bersih', 'net_profit'); add('Pajak dipungut', 'tax');
        const sheets = [{ name: 'Laba-Rugi', rows, cols: [{ label: 'Pos', key: 'label' }, { label: 'Buku & Ritel', key: 'book', type: 'money' }, { label: 'Kafe', key: 'cafe', type: 'money' }, { label: 'Total', key: 'total', type: 'money' }] }];
        if (d.by_outlet) sheets.push({ name: 'Per Outlet', rows: d.by_outlet, totals: true, cols: [{ label: 'Outlet', key: 'name' }, { label: 'Pendapatan Buku', x: o => o.book.revenue, type: 'money', sum: true }, { label: 'Laba Buku', x: o => o.book.net_profit, type: 'money', sum: true }, { label: 'Pendapatan Kafe', x: o => o.cafe.revenue, type: 'money', sum: true }, { label: 'Laba Kafe', x: o => o.cafe.net_profit, type: 'money', sum: true }] });
        await XlsxReport.download('laba-rugi-departemen.xlsx', { title: 'Laba-Rugi per Departemen', meta: [`Usaha: ${BO.me.tenant.name}`, `Outlet: ${BO.outletLabel()}`, `Periode: ${BO.periodText()}`], sheets });
    },

    async tab_dept(body) {
        const d = await API.get('/t/reports/departments?' + BO.qs());
        const T = d.totals;
        const dates = [...new Set(d.by_date.map(x => x.business_date))];
        const by = (date, dept) => d.by_date.find(x => x.business_date === date && x.dept === dept) || { trx: 0, total: 0, net: 0 };
        body.innerHTML = `<div class="grid grid-cols-2 2xl:grid-cols-4 gap-4 mb-4">${BO.kpi('Penjualan Buku', rp(T.book.total), `${num(T.book.trx)} transaksi · ${num(T.book.qty)} eks`, 'fa-book')}${BO.kpi('Penjualan Kafe', rp(T.cafe.total), `${num(T.cafe.trx)} transaksi · ${num(T.cafe.qty)} item`, 'fa-mug-hot')}${BO.kpi('Retur barang', rp(d.returns.total), `${d.returns.n} retur`, 'fa-rotate-left', 'text-stone-500')}${BO.kpi('Pajak dipungut', rp(T.book.tax + T.cafe.tax), `Buku ${rp(T.book.tax)} · Kafe ${rp(T.cafe.tax)}`, 'fa-receipt', 'text-stone-500')}</div>
            ${BOChart.card('dept', 'Penjualan per Departemen', 'dp-chart')}
            <div class="card overflow-hidden"><div class="overflow-x-auto"><table class="tbl whitespace-nowrap"><thead><tr><th>Tanggal</th><th class="text-right">Trx Buku</th><th class="text-right">Buku</th><th class="text-right">Trx Kafe</th><th class="text-right">Kafe</th><th class="text-right">Total</th></tr></thead><tbody>
            ${dates.map(dt => { const b = by(dt, 'book'), c = by(dt, 'cafe'); return `<tr><td>${fmtDay(dt)}</td><td class="text-right">${b.trx}</td><td class="text-right">${rp(b.total)}</td><td class="text-right">${c.trx}</td><td class="text-right">${rp(c.total)}</td><td class="text-right font-semibold">${rp(b.total + c.total)}</td></tr>`; }).join('') || '<tr><td colspan="6" class="text-center text-stone-400 py-6">Belum ada penjualan</td></tr>'}</tbody></table></div></div>
            <p class="text-xs text-stone-500 mt-2">"Trx" = jumlah bill yang memuat item departemen itu (satu bill campuran dihitung di keduanya). Nilai sudah termasuk pajak & dikurangi retur.</p>`;
        const draw = () => { if (this.deptChart) this.deptChart.destroy(); this.deptChart = null; if (!window.Chart || !dates.length) return; this.deptChart = BOChart.make($('#dp-chart'), { kind: BOChart.kind('dept'), labels: dates.map(fmtDay), series: [{ label: 'Buku', data: dates.map(x => by(x, 'book').total), color: '#0ea5e9' }, { label: 'Kafe', data: dates.map(x => by(x, 'cafe').total), color: '#f97316' }], stacked: true, total: true }); };
        BOChart.mount('dept', {}, draw);
    },

    async tab_expenses(body) {
        const d = await API.get('/t/expenses?' + BO.qs());
        $('#f-actions').innerHTML = '<button id="ex-add" class="btn-primary"><i class="fas fa-plus"></i>Catat biaya</button>';
        $('#ex-add').onclick = () => {
            const outs = BO.outlets.filter(o => !BO.outletIds.length || BO.outletIds.includes(o.id));
            BO.form({
                title: 'Catat biaya operasional',
                fields: [
                    { name: 'outlet_id', label: 'Outlet', type: 'select', col: 1, options: outs.map(o => ({ value: o.id, label: o.name })) },
                    { name: 'dept', label: 'Departemen', type: 'select', col: 1, options: Object.entries(DEPT_LABEL).map(([value, label]) => ({ value, label })) },
                    { name: 'category', label: 'Kategori', type: 'select', col: 1, options: d.categories.map(c => ({ value: c, label: c })) },
                    { name: 'amount', label: 'Nominal', type: 'money', required: true, col: 1 },
                    { name: 'business_date', label: 'Tanggal', type: 'date', value: BO.businessToday(), col: 1 },
                    { name: 'note', label: 'Keterangan', maxlength: 200, col: 1 },
                    { type: 'html', html: '<p class="text-xs text-stone-500">Pilih <b>Bersama</b> untuk biaya yang dipakai kedua departemen (sewa, listrik, gaji kasir gabungan) — dibagi otomatis menurut porsi pendapatan di Laba-Rugi. Kategori diatur di Pengaturan.</p>' }
                ],
                onSubmit: async x => { await API.post('/t/expenses', { ...x, outlet_id: Number(x.outlet_id) }); toast('Biaya tercatat', 'success'); this.load(); }
            });
        };
        const sum = k => d.items.filter(e => e.dept === k).reduce((s, e) => s + e.amount, 0);
        body.innerHTML = `<div class="grid grid-cols-3 gap-4 mb-4">${['book', 'cafe', 'shared'].map(k => BO.kpi(DEPT_LABEL[k], rp(sum(k)), '', k === 'book' ? 'fa-book' : k === 'cafe' ? 'fa-mug-hot' : 'fa-share-nodes')).join('')}</div>
            ${d.items.length ? `<div class="card overflow-hidden"><div class="overflow-x-auto"><table class="tbl whitespace-nowrap"><thead><tr><th>Tanggal</th><th>Outlet</th><th>Departemen</th><th>Kategori</th><th class="text-right">Nominal</th><th>Keterangan</th><th>Oleh</th><th></th></tr></thead><tbody>
            ${d.items.map(e => `<tr><td>${fmtDay(e.business_date)}</td><td>${esc(e.outlet)}</td><td>${DEPT_LABEL[e.dept]}</td><td>${esc(e.category)}</td><td class="text-right font-semibold">${rp(e.amount)}</td><td class="text-xs">${esc(e.note || '')}</td><td class="text-xs">${esc(e.by_name || '')}</td><td><button class="text-stone-400 hover:text-red-500" data-del="${esc(e.id)}"><i class="fas fa-trash-can"></i></button></td></tr>`).join('')}</tbody></table></div></div>`
            : BO.empty('fa-money-bill-wave', 'Belum ada biaya di periode ini')}`;
        $$('[data-del]').forEach(b => b.onclick = async () => {
            if (!(await confirmDialog('Hapus biaya ini?', 'Laba-rugi dihitung ulang.', 'Hapus', true))) return;
            try { await API.del('/t/expenses/' + b.dataset.del); this.load(); } catch (e) { errorDialog(e); }
        });
    }
});

BO.page('bookreports', {
    title: 'Laporan Buku',
    tab: 'best',
    group: 'product',
    async render(view) {
        view.innerHTML = `<div class="flex flex-wrap items-center gap-2 mb-4"><div id="r-tabs"></div><div id="r-actions" class="ml-auto flex flex-wrap gap-2"></div></div><div id="r-body"></div>`;
        BO.tabs($('#r-tabs'), [['best', 'Terlaris'], ['inventory', 'Nilai Persediaan'], ['slow', 'Stok Lambat'], ['reorder', 'Pemesanan Ulang'], ['conflicts', 'Konflik Stok']], this.tab, t => { this.tab = t; this.render(view); });
        const single = ['slow', 'reorder'].includes(this.tab);
        BO.filters({ outlet: single ? 'single' : 'multi', date: this.tab === 'best', onChange: () => this.load() });
        await this.load();
    },
    async load() {
        $('#r-actions').innerHTML = '';
        const body = $('#r-body');
        body.innerHTML = '<div class="py-16 text-center text-stone-400"><i class="fas fa-spinner fa-spin text-2xl"></i></div>';
        try { await this['tab_' + this.tab](body); } catch (e) { body.innerHTML = `<div class="card p-6 text-red-600">${esc(e.message)}</div>`; }
    },
    xls(name, title, rows, cols, extraMeta = []) {
        return XlsxReport.download(name, { title, meta: [`Usaha: ${BO.me.tenant.name}`, `Outlet: ${BO.outletLabel()}`, ...extraMeta], sheets: [{ name: title.slice(0, 30), rows, cols, totals: true, freezeCols: 1 }] }).catch(errorDialog);
    },

    async tab_best(body) {
        const d = await API.get('/t/reports/books?' + BO.qs({ group: this.group, limit: 500 }));
        const G = { product: 'Judul', publisher: 'Penerbit', author: 'Pengarang', category: 'Kategori', supplier: 'Supplier' };
        $('#r-actions').innerHTML = `<select id="rb-g" class="input !w-auto">${Object.entries(G).map(([k, v]) => `<option value="${k}" ${this.group === k ? 'selected' : ''}>Per ${v.toLowerCase()}</option>`).join('')}</select><button id="rb-x" class="btn-outline"><i class="fas fa-file-excel text-emerald-600"></i>Excel</button>`;
        $('#rb-g').onchange = e => { this.group = e.target.value; this.load(); };
        const prod = this.group === 'product';
        $('#rb-x').onclick = () => this.xls('buku-terlaris.xlsx', 'Buku Terlaris per ' + G[this.group], d.items, [{ label: G[this.group], key: 'name' }, ...(prod ? [{ label: 'Pengarang', key: 'author' }, { label: 'Penerbit', key: 'publisher' }, { label: 'Barcode', key: 'barcode' }] : [{ label: 'Judul', key: 'titles', type: 'int' }]), { label: 'Terjual (eks)', key: 'qty', type: 'int', sum: true }, { label: 'Penjualan', key: 'gross', type: 'money', sum: true }, { label: 'HPP/hak supplier', key: 'cost', type: 'money', sum: true }, { label: 'Margin', key: 'margin', type: 'money', sum: true }], [`Periode: ${BO.periodText()}`]);
        const tot = d.items.reduce((s, x) => ({ qty: s.qty + x.qty, gross: s.gross + x.gross, margin: s.margin + x.margin }), { qty: 0, gross: 0, margin: 0 });
        body.innerHTML = `<div class="grid grid-cols-3 gap-4 mb-4">${BO.kpi('Eksemplar terjual', num(tot.qty), '', 'fa-book')}${BO.kpi('Penjualan (sebelum diskon bill)', rp(tot.gross), '', 'fa-sack-dollar')}${BO.kpi('Margin', rp(tot.margin), tot.gross ? Math.round(tot.margin / tot.gross * 100) + '%' : '', 'fa-chart-line', 'text-emerald-600')}</div>
            ${d.items.length ? `<div class="card overflow-hidden"><div class="overflow-x-auto"><table class="tbl whitespace-nowrap"><thead><tr><th>#</th><th>${G[this.group]}</th>${prod ? '<th>Penerbit</th>' : '<th class="text-right">Judul</th>'}<th class="text-right">Terjual</th><th class="text-right">Penjualan</th><th class="text-right">Margin</th><th class="text-right">%</th></tr></thead><tbody>
            ${d.items.map((x, i) => `<tr><td class="text-stone-400">${i + 1}</td><td class="max-w-[320px]"><div class="font-semibold truncate">${esc(x.name)}</div>${prod ? `<div class="text-xs text-stone-500 truncate">${esc(x.author || '')}${x.ownership === 'consign' ? ' · konsinyasi' : ''}</div>` : ''}</td>${prod ? `<td class="text-xs">${esc(x.publisher || '')}</td>` : `<td class="text-right">${x.titles}</td>`}<td class="text-right font-bold">${num(x.qty)}</td><td class="text-right">${rp(x.gross)}</td><td class="text-right">${rp(x.margin)}</td><td class="text-right text-stone-500">${x.gross ? Math.round(x.margin / x.gross * 100) : 0}%</td></tr>`).join('')}</tbody></table></div></div>`
            : BO.empty('fa-chart-bar', 'Belum ada penjualan buku di periode ini')}`;
    },

    async tab_inventory(body) {
        const ids = BO.outletIds;
        const d = await API.get('/t/reports/inventory-value' + (ids.length === 1 ? '?outlet=' + ids[0] : ''));
        const own = d.items.filter(x => x.ownership === 'owned'), con = d.items.filter(x => x.ownership === 'consign');
        const sum = (l, k) => l.reduce((s, x) => s + x[k], 0);
        $('#r-actions').innerHTML = '<button id="ri-x" class="btn-outline"><i class="fas fa-file-excel text-emerald-600"></i>Excel</button>';
        $('#ri-x').onclick = () => this.xls('nilai-persediaan.xlsx', 'Nilai Persediaan', d.items, [{ label: 'Kategori', key: 'category' }, { label: 'Kepemilikan', x: r => r.ownership === 'consign' ? 'Konsinyasi' : 'Beli putus' }, { label: 'Judul', key: 'titles', type: 'int', sum: true }, { label: 'Eksemplar', key: 'qty', type: 'int', sum: true }, { label: 'Nilai HPP', x: r => r.ownership === 'owned' ? r.cost_value : 0, type: 'money', sum: true }, { label: 'Nilai jual', key: 'retail_value', type: 'money', sum: true }], [`Per: ${fmtDateTime(Date.now())}`]);
        const tbl = (rows, owned) => `<div class="card overflow-hidden mb-4"><table class="tbl"><thead><tr><th>Kategori</th><th class="text-right">Judul</th><th class="text-right">Eksemplar</th>${owned ? '<th class="text-right">Nilai HPP</th>' : ''}<th class="text-right">Nilai jual</th></tr></thead><tbody>${rows.map(x => `<tr><td>${esc(x.category)}</td><td class="text-right">${num(x.titles)}</td><td class="text-right">${num(x.qty)}</td>${owned ? `<td class="text-right">${rp(x.cost_value)}</td>` : ''}<td class="text-right">${rp(x.retail_value)}</td></tr>`).join('') || '<tr><td colspan="5" class="text-stone-400">-</td></tr>'}</tbody></table></div>`;
        body.innerHTML = `<div class="grid grid-cols-2 2xl:grid-cols-4 gap-4 mb-4">${BO.kpi('Persediaan milik toko (HPP)', rp(sum(own, 'cost_value')), num(sum(own, 'qty')) + ' eks', 'fa-sack-dollar')}${BO.kpi('Nilai jual milik toko', rp(sum(own, 'retail_value')), '', 'fa-tag')}${BO.kpi('Titipan konsinyasi', num(sum(con, 'qty')) + ' eks', 'nilai jual ' + rp(sum(con, 'retail_value')) + ' — bukan aset toko', 'fa-handshake', 'text-stone-500')}${BO.kpi('Stok minus', num(d.by_outlet.reduce((s, x) => s + x.negative, 0)), 'perlu opname', 'fa-circle-minus', 'text-red-600')}</div>
            <h3 class="font-bold mb-2">Beli putus</h3>${tbl(own, true)}<h3 class="font-bold mb-2">Konsinyasi (titipan)</h3>${tbl(con, false)}
            <h3 class="font-bold mb-2">Per outlet</h3><div class="card overflow-hidden"><table class="tbl"><thead><tr><th>Outlet</th><th>Kepemilikan</th><th class="text-right">Eksemplar</th><th class="text-right">Nilai HPP</th><th class="text-right">Nilai jual</th></tr></thead><tbody>${d.by_outlet.map(x => `<tr><td>${esc(x.name)}</td><td>${x.ownership === 'consign' ? 'Konsinyasi' : 'Beli putus'}</td><td class="text-right">${num(x.qty)}</td><td class="text-right">${x.ownership === 'owned' ? rp(x.cost_value) : '-'}</td><td class="text-right">${rp(x.retail_value)}</td></tr>`).join('')}</tbody></table></div>`;
    },

    async tab_slow(body) {
        this.days = this.days || 90;
        const d = await API.get(`/t/reports/slow-moving?outlet=${BO.singleOutlet()}&days=${this.days}`);
        $('#r-actions').innerHTML = `<select id="rs-d" class="input !w-auto">${[30, 60, 90, 180, 365].map(n => `<option value="${n}" ${this.days === n ? 'selected' : ''}>Tidak terjual ${n} hari</option>`).join('')}</select><button id="rs-x" class="btn-outline"><i class="fas fa-file-excel text-emerald-600"></i>Excel</button>`;
        $('#rs-d').onchange = e => { this.days = Number(e.target.value); this.load(); };
        $('#rs-x').onclick = () => this.xls('stok-lambat.xlsx', 'Stok Lambat', d.items, [{ label: 'Judul', key: 'name' }, { label: 'Pengarang', key: 'author' }, { label: 'Penerbit', key: 'publisher' }, { label: 'Barcode', key: 'barcode' }, { label: 'Rak', key: 'shelf' }, { label: 'Stok', key: 'qty', type: 'int', sum: true }, { label: 'Nilai HPP', key: 'value', type: 'money', sum: true }, { label: 'Terakhir terjual', key: 'last_sold_at', type: 'datetime' }, { label: 'Terakhir masuk', key: 'last_in_at', type: 'datetime' }], [`Tidak terjual ≥ ${d.days} hari`]);
        body.innerHTML = `<div class="grid grid-cols-2 gap-4 mb-4">${BO.kpi('Judul lambat', num(d.items.length), `stok ada, tidak terjual ≥ ${d.days} hari`, 'fa-hourglass-half')}${BO.kpi('Modal tertahan', rp(d.items.reduce((s, x) => s + x.value, 0)), 'beli putus @HPP — pertimbangkan diskon/retur ke supplier', 'fa-sack-dollar', 'text-amber-600')}</div>
            ${d.items.length ? `<div class="card overflow-hidden"><div class="overflow-x-auto"><table class="tbl whitespace-nowrap"><thead><tr><th>Judul</th><th>Rak</th><th class="text-right">Stok</th><th class="text-right">Nilai</th><th>Terakhir terjual</th><th>Terakhir masuk</th></tr></thead><tbody>
            ${d.items.map(x => `<tr><td class="max-w-[320px]"><div class="font-semibold truncate">${esc(x.name)}</div><div class="text-xs text-stone-500 truncate">${esc(x.publisher || '')}${x.ownership === 'consign' ? ' · konsinyasi' : ''}</div></td><td>${esc(x.shelf || '-')}</td><td class="text-right">${x.qty}</td><td class="text-right">${x.ownership === 'owned' ? rp(x.value) : '-'}</td><td>${x.last_sold_at ? fmtDate(x.last_sold_at) : 'belum pernah'}</td><td>${x.last_in_at ? fmtDate(x.last_in_at) : '-'}</td></tr>`).join('')}</tbody></table></div></div>` : BO.empty('fa-circle-check', 'Tidak ada stok lambat')}`;
    },

    async tab_reorder(body) {
        const d = await API.get(`/t/reports/reorder?outlet=${BO.singleOutlet()}`);
        $('#r-actions').innerHTML = '<button id="ro-x" class="btn-outline"><i class="fas fa-file-excel text-emerald-600"></i>Excel</button><a href="#bookstock" class="btn-primary" id="ro-po"><i class="fas fa-file-invoice"></i>Buat PO</a>';
        $('#ro-po').onclick = () => { BO.pages.bookstock.tab = 'po'; };
        $('#ro-x').onclick = () => this.xls('saran-pemesanan.xlsx', 'Saran Pemesanan Ulang', d.items, [{ label: 'Judul', key: 'name' }, { label: 'Supplier', key: 'supplier' }, { label: 'Barcode', key: 'barcode' }, { label: `Terjual ${d.days} hr`, key: 'sold', type: 'int' }, { label: 'Stok', key: 'qty', type: 'int' }, { label: 'Dalam PO', key: 'incoming', type: 'int' }, { label: 'Saran pesan', key: 'suggest', type: 'int', sum: true }, { label: 'Perkiraan biaya', key: 'est_cost', type: 'money', sum: true }], [`Laju jual ${d.days} hari, cadangan ${d.cover} hari`]);
        body.innerHTML = `<p class="text-sm text-stone-500 mb-3">Saran = laju jual ${d.days} hari terakhir × ${d.cover} hari cadangan (minimal stok minimum) − stok − pesanan PO yang belum datang. Di form PO, tombol "Isi dari saran pemesanan ulang" mengisi otomatis per supplier.</p>
            ${d.items.length ? `<div class="card overflow-hidden"><div class="overflow-x-auto"><table class="tbl whitespace-nowrap"><thead><tr><th>Judul</th><th>Supplier</th><th class="text-right">Terjual</th><th class="text-right">/hari</th><th class="text-right">Stok</th><th class="text-right">Dalam PO</th><th class="text-right">Saran</th><th class="text-right">Biaya</th></tr></thead><tbody>
            ${d.items.map(x => `<tr><td class="max-w-[300px]"><div class="font-semibold truncate">${esc(x.name)}</div><div class="text-xs font-mono text-stone-400">${esc(x.barcode)}</div></td><td class="text-xs">${esc(x.supplier || '-')}</td><td class="text-right">${x.sold}</td><td class="text-right text-stone-500">${x.per_day}</td><td class="text-right ${x.qty <= 0 ? 'text-red-600 font-bold' : ''}">${x.qty}</td><td class="text-right">${x.incoming || '-'}</td><td class="text-right font-bold text-brand-600">${x.suggest}</td><td class="text-right">${x.ownership === 'owned' ? rp(x.est_cost) : 'titipan'}</td></tr>`).join('')}</tbody></table></div></div>` : BO.empty('fa-circle-check', 'Tidak ada yang perlu dipesan')}`;
    },

    async tab_conflicts(body) {
        const d = await API.get('/t/reports/stock-conflicts');
        body.innerHTML = `<div class="p-4 rounded-xl bg-sky-50 text-sky-900 text-sm mb-4"><i class="fas fa-circle-info mr-1"></i>Saat tablet kasir offline, penjualan tetap diterima walau stok di server ternyata kurang (mis. buku yang sama terjual di dua kasir). Transaksi seperti itu tercatat di sini dan stok menjadi minus — cek fisik lalu koreksi dengan <b>Opname</b> atau <b>Penyesuaian</b>.</div>
            <h3 class="font-bold mb-2">Stok minus sekarang (${d.negative.length})</h3>
            ${d.negative.length ? `<div class="card overflow-hidden mb-4"><table class="tbl"><thead><tr><th>Outlet</th><th>Judul</th><th>Barcode</th><th class="text-right">Stok</th></tr></thead><tbody>${d.negative.map(x => `<tr><td>${esc(x.outlet)}</td><td>${esc(x.name)}</td><td class="font-mono text-xs">${esc(x.barcode)}</td><td class="text-right font-bold text-red-600">${x.qty}</td></tr>`).join('')}</tbody></table></div>` : '<div class="card p-4 mb-4 text-sm text-emerald-700"><i class="fas fa-circle-check mr-1"></i>Tidak ada stok minus</div>'}
            <h3 class="font-bold mb-2">Riwayat konflik</h3>
            ${d.logs.length ? `<div class="card overflow-hidden"><table class="tbl"><thead><tr><th>Waktu</th><th>Outlet</th><th>Order</th><th>Judul</th></tr></thead><tbody>${d.logs.map(x => `<tr><td class="whitespace-nowrap">${fmtDateTime(x.created_at)}</td><td>${esc(BO.outletName(x.outlet_id))}</td><td class="font-mono text-xs">${esc(x.ref || '')}</td><td class="text-xs">${(x.data.items || []).map(i => `${esc(i.name)} (stok jadi ${i.balance})`).join('<br>')}</td></tr>`).join('')}</tbody></table></div>` : '<div class="text-sm text-stone-400">Belum ada</div>'}`;
    }
});

BO.page('consign', {
    title: 'Konsinyasi',
    tab: 'summary',
    async render(view) {
        BO.filters({ outlet: false, date: false });
        view.innerHTML = `<div class="flex flex-wrap items-center gap-2 mb-4"><div id="c-tabs"></div><div id="c-actions" class="ml-auto flex flex-wrap gap-2"></div></div><div id="c-body"></div>`;
        BO.tabs($('#c-tabs'), [['summary', 'Hak Supplier Berjalan'], ['settlements', 'Settlement']], this.tab, t => { this.tab = t; this.load(); });
        await this.load();
    },
    async load() {
        $('#c-actions').innerHTML = '';
        const body = $('#c-body');
        body.innerHTML = '<div class="py-16 text-center text-stone-400"><i class="fas fa-spinner fa-spin text-2xl"></i></div>';
        try { await this['tab_' + this.tab](body); } catch (e) { body.innerHTML = `<div class="card p-6 text-red-600">${esc(e.message)}</div>`; }
    },
    async tab_summary(body) {
        const d = await API.get('/t/consign/summary');
        const tot = d.items.reduce((s, x) => s + x.supplier_share, 0);
        body.innerHTML = `<div class="grid grid-cols-2 lg:grid-cols-3 gap-4 mb-4">${BO.kpi('Hak supplier belum dibayar', rp(tot), 'penjualan titipan yang belum di-settle', 'fa-handshake')}${BO.kpi('Komisi toko', rp(d.items.reduce((s, x) => s + x.store_commission, 0)), 'pendapatan Buku dari titipan', 'fa-store', 'text-emerald-600')}${BO.kpi('Supplier', d.items.length, '', 'fa-truck')}</div>
            ${d.items.length ? `<div class="card overflow-hidden"><div class="overflow-x-auto"><table class="tbl whitespace-nowrap"><thead><tr><th>Supplier</th><th>Skema</th><th>Periode</th><th class="text-right">Terjual</th><th class="text-right">Penjualan</th><th class="text-right">Hak supplier</th><th class="text-right">Komisi toko</th><th class="text-right">Sisa titipan</th><th></th></tr></thead><tbody>
            ${d.items.map(x => `<tr><td><b>${esc(x.name)}</b></td><td class="text-xs">${esc((d.schemes[x.consign_scheme] || {}).label || x.consign_scheme)} · ${x.consign_scheme === 'percent_revenue' ? num(x.consign_value) + '%' : rp(x.consign_value)}</td><td class="text-xs">${x.first_date ? fmtDay(x.first_date) + ' – ' + fmtDay(x.last_date) : '<span class="text-stone-400">belum ada penjualan</span>'}</td><td class="text-right">${num(x.qty)}</td><td class="text-right">${rp(x.sales)}</td><td class="text-right font-bold">${rp(x.supplier_share)}</td><td class="text-right text-emerald-700">${rp(x.store_commission)}</td><td class="text-right text-xs">${num(x.stock.qty)} eks / ${x.stock.titles} judul</td><td class="text-right"><button class="btn-light !py-1.5" data-stk="${x.id}"><i class="fas fa-boxes-stacked"></i>Stok titipan</button>${x.lines ? ` <button class="btn-light !py-1.5" data-led="${x.id}">Rincian</button> <button class="btn-primary !py-1.5" data-set="${x.id}">Settle</button>` : ''}</td></tr>`).join('')}</tbody></table></div></div>
            <p class="text-xs text-stone-500 mt-2">Hak supplier dicatat per penjualan sesuai skema saat itu (perubahan skema tidak mengubah transaksi lama). Retur/refund pelanggan otomatis mengurangi hak supplier. <b>Stok titipan</b>: rekap titipan per judul & cabang, dan <b>tarik titipan</b> yang tidak laku untuk dikembalikan ke penitip.</p>`
            : BO.empty('fa-handshake', 'Belum ada penjualan titipan yang belum di-settle maupun stok titipan di toko')}`;
        $$('[data-stk]').forEach(b => b.onclick = () => this.stock(Number(b.dataset.stk)));
        $$('[data-led]').forEach(b => b.onclick = async () => {
            const r = await API.get(`/t/consign/ledger?supplier=${b.dataset.led}&status=pending`);
            BO.drawer('Rincian penjualan titipan', `<table class="tbl text-xs"><thead><tr><th>Tanggal</th><th>Judul</th><th class="text-right">Qty</th><th class="text-right">Neto</th><th class="text-right">Hak supplier</th></tr></thead><tbody>${r.items.filter(x => !x.settlement_id).map(x => `<tr><td>${fmtDay(x.business_date)}</td><td>${esc(x.name)}<div class="text-stone-400">${esc(x.outlet)}</div></td><td class="text-right ${x.qty < 0 ? 'text-red-600' : ''}">${x.qty}</td><td class="text-right">${rp(x.net)}</td><td class="text-right">${rp(x.supplier_share)}</td></tr>`).join('')}</tbody></table>`);
        });
        $$('[data-set]').forEach(b => b.onclick = () => {
            const s = d.items.find(x => x.id === Number(b.dataset.set));
            BO.form({
                title: 'Settlement ' + s.name,
                fields: [{ name: 'to', label: 'Sampai tanggal penjualan', type: 'date', value: BO.businessToday(), required: true }, { name: 'note', label: 'Catatan', maxlength: 200 }, { type: 'html', html: '<p class="text-xs text-stone-500">Semua penjualan titipan supplier ini sampai tanggal tersebut digabung jadi satu dokumen (draf). Tandai <b>Dibayar</b> setelah transfer ke supplier.</p>' }],
                submitText: 'Buat settlement',
                onSubmit: async x => { const r = await API.post('/t/consign/settlements', { supplier_id: s.id, ...x }); toast(r.item.doc_no + ' dibuat', 'success'); this.tab = 'settlements'; BO.refresh(); }
            });
        });
    },
    // ---------------------------------------------------------------- stok titipan & tarik titipan
    async stock(supplierId, outletId) {
        const outs = BO.outlets.filter(o => o.has_books);
        let d;
        try { d = await API.get('/t/consign/stock?supplier=' + supplierId); } catch (e) { return errorDialog(e); }
        const withStock = [...new Set(d.items.filter(x => x.qty > 0).map(x => x.outlet_id))];
        outletId = outletId || withStock[0] || (outs[0] || {}).id;
        const rows = d.items.filter(x => x.outlet_id === outletId);
        const total = d.items.reduce((s, x) => s + Math.max(x.qty, 0), 0);
        const pend = d.pending.lines ? `<div class="p-3 rounded-xl bg-amber-50 text-amber-800 text-sm mb-3"><i class="fas fa-circle-info mr-1"></i>Masih ada hak ${esc(d.supplier.name)} <b>${rp(d.pending.share)}</b> dari penjualan yang belum di-settle. Menarik titipan tidak menghapus hak itu — buat settlement di tab ringkasan.</div>` : '';
        BO.drawer('Stok titipan · ' + d.supplier.name, `${pend}
            <div class="flex flex-wrap items-center gap-2 mb-3"><select id="ct-out" class="input !w-auto">${outs.map(o => `<option value="${o.id}" ${o.id === outletId ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select>
                <span class="text-sm text-stone-500">Total semua cabang: <b>${num(total)}</b> eks</span></div>
            ${rows.length ? `<div class="overflow-x-auto"><table class="tbl text-xs whitespace-nowrap"><thead><tr><th>Judul</th><th class="text-right" title="Titipan diterima">Masuk</th><th class="text-right" title="Terjual bersih (penjualan − retur/refund)">Terjual</th><th class="text-right" title="Sudah dikembalikan ke penitip">Ditarik</th><th class="text-right" title="Transfer, opname, penyesuaian">Lain</th><th class="text-right">Sisa</th><th class="text-right">Tarik</th></tr></thead><tbody>
                ${rows.map(x => `<tr><td class="max-w-[220px]"><div class="font-semibold truncate">${esc(x.name)}${x.is_active ? '' : ' <span class="badge bg-stone-100 text-stone-500">nonaktif</span>'}</div><div class="text-stone-400 font-mono">${esc(x.isbn || x.barcode || '')}</div></td>
                    <td class="text-right">${num(x.received)}</td><td class="text-right">${num(x.sold)}</td><td class="text-right">${num(x.withdrawn)}</td><td class="text-right">${x.other ? num(x.other) : '-'}</td><td class="text-right font-bold ${x.qty < 0 ? 'text-red-600' : ''}">${num(x.qty)}</td>
                    <td class="text-right">${x.qty > 0 ? `<input type="number" min="0" max="${x.qty}" value="0" data-wq="${x.product_id}" class="input !w-20 !py-1 text-right">` : ''}</td></tr>`).join('')}</tbody></table></div>
                <div class="mt-3 space-y-2"><button type="button" class="btn-light !py-1.5 text-xs" id="ct-fill"><i class="fas fa-arrow-down"></i>Isi semua sisa</button>
                <div><label class="label">Alasan</label><input id="ct-reason" class="input" maxlength="200" value="Titipan tidak laku dikembalikan ke penitip"></div>
                <label class="flex items-start gap-2 text-sm"><input type="checkbox" id="ct-deact" class="mt-1"><span>Akhiri titipan: <b>nonaktifkan judul</b> yang stoknya habis di semua cabang setelah ditarik (riwayat & laporan tetap tersimpan)</span></label></div>`
            : BO.empty('fa-box-open', 'Tidak ada stok titipan penitip ini di outlet ini')}`,
            rows.some(x => x.qty > 0) ? '<button class="btn-primary flex-1" id="ct-go"><i class="fas fa-truck-ramp-box"></i>Tarik & cetak tanda terima</button>' : '', true);
        $('#ct-out').onchange = e => this.stock(supplierId, Number(e.target.value));
        const fill = $('#ct-fill'); if (fill) fill.onclick = () => $$('[data-wq]').forEach(i => { i.value = i.max; });
        const go = $('#ct-go'); if (go) go.onclick = async () => {
            const items = $$('[data-wq]').map(i => ({ product_id: Number(i.dataset.wq), qty: Math.round(Number(i.value) || 0) })).filter(x => x.qty > 0);
            if (!items.length) return toast('Isi jumlah yang ditarik (atau klik "Isi semua sisa")');
            const n = items.reduce((s, x) => s + x.qty, 0);
            if (!(await confirmDialog(`Tarik ${num(n)} eks (${items.length} judul)?`, `Stok ${BO.outletName(outletId)} berkurang dan dicatat sebagai titipan dikembalikan ke ${d.supplier.name}. Tidak bisa dibatalkan — bila salah, terima kembali lewat Penerimaan (titipan).`))) return;
            go.disabled = true;
            try {
                const r = await API.post('/t/consign/withdraw', { supplier_id: supplierId, outlet_id: outletId, items, reason: $('#ct-reason').value, deactivate: $('#ct-deact').checked });
                toast(`${r.item.doc_no}: ${num(n)} eks dikembalikan${r.deactivated ? ` · ${r.deactivated} judul dinonaktifkan` : ''}`, 'success', 5000);
                this.printWithdraw(r.item);
                this.stock(supplierId, outletId);
                if (this.tab === 'summary') this.load();
            } catch (e) { errorDialog(e); go.disabled = false; }
        };
    },
    printWithdraw(doc) {
        const w = window.open('', '_blank');
        if (!w) return toast('Izinkan pop-up untuk mencetak tanda terima', 'info');
        const n = doc.items.reduce((s, l) => s + l.qty, 0);
        w.document.write(`<!doctype html><html><head><title>${esc(doc.doc_no)}</title><style>body{font-family:Arial,sans-serif;font-size:12px;margin:20px}table{width:100%;border-collapse:collapse;margin-top:12px}td,th{border:1px solid #ccc;padding:4px 6px;text-align:left}.r{text-align:right}h2{margin:0}</style></head><body>
            <h2>Tanda Terima Pengembalian Barang Titipan</h2><div><b>${esc(doc.doc_no)}</b> · ${fmtDateTime(doc.created_at)}</div>
            <div>Dari: ${esc(BO.me.tenant.name)} · ${esc(doc.outlet || '')}</div><div>Kepada (penitip): <b>${esc(doc.supplier || '')}</b></div>${doc.note ? `<div>Keterangan: ${esc(doc.note)}</div>` : ''}
            <table><tr><th>No</th><th>ISBN/Barcode</th><th>Judul</th><th class="r">Jumlah</th></tr>${doc.items.map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.barcode || '')}</td><td>${esc(l.name)}</td><td class="r">${l.qty}</td></tr>`).join('')}
            <tr><th colspan="3" class="r">Total</th><th class="r">${n}</th></tr></table>
            <p>Barang di atas telah diserahkan kembali kepada penitip dalam keadaan baik dan jumlah sesuai.</p>
            <table style="margin-top:30px;border:0"><tr><td style="border:0;width:50%">Diserahkan,<br><br><br><br>(${esc(doc.by_name || '')})</td><td style="border:0">Diterima penitip,<br><br><br><br>(..................................)</td></tr></table>
            <script>onload=()=>print()<\/script></body></html>`);
        w.document.close();
    },
    async tab_settlements(body) {
        const d = await API.get('/t/consign/settlements');
        const ST = { draft: ['Draf', 'bg-amber-50 text-amber-700'], paid: ['Dibayar', 'bg-emerald-50 text-emerald-700'], cancelled: ['Batal', 'bg-stone-100 text-stone-400'] };
        body.innerHTML = d.items.length ? `<div class="card overflow-hidden"><div class="overflow-x-auto"><table class="tbl whitespace-nowrap"><thead><tr><th>No.</th><th>Supplier</th><th>Periode</th><th class="text-right">Eks</th><th class="text-right">Penjualan</th><th class="text-right">Dibayar ke supplier</th><th class="text-right">Komisi toko</th><th>Status</th></tr></thead><tbody>
            ${d.items.map(x => `<tr class="cursor-pointer hover:bg-stone-50" data-s="${esc(x.id)}"><td class="font-mono font-semibold">${esc(x.doc_no)}</td><td>${esc(x.supplier)}</td><td class="text-xs">${fmtDay(x.period_from)} – ${fmtDay(x.period_to)}</td><td class="text-right">${num(x.qty)}</td><td class="text-right">${rp(x.total_sales)}</td><td class="text-right font-bold">${rp(x.total_supplier)}</td><td class="text-right">${rp(x.total_store)}</td><td><span class="badge ${ST[x.status][1]}">${ST[x.status][0]}</span>${x.paid_at ? `<div class="text-[11px] text-stone-400">${fmtDate(x.paid_at)}</div>` : ''}</td></tr>`).join('')}</tbody></table></div></div>`
            : BO.empty('fa-file-signature', 'Belum ada settlement');
        $$('[data-s]').forEach(tr => tr.onclick = () => this.detail(tr.dataset.s));
    },
    async detail(id) {
        const d = await API.get('/t/consign/settlements/' + id);
        const c = d.item;
        BO.drawer(c.doc_no + ' · ' + c.supplier, `<div class="text-sm space-y-1"><div>Periode ${fmtDay(c.period_from)} – ${fmtDay(c.period_to)} · ${esc(c.by_name || '')}</div>${c.bank ? `<div>Rekening: <b>${esc(c.bank)}</b></div>` : ''}${c.note ? `<div class="text-stone-500">${esc(c.note)}</div>` : ''}${c.pay_note ? `<div>Pembayaran: ${esc(c.pay_note)}</div>` : ''}</div>
            <table class="tbl text-xs mt-3"><thead><tr><th>Judul</th><th class="text-right">Qty</th><th class="text-right">Neto</th><th class="text-right">Hak supplier</th></tr></thead><tbody>${d.lines.map(l => `<tr><td>${esc(l.name)}<div class="text-stone-400">${esc((SCHEME_LABEL || {})[l.scheme] || l.scheme)} ${l.scheme === 'percent_revenue' ? num(l.scheme_value) + '%' : rp(l.scheme_value)}</div></td><td class="text-right">${l.qty}</td><td class="text-right">${rp(l.net)}</td><td class="text-right">${rp(l.supplier_share)}</td></tr>`).join('')}</tbody></table>
            <div class="text-right mt-2">Penjualan ${rp(c.total_sales)} · Komisi toko ${rp(c.total_store)}</div><div class="text-right text-lg font-extrabold">Dibayar ke supplier ${rp(c.total_supplier)}</div>`,
            c.status === 'draft' ? '<button class="btn-light" id="cs-cancel">Batalkan</button><button class="btn-light" id="cs-print"><i class="fas fa-print"></i>Cetak</button><button class="btn-primary flex-1" id="cs-pay"><i class="fas fa-check"></i>Tandai dibayar</button>' : '<button class="btn-light flex-1" id="cs-print"><i class="fas fa-print"></i>Cetak</button>');
        $('#cs-print').onclick = () => {
            const w = window.open('', '_blank'); if (!w) return;
            w.document.write(`<!doctype html><html><head><title>${esc(c.doc_no)}</title><style>body{font-family:Arial;font-size:12px;margin:20px}table{width:100%;border-collapse:collapse;margin-top:10px}td,th{border:1px solid #ccc;padding:4px}.r{text-align:right}</style></head><body><h2>Laporan Penjualan Konsinyasi ${esc(c.doc_no)}</h2><div>${esc(BO.me.tenant.name)} → ${esc(c.supplier)}</div><div>Periode ${esc(c.period_from)} s/d ${esc(c.period_to)}</div>
                <table><tr><th>Judul</th><th class="r">Qty</th><th class="r">Penjualan neto</th><th class="r">Hak supplier</th></tr>${d.lines.map(l => `<tr><td>${esc(l.name)}</td><td class="r">${l.qty}</td><td class="r">${rp(l.net)}</td><td class="r">${rp(l.supplier_share)}</td></tr>`).join('')}<tr><th>Total</th><th class="r">${num(c.qty)}</th><th class="r">${rp(c.total_sales)}</th><th class="r">${rp(c.total_supplier)}</th></tr></table>
                <p>Status: ${c.status === 'paid' ? 'DIBAYAR ' + fmtDate(c.paid_at) : 'belum dibayar'}</p><script>onload=()=>print()<\/script></body></html>`);
            w.document.close();
        };
        const p = $('#cs-pay'); if (p) p.onclick = async () => {
            const note = await promptDialog('Tandai dibayar', { label: 'Catatan pembayaran (mis. transfer BCA 16/12)', confirm: 'Simpan' });
            if (note === null || note === undefined) return;
            try { await API.post(`/t/consign/settlements/${c.id}/pay`, { note }); $('#bo-drawer').classList.add('hidden'); this.load(); } catch (e) { errorDialog(e); }
        };
        const x = $('#cs-cancel'); if (x) x.onclick = async () => {
            if (!(await confirmDialog('Batalkan settlement?', 'Penjualan kembali ke daftar berjalan.'))) return;
            try { await API.post(`/t/consign/settlements/${c.id}/cancel`); $('#bo-drawer').classList.add('hidden'); this.load(); } catch (e) { errorDialog(e); }
        };
    }
});
