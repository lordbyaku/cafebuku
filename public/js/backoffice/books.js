// Katalog Buku & Ritel: judul (buku/ATK), data bibliografi, harga & harga coret, beli putus/konsinyasi, stok per outlet,
// kartu stok, cari data dari ISBN, impor Excel (10.000+ judul, bertahap), cetak label barcode, kategori, promo harga.
const BOOK_MOVE = {
    sale: 'Penjualan', refund: 'Refund', return: 'Retur pelanggan', purchase: 'Penerimaan (beli)', consign_in: 'Titipan masuk', consign_out: 'Titipan dikembalikan',
    purchase_return: 'Retur ke supplier', transfer_out: 'Transfer keluar', transfer_in: 'Transfer masuk', transfer_cancel: 'Transfer batal', opname: 'Stok opname', adjust: 'Penyesuaian', opening: 'Stok awal'
};
const OWNERSHIP = { owned: 'Beli putus', consign: 'Konsinyasi' };

BO.page('books', {
    title: 'Katalog Buku',
    tab: 'titles',
    q: '', page: 1, filter: {},
    async render(view) {
        BO.filters({ outlet: 'single', date: false, onChange: () => this.load() });
        view.innerHTML = `<div class="flex flex-wrap items-center gap-2 mb-4"><div id="b-tabs"></div><div id="b-actions" class="ml-auto flex flex-wrap gap-2"></div></div><div id="b-body"></div>`;
        BO.tabs($('#b-tabs'), [['titles', 'Judul & Barang'], ['categories', 'Kategori'], ['promo', 'Promo Harga']], this.tab, t => { this.tab = t; this.page = 1; this.load(); });
        await this.load();
    },
    outlet() { return BO.singleOutlet(); },
    cats() { return BO.meta.product_categories || []; },
    sups() { return BO.meta.suppliers || []; },
    async load() {
        $('#b-actions').innerHTML = '';
        const body = $('#b-body');
        body.innerHTML = '<div class="py-16 text-center text-stone-400"><i class="fas fa-spinner fa-spin text-2xl"></i></div>';
        try { await this['tab_' + this.tab](body); } catch (e) { body.innerHTML = `<div class="card p-6 text-red-600">${esc(e.message)}</div>`; }
    },
    async reloadMeta() { BO.meta = await API.get('/t/meta'); },

    // ---------------------------------------------------------------- daftar judul
    async tab_titles(body) {
        $('#b-actions').innerHTML = `<button id="b-label" class="btn-light"><i class="fas fa-barcode"></i>Cetak label</button><button id="b-import" class="btn-light"><i class="fas fa-file-excel text-emerald-600"></i>Impor Excel</button><button id="b-add" class="btn-primary"><i class="fas fa-plus"></i>Judul baru</button>`;
        $('#b-add').onclick = () => this.edit();
        $('#b-import').onclick = () => this.importDialog();
        $('#b-label').onclick = () => this.labels(this.selected());
        const f = this.filter;
        body.innerHTML = `<div class="card p-3 mb-3 flex flex-wrap gap-2 items-center">
                <div class="relative flex-1 min-w-[220px]"><i class="fas fa-search absolute left-3 top-1/2 -translate-y-1/2 text-stone-400"></i><input id="b-q" class="input pl-9" placeholder="Judul, pengarang, penerbit, ISBN/barcode, SKU" value="${esc(this.q)}"></div>
                <select id="b-cat" class="input !w-auto"><option value="">Semua kategori</option>${this.cats().map(c => `<option value="${c.id}" ${String(f.category) === String(c.id) ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
                <select id="b-own" class="input !w-auto"><option value="">Beli putus & konsinyasi</option><option value="owned" ${f.ownership === 'owned' ? 'selected' : ''}>Beli putus</option><option value="consign" ${f.ownership === 'consign' ? 'selected' : ''}>Konsinyasi</option></select>
                <select id="b-sup" class="input !w-auto"><option value="">Semua supplier</option>${this.sups().map(s => `<option value="${s.id}" ${String(f.supplier) === String(s.id) ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>
                <label class="flex items-center gap-2 text-sm"><input id="b-low" type="checkbox" class="accent-orange-500 w-4 h-4" ${f.low ? 'checked' : ''}>Stok menipis</label>
                <label class="flex items-center gap-2 text-sm"><input id="b-inact" type="checkbox" class="accent-orange-500 w-4 h-4" ${f.inactive ? 'checked' : ''}>Nonaktif</label>
            </div><div id="b-list"></div>`;
        const go = () => { this.page = 1; this.list(); };
        $('#b-q').oninput = debounce(e => { this.q = e.target.value.trim(); go(); }, 300);
        $('#b-cat').onchange = e => { f.category = e.target.value; go(); };
        $('#b-own').onchange = e => { f.ownership = e.target.value; go(); };
        $('#b-sup').onchange = e => { f.supplier = e.target.value; go(); };
        $('#b-low').onchange = e => { f.low = e.target.checked; go(); };
        $('#b-inact').onchange = e => { f.inactive = e.target.checked; go(); };
        await this.list();
    },
    selected() { return $$('#b-list [data-sel]:checked').map(x => (this.rows || []).find(r => r.id === Number(x.dataset.sel))).filter(Boolean); },
    async list() {
        const f = this.filter;
        const p = new URLSearchParams({ q: this.q, page: this.page, limit: 50, outlet: this.outlet(), active: f.inactive ? '0' : '1' });
        if (f.category) p.set('category', f.category);
        if (f.ownership) p.set('ownership', f.ownership);
        if (f.supplier) p.set('supplier', f.supplier);
        if (f.low) p.set('low', '1');
        const d = await API.get('/t/products?' + p);
        this.rows = d.items;
        const cat = id => (this.cats().find(c => c.id === id) || {}).name || '-';
        const pages = Math.max(1, Math.ceil(d.total / d.limit));
        $('#b-list').innerHTML = d.items.length ? `<div class="card overflow-hidden"><div class="overflow-x-auto"><table class="tbl whitespace-nowrap"><thead><tr><th class="w-8"><input type="checkbox" id="b-all" class="accent-orange-500 w-4 h-4"></th><th>Judul / barang</th><th>Kode</th><th>Kategori</th><th>Penerbit</th><th class="text-right">Harga</th><th class="text-right">HPP</th><th class="text-right">Stok ${esc(BO.outletName(this.outlet()))}</th><th>Status</th></tr></thead><tbody>
            ${d.items.map(r => `<tr class="cursor-pointer hover:bg-stone-50 ${r.is_active ? '' : 'opacity-50'}" data-row="${r.id}"><td><input type="checkbox" data-sel="${r.id}" class="accent-orange-500 w-4 h-4"></td>
                <td class="max-w-[320px]"><div class="font-semibold truncate">${esc(r.name)}</div><div class="text-xs text-stone-500 truncate">${esc(r.author || (r.kind === 'merch' ? 'Non-buku' : '-'))}</div></td>
                <td class="font-mono text-xs">${esc(r.barcode || '')}${r.sku ? `<div class="text-stone-400">${esc(r.sku)}</div>` : ''}</td><td>${esc(cat(r.category_id))}</td><td class="text-xs">${esc(r.publisher || '-')}</td>
                <td class="text-right">${r.compare_price > r.price ? `<s class="text-xs text-stone-400 mr-1">${rp(r.compare_price)}</s>` : ''}<b>${rp(r.price)}</b></td>
                <td class="text-right text-stone-500">${r.cost !== undefined ? (r.ownership === 'consign' ? '<span class="text-xs">bagi hasil</span>' : rp(r.cost)) : '-'}</td>
                <td class="text-right font-bold ${r.stock < 0 ? 'text-red-600' : r.stock <= r.min_stock ? 'text-amber-600' : ''}">${num(r.stock)}</td>
                <td>${r.ownership === 'consign' ? '<span class="badge bg-violet-50 text-violet-700">Konsinyasi</span>' : '<span class="badge bg-stone-100">Beli putus</span>'}${r.taxable ? ' <span class="badge bg-sky-50 text-sky-700">Pajak</span>' : ''}</td></tr>`).join('')}</tbody></table></div>
            <div class="flex items-center justify-between p-3 text-sm text-stone-500"><span>${num(d.total)} judul</span><span class="flex items-center gap-2"><button class="btn-light !py-1" id="b-prev" ${this.page <= 1 ? 'disabled' : ''}><i class="fas fa-chevron-left"></i></button>Hal. ${this.page}/${pages}<button class="btn-light !py-1" id="b-next" ${this.page >= pages ? 'disabled' : ''}><i class="fas fa-chevron-right"></i></button></span></div></div>`
            : BO.empty('fa-book', this.q || Object.values(f).some(Boolean) ? 'Tidak ada judul yang cocok dengan filter' : 'Belum ada judul. Tambahkan satu per satu atau impor dari Excel.', '<button class="btn-primary mt-4" onclick="BO.pages.books.importDialog()"><i class="fas fa-file-excel"></i>Impor Excel</button>');
        $$('#b-list [data-row]').forEach(tr => tr.onclick = e => { if (e.target.closest('[data-sel]')) return; this.detail(Number(tr.dataset.row)); });
        const all = $('#b-all'); if (all) all.onchange = () => $$('#b-list [data-sel]').forEach(x => x.checked = all.checked);
        const pv = $('#b-prev'), nx = $('#b-next');
        if (pv) pv.onclick = () => { this.page--; this.list(); };
        if (nx) nx.onclick = () => { this.page++; this.list(); };
    },

    // ---------------------------------------------------------------- detail: stok per outlet & kartu stok
    async detail(id) {
        const d = await API.get('/t/products/' + id);
        const p = d.item;
        const cat = (this.cats().find(c => c.id === p.category_id) || {}).name || '-';
        const sup = (this.sups().find(s => s.id === p.supplier_id) || {}).name || '-';
        BO.drawer(p.name, `
            <div class="flex gap-4">${p.image_id ? `<img src="${mediaSrc(BO.meta.media_url, BO.me.tenant.id, p.image_id)}" class="w-24 h-32 object-cover rounded-lg border">` : ''}
            <div class="text-sm space-y-1 flex-1">
                <div class="text-stone-500">${esc(p.author || '')}${p.publisher ? ' · ' + esc(p.publisher) : ''}${p.year ? ' · ' + p.year : ''}</div>
                <div class="font-mono text-xs">${esc(p.barcode || '')}${p.isbn && p.isbn !== p.barcode ? ' · ISBN ' + esc(p.isbn) : ''}${p.sku ? ' · SKU ' + esc(p.sku) : ''}</div>
                <div>${esc(cat)} · ${OWNERSHIP[p.ownership]}${p.ownership === 'consign' ? ' · ' + esc(sup) : ''}${p.taxable ? ' · kena pajak' : ''}</div>
                <div class="text-lg font-extrabold">${p.compare_price > p.price ? `<s class="text-sm text-stone-400 font-normal mr-1">${rp(p.compare_price)}</s>` : ''}${rp(p.price)} ${p.cost !== undefined && p.ownership === 'owned' ? `<span class="text-xs font-normal text-stone-500">HPP ${rp(p.cost)}</span>` : ''}</div>
            </div></div>
            <h4 class="font-bold mt-5 mb-2">Stok & pengaturan per outlet</h4>
            <div class="space-y-2">${d.stock.map(s => `<div class="p-3 rounded-xl border border-stone-200 grid grid-cols-12 gap-2 items-center text-sm" data-out="${s.outlet_id}">
                <div class="col-span-12 sm:col-span-4"><b>${esc(s.outlet)}</b><div class="text-2xl font-extrabold ${s.qty < 0 ? 'text-red-600' : ''}">${num(s.qty)}</div></div>
                <input class="input col-span-4 sm:col-span-3" data-k="price" type="number" min="0" placeholder="Harga khusus" value="${s.price ?? ''}" title="Kosong = harga katalog">
                <input class="input col-span-4 sm:col-span-2" data-k="shelf" placeholder="Rak" value="${esc(s.shelf || '')}" maxlength="30">
                <input class="input col-span-4 sm:col-span-2" data-k="min_stock" type="number" min="0" placeholder="Min ${p.min_stock}" value="${s.min_stock ?? ''}">
                <button class="btn-light col-span-12 sm:col-span-1 !px-2" data-save="${s.outlet_id}" title="Simpan"><i class="fas fa-check"></i></button></div>`).join('')}</div>
            <p class="text-[11px] text-stone-400 mt-1">Harga khusus outlet mengganti harga katalog di outlet itu (kosongkan untuk mengikuti katalog). Stok diubah lewat Stok & Pembelian (penerimaan, transfer, opname, penyesuaian).</p>
            <h4 class="font-bold mt-5 mb-2">Kartu stok</h4><div id="pd-moves" class="text-sm text-stone-400">Memuat…</div>`,
            `<button id="pd-label" class="btn-light"><i class="fas fa-barcode"></i>Label</button><button id="pd-edit" class="btn-primary flex-1"><i class="fas fa-pen"></i>Ubah data</button>`);
        $$('[data-save]').forEach(b => b.onclick = async () => {
            const row = b.closest('[data-out]');
            const v = k => row.querySelector(`[data-k="${k}"]`).value;
            try { await API.put(`/t/products/${p.id}/outlet`, { outlet_id: Number(b.dataset.save), price: v('price'), shelf: v('shelf'), min_stock: v('min_stock') }); toast('Tersimpan', 'success'); } catch (e) { errorDialog(e); }
        });
        $('#pd-edit').onclick = () => { $('#bo-drawer').classList.add('hidden'); this.edit(p); };
        $('#pd-label').onclick = () => this.labels([p]);
        try {
            const m = await API.get(`/t/products/${p.id}/moves`);
            $('#pd-moves').innerHTML = m.items.length ? `<table class="tbl text-xs"><thead><tr><th>Waktu</th><th>Outlet</th><th>Jenis</th><th class="text-right">Qty</th><th class="text-right">Saldo</th><th>Ref</th></tr></thead><tbody>${m.items.slice(0, 200).map(x => `<tr><td class="whitespace-nowrap">${fmtDateTime(x.created_at)}</td><td>${esc(x.outlet)}</td><td>${BOOK_MOVE[x.type] || x.type}</td><td class="text-right font-semibold ${x.qty < 0 ? 'text-red-600' : 'text-emerald-600'}">${x.qty > 0 ? '+' : ''}${x.qty}</td><td class="text-right">${x.balance}</td><td>${esc(x.ref || '')}${x.by_name ? `<div class="text-stone-400">${esc(x.by_name)}</div>` : ''}</td></tr>`).join('')}</tbody></table>` : 'Belum ada mutasi';
        } catch (e) { $('#pd-moves').textContent = e.message; }
    },

    // ---------------------------------------------------------------- tambah / ubah judul
    edit(p) {
        const isNew = !p;
        p = p || { kind: 'book', ownership: 'owned', price: '', compare_price: null, cost: 0, taxable: 0, min_stock: 2, is_active: 1, consign_scheme: '' };
        const catOpts = [{ value: '', label: '-' }, ...this.cats().map(c => ({ value: c.id, label: c.name }))];
        // supplier menyesuaikan kepemilikan: beli putus → supplier beli putus/keduanya, konsinyasi → penitip/keduanya
        const fits = (s, own) => s.kind === 'both' || (s.kind || 'regular') === (own === 'consign' ? 'consign' : 'regular');
        const supList = own => this.sups().filter(s => (s.is_active && fits(s, own)) || s.id === p.supplier_id);
        const supOpts = [{ value: '', label: '-' }, ...supList(p.ownership).map(s => ({ value: s.id, label: s.name }))];
        const form = BO.form({
            title: isNew ? 'Judul / Barang Baru' : 'Ubah ' + p.name, size: 'max-w-3xl',
            fields: [
                { type: 'html', html: `<div class="flex gap-2 items-end"><div class="flex-1"><label class="label">ISBN</label><input name="isbn" class="input" value="${esc(p.isbn || '')}" placeholder="978…" inputmode="numeric"></div><button type="button" id="pf-lookup" class="btn-light"><i class="fas fa-wand-magic-sparkles"></i>Isi dari ISBN</button></div><p class="text-[11px] text-stone-400 mt-1">Ketik/scan ISBN lalu "Isi dari ISBN" untuk mengambil judul, pengarang, penerbit dari Open Library / Google Books (butuh internet).</p>` },
                { name: 'name', label: 'Judul / nama barang', required: true, value: p.name, maxlength: 160 },
                { name: 'author', label: 'Pengarang', value: p.author, col: 1, maxlength: 160 },
                { name: 'publisher', label: 'Penerbit', value: p.publisher, col: 1, maxlength: 100 },
                { name: 'category_id', label: 'Kategori', type: 'select', options: catOpts, value: p.category_id ?? '', col: 1 },
                { name: 'kind', label: 'Jenis', type: 'select', options: [{ value: 'book', label: 'Buku' }, { value: 'merch', label: 'ATK / non-buku' }], value: p.kind, col: 1 },
                { name: 'year', label: 'Tahun terbit', type: 'number', min: 1000, max: 2200, value: p.year ?? '', col: 1, nullable: true },
                { name: 'language', label: 'Bahasa', value: p.language, col: 1, maxlength: 30, placeholder: 'Indonesia' },
                { name: 'barcode', label: 'Barcode', value: p.barcode, col: 1, maxlength: 40, help: 'Kosong = ISBN, atau kode internal otomatis (awalan 20) untuk barang tanpa barcode' },
                { name: 'sku', label: 'SKU (opsional)', value: p.sku, col: 1, maxlength: 40 },
                { type: 'section', label: 'Harga' },
                { name: 'price', label: 'Harga jual', type: 'money', required: true, value: p.price, col: 1 },
                { name: 'compare_price', label: 'Harga coret (opsional)', type: 'money', value: p.compare_price ?? '', col: 1, nullable: true, help: 'Ditampilkan dicoret bila lebih tinggi dari harga jual' },
                { name: 'ownership', label: 'Kepemilikan', type: 'select', options: [{ value: 'owned', label: 'Beli putus (stok milik toko)' }, ...(BO.has('consign') || p.ownership === 'consign' ? [{ value: 'consign', label: 'Konsinyasi (titipan supplier)' }] : [])], value: p.ownership, col: 1 },
                { name: 'supplier_id', label: 'Supplier / penitip', type: 'select', options: supOpts, value: p.supplier_id ?? '', col: 1 },
                { name: 'cost', label: 'HPP awal (beli putus)', type: 'money', value: Math.round(p.cost || 0), col: 1, help: isNew ? 'Selanjutnya dihitung otomatis dari penerimaan barang (rata-rata)' : 'Dihitung otomatis dari penerimaan barang' },
                { name: 'min_stock', label: 'Stok minimum (per outlet)', type: 'number', min: 0, value: p.min_stock, col: 1 },
                { name: 'consign_scheme', label: 'Skema konsinyasi khusus judul ini', type: 'select', options: [{ value: '', label: 'Ikuti skema supplier' }, { value: 'percent_revenue', label: 'Bagi hasil % omzet' }, { value: 'fixed_fee', label: 'Fee tetap toko per unit' }, { value: 'net_price', label: 'Harga titip nett per unit' }], value: p.consign_scheme || '', col: 1 },
                { name: 'consign_value', label: 'Nilai skema (% atau Rp)', type: 'number', min: 0, step: 'any', value: p.consign_value ?? '', col: 1, nullable: true },
                { name: 'taxable', label: 'Kena pajak ritel (mis. PPN ATK)', type: 'checkbox', value: p.taxable, col: 1 },
                { name: 'is_active', label: 'Aktif dijual', type: 'checkbox', value: p.is_active, col: 1 },
                { name: 'weight', label: 'Berat (gram)', type: 'number', min: 0, value: p.weight || '', col: 1, help: 'Untuk ongkir website. Kosong = berat bawaan di Toko Online' },
                { name: 'online', label: 'Tampil di website (khusus buku)', type: 'checkbox', value: p.online ?? 1, col: 1 },
                { name: 'description', label: 'Sinopsis / catatan', type: 'textarea', value: p.description, rows: 2 }
            ],
            onSubmit: async d => {
                const body = { ...d, isbn: form.elements.isbn.value.trim(), category_id: d.category_id || null, supplier_id: d.supplier_id || null };
                if (!isNew && body.cost === Math.round(p.cost || 0)) delete body.cost; // HPP dikelola penerimaan barang
                if (body.ownership === 'consign') body.cost = 0;
                const r = isNew ? await API.post('/t/products', body) : await API.patch('/t/products/' + p.id, body);
                toast(isNew ? `Tersimpan · barcode ${r.item.barcode}` : 'Tersimpan', 'success');
                this.list();
            }
        });
        form.elements.ownership.onchange = () => {
            const own = form.elements.ownership.value, cur = form.elements.supplier_id.value;
            form.elements.supplier_id.innerHTML = '<option value="">-</option>' + supList(own).map(s => `<option value="${s.id}" ${String(s.id) === cur ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
        };
        $('#pf-lookup').onclick = async () => {
            const isbn = form.elements.isbn.value.trim();
            if (!isbn) return toast('Isi ISBN dulu');
            const b = $('#pf-lookup'); b.disabled = true;
            try {
                const r = await API.get('/t/products/lookup?isbn=' + encodeURIComponent(isbn));
                form.elements.isbn.value = r.isbn;
                if (r.existing && (isNew || r.existing.id !== p.id)) toast(`ISBN ini sudah ada: "${r.existing.name}"`, 'error', 5000);
                if (!r.found) return toast('Data buku tidak ditemukan di Open Library, Perpusnas, maupun OneSearch — isi manual', 'info', 5000);
                for (const k of ['name', 'author', 'publisher', 'year', 'language', 'description']) if (r[k] && form.elements[k] && !form.elements[k].value) form.elements[k].value = r[k];
                toast('Terisi dari ' + r.source + ' — periksa kembali sebelum menyimpan', 'success', 4000);
            } catch (e) { errorDialog(e); } finally { b.disabled = false; }
        };
    },

    // ---------------------------------------------------------------- impor Excel bertahap
    IMPORT_COLS: {
        'judul': 'name', 'nama': 'name', 'nama barang': 'name', 'isbn': 'isbn', 'barcode': 'barcode', 'sku': 'sku', 'pengarang': 'author', 'penulis': 'author', 'penerbit': 'publisher',
        'tahun': 'year', 'tahun terbit': 'year', 'kategori': 'category', 'harga': 'price', 'harga jual': 'price', 'harga coret': 'compare_price', 'harga beli': 'cost', 'hpp': 'cost',
        'berat': 'weight', 'berat (gram)': 'weight', 'berat gram': 'weight', 'rak': 'shelf', 'stok': 'stock', 'stok awal': 'stock', 'stok minimum': 'min_stock', 'min stok': 'min_stock', 'kepemilikan': 'ownership', 'supplier': 'supplier', 'penitip': 'supplier',
        'jenis': 'kind', 'bahasa': 'language', 'format': 'format'
    },
    importDialog() {
        const outs = BO.outlets.filter(o => o.has_books);
        const form = BO.modal({
            title: 'Impor katalog dari Excel', size: 'max-w-2xl',
            body: `<div class="text-sm space-y-3"><p>Kolom yang dikenali (baris pertama = judul kolom): <b>Judul*</b>, <b>Harga jual*</b>, ISBN, Barcode, SKU, Pengarang, Penerbit, Tahun, Kategori, Harga coret, Harga beli, Rak, Stok awal, Stok minimum, Kepemilikan (Beli putus/Konsinyasi), Supplier, Jenis (Buku/ATK).</p>
                <p class="text-stone-500">Judul yang ISBN/barcode/SKU-nya sudah ada akan <b>diperbarui</b>; selebihnya ditambahkan. Stok awal <b>ditambahkan</b> ke outlet terpilih (tidak menimpa). Kategori & supplier baru dibuat otomatis. Berkas besar (10.000+ baris) dikirim bertahap 1.000 baris.</p>
                <div class="flex flex-wrap gap-2 items-center"><button type="button" id="imp-tpl" class="btn-light"><i class="fas fa-download"></i>Unduh template</button>
                <select id="imp-outlet" class="input !w-auto"><option value="">Tanpa stok awal</option>${outs.map(o => `<option value="${o.id}" ${o.id === this.outlet() ? 'selected' : ''}>Stok awal ke: ${esc(o.name)}</option>`).join('')}</select>
                <label class="btn-primary cursor-pointer"><i class="fas fa-file-import"></i>Pilih berkas Excel/CSV<input id="imp-file" type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" class="hidden"></label></div>
                <div id="imp-res"></div></div>`
        });
        $('#imp-tpl').onclick = () => this.template().catch(errorDialog);
        $('#imp-file').onchange = async e => {
            const file = e.target.files[0];
            if (!file) return;
            try {
                const rows = await this.readRows(file);
                this.importRun(rows, Number($('#imp-outlet').value) || null);
            } catch (err) { errorDialog(err); }
            e.target.value = '';
        };
        void form;
    },
    async template() {
        await XlsxReport.download('template-katalog-buku.xlsx', {
            title: 'Template Impor Katalog Buku', meta: [`Usaha: ${BO.me.tenant.name}`, 'Hapus baris contoh sebelum impor. Kolom bertanda * wajib.'],
            sheets: [{
                name: 'Katalog', rows: [
                    { name: 'Contoh Novel Senja', isbn: '9780306406157', author: 'Nama Pengarang', publisher: 'Nama Penerbit', year: 2025, category: 'Fiksi', price: 89000, compare_price: '', cost: 62000, shelf: 'A1', stock: 10, min_stock: 2, ownership: 'Beli putus', supplier: 'Distributor A', kind: 'Buku' },
                    { name: 'Pulpen Gel Hitam', isbn: '', author: '', publisher: '', year: '', category: 'Alat Tulis', price: 8000, compare_price: '', cost: 4000, shelf: 'K1', stock: 100, min_stock: 20, ownership: 'Beli putus', supplier: 'Grosir ATK', kind: 'ATK' }
                ],
                cols: [['Judul*', 'name'], ['ISBN', 'isbn'], ['Pengarang', 'author'], ['Penerbit', 'publisher'], ['Tahun', 'year'], ['Kategori', 'category'], ['Harga jual*', 'price', 'money'], ['Harga coret', 'compare_price', 'money'], ['Harga beli', 'cost', 'money'], ['Rak', 'shelf'], ['Stok awal', 'stock', 'int'], ['Stok minimum', 'min_stock', 'int'], ['Kepemilikan', 'ownership'], ['Supplier', 'supplier'], ['Jenis', 'kind'], ['Berat (gram)', 'weight', 'int']].map(([label, key, type]) => ({ label, key, type }))
            }]
        });
    },
    async readRows(file) {
        let table;
        if (/\.csv$/i.test(file.name)) table = { rows: parseCSV(await file.text()), lines: null };
        else table = await BO.pages.menu.readXlsx.call(BO.pages.menu, file).then(x => ({ rows: x.rows, lines: x.lines }));
        const rows = table.rows;
        // baris judul = baris pertama yang memuat kolom "Judul"
        const hi = rows.findIndex(r => r.some(h => this.key(h) === 'name'));
        if (hi < 0) throw new Error('Kolom "Judul" tidak ditemukan di baris judul');
        const head = rows[hi].map(h => this.key(h));
        const out = [];
        for (let i = hi + 1; i < rows.length; i++) {
            const r = rows[i];
            if (!r.some(v => String(v).trim())) continue;
            const o = { _line: table.lines ? table.lines[i] : i + 1 };
            head.forEach((k, j) => { if (k) o[k] = r[j]; });
            out.push(o);
        }
        if (!out.length) throw new Error('Tidak ada baris data');
        return out;
    },
    key(h) { return this.IMPORT_COLS[String(h || '').toLowerCase().replace(/\*|\(.*?\)/g, '').trim()] || null; },
    async importRun(rows, outletId) {
        const res = $('#imp-res');
        const CH = 1000;
        res.innerHTML = `<div class="p-3 rounded-xl bg-stone-50">Memeriksa ${num(rows.length)} baris…</div>`;
        // 1) cek semua potongan dulu (tanpa menyimpan)
        let errors = [], create = 0, update = 0, cats = new Set(), sups = new Set();
        for (let i = 0; i < rows.length; i += CH) {
            const r = await API.post('/t/products/import', { rows: rows.slice(i, i + CH), outlet_id: outletId, dry_run: true });
            errors.push(...r.errors); create += r.create; update += r.update; r.categories.forEach(c => cats.add(c)); r.suppliers.forEach(s => sups.add(s));
            res.innerHTML = `<div class="p-3 rounded-xl bg-stone-50">Memeriksa… ${num(Math.min(rows.length, i + CH))}/${num(rows.length)}</div>`;
        }
        if (errors.length) {
            res.innerHTML = `<div class="p-3 rounded-xl bg-red-50 text-red-700"><b>${errors.length} baris perlu diperbaiki</b> (tidak ada yang disimpan):<ul class="mt-2 text-xs max-h-48 overflow-y-auto thin-scroll">${errors.slice(0, 200).map(e => `<li>Baris ${e.line}: ${esc(e.error)}</li>`).join('')}</ul></div>`;
            return;
        }
        res.innerHTML = `<div class="p-3 rounded-xl bg-emerald-50 text-emerald-800 text-sm">Siap: <b>${num(create)}</b> judul baru, <b>${num(update)}</b> diperbarui${cats.size ? `, kategori baru: ${esc([...cats].join(', '))}` : ''}${sups.size ? `, supplier baru: ${esc([...sups].join(', '))}` : ''}${outletId ? `. Stok awal ke ${esc(BO.outletName(outletId))}.` : '.'}</div><button type="button" id="imp-go" class="btn-primary mt-3 w-full"><i class="fas fa-check"></i>Simpan ${num(rows.length)} baris</button>`;
        $('#imp-go').onclick = async () => {
            $('#imp-go').disabled = true;
            try {
                for (let i = 0; i < rows.length; i += CH) {
                    await API.post('/t/products/import', { rows: rows.slice(i, i + CH), outlet_id: outletId });
                    $('#imp-go').innerHTML = `<i class="fas fa-spinner fa-spin"></i>Menyimpan ${num(Math.min(rows.length, i + CH))}/${num(rows.length)}`;
                }
                closeModal('bo-modal');
                await this.reloadMeta();
                toast('Impor selesai. Tablet kasir mengunduh perubahan katalog otomatis.', 'success', 5000);
                this.load();
            } catch (e) { $('#imp-go').disabled = false; errorDialog(e); }
        };
    },

    // ---------------------------------------------------------------- label barcode
    labels(list) {
        if (!list.length) return toast('Centang judul di daftar dulu (atau buka detail judul)');
        BO.modal({
            title: 'Cetak label barcode', size: 'max-w-2xl',
            body: `<div class="text-sm space-y-3"><div class="grid grid-cols-2 gap-2"><label class="label col-span-2">Ukuran</label>
                <select id="lb-size" class="input"><option value="a4">A4 — 3 × 8 (38 × 25 mm)</option><option value="roll">Roll thermal 50 × 30 mm</option></select>
                <label class="flex items-center gap-2"><input id="lb-price" type="checkbox" checked class="accent-orange-500 w-4 h-4">Tampilkan harga</label></div>
                <div class="space-y-1 max-h-64 overflow-y-auto thin-scroll">${list.map(p => `<div class="flex items-center gap-2"><span class="flex-1 truncate">${esc(p.name)} <span class="text-xs font-mono text-stone-400">${esc(p.barcode || '')}</span></span><input type="number" min="0" max="500" value="1" data-lq="${p.id}" class="input !w-20"></div>`).join('')}</div></div>`
        });
        $('#bo-modal-foot').insertAdjacentHTML('beforeend', '<button type="button" id="lb-go" class="btn-primary"><i class="fas fa-print"></i>Cetak</button>');
        $('#lb-go').onclick = () => {
            const size = $('#lb-size').value, price = $('#lb-price').checked;
            const items = list.flatMap(p => Array(Math.max(0, Math.min(500, Number($(`[data-lq="${p.id}"]`).value) || 0))).fill(p));
            if (!items.length) return toast('Jumlah label 0');
            const roll = size === 'roll';
            const w = window.open('', '_blank');
            if (!w) return errorDialog(new Error('Izinkan pop-up untuk mencetak label'));
            const lab = p => `<div class="l"><div class="t">${esc(p.name)}</div>${Barcode.svg(p.barcode, { width: roll ? 170 : 130, height: roll ? 52 : 40, font: roll ? 10 : 8 })}${price ? `<div class="p">${p.compare_price > p.price ? `<s>${rp(p.compare_price)}</s> ` : ''}${rp(p.price)}</div>` : ''}</div>`;
            w.document.write(`<!doctype html><html><head><title>Label</title><style>
                @page { size: ${roll ? '50mm 30mm' : 'A4'}; margin: ${roll ? '0' : '10mm 7mm'}; } body { margin: 0; font-family: Arial, sans-serif; }
                .g { display: grid; grid-template-columns: ${roll ? '1fr' : 'repeat(3, 1fr)'}; gap: ${roll ? '0' : '2mm'}; }
                .l { ${roll ? 'width:50mm;height:30mm;page-break-after:always;' : 'height:25mm;'} box-sizing: border-box; padding: 1mm 2mm; text-align: center; overflow: hidden; ${roll ? '' : 'border: 0.2mm dashed #ccc;'} }
                .t { font-size: ${roll ? '8pt' : '7pt'}; font-weight: bold; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } .p { font-size: ${roll ? '10pt' : '8pt'}; font-weight: bold; } s { font-weight: normal; color: #555; } svg { display: block; margin: 0 auto; }
            </style></head><body><div class="g">${items.map(lab).join('')}</div><script>onload = () => { print(); }<\/script></body></html>`);
            w.document.close();
        };
    },

    // ---------------------------------------------------------------- kategori
    async tab_categories(body) {
        await this.reloadMeta();
        $('#b-actions').innerHTML = '<button id="c-add" class="btn-primary"><i class="fas fa-plus"></i>Kategori</button>';
        const edit = c => {
            c = c || { name: '', kind: 'book', color: '#0ea5e9', taxable: 0, sort: this.cats().length, is_active: 1 };
            BO.form({
                title: c.id ? 'Ubah Kategori' : 'Kategori Baru',
                fields: [
                    { name: 'name', label: 'Nama', required: true, value: c.name, maxlength: 60 },
                    { name: 'kind', label: 'Jenis', type: 'select', value: c.kind, col: 1, options: [{ value: 'book', label: 'Buku' }, { value: 'merch', label: 'ATK / non-buku' }] },
                    { name: 'color', label: 'Warna', type: 'color', value: c.color, col: 1 },
                    { name: 'sort', label: 'Urutan', type: 'number', value: c.sort, col: 1 },
                    { name: 'is_active', label: 'Aktif', type: 'checkbox', value: c.is_active, col: 1 }
                ],
                onSubmit: async d => { if (c.id) await API.patch('/t/product-categories/' + c.id, d); else await API.post('/t/product-categories', d); this.load(); }
            });
        };
        $('#c-add').onclick = () => edit();
        const cats = this.cats();
        body.innerHTML = cats.length ? `<div class="card overflow-hidden"><table class="tbl"><thead><tr><th>Kategori</th><th>Jenis</th><th>Status</th><th></th></tr></thead><tbody>${cats.map(c => `<tr class="${c.is_active ? '' : 'opacity-50'}"><td><span class="inline-block w-3 h-3 rounded-full mr-2 align-middle" style="background:${esc(c.color)}"></span><b>${esc(c.name)}</b></td><td>${c.kind === 'merch' ? 'ATK / non-buku' : 'Buku'}</td><td>${c.is_active ? 'Aktif' : 'Nonaktif'}</td><td class="text-right"><button class="btn-light !py-1.5" data-c="${c.id}"><i class="fas fa-pen"></i></button></td></tr>`).join('')}</tbody></table></div>`
            : BO.empty('fa-layer-group', 'Belum ada kategori');
        $$('[data-c]').forEach(b => b.onclick = () => edit(cats.find(c => c.id === Number(b.dataset.c))));
    },

    // ---------------------------------------------------------------- promo harga (per penerbit/kategori/pengarang/supplier)
    async tab_promo(body) {
        const d = await API.get('/t/price-rules');
        $('#b-actions').innerHTML = '<button id="pr-add" class="btn-primary"><i class="fas fa-plus"></i>Promo harga</button>';
        const SCOPE = { all: 'Semua judul', category: 'Kategori', publisher: 'Penerbit', author: 'Pengarang', supplier: 'Supplier' };
        const target = r => r.scope === 'category' ? (this.cats().find(c => String(c.id) === String(r.target)) || {}).name || r.target : r.scope === 'supplier' ? (this.sups().find(s => String(s.id) === String(r.target)) || {}).name || r.target : r.target;
        const edit = async r => {
            r = r || { name: '', scope: 'publisher', target: '', pct: 10, start_date: '', end_date: '', outlet_ids: [], is_active: 1 };
            const pubs = (await API.get('/t/products/facets?field=publisher')).items.map(x => x.name);
            const form = BO.form({
                title: r.id ? 'Ubah Promo Harga' : 'Promo Harga Baru', size: 'max-w-xl',
                fields: [
                    { name: 'name', label: 'Nama promo (tampil di struk)', required: true, value: r.name, maxlength: 60, placeholder: 'mis. Pesta Buku Penerbit X' },
                    { name: 'scope', label: 'Berlaku untuk', type: 'select', value: r.scope, col: 1, options: Object.entries(SCOPE).map(([value, label]) => ({ value, label })) },
                    { name: 'pct', label: 'Diskon (%)', type: 'number', min: 0.5, max: 90, step: 'any', value: r.pct, col: 1, required: true },
                    { type: 'html', html: `<label class="label">Target</label><div id="pr-target"></div><datalist id="pr-pubs">${pubs.map(p => `<option value="${esc(p)}">`).join('')}</datalist>` },
                    { name: 'start_date', label: 'Mulai (opsional)', type: 'date', value: r.start_date, col: 1 },
                    { name: 'end_date', label: 'Selesai (opsional)', type: 'date', value: r.end_date, col: 1 },
                    { name: 'outlet_ids', label: 'Outlet (kosong = semua)', type: 'checks', numeric: true, value: r.outlet_ids, options: BO.outlets.filter(o => o.has_books).map(o => ({ value: o.id, label: o.name })) },
                    { name: 'is_active', label: 'Aktif', type: 'checkbox', value: r.is_active },
                    { type: 'html', html: '<p class="text-xs text-stone-500">Harga jual menjadi harga katalog − diskon (dibulatkan ke ratusan); harga lama tampil dicoret di kasir & struk. Bila beberapa promo berlaku, diskon terbesar yang dipakai. Promo ini terpisah dari diskon bill/kasir.</p>' }
                ],
                onSubmit: async x => {
                    const t = $('#pr-target [data-t]');
                    const body = { ...x, target: x.scope === 'all' ? '' : t ? t.value : '' };
                    if (r.id) await API.patch('/t/price-rules/' + r.id, body); else await API.post('/t/price-rules', body);
                    toast('Promo tersimpan — tablet kasir memakai harga baru setelah memuat ulang data (otomatis tiap 10 menit)', 'success', 5000);
                    this.load();
                }
            });
            const drawTarget = () => {
                const sc = form.elements.scope.value;
                const v = r.scope === sc ? r.target : '';
                $('#pr-target').innerHTML = sc === 'all' ? '<div class="text-sm text-stone-500 py-2">Semua judul</div>'
                    : sc === 'category' ? `<select data-t class="input">${this.cats().map(c => `<option value="${c.id}" ${String(v) === String(c.id) ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>`
                        : sc === 'supplier' ? `<select data-t class="input">${this.sups().map(s => `<option value="${s.id}" ${String(v) === String(s.id) ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>`
                            : `<input data-t class="input" value="${esc(v)}" ${sc === 'publisher' ? 'list="pr-pubs"' : ''} placeholder="${sc === 'publisher' ? 'Nama penerbit persis seperti di katalog' : 'Nama pengarang persis seperti di katalog'}">`;
            };
            form.elements.scope.onchange = drawTarget;
            drawTarget();
        };
        $('#pr-add').onclick = () => edit();
        body.innerHTML = d.items.length ? `<div class="card overflow-hidden"><table class="tbl"><thead><tr><th>Promo</th><th>Berlaku untuk</th><th class="text-right">Diskon</th><th>Periode</th><th>Outlet</th><th>Status</th><th></th></tr></thead><tbody>${d.items.map(r => `<tr class="${r.is_active ? '' : 'opacity-50'}"><td><b>${esc(r.name)}</b></td><td>${SCOPE[r.scope]}${r.scope !== 'all' ? ': ' + esc(target(r)) : ''}</td><td class="text-right font-bold text-red-600">${num(r.pct)}%</td><td class="text-xs">${r.start_date || r.end_date ? `${r.start_date ? fmtDay(r.start_date) : '…'} – ${r.end_date ? fmtDay(r.end_date) : '…'}` : 'Tanpa batas'}</td><td class="text-xs">${r.outlet_ids.length ? r.outlet_ids.map(id => esc(BO.outletName(id))).join(', ') : 'Semua'}</td><td>${r.is_active ? '<span class="badge bg-emerald-50 text-emerald-700">Aktif</span>' : '<span class="badge bg-stone-100">Nonaktif</span>'}</td><td class="text-right"><button class="btn-light !py-1.5" data-r="${r.id}"><i class="fas fa-pen"></i></button></td></tr>`).join('')}</tbody></table></div>`
            : BO.empty('fa-percent', 'Belum ada promo harga. Contoh: diskon 20% semua buku penerbit tertentu selama pameran.');
        $$('[data-r]').forEach(b => b.onclick = () => edit(d.items.find(r => r.id === Number(b.dataset.r))));
    }
});
