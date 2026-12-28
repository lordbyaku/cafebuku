// Stok & Pembelian Toko Buku: stok per outlet, Pesanan Pembelian (PO) → Penerimaan (sebagian), retur ke supplier,
// transfer antar cabang (Dikirim → Diterima), stok opname (scan per rak/kategori), penyesuaian, hutang supplier, supplier.
const DOC_TYPE = { po: 'Pesanan Pembelian', grn: 'Penerimaan Barang', preturn: 'Retur ke Supplier', transfer: 'Transfer Cabang', opname: 'Stok Opname', adjust: 'Penyesuaian', opening: 'Stok Awal' };
const DOC_STATUS = {
    ordered: ['Dipesan', 'bg-sky-50 text-sky-700'], partial: ['Diterima sebagian', 'bg-amber-50 text-amber-700'], received: ['Diterima', 'bg-emerald-50 text-emerald-700'],
    closed: ['Ditutup', 'bg-stone-100'], cancelled: ['Batal', 'bg-stone-100 text-stone-400'], posted: ['Diposting', 'bg-emerald-50 text-emerald-700'],
    sent: ['Dikirim', 'bg-amber-50 text-amber-700'], open: ['Sedang dihitung', 'bg-sky-50 text-sky-700']
};
const SCHEME_LABEL = { percent_revenue: 'Bagi hasil % omzet', fixed_fee: 'Fee tetap toko / unit', net_price: 'Harga titip nett / unit' };
const KIND_LABEL = { regular: 'Beli putus', consign: 'Konsinyasi', both: 'Beli putus & konsinyasi' };
const KIND_BADGE = { regular: 'bg-stone-100', consign: 'bg-violet-50 text-violet-700', both: 'bg-sky-50 text-sky-700' };
const docBadge = s => { const x = DOC_STATUS[s] || [s, 'bg-stone-100']; return `<span class="badge ${x[1]}">${x[0]}</span>`; };

/**
 * Editor baris produk untuk dokumen stok: cari judul/scan barcode → baris; qty (+ harga beli). opts: {cost, signed, stock(outletId), lines}
 * opts.create = { own(), sup(), outlet } → judul yang belum ada bisa didaftarkan di sini, juga lewat tempel/impor faktur.
 * Mengembalikan { get(): [{product_id, qty, cost}] }.
 */
