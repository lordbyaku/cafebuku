// Berkas Excel impor menu (template / menu saat ini): sheet Menu + Varian + Petunjuk + daftar pilihan tersembunyi.
// Dipakai Back Office (browser) dan scripts/menu-template.mjs (Node) — keduanya memberikan ExcelJS.
(function (root) {
    const COLS = [
        ['nama', 'Nama *', 34, 'Wajib. Nama menu, maks. 80 karakter. Menu dengan SKU atau nama yang sama akan DIPERBARUI.'],
        ['harga', 'Harga *', 14, 'Wajib. Angka saja tanpa "Rp" atau titik, contoh 25000.'],
        ['kategori', 'Kategori', 22, 'Pilih dari daftar, atau ketik kategori baru (dibuat otomatis).'],
        ['stasiun', 'Stasiun', 14, 'Tempat menu dibuat (mis. Dapur, Bar). Kosong = mengikuti kategori.'],
        ['sku', 'SKU', 12, 'Opsional. Kode unik menu; dipakai untuk mencocokkan saat memperbarui.'],
        ['deskripsi', 'Deskripsi', 42, 'Opsional, maks. 300 karakter.'],
        ['pajak', 'Pajak', 9, 'ya / tidak. Kosong = ya.'],
        ['varian', 'Varian', 30, 'Nama grup varian dari sheet "Varian", pisahkan dengan koma. Contoh: Level Pedas, Topping. Kosong = varian menu tidak diubah.']
    ];
    const VCOLS = [
        ['grup', 'Grup *', 22, 'Wajib. Nama grup varian, mis. Level Pedas, Ukuran, Topping. Tulis ulang di setiap baris pilihannya.'],
        ['pilihan', 'Pilihan *', 26, 'Wajib. Satu baris = satu pilihan, mis. Sedang, Pedas, Extra Keju.'],
        ['harga', 'Harga tambahan', 16, 'Tambahan harga pilihan ini (0 bila gratis). Boleh negatif, mis. -2000 untuk ukuran kecil.'],
        ['min', 'Min pilih', 11, '0 = boleh tidak dipilih; 1 = WAJIB pilih. Cukup diisi di baris pertama grup.'],
        ['maks', 'Maks pilih', 11, '1 = hanya satu pilihan (level, ukuran); >1 = boleh beberapa (topping). Cukup diisi di baris pertama grup.']
    ];
    const EXAMPLE = [
        { nama: 'Nasi Goreng Spesial', harga: 35000, kategori: 'Makanan', stasiun: 'Dapur', sku: 'NG01', deskripsi: 'Dengan telur & ayam', pajak: 'ya', varian: 'Level Pedas, Topping' },
        { nama: 'Es Teh Manis', harga: 8000, kategori: 'Minuman', stasiun: 'Bar', sku: 'ET01', deskripsi: '', pajak: 'ya', varian: 'Ukuran' }
    ];
    const EXAMPLE_GROUPS = [
        { name: 'Level Pedas', min_select: 1, max_select: 1, options: [{ name: 'Tidak pedas', price: 0 }, { name: 'Sedang', price: 0 }, { name: 'Pedas', price: 0 }] },
        { name: 'Topping', min_select: 0, max_select: 3, options: [{ name: 'Telur ceplok', price: 5000 }, { name: 'Keju', price: 4000 }, { name: 'Sosis', price: 6000 }] },
        { name: 'Ukuran', min_select: 1, max_select: 1, options: [{ name: 'Regular', price: 0 }, { name: 'Large', price: 4000 }] }
    ];

    function header(ws, cols, required) {
        ws.columns = cols.map(([key, header, width]) => ({ key, header, width }));
        const head = ws.getRow(1);
        head.height = 22;
        cols.forEach(([, , , note], i) => {
            const c = head.getCell(i + 1);
            c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
            c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: i < required ? 'FFEA580C' : 'FF57534E' } };
            c.alignment = { vertical: 'middle' };
            c.note = note;
        });
    }
    const dv = (ws, col, v) => { for (let r = 2; r <= 1001; r++) ws.getCell(`${col}${r}`).dataValidation = v; }; // 1000 baris
    const italic = (ws, n) => { if (n) ws.getRows(2, n).forEach(r => { r.font = { italic: true, color: { argb: 'FF78716C' } }; }); };

    /**
     * @param ExcelJS  library ExcelJS
     * @param opt { rows, groups, example, categories[], stations[], business, createdText }
     *        groups: [{ name, min_select, max_select, options: [{ name, price }] }]
     * @returns ExcelJS.Workbook
     */
    function build(ExcelJS, opt) {
        const rows = opt.rows || EXAMPLE;
        const groups = opt.groups || (opt.rows ? [] : EXAMPLE_GROUPS);
        const wb = new ExcelJS.Workbook();
        wb.creator = 'ReLa POS'; wb.created = new Date();
        const ws = wb.addWorksheet('Menu', { views: [{ state: 'frozen', ySplit: 1 }], properties: { tabColor: { argb: 'FFEA580C' } } });
        const vs = wb.addWorksheet('Varian', { views: [{ state: 'frozen', ySplit: 1 }], properties: { tabColor: { argb: 'FFF59E0B' } } });
        const help = wb.addWorksheet('Petunjuk', { properties: { tabColor: { argb: 'FF0E1A33' } } });
        const list = wb.addWorksheet('Daftar');

        // ---- Menu
        header(ws, COLS, 2);
        rows.forEach(r => ws.addRow(r));
        if (opt.example) italic(ws, rows.length);
        ws.getColumn('harga').numFmt = '#,##0';

        // ---- Varian: satu baris per pilihan; min/maks ditulis di baris pertama grup
        header(vs, VCOLS, 2);
        let vrows = 0;
        for (const g of groups) {
            g.options.forEach((o, i) => {
                vs.addRow({ grup: g.name, pilihan: o.name, harga: Number(o.price) || 0, min: i === 0 ? g.min_select : null, maks: i === 0 ? g.max_select : null });
                vrows++;
            });
        }
        if (opt.example) italic(vs, vrows);
        vs.getColumn('harga').numFmt = '#,##0;-#,##0';

        // ---- daftar pilihan (sheet tersembunyi)
        const cats = [...new Set((opt.categories && opt.categories.length ? opt.categories : ['Makanan', 'Minuman']).map(String))];
        const stations = opt.stations && opt.stations.length ? opt.stations.map(String) : ['Dapur', 'Bar'];
        list.getCell('A1').value = 'Kategori'; list.getCell('B1').value = 'Stasiun';
        cats.forEach((c, i) => { list.getCell(i + 2, 1).value = c; });
        stations.forEach((s, i) => { list.getCell(i + 2, 2).value = s; });
        list.state = 'hidden';
        dv(ws, 'B', { type: 'whole', operator: 'between', allowBlank: true, formulae: [0, 100000000], showErrorMessage: true, errorTitle: 'Harga tidak valid', error: 'Isi angka saja tanpa titik/Rp, contoh 25000' });
        dv(ws, 'C', { type: 'list', allowBlank: true, formulae: [`Daftar!$A$2:$A$${cats.length + 1}`], showErrorMessage: false });
        dv(ws, 'D', { type: 'list', allowBlank: true, formulae: [`Daftar!$B$2:$B$${stations.length + 1}`], showErrorMessage: true, errorStyle: 'warning', errorTitle: 'Stasiun', error: 'Stasiun belum ada di Pengaturan. Lanjutkan?' });
        dv(ws, 'G', { type: 'list', allowBlank: true, formulae: ['"ya,tidak"'], showErrorMessage: true, errorTitle: 'Pajak', error: 'Pilih ya atau tidak' });
        dv(vs, 'C', { type: 'whole', operator: 'between', allowBlank: true, formulae: [-10000000, 10000000], showErrorMessage: true, errorTitle: 'Harga tambahan', error: 'Isi angka saja, contoh 5000 (0 bila gratis)' });
        dv(vs, 'D', { type: 'whole', operator: 'between', allowBlank: true, formulae: [0, 20], showErrorMessage: true, errorTitle: 'Min pilih', error: '0 = boleh tidak dipilih, 1 = wajib pilih' });
        dv(vs, 'E', { type: 'whole', operator: 'between', allowBlank: true, formulae: [1, 20], showErrorMessage: true, errorTitle: 'Maks pilih', error: '1 = satu pilihan, lebih dari 1 = boleh beberapa' });

        // ---- Petunjuk
        help.getColumn(1).width = 110;
        [
            ['ReLa POS — Impor Menu & Varian', { bold: true, size: 14 }],
            [`Usaha: ${opt.business || '(nama usaha Anda)'}${opt.createdText ? ' · dibuat ' + opt.createdText : ''}`, { color: { argb: 'FF78716C' } }],
            [''],
            ['Cara mengisi', { bold: true }],
            ['1. Sheet "Menu": satu baris = satu menu. Baris 1 (judul kolom) jangan diubah. Kolom wajib: Nama dan Harga (angka saja, contoh 25000).'],
            ['2. Kategori, Stasiun, dan Pajak bisa dipilih dari daftar (klik sel → panah). Kategori baru boleh diketik langsung.'],
            ['3. Sheet "Varian" (opsional): satu baris = satu pilihan. Tulis nama Grup di setiap baris pilihannya, mis. Level Pedas → Tidak pedas / Sedang / Pedas.'],
            ['   • Harga tambahan: tambahan harga pilihan (0 bila gratis, boleh negatif).'],
            ['   • Min pilih: 1 = wajib dipilih (level, ukuran), 0 = boleh dilewati (topping). Maks pilih: 1 = hanya satu, >1 = boleh beberapa.'],
            ['4. Hubungkan varian ke menu: di sheet Menu kolom "Varian", tulis nama grup dipisah koma, mis. Level Pedas, Topping.'],
            ['5. Contoh di template (huruf miring) boleh dihapus atau ditimpa.'],
            ['6. Simpan berkas (tetap format .xlsx), lalu di Back Office → Menu & Harga → Impor Excel → Pilih berkas.'],
            ['7. Periksa pratinjau (menu & grup varian baru/diperbarui, baris bermasalah), lalu tekan Simpan.'],
            [''],
            ['Aturan', { bold: true }],
            ['• Menu dengan SKU sama (atau nama sama bila SKU kosong) akan DIPERBARUI, bukan dibuat dobel. Grup varian dicocokkan lewat nama.'],
            ['• Grup yang ditulis di sheet Varian diganti persis seperti isi sheet (pilihan yang tidak ditulis akan dihapus dari grup). Grup yang tidak ditulis tidak berubah.'],
            ['• Kolom yang dikosongkan tidak menghapus data lama (mis. deskripsi atau varian menu lama tetap).'],
            ['• Maksimal 1000 menu & 200 grup varian (40 pilihan per grup) per impor. Resep, foto, dan harga per outlet/channel diatur di Back Office.'],
            ['• Menu hasil impor langsung aktif dan dijual di semua outlet.']
        ].forEach(([t, font], i) => { const c = help.getCell(i + 1, 1); c.value = t; if (font) c.font = font; c.alignment = { wrapText: true }; });
        return wb;
    }

    root.MenuTemplate = { COLS, VCOLS, EXAMPLE, EXAMPLE_GROUPS, build };
})(typeof globalThis !== 'undefined' ? globalThis : window);
