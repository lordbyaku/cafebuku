// Lembar pratinjau semua aset → <out>/PREVIEW.png
import { spawnSync } from 'node:child_process';
import { writeFileSync, rmSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const OUT = resolve(process.argv[2]);
const u = p => pathToFileURL(join(OUT, p)).href;
const card = (img, label, bg = '#fff', h = 150, extra = '') => `<div class="c" style="background:${bg}"><img src="${u(img)}" style="height:${h}px;${extra}"><span style="color:${/^#(0|1|2)/.test(bg) ? '#cbd5e1' : '#57534e'}">${label}</span></div>`;
const html = `<html><head><style>
body{margin:0;padding:40px;background:#f5f5f4;font:600 18px Segoe UI,Arial;width:2320px}
h1{font:800 34px Segoe UI;margin:0 0 6px;color:#0e1a33} p{margin:0 0 28px;color:#57534e;font-weight:400}
.g{display:grid;gap:20px;margin-bottom:20px}.c{border-radius:22px;padding:34px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;border:1px solid #e7e5e4}
.c span{font-size:16px}
</style></head><body>
<h1>ReLa POS — Aset Logo &amp; Ikon</h1><p>Versi vektor berdasarkan Brand Identity Board · semua tersedia sebagai SVG &amp; PNG resolusi tinggi</p>
<div class="g" style="grid-template-columns:1.6fr 1fr">${card('png/logo/relapos-logo-1200w.png', 'Logo utama (terang)', '#ffffff', 230)}${card('png/logo/relapos-logo-stacked-2400w.png', 'Logo bertumpuk', '#ffffff', 230)}</div>
<div class="g" style="grid-template-columns:1fr 1fr 1fr">${card('png/logo/relapos-logo-dark-transparent-4000w.png', 'Versi gelap', '#0e1a33', 120)}${card('png/logo/relapos-logo-mono-white-transparent-4000w.png', 'Monokrom putih', '#141821', 120)}${card('png/logo/relapos-logo-mono-black-4000w.png', 'Monokrom hitam', '#ffffff', 120)}</div>
<div class="g" style="grid-template-columns:1.3fr 1fr">${card('png/logo/rela-core-logo-1200w.png', 'Logo induk ReLa (tanpa POS)', '#ffffff', 170)}${card('png/social/og-image-1200x630.png', 'Gambar bagikan tautan 1200×630', '#e7e5e4', 220, 'border-radius:10px')}</div>
<div class="g" style="grid-template-columns:repeat(7,1fr)">${card('png/app-icon/app-icon-color-512.png', 'Ikon warna', '#fff', 150)}${card('png/app-icon/app-icon-light-512.png', 'Ikon terang', '#fff', 150)}${card('png/app-icon/app-icon-dark-512.png', 'Ikon gelap', '#fff', 150)}${card('png/app-icon/app-icon-maskable-512.png', 'Maskable (Android)', '#fff', 150, 'border-radius:50%')}${card('png/symbol/rela-symbol-512.png', 'Simbol', '#fff', 150)}${card('png/symbol/rela-symbol-white-512.png', 'Simbol putih', '#f97316', 150)}${card('png/app-icon/favicon-32.png', 'Favicon 32 px (asli)', '#fff', 32, 'image-rendering:pixelated')}</div>
</body></html>`;
const file = join(OUT, '_sheet.html');
writeFileSync(file, html);
const r = spawnSync('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1', '--window-size=2400,1380', `--screenshot=${join(OUT, 'PREVIEW.png')}`, pathToFileURL(file).href]);
rmSync(file);
console.log(r.status === 0 ? 'PREVIEW.png' : String(r.stderr));
