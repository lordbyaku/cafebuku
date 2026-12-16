import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import '../public/js/shared/menu-template.js';

const { MenuTemplate } = globalThis;
// sama dengan Menu.importKey di public/js/backoffice/menu.js: "Nama *" → nama, "Harga (Rp)" → harga
const norm = h => String(h || '').toLowerCase().replace(/\*|\(.*?\)/g, '').trim();

test('template impor menu: sheet, judul kolom, contoh, daftar pilihan & validasi', async () => {
    const wb = MenuTemplate.build(ExcelJS, { example: true, categories: ['Kopi', 'Snack'], stations: ['Bar'], business: 'Uji' });
    const back = new ExcelJS.Workbook();
    await back.xlsx.load(await wb.xlsx.writeBuffer()); // tulis & baca ulang seperti berkas asli
    assert.deepEqual(back.worksheets.map(w => w.name + ':' + w.state), ['Menu:visible', 'Varian:visible', 'Petunjuk:visible', 'Daftar:hidden']);
    const ws = back.getWorksheet('Menu');
    assert.deepEqual(ws.getRow(1).values.slice(1).map(norm), ['nama', 'harga', 'kategori', 'stasiun', 'sku', 'deskripsi', 'pajak', 'varian']);
    assert.equal(ws.getCell('H2').value, 'Level Pedas, Topping');
    // sheet Varian: satu baris per pilihan, min/maks di baris pertama grup
    const vs = back.getWorksheet('Varian');
    assert.deepEqual(vs.getRow(1).values.slice(1).map(norm), ['grup', 'pilihan', 'harga tambahan', 'min pilih', 'maks pilih']);
    assert.deepEqual(vs.getRow(2).values.slice(1), ['Level Pedas', 'Tidak pedas', 0, 1, 1]);
    assert.deepEqual(vs.getRow(3).values.slice(1, 3), ['Level Pedas', 'Sedang']);
    assert.equal(vs.getCell('D3').value, null);
    const opts = MenuTemplate.EXAMPLE_GROUPS.reduce((s, g) => s + g.options.length, 0);
    assert.equal(vs.actualRowCount, 1 + opts);
    assert.equal(vs.getCell('C2').dataValidation.type, 'whole');
    assert.equal(ws.getCell('A2').value, MenuTemplate.EXAMPLE[0].nama);
    assert.equal(ws.getCell('B2').value, MenuTemplate.EXAMPLE[0].harga);
    assert.deepEqual(back.getWorksheet('Daftar').getColumn(1).values.filter(Boolean), ['Kategori', 'Kopi', 'Snack']);
    assert.equal(ws.getCell('B1001').dataValidation.type, 'whole');
    assert.deepEqual(ws.getCell('C2').dataValidation.formulae, ['Daftar!$A$2:$A$3']);
    assert.deepEqual(ws.getCell('D500').dataValidation.formulae, ['Daftar!$B$2:$B$2']);
    assert.deepEqual(ws.getCell('G2').dataValidation.formulae, ['"ya,tidak"']);
    assert.match(back.getWorksheet('Petunjuk').getCell('A2').value, /Usaha: Uji/);
});

test('template tanpa data usaha: kategori & stasiun bawaan', async () => {
    const back = new ExcelJS.Workbook();
    await back.xlsx.load(await MenuTemplate.build(ExcelJS, {}).xlsx.writeBuffer());
    assert.deepEqual(back.getWorksheet('Daftar').getColumn(1).values.filter(Boolean), ['Kategori', 'Makanan', 'Minuman']);
    assert.deepEqual(back.getWorksheet('Daftar').getColumn(2).values.filter(Boolean), ['Stasiun', 'Dapur', 'Bar']);
});
