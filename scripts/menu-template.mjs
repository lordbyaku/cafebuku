// Buat template Excel impor menu umum (tanpa data usaha) → templates/template-impor-menu.xlsx
// Isi & format sama dengan tombol "Unduh template Excel" di Back Office (public/js/shared/menu-template.js).
//   node scripts/menu-template.mjs
import { mkdirSync } from 'node:fs';
import ExcelJS from 'exceljs';
import '../public/js/shared/menu-template.js';

const out = 'templates/template-impor-menu.xlsx';
mkdirSync('templates', { recursive: true });
await globalThis.MenuTemplate.build(ExcelJS, { example: true }).xlsx.writeFile(out);
console.log('template:', out);
