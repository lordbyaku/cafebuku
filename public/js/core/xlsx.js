// Ekspor laporan ke Excel (.xlsx) berformat: judul, info periode/outlet, header berwarna, angka Rupiah, tanggal,
// baris TOTAL (rumus SUM), kolom terkunci saat digulir, filter, lebar kolom otomatis. ExcelJS dimuat saat dibutuhkan.
const XlsxReport = {
    _loading: null,
    load() {
        if (window.ExcelJS) return Promise.resolve();
        this._loading ||= new Promise((res, rej) => {
            const s = document.createElement('script');
            s.src = '/vendor/exceljs.min.js';
            s.onload = () => res();
            s.onerror = () => { this._loading = null; rej(new Error('Modul Excel gagal dimuat. Periksa koneksi internet lalu coba lagi.')); };
            document.head.appendChild(s);
        });
        return this._loading;
    },

    /** Tanggal "YYYY-MM-DD" atau milidetik → Date untuk Excel (ditampilkan sesuai jam lokal perangkat) */
    toDate(v, withTime) {
        if (v === null || v === undefined || v === '') return null;
        if (!withTime && typeof v === 'string' && /^\d{4}-\d{2}(-\d{2})?$/.test(v)) { const [y, m, d = 1] = v.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); }
        const ms = typeof v === 'number' ? v : new Date(v).getTime();
        if (!Number.isFinite(ms)) return null;
        return new Date(ms - new Date(ms).getTimezoneOffset() * 60000); // ExcelJS menulis UTC → geser ke jam lokal
    },

    FORMATS: { money: '#,##0;[Red]-#,##0', int: '#,##0', num: '#,##0.0', pct: '0.0%', date: 'dd/mm/yyyy', datetime: 'dd/mm/yyyy hh:mm', time: 'hh:mm:ss', min: '0.0" mnt"', month: 'mmm yyyy' },

    cellValue(col, row) {
        const raw = col.x ? col.x(row) : col.csv ? col.csv(row) : row[col.key];
        switch (col.type) {
            case 'money': case 'int': case 'num': case 'min': { const n = Number(raw); return raw === null || raw === undefined || raw === '' || !Number.isFinite(n) ? null : n; }
            case 'pct': { const n = Number(raw); return raw === null || raw === undefined || raw === '' || !Number.isFinite(n) ? null : n / 100; }
            case 'date': case 'month': return this.toDate(raw, false);
            case 'datetime': case 'time': return this.toDate(raw, true);
            default: return raw === null || raw === undefined ? '' : String(raw).replace(/<[^>]+>/g, '');
        }
    },

    /**
     * filename: nama berkas (.xlsx)
     * opts: { title, meta: ['Outlet: …', 'Periode: …'], sheets: [{ name, cols: [{label, key, type, x(row), sum, width}], rows, note }] }
     */
    async download(filename, { title, meta = [], sheets }) {
        await this.load();
        const wb = new ExcelJS.Workbook();
        wb.creator = 'ReLa POS'; wb.created = new Date();
        const used = new Set();
        for (const sh of sheets) {
            let name = String(sh.name || 'Laporan').replace(/[\\/*?:[\]]/g, ' ').slice(0, 31);
            while (used.has(name)) name = name.slice(0, 28) + ' ' + (used.size + 1);
            used.add(name);
            const cols = sh.cols.filter(c => !c.skipExport);
            const ws = wb.addWorksheet(name, { pageSetup: { orientation: cols.length > 6 ? 'landscape' : 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 } });
            const n = Math.max(cols.length, 1);
            // Judul & info
            ws.addRow([sh.title || title]);
            ws.mergeCells(1, 1, 1, n);
            ws.getRow(1).font = { bold: true, size: 14, color: { argb: 'FF1C1917' } };
            const info = [...meta, ...(sh.meta || []), `Dibuat: ${fmtDateTime(Date.now())} · ReLa POS`];
            for (const line of info) { const r = ws.addRow([line]); ws.mergeCells(r.number, 1, r.number, n); r.font = { size: 10, color: { argb: 'FF78716C' } }; }
            if (sh.note) { const r = ws.addRow([sh.note]); ws.mergeCells(r.number, 1, r.number, n); r.font = { size: 10, italic: true, color: { argb: 'FF57534E' } }; }
            ws.addRow([]);
            // Header
            const head = ws.addRow(cols.map(c => String(c.label || '').replace(/<[^>]+>/g, '')));
            const headNo = head.number;
            head.height = 22;
            head.eachCell(cell => {
                cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEA580C' } };
                cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
                cell.border = { bottom: { style: 'thin', color: { argb: 'FFC2410C' } } };
            });
            // Data
            const first = headNo + 1;
            sh.rows.forEach((row, i) => {
                const r = ws.addRow(cols.map(c => this.cellValue(c, row)));
                cols.forEach((c, j) => {
                    const cell = r.getCell(j + 1);
                    if (this.FORMATS[c.type]) cell.numFmt = this.FORMATS[c.type];
                    if (['money', 'int', 'num', 'pct', 'min'].includes(c.type)) cell.alignment = { horizontal: 'right' };
                    if (c.style) Object.assign(cell, c.style(row) || {});
                });
                if (i % 2) r.eachCell({ includeEmpty: true }, cell => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFAFAF9' } }; });
                if (sh.rowStyle) { const st = sh.rowStyle(row); if (st) r.eachCell({ includeEmpty: true }, cell => Object.assign(cell, st)); }
            });
            const last = first + sh.rows.length - 1;
            // Baris TOTAL (rumus, tetap benar bila baris disaring/diubah)
            if (sh.rows.length && cols.some(c => c.sum)) {
                const r = ws.addRow(cols.map((c, j) => {
                    if (j === 0 && !c.sum) return 'TOTAL';
                    if (!c.sum) return null;
                    const L = ws.getColumn(j + 1).letter;
                    const total = sh.rows.reduce((s, row) => s + (Number(this.cellValue(c, row)) || 0), 0);
                    return { formula: c.sum === 'avg' ? `AVERAGE(${L}${first}:${L}${last})` : `SUBTOTAL(9,${L}${first}:${L}${last})`, result: c.sum === 'avg' ? total / sh.rows.length : total };
                }));
                r.font = { bold: true };
                cols.forEach((c, j) => { const cell = r.getCell(j + 1); if (this.FORMATS[c.type]) cell.numFmt = this.FORMATS[c.type]; cell.border = { top: { style: 'thin' }, bottom: { style: 'double' } }; cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFEDD5' } }; });
            }
            if (!sh.rows.length) { const r = ws.addRow(['Tidak ada data pada periode ini']); r.font = { italic: true, color: { argb: 'FFA8A29E' } }; }
            // Kunci judul+header saat digulir, filter, lebar kolom
            ws.views = [{ state: 'frozen', ySplit: headNo, xSplit: sh.freezeCols || 0 }];
            if (sh.rows.length) ws.autoFilter = { from: { row: headNo, column: 1 }, to: { row: last, column: n } };
            cols.forEach((c, j) => {
                const col = ws.getColumn(j + 1);
                if (c.width) { col.width = c.width; return; }
                let w = String(c.label || '').length + 2;
                const sample = sh.rows.slice(0, 500);
                for (const row of sample) {
                    const v = this.cellValue(c, row);
                    const len = v instanceof Date ? (c.type === 'datetime' ? 16 : 11) : typeof v === 'number' ? (c.type === 'money' ? Math.abs(v).toLocaleString('id-ID').length + 3 : 8) : String(v).length;
                    if (len > w) w = len;
                }
                col.width = Math.min(Math.max(w + 1, 8), 60);
            });
        }
        const buf = await wb.xlsx.writeBuffer();
        downloadBlob(filename.endsWith('.xlsx') ? filename : filename + '.xlsx', new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    }
};