const INVOICE_COLS = {
    'judul': 'name', 'judul buku': 'name', 'nama': 'name', 'nama barang': 'name', 'nama buku': 'name', 'isbn': 'isbn', 'barcode': 'barcode', 'kode': 'barcode', 'kode barang': 'barcode',
    'jumlah': 'qty', 'qty': 'qty', 'kuantitas': 'qty', 'eks': 'qty', 'eksemplar': 'qty', 'banyaknya': 'qty',
    'harga beli': 'cost', 'harga nett': 'cost', 'harga net': 'cost', 'harga netto': 'cost', 'nett': 'cost', 'netto': 'cost', 'diskon': 'discount', 'disc': 'discount', 'disk': 'discount', 'rabat': 'discount',
    'harga jual': 'price', 'harga': 'price', 'harga bruto': 'price', 'pengarang': 'author', 'penulis': 'author', 'penerbit': 'publisher', 'kategori': 'category', 'jenis': 'kind'
};
const invoiceKey = h => INVOICE_COLS[String(h || '').toLowerCase().replace(/\*|%|\(.*?\)/g, '').replace(/\./g, '').replace(/\s+/g, ' ').trim()] || null;
/** Tabel (baris pertama yang memuat Judul/ISBN dan Jumlah = judul kolom) → baris faktur */
function invoiceRows(rows, lines) {
    const hi = rows.findIndex(r => { const k = r.map(invoiceKey); return k.includes('qty') && (k.includes('name') || k.includes('isbn') || k.includes('barcode')); });
    if (hi < 0) throw new Error('Judul kolom tidak ditemukan. Sertakan baris judul kolom, minimal Judul (atau ISBN) dan Jumlah.');
    const head = rows[hi].map(invoiceKey), out = [];
    for (let i = hi + 1; i < rows.length; i++) {
        const o = { _line: lines ? lines[i] : i + 1 };
        head.forEach((k, j) => { if (k && o[k] === undefined) o[k] = String(rows[i][j] ?? '').trim(); });
        if (!o.name && !o.isbn && !o.barcode) continue; // baris kosong / baris total di bawah faktur
        out.push(o);
    }
    if (!out.length) throw new Error('Tidak ada baris barang di bawah judul kolom');
    return { rows: out, unknown: rows[hi].filter((h, j) => !head[j] && String(h || '').trim()).map(h => String(h).trim()) };
}
function LineEditor(el, opts = {}) {
    const lines = new Map((opts.lines || []).map(l => [l.product_id, { ...l }]));
    el.innerHTML = `<div class="relative"><i class="fas fa-barcode absolute left-3 top-1/2 -translate-y-1/2 text-stone-400"></i><input data-le-q class="input pl-9" placeholder="Scan barcode/ISBN atau ketik judul lalu pilih"><div data-le-dd class="hidden absolute z-40 left-0 right-0 top-12 card shadow-xl max-h-72 overflow-y-auto thin-scroll"></div></div>
        ${opts.create ? '<div class="flex flex-wrap gap-2 mt-2"><button type="button" class="btn-light !py-1.5 text-xs" data-le-new><i class="fas fa-plus"></i>Daftarkan judul baru</button><button type="button" class="btn-light !py-1.5 text-xs" data-le-paste><i class="fas fa-file-import"></i>Tempel / impor faktur Excel</button></div><div data-le-panel></div>' : ''}
        <div class="mt-2 border border-stone-200 rounded-xl overflow-hidden"><table class="tbl text-sm"><thead><tr><th>Judul</th>${opts.stockLabel ? `<th class="text-right">${opts.stockLabel}</th>` : ''}<th class="text-right w-28">${opts.qtyLabel || 'Jumlah'}</th>${opts.cost ? '<th class="text-right w-36">Harga beli/unit</th><th class="text-right">Subtotal</th>' : ''}<th class="w-8"></th></tr></thead><tbody data-le-rows></tbody></table></div>
        <div data-le-sum class="text-right text-sm mt-1 text-stone-500"></div>`;
    const q = el.querySelector('[data-le-q]'), dd = el.querySelector('[data-le-dd]'), tb = el.querySelector('[data-le-rows]');
    const draw = () => {
        tb.innerHTML = [...lines.values()].map(l => `<tr data-id="${l.product_id}"><td><div class="font-semibold truncate max-w-[280px]">${esc(l.name)}</div><div class="text-[11px] font-mono text-stone-400">${esc(l.barcode || '')}${l.hint ? ' · ' + esc(l.hint) : ''}</div></td>
            ${opts.stockLabel ? `<td class="text-right text-stone-500">${l.stock ?? '-'}</td>` : ''}
            <td class="text-right"><input type="number" class="input !py-1 text-right" data-k="qty" value="${l.qty}" ${opts.signed ? '' : 'min="1"'} ${l.max ? `max="${l.max}"` : ''}></td>
            ${opts.cost ? `<td class="text-right"><input type="number" min="0" class="input !py-1 text-right" data-k="cost" value="${l.cost ?? 0}"></td><td class="text-right" data-sub>${rp((l.qty || 0) * (l.cost || 0))}</td>` : ''}
            <td><button type="button" class="text-stone-400 hover:text-red-500" data-del><i class="fas fa-xmark"></i></button></td></tr>`).join('') || `<tr><td colspan="6" class="text-center text-stone-400 py-6">Belum ada baris — scan barcode atau cari judul</td></tr>`;
        $$('tr[data-id]', tb).forEach(tr => {
            const l = lines.get(Number(tr.dataset.id));
            $$('[data-k]', tr).forEach(inp => inp.oninput = () => { l[inp.dataset.k] = Number(inp.value); const s = tr.querySelector('[data-sub]'); if (s) s.textContent = rp(l.qty * l.cost); sum(); });
            tr.querySelector('[data-del]').onclick = () => { lines.delete(l.product_id); draw(); };
        });
        sum();
    };
    const sum = () => {
        const ls = [...lines.values()];
        el.querySelector('[data-le-sum]').innerHTML = ls.length ? `${ls.length} judul · ${num(ls.reduce((s, l) => s + (Number(l.qty) || 0), 0))} eks${opts.cost ? ` · total <b>${rp(ls.reduce((s, l) => s + (l.qty || 0) * (l.cost || 0), 0))}</b>` : ''}` : '';
    };
    const add = async (p, x) => {
        const cur = lines.get(p.id);
        if (cur && x) { cur.qty = (Number(cur.qty) || 0) + x.qty; if (opts.cost) cur.cost = x.cost; }
        else if (cur) cur.qty = (Number(cur.qty) || 0) + 1;
        else {
            const l = { product_id: p.id, name: p.name, barcode: p.barcode, qty: opts.defaultQty ?? 1, cost: Math.round(p.cost || 0), hint: p.ownership === 'consign' ? 'konsinyasi' : '', ...(x || {}) };
            if (opts.stock) l.stock = await opts.stock(p.id).catch(() => null);
            lines.set(p.id, l);
        }
        draw();
        q.value = ''; dd.classList.add('hidden'); q.focus();
    };
    const search = async (term, exact) => {
        const p = new URLSearchParams({ q: term, limit: 12, ...(opts.filter || {}) });
        return (await API.get('/t/products?' + p)).items.filter(x => !opts.accept || opts.accept(x));
    };
    q.addEventListener('keydown', async e => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        const term = q.value.trim();
        if (!term) return;
        const r = await search(term);
        const exact = r.find(x => x.barcode === term || x.isbn === term || x.sku === term) || (/^\d{8,}$/.test(term.replace(/-/g, '')) && r.length === 1 ? r[0] : null);
        if (exact) { beep(); return add(exact); }
        if (r.length === 1) return add(r[0]);
        if (!r.length && opts.create && /^[\dXx-]{8,}$/.test(term)) { dd.classList.add('hidden'); return newTitle(term); } // kode belum dikenal → langsung daftarkan
        show(r, term);
    });
    const show = (r, term = '') => {
        dd.innerHTML = r.length ? r.map(x => `<button type="button" class="w-full text-left px-3 py-2 hover:bg-stone-50 border-b border-stone-100" data-p="${x.id}"><div class="font-semibold text-sm truncate">${esc(x.name)}</div><div class="text-[11px] text-stone-500">${esc(x.author || '')} · <span class="font-mono">${esc(x.barcode)}</span> · stok ${num(x.stock)}${x.ownership === 'consign' ? ' · konsinyasi' : ''}</div></button>`).join('') : `<div class="p-3 text-sm text-stone-500">${opts.missing || 'Tidak ditemukan'}</div>${opts.create ? '<button type="button" data-new class="w-full text-left px-3 py-2.5 border-t border-stone-100 text-brand-600 font-semibold text-sm hover:bg-stone-50"><i class="fas fa-plus mr-1"></i>Daftarkan "' + esc(term) + '" sebagai judul baru</button>' : ''}`;
        const nb = dd.querySelector('[data-new]'); if (nb) nb.onclick = () => { dd.classList.add('hidden'); newTitle(term); };
        dd.classList.remove('hidden');
        $$('[data-p]', dd).forEach(b => b.onclick = () => add(r.find(x => x.id === Number(b.dataset.p))));
    };
    q.oninput = debounce(async () => { const term = q.value.trim(); if (term.length < 2 || /^\d+$/.test(term)) { dd.classList.add('hidden'); return; } const r = await search(term); if (q.value.trim() === term) show(r, term); }, 300);

    // ---- daftarkan judul baru tanpa meninggalkan dokumen
    const panel = el.querySelector('[data-le-panel]');
    const closePanel = () => { panel.innerHTML = ''; q.value = ''; q.focus(); };
    const newTitle = term => {
        const isCode = /^[\dXx\s-]{8,}$/.test(term || ''), code = isCode ? term.replace(/[\s-]/g, '') : '';
        const cons = opts.create.own() === 'consign';
        panel.innerHTML = `<div class="mt-2 p-3 rounded-xl border-2 border-brand-500 bg-white"><div class="flex items-center gap-2 mb-2"><b class="text-sm flex-1">Judul baru${cons ? ' (titipan)' : ''}</b><span data-n-msg class="text-xs text-stone-500"></span></div>
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div class="col-span-2"><label class="label">ISBN / barcode</label><div class="flex gap-1"><input data-n="code" class="input" maxlength="40" value="${esc(code)}" placeholder="Kosong = kode otomatis"><button type="button" data-n-look class="btn-light !px-3" title="Isi dari ISBN"><i class="fas fa-wand-magic-sparkles"></i></button></div></div>
                <div class="col-span-2"><label class="label">Judul *</label><input data-n="name" class="input" maxlength="160" value="${esc(isCode ? '' : term || '')}"></div>
                <div class="col-span-2 sm:col-span-1"><label class="label">Pengarang</label><input data-n="author" class="input" maxlength="160"></div>
                <div class="col-span-2 sm:col-span-1"><label class="label">Penerbit</label><input data-n="publisher" class="input" maxlength="100"></div>
                <div><label class="label">Kategori</label><select data-n="category_id" class="input"><option value="">-</option>${(BO.meta.product_categories || []).filter(c => c.is_active).map(c => `<option value="${c.id}" data-kind="${esc(c.kind)}">${esc(c.name)}</option>`).join('')}</select></div>
                <div><label class="label">Jenis</label><select data-n="kind" class="input"><option value="book">Buku</option><option value="merch">ATK / non-buku</option></select></div>
                <div><label class="label">Harga jual *</label><input data-n="price" type="number" min="1" class="input"></div>
                <div><label class="label">Diskon supplier %</label><input data-n="disc" type="number" min="0" max="99" step="any" class="input" placeholder="opsional"></div>
                <div><label class="label">Harga beli${cons ? '' : ' *'}</label><input data-n="cost" type="number" min="0" class="input"></div>
                <div><label class="label">Jumlah *</label><input data-n="qty" type="number" min="1" class="input" value="${opts.defaultQty ?? 1}"></div></div>
            <div class="flex justify-end gap-2 mt-3"><button type="button" class="btn-light" data-n-x>Batal</button><button type="button" class="btn-primary" data-n-ok><i class="fas fa-check"></i>Daftarkan & tambah ke baris</button></div></div>`;
        const f = k => panel.querySelector(`[data-n="${k}"]`), msg = panel.querySelector('[data-n-msg]'), okBtn = panel.querySelector('[data-n-ok]');
        const calc = () => { const p = Number(f('price').value), d = f('disc').value; if (p && d !== '') f('cost').value = Math.round(p * (1 - Number(d) / 100)); };
        f('price').oninput = f('disc').oninput = calc;
        f('category_id').onchange = e => { const k = e.target.selectedOptions[0].dataset.kind; if (k) f('kind').value = k; };
        const look = async () => {
            const isbn = Retail.isbn13(f('code').value);
            if (!isbn) { msg.textContent = f('code').value ? 'Bukan ISBN yang valid, dipakai sebagai barcode' : ''; return; }
            msg.innerHTML = '<i class="fas fa-spinner fa-spin"></i> mencari data buku';
            try {
                const r = await API.get('/t/products/lookup?isbn=' + isbn);
                if (!msg.isConnected) return;
                if (r.existing) { msg.textContent = `Sudah ada di katalog: "${r.existing.name}"`; return; }
                for (const k of ['name', 'author', 'publisher']) if (r[k] && !f(k).value) f(k).value = r[k];
                msg.textContent = r.found ? `Terisi dari ${r.source}. Cocokkan dengan bukunya` : 'Data tidak ditemukan, isi manual';
            } catch { if (msg.isConnected) msg.textContent = 'Data tidak ditemukan, isi manual'; }
        };
        panel.querySelector('[data-n-look]').onclick = look;
        panel.querySelector('[data-n-x]').onclick = closePanel;
        okBtn.onclick = async () => {
            const own = opts.create.own(), sup = opts.create.sup(), qty = Math.round(Number(f('qty').value)), price = Math.round(Number(f('price').value) || 0), name = f('name').value.trim(), raw = f('code').value.replace(/[\s-]/g, '');
            if (!sup) return toast('Pilih supplier dulu', 'error');
            if (!name) { f('name').focus(); return toast('Isi judul', 'error'); }
            if (!(price > 0)) { f('price').focus(); return toast('Isi harga jual', 'error'); }
            if (own !== 'consign' && f('cost').value === '') { f('cost').focus(); return toast('Isi harga beli atau diskon supplier', 'error'); }
            if (!(qty > 0)) { f('qty').focus(); return toast('Isi jumlah', 'error'); }
            const cost = Math.round(Number(f('cost').value) || 0), isbn = Retail.isbn13(raw);
            okBtn.disabled = true;
            try {
                const { item } = await API.post('/t/products', { name, author: f('author').value.trim(), publisher: f('publisher').value.trim(), category_id: Number(f('category_id').value) || null, kind: f('kind').value, isbn, barcode: isbn || raw, price, cost: own === 'consign' ? 0 : cost, ownership: own, supplier_id: sup });
                await add(item, { qty, cost, hint: 'judul baru' });
                closePanel();
                toast(`"${item.name}" terdaftar`, 'success');
            } catch (e) { errorDialog(e); } finally { okBtn.disabled = false; }
        };
        if (isCode) look();
        f(isCode ? 'name' : 'price').focus();
        panel.scrollIntoView({ block: 'nearest' });
    };

    // ---- tempel / impor faktur
    const pasteInvoice = () => {
        panel.innerHTML = `<div class="mt-2 p-3 rounded-xl border-2 border-brand-500 bg-white text-sm"><b>Tempel atau impor faktur</b>
            <p class="text-xs text-stone-500 mt-1">Salin tabel dari Excel <b>beserta judul kolomnya</b>, lalu tempel di sini. Kolom: <b>Judul</b> atau <b>ISBN</b>, <b>Jumlah</b>, <b>Harga jual</b>, <b>Harga beli</b> atau <b>Diskon %</b>. Boleh ditambah Pengarang, Penerbit, Kategori, Jenis (Buku/ATK).</p>
            <textarea data-p-text rows="5" class="input mt-2 font-mono text-xs" placeholder="Judul&#9;ISBN&#9;Jumlah&#9;Harga jual&#9;Diskon %"></textarea>
            <div class="flex flex-wrap gap-2 mt-2"><button type="button" class="btn-primary" data-p-check>Periksa</button><label class="btn-light cursor-pointer"><i class="fas fa-file-excel"></i>Pilih berkas<input data-p-file type="file" accept=".xlsx,.csv" class="hidden"></label><button type="button" class="btn-light" data-p-tpl><i class="fas fa-download"></i>Template</button><button type="button" class="btn-light ml-auto" data-n-x>Batal</button></div><div data-p-res class="mt-2"></div></div>`;
        const g = k => panel.querySelector(`[data-p-${k}]`), res = g('res');
        const body = (rows, dry) => ({ rows, ownership: opts.create.own(), supplier_id: opts.create.sup(), dry_run: dry });
        const check = async table => {
            res.innerHTML = '<div class="p-3 rounded-xl bg-stone-50">Memeriksa…</div>';
            try {
                const { rows, unknown } = invoiceRows(table.rows, table.lines);
                const r = await API.post('/t/products/resolve', body(rows, true));
                const note = unknown.length ? `<div class="text-xs text-amber-700 mt-1">Kolom yang tidak dipakai: ${esc(unknown.join(', '))}</div>` : '';
                if (r.errors.length) { res.innerHTML = `<div class="p-3 rounded-xl bg-red-50 text-red-700"><b>${r.errors.length} baris perlu diperbaiki</b> (belum ada yang disimpan)<ul class="mt-1 text-xs max-h-40 overflow-y-auto thin-scroll">${r.errors.slice(0, 200).map(e => `<li>Baris ${e.line}: ${esc(e.error)}</li>`).join('')}</ul>${note}</div>`; return; }
                res.innerHTML = `<div class="p-3 rounded-xl bg-emerald-50 text-emerald-900"><b>${num(r.match)}</b> judul sudah ada, <b>${num(r.create)}</b> judul baru, ${num(r.items.reduce((s, x) => s + x.qty, 0))} eks${opts.cost ? ', total ' + rp(r.items.reduce((s, x) => s + x.qty * x.cost, 0)) : ''}.${note}
                    ${r.create ? `<ul class="mt-1 text-xs max-h-32 overflow-y-auto thin-scroll">${r.items.filter(x => x.isNew).slice(0, 200).map(x => `<li>Baru: ${esc(x.name)} · jual ${rp(x.price)} · beli ${rp(x.cost)}</li>`).join('')}</ul>` : ''}</div>
                    <button type="button" class="btn-primary w-full mt-2" data-p-go><i class="fas fa-check"></i>${r.create ? `Daftarkan ${num(r.create)} judul baru & masukkan` : 'Masukkan'} ${num(r.items.length)} baris</button>`;
                const go = g('go');
                go.onclick = async () => {
                    go.disabled = true;
                    try {
                        const s = await API.post('/t/products/resolve', body(rows, false));
                        if (!s.saved) throw new Error('Data berubah sejak diperiksa. Klik Periksa lagi.');
                        for (const x of s.items) {
                            const cur = lines.get(x.product_id);
                            if (cur) { cur.qty = (Number(cur.qty) || 0) + x.qty; cur.cost = x.cost; }
                            else lines.set(x.product_id, { product_id: x.product_id, name: x.name, barcode: x.barcode, qty: x.qty, cost: x.cost, stock: x.isNew ? 0 : undefined, hint: x.isNew ? 'judul baru' : '' });
                        }
                        draw(); closePanel();
                        toast(`${num(s.items.length)} baris masuk`, 'success');
                        if (s.create) BO.meta = await API.get('/t/meta'); // kategori baru
                    } catch (e) { go.disabled = false; errorDialog(e); }
                };
            } catch (e) { res.innerHTML = `<div class="p-3 rounded-xl bg-red-50 text-red-700">${esc(e.message)}</div>`; }
        };
        panel.querySelector('[data-n-x]').onclick = closePanel;
        g('check').onclick = () => { const v = g('text').value; if (!v.trim()) return toast('Tempel tabelnya dulu'); check({ rows: parseCSV(v), lines: null }); };
        g('file').onchange = async e => {
            const file = e.target.files[0]; e.target.value = '';
            if (!file) return;
            try { check(/\.csv$/i.test(file.name) ? { rows: parseCSV(await file.text()), lines: null } : await BO.pages.menu.readXlsx.call(BO.pages.menu, file)); } catch (err) { errorDialog(err); }
        };
        g('tpl').onclick = () => XlsxReport.download('template-faktur-buku.xlsx', {
            title: 'Template Faktur Pembelian Buku', meta: ['Hapus baris contoh. Isi Harga beli ATAU Diskon %. Judul yang sudah ada di katalog cukup ISBN dan jumlahnya.'],
            sheets: [{ name: 'Faktur', rows: [{ name: 'Contoh Novel Senja', isbn: '9780306406157', qty: 5, price: 89000, discount: 35, cost: '', author: 'Nama Pengarang', publisher: 'Nama Penerbit', category: 'Fiksi', kind: 'Buku' }],
                cols: [['Judul', 'name'], ['ISBN', 'isbn'], ['Jumlah', 'qty', 'int'], ['Harga jual', 'price', 'money'], ['Diskon %', 'discount'], ['Harga beli', 'cost', 'money'], ['Pengarang', 'author'], ['Penerbit', 'publisher'], ['Kategori', 'category'], ['Jenis', 'kind']].map(([label, key, type]) => ({ label, key, type })) }]
        }).catch(errorDialog);
        g('text').focus();
    };
    if (opts.create) { el.querySelector('[data-le-new]').onclick = () => newTitle(q.value.trim()); el.querySelector('[data-le-paste]').onclick = pasteInvoice; }
    document.addEventListener('click', e => { if (!el.contains(e.target)) dd.classList.add('hidden'); });
    draw();
    return { get: () => [...lines.values()].map(l => ({ product_id: l.product_id, qty: Number(l.qty), ...(opts.cost ? { cost: Number(l.cost) || 0 } : {}) })).filter(l => l.qty), lines, draw, add };
}
function beep() { try { const c = new AudioContext(), o = c.createOscillator(); o.frequency.value = 1200; o.connect(c.destination); o.start(); o.stop(c.currentTime + 0.06); } catch { } }

