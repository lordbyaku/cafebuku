// Ekspor PNG resolusi tinggi dari SVG di <out>/svg
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { render } from './render.mjs';

const OUT = process.argv[2];
const S = n => join(OUT, 'svg', n);
const jobs = [
    // logo (lebar 4000 px, transparan kecuali versi ber-latar)
    ...['relapos-logo', 'relapos-logo-dark', 'relapos-logo-dark-transparent', 'relapos-logo-mono-white', 'relapos-logo-mono-white-transparent',
        'relapos-logo-mono-black', 'rela-core-logo', 'rela-core-logo-dark'].map(n => [S(n + '.svg'), join(OUT, 'png/logo', n + '-4000w.png'), 4000]),
    ...['relapos-logo', 'rela-core-logo'].map(n => [S(n + '.svg'), join(OUT, 'png/logo', n + '-1200w.png'), 1200]),
    ...['relapos-logo-stacked', 'rela-core-logo-stacked'].map(n => [S(n + '.svg'), join(OUT, 'png/logo', n + '-2400w.png'), 2400]),
    // simbol
    ...['rela-symbol', 'rela-symbol-white', 'rela-symbol-black'].flatMap(n => [2048, 512].map(w => [S(n + '.svg'), join(OUT, 'png/symbol', `${n}-${w}.png`), w])),
    // ikon aplikasi
    ...['app-icon-color', 'app-icon-light', 'app-icon-dark'].flatMap(n => [1024, 512, 192].map(w => [S(n + '.svg'), join(OUT, 'png/app-icon', `${n}-${w}.png`), w])),
    [S('app-icon-maskable.svg'), join(OUT, 'png/app-icon', 'app-icon-maskable-1024.png'), 1024],
    [S('app-icon-maskable.svg'), join(OUT, 'png/app-icon', 'app-icon-maskable-512.png'), 512],
    [S('app-icon-maskable.svg'), join(OUT, 'png/app-icon', 'apple-touch-icon-180.png'), 180],
    [S('app-icon-color.svg'), join(OUT, 'png/app-icon', 'favicon-32.png'), 32],
    [S('app-icon-color.svg'), join(OUT, 'png/app-icon', 'favicon-16.png'), 16],
    // media sosial
    [S('og-image-1200x630.svg'), join(OUT, 'png/social', 'og-image-1200x630.png'), 1200],
    [S('app-icon-maskable.svg'), join(OUT, 'png/social', 'profile-1080.png'), 1080]
];
for (const [, p] of jobs) mkdirSync(join(p, '..'), { recursive: true });
for (const [svg, png, w] of jobs) render(svg, png, w);
console.log(jobs.length + ' png');