BO.page('bookstock', {
    title: 'Stok & Pembelian',
    tab: 'stock',
    page: 1, q: '', filter: '',
    async render(view) {
        BO.filters({ outlet: 'single', date: false, onChange: () => this.load() });
        if (!BO.outlets.some(o => o.has_books)) { view.innerHTML = BO.empty('fa-book', 'Belum ada outlet yang menjual buku. Aktifkan "Toko buku" di Outlet.'); return; }
        view.innerHTML = `<div class="flex flex-wrap items-center gap-2 mb-4"><div id="s-tabs"></div><div id="s-actions" class="ml-auto flex flex-wrap gap-2"></div></div><div id="s-body"></div>`;
        BO.tabs($('#s-tabs'), [['stock', 'Stok'], ['po', 'Pembelian (PO)'], ['grn', 'Penerimaan'], ['transfer', 'Transfer'], ['opname', 'Opname'], ['adjust', 'Penyesuaian'], ['preturn', 'Retur Supplier'], ['payables', 'Hutang'], ['suppliers', 'Supplier']], this.tab, t => { this.tab = t; this.page = 1; this.load(); });
        await this.load();
    },
    outlet() { return BO.singleOutlet(); },
    outletObj() { return BO.outlets.find(o => o.id === this.outlet()) || {}; },
    sups() { return (BO.meta.suppliers || []).filter(s => s.is_active); },
    async load() {
        $('#s-actions').innerHTML = '';
        const body = $('#s-body');
        body.innerHTML = '<div class="py-16 text-center text-stone-400"><i class="fas fa-spinner fa-spin text-2xl"></i></div>';
        if (!this.outletObj().has_books && !['payables', 'suppliers'].includes(this.tab)) { body.innerHTML = BO.empty('fa-store-slash', `${esc(this.outletObj().name || 'Outlet ini')} tidak menjual buku. Pilih outlet lain di atas.`); return; }
        try { await this['tab_' + this.tab](body); } catch (e) { body.innerHTML = `<div class="card p-6 text-red-600">${esc(e.message)}</div>`; }
    },
    stockOf(outletId) { return async pid => { const r = await API.get(`/t/products/${pid}`); return (r.stock.find(s => s.outlet_id === outletId) || { qty: 0 }).qty; }; },

    // ---------------------------------------------------------------- stok
    async tab_stock(body) {
        const p = new URLSearchParams({ outlet: this.outlet(), q: this.q, filter: this.filter, page: this.page, limit: 100 });
        const d = await API.get('/t/book-stock?' + p);
        $('#s-actions').innerHTML = '<button id="st-xls" class="btn-outline"><i class="fas fa-file-excel text-emerald-600"></i>Export Excel</button>';
        $('#st-xls').onclick = () => this.exportStock().catch(errorDialog);
        const pages = Math.max(1, Math.ceil(d.total / d.limit));
        body.innerHTML = `<div class="grid grid-cols-2 2xl:grid-cols-4 gap-4 mb-4">${BO.kpi('Judul (filter ini)', num(d.total), '', 'fa-book')}${BO.kpi('Eksemplar', num(d.sum.qty), 'stok positif', 'fa-layer-group')}${BO.kpi('Nilai persediaan', rp(d.sum.value), 'beli putus, HPP rata-rata', 'fa-sack-dollar', 'text-stone-500')}${BO.kpi('Outlet', esc(this.outletObj().name), '', 'fa-store')}</div>
            <div class="card p-3 mb-3 flex flex-wrap gap-2"><div class="relative flex-1 min-w-[220px]"><i class="fas fa-search absolute left-3 top-1/2 -translate-y-1/2 text-stone-400"></i><input id="st-q" class="input pl-9" placeholder="Judul, pengarang, barcode, rak" value="${esc(this.q)}"></div>
            <select id="st-f" class="input !w-auto">${[['', 'Semua judul'], ['instock', 'Ada stok'], ['low', 'Stok menipis'], ['negative', 'Stok minus'], ['consign', 'Konsinyasi']].map(([v, l]) => `<option value="${v}" ${this.filter === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
            ${d.items.length ? `<div class="card overflow-hidden"><div class="overflow-x-auto"><table class="tbl whitespace-nowrap"><thead><tr><th>Judul</th><th>Barcode</th><th>Rak</th><th class="text-right">Stok</th><th class="text-right">Min</th><th class="text-right">Harga</th><th class="text-right">Nilai</th><th>Terakhir terjual</th></tr></thead><tbody>
            ${d.items.map(r => `<tr><td class="max-w-[300px]"><div class="font-semibold truncate">${esc(r.name)}</div><div class="text-xs text-stone-500 truncate">${esc(r.author || '')}${r.ownership === 'consign' ? ' · <span class="text-violet-600">konsinyasi</span>' : ''}</div></td><td class="font-mono text-xs">${esc(r.barcode)}</td><td>${esc(r.shelf || '-')}</td>
                <td class="text-right font-bold ${r.qty < 0 ? 'text-red-600' : r.qty <= r.min ? 'text-amber-600' : ''}">${num(r.qty)}</td><td class="text-right text-stone-500">${r.min}</td><td class="text-right">${rp(r.outlet_price ?? r.price)}</td><td class="text-right">${r.ownership === 'owned' ? rp(r.value) : '-'}</td><td class="text-xs text-stone-500">${r.last_sold_at ? fmtDate(r.last_sold_at) : '-'}</td></tr>`).join('')}</tbody></table></div>
            <div class="flex items-center justify-between p-3 text-sm text-stone-500"><span>${num(d.total)} judul</span><span class="flex items-center gap-2"><button class="btn-light !py-1" id="st-prev" ${this.page <= 1 ? 'disabled' : ''}><i class="fas fa-chevron-left"></i></button>Hal. ${this.page}/${pages}<button class="btn-light !py-1" id="st-next" ${this.page >= pages ? 'disabled' : ''}><i class="fas fa-chevron-right"></i></button></span></div></div>`
            : BO.empty('fa-boxes-stacked', 'Tidak ada judul untuk filter ini')}`;
        $('#st-q').oninput = debounce(e => { this.q = e.target.value.trim(); this.page = 1; this.load(); }, 400);
        $('#st-f').onchange = e => { this.filter = e.target.value; this.page = 1; this.load(); };
        const pv = $('#st-prev'), nx = $('#st-next');
        if (pv) pv.onclick = () => { this.page--; this.load(); };
        if (nx) nx.onclick = () => { this.page++; this.load(); };
        const q = $('#st-q'); q.focus(); q.setSelectionRange(q.value.length, q.value.length);
    },
    async exportStock() {
        const rows = [];
        for (let page = 1; ; page++) {
            const d = await API.get('/t/book-stock?' + new URLSearchParams({ outlet: this.outlet(), q: this.q, filter: this.filter, page, limit: 500 }));
            rows.push(...d.items);
            if (rows.length >= d.total || !d.items.length) break;
        }
        await XlsxReport.download(`stok-buku-${this.outletObj().name}.xlsx`, {
            title: 'Stok Buku & Ritel', meta: [`Usaha: ${BO.me.tenant.name}`, `Outlet: ${this.outletObj().name}`, `Per: ${fmtDateTime(Date.now())}`],
            sheets: [{ name: 'Stok', freezeCols: 1, rows, totals: true, cols: [{ label: 'Judul', key: 'name' }, { label: 'Pengarang', key: 'author' }, { label: 'Penerbit', key: 'publisher' }, { label: 'Barcode', key: 'barcode' }, { label: 'Rak', key: 'shelf' }, { label: 'Kepemilikan', x: r => r.ownership === 'consign' ? 'Konsinyasi' : 'Beli putus' }, { label: 'Stok', key: 'qty', type: 'int', sum: true }, { label: 'Min', key: 'min', type: 'int' }, { label: 'Harga jual', x: r => r.outlet_price ?? r.price, type: 'money' }, { label: 'HPP', x: r => r.ownership === 'owned' ? r.cost : null, type: 'money' }, { label: 'Nilai', key: 'value', type: 'money', sum: true }, { label: 'Terakhir terjual', key: 'last_sold_at', type: 'datetime' }] }]
        });
    },

    // ---------------------------------------------------------------- daftar dokumen (umum)
    async docList(body, type, { actions = '', extra = '', cols } = {}) {
        const d = await API.get(`/t/stock-docs?type=${type}&outlet=${this.outlet()}&page=${this.page}&limit=50`);
        $('#s-actions').innerHTML = actions;
        const pages = Math.max(1, Math.ceil(d.total / d.limit));
        body.innerHTML = extra + (d.items.length ? `<div class="card overflow-hidden"><div class="overflow-x-auto"><table class="tbl whitespace-nowrap"><thead><tr><th>No.</th><th>Tanggal</th>${cols ? cols.head : '<th>Outlet</th>'}<th class="text-right">Baris</th><th class="text-right">Nilai</th><th>Status</th><th>Oleh</th></tr></thead><tbody>
            ${d.items.map(x => `<tr class="cursor-pointer hover:bg-stone-50" data-doc="${esc(x.id)}"><td class="font-mono font-semibold">${esc(x.doc_no)}</td><td>${fmtDateTime(x.created_at)}</td>${cols ? cols.row(x) : `<td>${esc(x.outlet)}</td>`}<td class="text-right">${x.lines}</td><td class="text-right">${x.total ? rp(x.total) : '-'}</td><td>${docBadge(x.status)}${['grn', 'preturn'].includes(x.type) && x.total > 0 ? (x.paid ? ' <span class="badge bg-emerald-50 text-emerald-700">Lunas</span>' : ` <span class="badge bg-red-50 text-red-600">${x.type === 'grn' ? 'Belum bayar' : 'Kredit belum dipakai'}</span>`) : ''}</td><td class="text-xs">${esc(x.by_name || '')}</td></tr>`).join('')}</tbody></table></div>
            <div class="flex items-center justify-between p-3 text-sm text-stone-500"><span>${num(d.total)} dokumen</span><span class="flex items-center gap-2"><button class="btn-light !py-1" id="dl-prev" ${this.page <= 1 ? 'disabled' : ''}><i class="fas fa-chevron-left"></i></button>Hal. ${this.page}/${pages}<button class="btn-light !py-1" id="dl-next" ${this.page >= pages ? 'disabled' : ''}><i class="fas fa-chevron-right"></i></button></span></div></div>`
            : BO.empty('fa-file-lines', `Belum ada dokumen ${DOC_TYPE[type]}`));
        $$('[data-doc]', body).forEach(tr => tr.onclick = () => this.doc(tr.dataset.doc));
        const pv = $('#dl-prev'), nx = $('#dl-next');
        if (pv) pv.onclick = () => { this.page--; this.load(); };
        if (nx) nx.onclick = () => { this.page++; this.load(); };
    },

    /** Detail dokumen + aksi sesuai status */
    async doc(id) {
        const d = (await API.get('/t/stock-docs/' + id)).item;
        const o = d.outlet_id, here = this.outlet();
        const head = `<div class="text-sm space-y-1"><div>${DOC_TYPE[d.type]} · ${docBadge(d.status)}</div><div class="text-stone-500">${fmtDateTime(d.created_at)} · ${esc(d.by_name || '')}</div>
            <div>${esc(d.outlet)}${d.to_outlet ? ` → <b>${esc(d.to_outlet)}</b>` : ''}${d.supplier ? ` · Supplier <b>${esc(d.supplier)}</b>` : ''}${d.ownership === 'consign' ? ' · <span class="text-violet-600">konsinyasi</span>' : ''}${d.po ? ` · dari ${esc(d.po)}` : ''}</div>
            ${d.data && d.data.invoice_no ? `<div>No. faktur: ${esc(d.data.invoice_no)}</div>` : ''}${d.due_date ? `<div>Jatuh tempo: <b>${fmtDay(d.due_date)}</b>${d.paid ? ' · lunas ' + fmtDate(d.paid_at) : ''}</div>` : ''}${d.data && d.data.scope_label ? `<div>Cakupan: ${esc(d.data.scope_label)}</div>` : ''}${d.note ? `<div class="text-stone-500">${esc(d.note)}</div>` : ''}</div>`;
        const rows = d.items.map(i => {
            if (d.type === 'po') return `<tr><td>${esc(i.name)}</td><td class="text-right">${i.qty}</td><td class="text-right">${i.received}</td><td class="text-right">${rp(i.cost)}</td><td class="text-right">${rp(i.qty * i.cost)}</td></tr>`;
            if (d.type === 'transfer') return `<tr><td>${esc(i.name)}</td><td class="text-right">${i.qty}</td><td class="text-right">${d.status === 'received' ? i.received : '-'}</td></tr>`;
            if (d.type === 'opname') return `<tr><td>${esc(i.name)}${i.uncounted ? ' <span class="text-xs text-stone-400">(tak terhitung)</span>' : ''}</td><td class="text-right">${i.system ?? '-'}</td><td class="text-right">${i.counted}</td><td class="text-right font-bold ${(i.counted - (i.system || 0)) < 0 ? 'text-red-600' : 'text-emerald-600'}">${i.counted - (i.system || 0)}</td></tr>`;
            return `<tr><td>${esc(i.name)}</td><td class="text-right ${i.qty < 0 ? 'text-red-600' : ''}">${i.qty}</td><td class="text-right">${i.cost !== undefined ? rp(i.cost) : '-'}</td><td class="text-right">${i.cost !== undefined ? rp(i.qty * i.cost) : '-'}</td></tr>`;
        }).join('');
        const th = d.type === 'po' ? '<th>Judul</th><th class="text-right">Pesan</th><th class="text-right">Diterima</th><th class="text-right">Harga</th><th class="text-right">Subtotal</th>'
            : d.type === 'transfer' ? '<th>Judul</th><th class="text-right">Dikirim</th><th class="text-right">Diterima</th>'
                : d.type === 'opname' ? '<th>Judul</th><th class="text-right">Sistem</th><th class="text-right">Hitung</th><th class="text-right">Selisih</th>'
                    : '<th>Judul</th><th class="text-right">Qty</th><th class="text-right">Harga</th><th class="text-right">Subtotal</th>';
        let foot = '<button class="btn-light" id="dc-print"><i class="fas fa-print"></i>Cetak</button>';
        if (d.type === 'po' && ['ordered', 'partial'].includes(d.status)) foot += '<button class="btn-light" id="dc-cancel">Tutup/Batal PO</button><button class="btn-primary flex-1" id="dc-recv"><i class="fas fa-truck-ramp-box"></i>Terima barang</button>';
        if (d.type === 'transfer' && d.status === 'sent') foot += (BO.outlets.some(x => x.id === d.outlet_id) ? '<button class="btn-light" id="dc-cancel">Batalkan</button>' : '') + (d.to_outlet_id ? '<button class="btn-primary flex-1" id="dc-recv"><i class="fas fa-check"></i>Terima di cabang tujuan</button>' : '');
        if (d.type === 'opname' && d.status === 'open') foot += '<button class="btn-light" id="dc-cancel">Batalkan</button><button class="btn-primary flex-1" id="dc-count"><i class="fas fa-barcode"></i>Lanjut hitung</button>';
        if (['grn', 'preturn'].includes(d.type) && d.status === 'posted' && d.total > 0 && !d.paid) foot += `<button class="btn-primary flex-1" id="dc-pay"><i class="fas fa-check"></i>${d.type === 'grn' ? 'Tandai lunas' : 'Tandai kredit terpakai'}</button>`;
        BO.drawer(`${d.doc_no}`, head + `<div class="mt-4 border border-stone-200 rounded-xl overflow-hidden"><table class="tbl text-sm"><thead><tr>${th}</tr></thead><tbody>${rows || '<tr><td class="text-stone-400">Belum ada baris</td></tr>'}</tbody></table></div>
            ${d.total ? `<div class="text-right font-bold mt-2">Total ${rp(d.total)}</div>` : ''}${d.data && d.data.short && d.data.short.length ? `<div class="mt-3 p-3 rounded-xl bg-amber-50 text-amber-800 text-sm"><b>Selisih penerimaan:</b> ${d.data.short.map(s => `${esc(s.name)} (kirim ${s.sent}, terima ${s.received})`).join('; ')}</div>` : ''}
            ${d.type === 'opname' && d.status === 'posted' ? `<div class="mt-3 text-sm">Lebih: <b>+${d.data.plus}</b> eks (${rp(d.data.value_plus)}) · Kurang: <b>−${d.data.minus}</b> eks (${rp(d.data.value_minus)})</div>` : ''}`, foot);
        const close = () => $('#bo-drawer').classList.add('hidden');
        $('#dc-print').onclick = () => this.printDoc(d);
        const c = $('#dc-cancel'); if (c) c.onclick = async () => {
            const reason = await promptDialog('Alasan', { label: 'Alasan pembatalan', confirm: 'Proses' });
            if (reason === null || reason === undefined) return;
            try { await API.post(`/t/stock-docs/${d.id}/cancel`, { reason }); toast('Diproses', 'success'); close(); this.load(); } catch (e) { errorDialog(e); }
        };
        const r = $('#dc-recv'); if (r) r.onclick = () => { close(); d.type === 'po' ? this.grnForm(d) : this.receiveTransfer(d); };
        const cn = $('#dc-count'); if (cn) cn.onclick = () => { close(); this.opnameCount(d); };
        const py = $('#dc-pay'); if (py) py.onclick = async () => {
            const note = await promptDialog(d.type === 'grn' ? 'Tandai lunas' : 'Kredit terpakai', { label: 'Catatan (mis. transfer BCA 12/12)', confirm: 'Simpan' });
            if (note === null || note === undefined) return;
            try { await API.post(`/t/stock-docs/${d.id}/pay`, { note }); toast('Tersimpan', 'success'); close(); this.load(); } catch (e) { errorDialog(e); }
        };
        void o; void here;
    },
    printDoc(d) {
        const w = window.open('', '_blank');
        if (!w) return errorDialog(new Error('Izinkan pop-up untuk mencetak'));
        const cost = !['transfer', 'opname'].includes(d.type);
        w.document.write(`<!doctype html><html><head><title>${esc(d.doc_no)}</title><style>body{font-family:Arial,sans-serif;font-size:12px;margin:20px}table{width:100%;border-collapse:collapse;margin-top:12px}td,th{border:1px solid #ccc;padding:4px 6px;text-align:left}.r{text-align:right}h2{margin:0}</style></head><body>
            <h2>${esc(d.data && d.data.withdraw ? 'Pengembalian Barang Titipan' : DOC_TYPE[d.type])} ${esc(d.doc_no)}</h2><div>${esc(BO.me.tenant.name)} · ${esc(d.outlet)}${d.to_outlet ? ' → ' + esc(d.to_outlet) : ''}${d.supplier ? ' · Supplier: ' + esc(d.supplier) : ''}</div><div>${fmtDateTime(d.created_at)} · ${esc(d.by_name || '')}</div>${d.note ? `<div>${esc(d.note)}</div>` : ''}
            <table><tr><th>No</th><th>Barcode</th><th>Judul</th><th class="r">Qty</th>${cost ? '<th class="r">Harga</th><th class="r">Subtotal</th>' : '<th class="r">Diterima/Hitung</th>'}</tr>
            ${d.items.map((i, n) => `<tr><td>${n + 1}</td><td>${esc(i.barcode || '')}</td><td>${esc(i.name)}</td><td class="r">${i.qty ?? i.system ?? ''}</td>${cost ? `<td class="r">${rp(i.cost || 0)}</td><td class="r">${rp((i.qty || 0) * (i.cost || 0))}</td>` : `<td class="r">${i.received ?? i.counted ?? ''}</td>`}</tr>`).join('')}
            ${cost ? `<tr><th colspan="5" class="r">Total</th><th class="r">${rp(d.total)}</th></tr>` : ''}</table>
            <table style="margin-top:40px;border:0"><tr><td style="border:0;width:50%">Dibuat,<br><br><br>(${esc(d.by_name || '')})</td><td style="border:0">${d.type === 'transfer' ? 'Diterima' : 'Disetujui'},<br><br><br>(..................)</td></tr></table>
            <script>onload=()=>print()<\/script></body></html>`);
        w.document.close();
    },

    /** Pilihan supplier; own = 'owned'/'consign' → hanya supplier yang jenisnya cocok (tanpa own: semua) */
    supOpts(own) {
        const list = this.sups().filter(s => !own || s.kind === 'both' || (s.kind || 'regular') === (own === 'consign' ? 'consign' : 'regular'));
        return list.map(s => `<option value="${s.id}">${esc(s.name)}${own === 'consign' ? ` — ${SCHEME_LABEL[s.consign_scheme]}` : ''}</option>`).join('')
            || `<option value="">— belum ada supplier ${own === 'consign' ? 'konsinyasi' : 'beli putus'} (tambah di tab Supplier) —</option>`;
    },
    /** Pilihan jenis barang (konsinyasi hanya bila fiturnya aktif) & supplier yang menyesuaikan jenis */
    ownOpts(labels) { return `<option value="owned">${labels[0]}</option>${BO.has('consign') ? `<option value="consign">${labels[1]}</option>` : ''}`; },
    bindOwn(ownSel, supSel) { if (ownSel && supSel) ownSel.onchange = () => { supSel.innerHTML = this.supOpts(ownSel.value); }; },

    // ---------------------------------------------------------------- PO
    async tab_po(body) {
        await this.docList(body, 'po', { actions: '<button class="btn-primary" id="po-new"><i class="fas fa-plus"></i>PO baru</button>', cols: { head: '<th>Supplier</th>', row: x => `<td>${esc(x.supplier || '-')}</td>` } });
        $('#po-new').onclick = () => this.poForm();
    },
    poForm() {
        if (!this.sups().length) return errorDialog(new Error('Tambahkan supplier dulu (tab Supplier)'));
        const form = BO.modal({
            title: 'Pesanan Pembelian (PO) · ' + this.outletObj().name, size: 'max-w-4xl',
            body: `<div class="grid sm:grid-cols-3 gap-3 mb-3"><div><label class="label">Supplier</label><select id="po-sup" class="input">${this.supOpts('owned')}</select></div>
                <div><label class="label">Jenis</label><select id="po-own" class="input">${this.ownOpts(['Beli putus', 'Konsinyasi (titipan)'])}</select></div>
                <div><label class="label">Catatan</label><input id="po-note" class="input" maxlength="200"></div></div>
                <div class="flex gap-2 mb-2"><button type="button" class="btn-light !py-1.5 text-xs" id="po-reorder"><i class="fas fa-wand-magic-sparkles"></i>Isi dari saran pemesanan ulang</button></div>
                <div id="po-lines"></div>`
        });
        const le = LineEditor($('#po-lines'), { cost: true, defaultQty: 5, stockLabel: 'Stok', stock: this.stockOf(this.outlet()), create: { own: () => $('#po-own').value, sup: () => Number($('#po-sup').value) || null } });
        this.bindOwn($('#po-own'), $('#po-sup'));
        $('#po-reorder').onclick = async () => {
            try {
                const sup = Number($('#po-sup').value);
                const r = await API.get(`/t/reports/reorder?outlet=${this.outlet()}&supplier=${sup}`);
                if (!r.items.length) return toast('Tidak ada saran pemesanan untuk supplier ini');
                for (const x of r.items.slice(0, 300)) le.lines.set(x.id, { product_id: x.id, name: x.name, barcode: x.barcode, qty: x.suggest, cost: Math.round(x.cost || 0), stock: x.qty, hint: `terjual ${x.sold} / ${r.days} hari` });
                le.draw();
                toast(`${Math.min(300, r.items.length)} judul ditambahkan`, 'success');
            } catch (e) { errorDialog(e); }
        };
        $('#bo-modal-foot').insertAdjacentHTML('beforeend', '<button type="button" class="btn-primary" id="po-save"><i class="fas fa-paper-plane"></i>Simpan PO</button>');
        $('#po-save').onclick = async () => {
            try {
                const r = await API.post('/t/stock-docs/po', { outlet_id: this.outlet(), supplier_id: Number($('#po-sup').value), ownership: $('#po-own').value, note: $('#po-note').value, items: le.get() });
                closeModal('bo-modal'); toast(`${r.item.doc_no} tersimpan`, 'success'); this.load(); this.doc(r.item.id);
            } catch (e) { errorDialog(e); }
        };
        void form;
    },

    // ---------------------------------------------------------------- penerimaan
    async tab_grn(body) {
        await this.docList(body, 'grn', { actions: '<button class="btn-light" id="grn-po"><i class="fas fa-file-invoice"></i>Terima dari PO</button><button class="btn-primary" id="grn-new"><i class="fas fa-plus"></i>Penerimaan langsung</button>', cols: { head: '<th>Supplier</th><th>Jatuh tempo</th>', row: x => `<td>${esc(x.supplier || '-')}${x.ownership === 'consign' ? ' <span class="badge bg-violet-50 text-violet-700">titipan</span>' : ''}</td><td>${x.due_date ? fmtDay(x.due_date) : '-'}</td>` } });
        $('#grn-new').onclick = () => this.grnForm();
        $('#grn-po').onclick = async () => {
            const d = await API.get(`/t/stock-docs?type=po&outlet=${this.outlet()}&limit=100`);
            const open = d.items.filter(x => ['ordered', 'partial'].includes(x.status));
            if (!open.length) return toast('Tidak ada PO terbuka di outlet ini');
            BO.modal({ title: 'Pilih PO', body: open.map(x => `<button type="button" class="w-full text-left p-3 rounded-xl border border-stone-200 mb-2 hover:bg-stone-50" data-po="${esc(x.id)}"><b class="font-mono">${esc(x.doc_no)}</b> · ${esc(x.supplier)} · ${docBadge(x.status)}<div class="text-xs text-stone-500">${fmtDateTime(x.created_at)} · ${x.lines} judul · ${rp(x.total)}</div></button>`).join('') });
            $$('[data-po]').forEach(b => b.onclick = async () => { const po = (await API.get('/t/stock-docs/' + b.dataset.po)).item; closeModal('bo-modal'); this.grnForm(po); });
        };
    },
    grnForm(po) {
        const lines = po ? po.items.filter(i => i.qty > i.received).map(i => ({ product_id: i.product_id, name: i.name, barcode: i.barcode, qty: i.qty - i.received, max: i.qty - i.received, cost: i.cost, hint: `sisa ${i.qty - i.received} dari ${i.qty}` })) : [];
        BO.modal({
            title: (po ? `Terima ${po.doc_no}` : 'Penerimaan barang langsung') + ' · ' + this.outletObj().name, size: 'max-w-4xl',
            body: `<div class="grid sm:grid-cols-3 gap-3 mb-3">${po ? `<div class="sm:col-span-2 p-3 rounded-xl bg-stone-50 text-sm">Supplier <b>${esc(po.supplier)}</b> · ${po.ownership === 'consign' ? 'konsinyasi' : 'beli putus'}. Ubah jumlah sesuai barang yang datang (boleh sebagian).</div>`
                : `<div><label class="label">Supplier</label><select id="gr-sup" class="input">${this.supOpts('owned')}</select></div><div><label class="label">Jenis</label><select id="gr-own" class="input">${this.ownOpts(['Beli putus (masuk hutang)', 'Titipan konsinyasi'])}</select></div>`}
                <div><label class="label">No. faktur/surat jalan</label><input id="gr-inv" class="input" maxlength="60"></div></div>
                <div id="gr-lines"></div><p class="text-xs text-stone-500 mt-2">Beli putus: HPP judul dihitung ulang (rata-rata tertimbang) & hutang supplier dicatat dengan jatuh tempo sesuai termin. Titipan: stok bertambah tanpa hutang — hak supplier dihitung saat terjual.</p>`
        });
        const le = LineEditor($('#gr-lines'), {
            cost: true, lines, accept: po ? x => po.items.some(i => i.product_id === x.id) : null,
            ...(po ? { missing: `Tidak ada di ${esc(po.doc_no)}. Barang di luar PO dicatat lewat Penerimaan langsung.` } : { create: { own: () => $('#gr-own').value, sup: () => Number($('#gr-sup').value) || null } })
        });
        this.bindOwn($('#gr-own'), $('#gr-sup'));
        $('#bo-modal-foot').insertAdjacentHTML('beforeend', '<button type="button" class="btn-primary" id="gr-save"><i class="fas fa-check"></i>Posting penerimaan</button>');
        $('#gr-save').onclick = async () => {
            const items = le.get();
            if (!items.length) return toast('Tidak ada barang diterima');
            if (!(await confirmDialog('Posting penerimaan?', `${items.length} judul, ${num(items.reduce((s, l) => s + l.qty, 0))} eks masuk stok ${this.outletObj().name}. Tidak bisa diubah — koreksi lewat retur/penyesuaian.`))) return;
            try {
                const body = po ? { po_id: po.id } : { outlet_id: this.outlet(), supplier_id: Number($('#gr-sup').value), ownership: $('#gr-own').value };
                const r = await API.post('/t/stock-docs/grn', { ...body, invoice_no: $('#gr-inv').value, items });
                closeModal('bo-modal'); toast(`${r.item.doc_no} diposting`, 'success'); this.tab = 'grn'; BO.refresh();
            } catch (e) { errorDialog(e); }
        };
    },

    // ---------------------------------------------------------------- retur supplier
    async tab_preturn(body) {
        await this.docList(body, 'preturn', { actions: '<button class="btn-primary" id="pr-new"><i class="fas fa-plus"></i>Retur ke supplier</button>', cols: { head: '<th>Supplier</th>', row: x => `<td>${esc(x.supplier || '-')}</td>` } });
        $('#pr-new').onclick = () => {
            if (!this.sups().length) return errorDialog(new Error('Belum ada supplier'));
            BO.modal({
                title: 'Retur ke supplier · ' + this.outletObj().name, size: 'max-w-4xl',
                body: `<div class="grid sm:grid-cols-2 gap-3 mb-3"><div><label class="label">Supplier</label><select id="rs-sup" class="input">${this.supOpts()}</select></div><div><label class="label">Alasan</label><input id="rs-reason" class="input" placeholder="mis. cacat cetak / tidak laku / titipan dikembalikan" maxlength="200"></div></div><div id="rs-lines"></div>
                    <p class="text-xs text-stone-500 mt-2">Barang beli putus menjadi nota kredit (mengurangi hutang). Titipan konsinyasi cukup dikembalikan tanpa nilai.</p>`
            });
            const le = LineEditor($('#rs-lines'), { cost: true, stockLabel: 'Stok', stock: this.stockOf(this.outlet()) });
            $('#bo-modal-foot').insertAdjacentHTML('beforeend', '<button type="button" class="btn-primary" id="rs-save">Posting retur</button>');
            $('#rs-save').onclick = async () => {
                try { const r = await API.post('/t/stock-docs/preturn', { outlet_id: this.outlet(), supplier_id: Number($('#rs-sup').value), reason: $('#rs-reason').value, items: le.get() }); closeModal('bo-modal'); toast(`${r.item.doc_no} diposting`, 'success'); this.load(); } catch (e) { errorDialog(e); }
            };
        };
    },

    // ---------------------------------------------------------------- transfer
    async tab_transfer(body) {
        const dests = BO.outlets.filter(o => o.has_books && o.is_active && o.id !== this.outlet());
        const incoming = (await API.get(`/t/stock-docs?type=transfer&status=sent&outlet=${this.outlet()}&limit=100`)).items.filter(x => x.to_outlet_id === this.outlet());
        await this.docList(body, 'transfer', {
            actions: dests.length ? '<button class="btn-primary" id="tf-new"><i class="fas fa-right-left"></i>Kirim ke cabang lain</button>' : '',
            extra: incoming.length ? `<div class="mb-4 p-4 rounded-xl bg-amber-50 text-amber-900 text-sm"><b><i class="fas fa-truck mr-1"></i>${incoming.length} kiriman menunggu diterima di ${esc(this.outletObj().name)}:</b> ${incoming.map(x => `<button class="underline font-mono ml-2" data-in="${esc(x.id)}">${esc(x.doc_no)} dari ${esc(x.outlet)}</button>`).join('')}</div>` : '',
            cols: { head: '<th>Dari → Ke</th>', row: x => `<td>${esc(x.outlet)} → ${esc(x.to_outlet || '')}</td>` }
        });
        $$('[data-in]').forEach(b => b.onclick = e => { e.stopPropagation(); this.doc(b.dataset.in); });
        const nb = $('#tf-new'); if (nb) nb.onclick = () => {
            BO.modal({
                title: 'Transfer stok dari ' + this.outletObj().name, size: 'max-w-4xl',
                body: `<div class="grid sm:grid-cols-2 gap-3 mb-3"><div><label class="label">Cabang tujuan</label><select id="tf-to" class="input">${dests.map(o => `<option value="${o.id}">${esc(o.name)}</option>`).join('')}</select></div><div><label class="label">Catatan</label><input id="tf-note" class="input" maxlength="200"></div></div><div id="tf-lines"></div>
                    <p class="text-xs text-stone-500 mt-2">Stok asal langsung berkurang (status <b>Dikirim</b>). Stok tujuan bertambah saat cabang tujuan menekan <b>Terima</b> dan mengisi jumlah yang benar-benar datang.</p>`
            });
            const le = LineEditor($('#tf-lines'), { stockLabel: 'Stok asal', stock: this.stockOf(this.outlet()) });
            $('#bo-modal-foot').insertAdjacentHTML('beforeend', '<button type="button" class="btn-primary" id="tf-save"><i class="fas fa-truck"></i>Kirim</button>');
            $('#tf-save').onclick = async () => {
                try { const r = await API.post('/t/stock-docs/transfer', { outlet_id: this.outlet(), to_outlet_id: Number($('#tf-to').value), note: $('#tf-note').value, items: le.get() }); closeModal('bo-modal'); toast(`${r.item.doc_no} dikirim`, 'success'); this.load(); } catch (e) { errorDialog(e); }
            };
        };
    },
    receiveTransfer(d) {
        BO.modal({
            title: `Terima ${d.doc_no} dari ${d.outlet}`, size: 'max-w-2xl',
            body: `<p class="text-sm text-stone-500 mb-3">Isi jumlah yang benar-benar diterima. Kekurangan dicatat sebagai selisih kiriman.</p><table class="tbl text-sm"><thead><tr><th>Judul</th><th class="text-right">Dikirim</th><th class="text-right w-28">Diterima</th></tr></thead><tbody>
                ${d.items.map(i => `<tr><td>${esc(i.name)}</td><td class="text-right">${i.qty}</td><td><input type="number" min="0" max="${i.qty}" value="${i.qty}" data-rq="${i.product_id}" class="input !py-1 text-right"></td></tr>`).join('')}</tbody></table>
                <input id="rc-note" class="input mt-3" placeholder="Catatan (opsional)" maxlength="200">`
        });
        $('#bo-modal-foot').insertAdjacentHTML('beforeend', '<button type="button" class="btn-primary" id="rc-save"><i class="fas fa-check"></i>Terima</button>');
        $('#rc-save').onclick = async () => {
            try {
                await API.post(`/t/stock-docs/${d.id}/receive`, { note: $('#rc-note').value, items: $$('[data-rq]').map(x => ({ product_id: Number(x.dataset.rq), qty: Number(x.value) })) });
                closeModal('bo-modal'); toast('Transfer diterima', 'success'); this.load();
            } catch (e) { errorDialog(e); }
        };
    },

    // ---------------------------------------------------------------- opname
    async tab_opname(body) {
        await this.docList(body, 'opname', { actions: '<button class="btn-primary" id="so-new"><i class="fas fa-clipboard-check"></i>Mulai opname</button>', cols: { head: '<th>Cakupan</th>', row: x => `<td>${esc(x.note || '')}</td>` } });
        $('#so-new').onclick = () => {
            const cats = BO.meta.product_categories || [];
            BO.form({
                title: 'Mulai stok opname · ' + this.outletObj().name,
                fields: [
                    { name: 'category_id', label: 'Kategori (opsional)', type: 'select', col: 1, options: [{ value: '', label: 'Semua kategori' }, ...cats.map(c => ({ value: c.id, label: c.name }))] },
                    { name: 'shelf', label: 'Rak (opsional)', col: 1, maxlength: 30, placeholder: 'mis. A1' },
                    { name: 'note', label: 'Catatan', maxlength: 200 },
                    { type: 'html', html: '<p class="text-xs text-stone-500">Opname per rak/kategori bisa dilakukan bergantian tanpa menutup toko. Scan setiap eksemplar (atau isi jumlah), lalu posting: stok sistem disesuaikan ke hasil hitung & selisihnya tercatat.</p>' }
                ],
                submitText: 'Mulai',
                onSubmit: async x => {
                    const r = await API.post('/t/stock-docs/opname', { outlet_id: this.outlet(), category_id: Number(x.category_id) || null, shelf: x.shelf, note: x.note });
                    setTimeout(() => this.opnameCount(r.item), 50);
                }
            });
        };
    },
    async opnameCount(d) {
        d = (await API.get('/t/stock-docs/' + d.id)).item;
        const counts = new Map(d.items.map(i => [i.product_id, { ...i }]));
        let pending = new Map(); // product_id → +qty belum tersimpan
        BO.modal({
            title: `Opname ${d.doc_no} · ${d.data.scope_label}`, size: 'max-w-4xl',
            body: `<div class="flex flex-wrap gap-2 items-center mb-3"><div class="relative flex-1 min-w-[240px]"><i class="fas fa-barcode absolute left-3 top-1/2 -translate-y-1/2 text-stone-400"></i><input id="so-scan" class="input pl-9" placeholder="Scan setiap eksemplar (Enter)"></div>
                <span id="so-stat" class="text-sm text-stone-500"></span></div><div id="so-last" class="mb-2"></div>
                <div class="border border-stone-200 rounded-xl overflow-hidden max-h-[45vh] overflow-y-auto thin-scroll"><table class="tbl text-sm"><thead><tr><th>Judul</th><th class="text-right">Sistem</th><th class="text-right w-28">Hitung</th><th class="text-right">Selisih</th></tr></thead><tbody id="so-rows"></tbody></table></div>
                <label class="flex items-center gap-2 text-sm mt-3"><input type="checkbox" id="so-zero" class="accent-orange-500 w-4 h-4">Judul dalam cakupan yang <b>tidak terhitung</b> dianggap 0 (hilang) saat posting</label>`
        });
        const draw = () => {
            const ls = [...counts.values()].sort((a, b) => (b.t || 0) - (a.t || 0));
            $('#so-rows').innerHTML = ls.map(i => `<tr><td>${esc(i.name)}<div class="text-[11px] font-mono text-stone-400">${esc(i.barcode || '')}</div></td><td class="text-right">${i.system ?? '-'}</td><td><input type="number" min="0" value="${i.counted}" data-set="${i.product_id}" class="input !py-1 text-right"></td><td class="text-right font-bold ${i.counted - (i.system || 0) < 0 ? 'text-red-600' : i.counted - (i.system || 0) > 0 ? 'text-emerald-600' : 'text-stone-400'}">${i.counted - (i.system || 0)}</td></tr>`).join('') || '<tr><td colspan="4" class="text-center text-stone-400 py-6">Mulai scan</td></tr>';
            $('#so-stat').textContent = `${counts.size} judul · ${num([...counts.values()].reduce((s, i) => s + i.counted, 0))} eks terhitung`;
            $$('[data-set]').forEach(inp => inp.onchange = async () => {
                const id = Number(inp.dataset.set);
                await flush();
                try { const r = await API.put(`/t/stock-docs/${d.id}/counts`, { mode: 'set', counts: [{ product_id: id, qty: Number(inp.value) }] }); sync(r.item); } catch (e) { errorDialog(e); }
            });
        };
        const sync = item => { for (const i of item.items) { const c = counts.get(i.product_id); counts.set(i.product_id, { ...i, system: c ? c.system : i.system, t: c ? c.t : 0 }); } draw(); };
        let timer = null;
        const flush = async () => {
            clearTimeout(timer); timer = null;
            if (!pending.size) return;
            const batch = [...pending.entries()].map(([product_id, qty]) => ({ product_id, qty }));
            pending = new Map();
            try { const r = await API.put(`/t/stock-docs/${d.id}/counts`, { mode: 'add', counts: batch }); sync(r.item); }
            catch (e) { for (const b of batch) pending.set(b.product_id, (pending.get(b.product_id) || 0) + b.qty); errorDialog(e); }
        };
        const scan = $('#so-scan');
        scan.addEventListener('keydown', async e => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            const code = scan.value.trim(); scan.value = '';
            if (!code) return;
            const r = (await API.get('/t/products?' + new URLSearchParams({ q: code, limit: 5, outlet: d.outlet_id, active: 'all' }))).items;
            const p = r.find(x => x.barcode === code || x.isbn === code || x.sku === code) || (r.length === 1 ? r[0] : null);
            if (!p) { $('#so-last').innerHTML = `<div class="p-2 rounded-lg bg-red-50 text-red-700 text-sm"><i class="fas fa-circle-xmark mr-1"></i>${esc(code)} tidak ditemukan di katalog</div>`; return; }
            beep();
            const c = counts.get(p.id) || { product_id: p.id, name: p.name, barcode: p.barcode, counted: 0, system: p.stock };
            c.counted += 1; c.t = Date.now();
            counts.set(p.id, c);
            pending.set(p.id, (pending.get(p.id) || 0) + 1);
            $('#so-last').innerHTML = `<div class="p-2 rounded-lg bg-emerald-50 text-emerald-800 text-sm"><i class="fas fa-check mr-1"></i><b>${esc(p.name)}</b> → ${c.counted}</div>`;
            draw();
            if (!timer) timer = setTimeout(flush, 1500); // simpan tiap 1,5 detik (hemat permintaan saat scan beruntun)
        });
        scan.focus();
        draw();
        $('#bo-modal-foot').innerHTML = '<button type="button" class="btn-light" id="so-close">Simpan & tutup</button><button type="button" class="btn-primary" id="so-post"><i class="fas fa-check-double"></i>Posting opname</button>';
        $('#so-close').onclick = async () => { await flush(); closeModal('bo-modal'); this.load(); };
        $('#so-post').onclick = async () => {
            await flush();
            const zero = $('#so-zero').checked;
            if (!(await confirmDialog('Posting opname?', `Stok ${counts.size} judul disesuaikan ke hasil hitung${zero ? ', dan judul tak terhitung dalam cakupan menjadi 0' : ''}. Tidak bisa dibatalkan.`, 'Posting', true))) return;
            try { const r = await API.post(`/t/stock-docs/${d.id}/post`, { zero_uncounted: zero }); closeModal('bo-modal'); toast(`Opname diposting · +${r.item.data.plus} / −${r.item.data.minus}`, 'success', 5000); this.load(); this.doc(d.id); }
            catch (e) { errorDialog(e); }
        };
    },

    // ---------------------------------------------------------------- penyesuaian
    async tab_adjust(body) {
        await this.docList(body, 'adjust', { actions: '<button class="btn-primary" id="aj-new"><i class="fas fa-plus"></i>Penyesuaian</button>', cols: { head: '<th>Alasan</th>', row: x => `<td>${esc(x.note || '')}</td>` } });
        $('#aj-new').onclick = () => {
            BO.modal({
                title: 'Penyesuaian stok · ' + this.outletObj().name, size: 'max-w-4xl',
                body: `<div class="mb-3"><label class="label">Alasan</label><select id="aj-reason" class="input">${['Rusak', 'Hilang', 'Sampel/promosi', 'Pemakaian sendiri', 'Koreksi data', 'Lainnya'].map(r => `<option>${r}</option>`).join('')}</select></div><div id="aj-lines"></div>
                    <p class="text-xs text-stone-500 mt-2">Isi jumlah <b>negatif</b> untuk mengurangi stok (rusak/hilang), positif untuk menambah (koreksi). Nilai HPP yang hilang tercatat sebagai biaya di Laba-Rugi Buku.</p>`
            });
            const le = LineEditor($('#aj-lines'), { signed: true, defaultQty: -1, stockLabel: 'Stok', stock: this.stockOf(this.outlet()) });
            $('#bo-modal-foot').insertAdjacentHTML('beforeend', '<button type="button" class="btn-primary" id="aj-save">Posting</button>');
            $('#aj-save').onclick = async () => {
                try { const r = await API.post('/t/stock-docs/adjust', { outlet_id: this.outlet(), reason: $('#aj-reason').value, items: le.get() }); closeModal('bo-modal'); toast(`${r.item.doc_no} diposting`, 'success'); this.load(); } catch (e) { errorDialog(e); }
            };
        };
    },

    // ---------------------------------------------------------------- hutang supplier
    async tab_payables(body) {
        const d = await API.get('/t/payables');
        const today = BO.businessToday();
        const tot = d.items.reduce((s, r) => s + r.balance, 0), overdue = d.items.filter(r => r.next_due && r.next_due < today);
        body.innerHTML = `<div class="grid grid-cols-2 lg:grid-cols-3 gap-4 mb-4">${BO.kpi('Total hutang', rp(tot), 'penerimaan belum lunas − nota retur', 'fa-file-invoice-dollar')}${BO.kpi('Supplier', d.items.length, '', 'fa-truck')}${BO.kpi('Lewat jatuh tempo', overdue.length, overdue.length ? 'segera dibayar' : 'aman', 'fa-clock', overdue.length ? 'text-red-600' : 'text-emerald-600')}</div>
            ${d.items.length ? `<div class="card overflow-hidden"><table class="tbl"><thead><tr><th>Supplier</th><th class="text-right">Tagihan</th><th class="text-right">Nota retur</th><th class="text-right">Saldo</th><th>Jatuh tempo terdekat</th><th class="text-right">Dokumen</th></tr></thead><tbody>
            ${d.items.map(r => `<tr class="cursor-pointer hover:bg-stone-50" data-sup="${r.id}"><td><b>${esc(r.name)}</b><div class="text-xs text-stone-500">termin ${r.pay_terms} hari</div></td><td class="text-right">${rp(r.bills)}</td><td class="text-right text-emerald-600">${r.credits ? '−' + rp(r.credits) : '-'}</td><td class="text-right font-bold">${rp(r.balance)}</td><td class="${r.next_due && r.next_due < today ? 'text-red-600 font-semibold' : ''}">${r.next_due ? fmtDay(r.next_due) : '-'}</td><td class="text-right">${r.docs}</td></tr>`).join('')}</tbody></table></div>`
            : BO.empty('fa-circle-check', 'Tidak ada hutang supplier')}`;
        $$('[data-sup]').forEach(tr => tr.onclick = async () => {
            const docs = (await API.get(`/t/stock-docs?unpaid=1&supplier=${tr.dataset.sup}&limit=200`)).items;
            BO.drawer('Tagihan belum lunas', docs.map(x => `<button class="w-full text-left p-3 rounded-xl border border-stone-200 mb-2 hover:bg-stone-50" data-doc="${esc(x.id)}"><b class="font-mono">${esc(x.doc_no)}</b> · ${DOC_TYPE[x.type]} · ${esc(x.outlet)}<div class="text-sm">${x.type === 'preturn' ? '−' : ''}${rp(x.total)} ${x.due_date ? `· jatuh tempo <b class="${x.due_date < today ? 'text-red-600' : ''}">${fmtDay(x.due_date)}</b>` : ''}</div></button>`).join(''));
            $$('#bo-drawer [data-doc]').forEach(b => b.onclick = () => this.doc(b.dataset.doc));
        });
    },

    // ---------------------------------------------------------------- supplier (penerbit/distributor/penitip)
    async tab_suppliers(body) {
        const d = await API.get('/t/suppliers');
        d.items = d.items.filter(s => s.dept !== 'cafe'); // supplier bahan kafe ada di Inventori → Supplier
        $('#s-actions').innerHTML = '<button id="sp-add" class="btn-primary"><i class="fas fa-plus"></i>Supplier</button>';
        const edit = s => {
            s = s || { name: '', kind: 'regular', dept: 'book', phone: '', email: '', address: '', bank: '', pay_terms: 30, consign_scheme: 'percent_revenue', consign_value: 70, discount_mode: 'store', note: '', is_active: 1 };
            BO.form({
                title: s.id ? 'Ubah Supplier' : 'Supplier Baru', size: 'max-w-2xl',
                fields: [
                    { name: 'name', label: 'Nama (penerbit/distributor/penitip)', required: true, value: s.name, maxlength: 80 },
                    { name: 'kind', label: 'Jenis supplier', type: 'select', value: s.kind || 'regular', options: Object.entries(KIND_LABEL).filter(([k]) => k === 'regular' || BO.has('consign') || s.kind === k).map(([value, label]) => ({ value, label })), help: 'Beli putus: barang dibeli toko (masuk hutang & HPP). Konsinyasi: barang titipan, dibayar setelah laku lewat settlement. Keduanya: supplier yang menjual putus sekaligus menitipkan.' },
                    { name: 'dept', label: 'Dipakai untuk', type: 'select', value: s.dept, options: [{ value: 'book', label: 'Toko buku saja' }, { value: 'both', label: 'Toko buku & bahan kafe' }] },
                    { name: 'phone', label: 'Telepon', value: s.phone, col: 1 }, { name: 'email', label: 'Email', type: 'email', value: s.email, col: 1 },
                    { name: 'address', label: 'Alamat', value: s.address, maxlength: 200 },
                    { name: 'bank', label: 'Rekening bank', value: s.bank, col: 1, maxlength: 120, placeholder: 'BCA 123… a.n. …' },
                    { name: 'pay_terms', label: 'Termin bayar (hari)', type: 'number', min: 0, max: 365, value: s.pay_terms, col: 1 },
                    { type: 'section', label: 'Bagi hasil konsinyasi (buku titipan)' },
                    { name: 'consign_scheme', label: 'Skema', type: 'select', value: s.consign_scheme, col: 1, options: Object.entries(SCHEME_LABEL).map(([value, label]) => ({ value, label })) },
                    { name: 'consign_value', label: 'Nilai', type: 'number', min: 0, step: 'any', value: s.consign_value, col: 1, help: '% omzet untuk supplier / Rp fee toko per unit / Rp harga nett per unit' },
                    { name: 'discount_mode', label: 'Diskon kasir pada buku titipan', type: 'select', value: s.discount_mode, options: [{ value: 'store', label: 'Ditanggung toko (hak supplier dari harga sebelum diskon)' }, { value: 'proportional', label: 'Ditanggung bersama (hak supplier dari harga setelah diskon)' }] },
                    { name: 'note', label: 'Catatan', type: 'textarea', value: s.note, rows: 2 },
                    { name: 'is_active', label: 'Aktif', type: 'checkbox', value: s.is_active }
                ],
                onSubmit: async f => { if (s.id) await API.patch('/t/suppliers/' + s.id, f); else await API.post('/t/suppliers', f); BO.meta = await API.get('/t/meta'); this.load(); }
            });
            // bagian bagi hasil konsinyasi hanya tampil untuk supplier konsinyasi/keduanya
            const kind = $('#bo-modal-form [name=kind]');
            const consignEls = ['consign_scheme', 'consign_value', 'discount_mode'].map(n => $(`#bo-modal-form [name=${n}]`).closest('div'));
            const sec = [...$$('#bo-modal-form .col-span-2')].find(x => x.textContent === 'Bagi hasil konsinyasi (buku titipan)');
            const sync = () => { const on = kind.value !== 'regular'; [...consignEls, sec].forEach(el => el && el.classList.toggle('hidden', !on)); };
            kind.onchange = sync; sync();
        };
        $('#sp-add').onclick = () => edit();
        body.innerHTML = d.items.length ? `<div class="card overflow-hidden"><div class="overflow-x-auto"><table class="tbl"><thead><tr><th>Supplier</th><th>Jenis</th><th>Kontak</th><th>Termin</th><th>Skema konsinyasi</th><th></th></tr></thead><tbody>${d.items.map(s => `<tr class="${s.is_active ? '' : 'opacity-50'}"><td><b>${esc(s.name)}</b><div class="text-xs text-stone-500">${esc(s.bank || '')}</div></td><td><span class="badge whitespace-nowrap ${KIND_BADGE[s.kind] || KIND_BADGE.regular}">${KIND_LABEL[s.kind] || KIND_LABEL.regular}</span></td><td class="text-xs">${esc(s.phone || '')}<br>${esc(s.email || '')}</td><td>${s.pay_terms} hari</td><td class="text-xs">${s.kind === 'consign' || s.kind === 'both' ? `${SCHEME_LABEL[s.consign_scheme] || '-'} · ${s.consign_scheme === 'percent_revenue' ? num(s.consign_value) + '%' : rp(s.consign_value)}` : '<span class="text-stone-400">-</span>'}</td><td class="text-right"><button class="btn-light !py-1.5" data-sp="${s.id}"><i class="fas fa-pen"></i></button></td></tr>`).join('')}</tbody></table></div></div>`
            : BO.empty('fa-truck', 'Belum ada supplier');
        $$('[data-sp]').forEach(b => b.onclick = () => edit(d.items.find(s => s.id === Number(b.dataset.sp))));
    }
});
