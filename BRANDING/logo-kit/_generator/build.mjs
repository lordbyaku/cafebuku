// Generator logo ReLa / ReLa POS (vektor) berdasarkan Brand Identity Board.
import opentype from 'opentype.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const OUT = process.argv[2];
mkdirSync(join(OUT, 'svg'), { recursive: true });
const F = w => opentype.loadSync(`node_modules/@fontsource/urbanist/files/urbanist-latin-${w}-normal.woff`);
const BOLD = F(800), SEMI = F(700);

export const C = {
    navy: '#0E1A33', orange1: '#FFA41B', orange2: '#F2541B', orangeFlat: '#F97316',
    gray1: '#D5D8DE', gray2: '#A9AEB8', tagline: '#5B6576', cream: '#FFF6EC', white: '#FFFFFF', black: '#111111'
};

// ---------- geometri simbol ----------
const rot = ([x, y], a) => { const r = a * Math.PI / 180, c = Math.cos(r), s = Math.sin(r); return [x * c - y * s, x * s + y * c]; };
const add = (p, q) => [p[0] + q[0], p[1] + q[1]];
const f = n => +n.toFixed(2);
/** poligon dengan sudut membulat */
function roundPoly(pts, r) {
    const n = pts.length; let d = '';
    for (let i = 0; i < n; i++) {
        const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n];
        const v1 = [p0[0] - p1[0], p0[1] - p1[1]], v2 = [p2[0] - p1[0], p2[1] - p1[1]];
        const l1 = Math.hypot(...v1), l2 = Math.hypot(...v2), rr = Math.min(r, l1 / 2.2, l2 / 2.2);
        const a = [p1[0] + v1[0] / l1 * rr, p1[1] + v1[1] / l1 * rr], b = [p1[0] + v2[0] / l2 * rr, p1[1] + v2[1] / l2 * rr];
        d += (i ? 'L' : 'M') + f(a[0]) + ' ' + f(a[1]) + 'Q' + f(p1[0]) + ' ' + f(p1[1]) + ' ' + f(b[0]) + ' ' + f(b[1]);
    }
    return d + 'Z';
}
const shape = (pts, center, angle, scale = 1) => pts.map(p => add(rot([p[0] * scale, p[1] * scale], angle), center));

/**
 * Simbol: 8 "lembar struk" oranye berputar (rekap yang mengalir), tiap lembar terhubung ke node abu-abu (outlet/data).
 * mode: 'color' | 'white' | 'black' | 'onOrange' (putih + node putih transparan)
 */
export function symbol(mode = 'color', idp = 's') {
    const PETAL = [[-13, -25], [17, -17], [13, 24], [-17, 15]]; // lembar sedikit miring (kesan kertas)
    const SMALL = [[-6, -6], [6, -5], [5, 6], [-6, 5]];
    const NODE = [[-6.5, -6.5], [6.5, -6.5], [6.5, 6.5], [-6.5, 6.5]];
    const fills = {
        color: { petal: `url(#${idp}g)`, small: `url(#${idp}g)`, node: C.gray1, line: C.gray2 },
        white: { petal: C.white, small: C.white, node: C.white, line: C.white },
        black: { petal: C.black, small: C.black, node: C.black, line: C.black },
        onOrange: { petal: C.white, small: C.white, node: 'rgba(255,255,255,.55)', line: 'rgba(255,255,255,.55)' }
    }[mode];
    let petals = '', smalls = '', nodes = '', lines = '';
    for (let k = 0; k < 8; k++) {
        const a = k * 45, sc = k % 2 ? 0.86 : 1;
        // posisi dalam bingkai lokal (lengan menghadap atas), lalu diputar
        const pc = rot([10, -(k % 2 ? 50 : 58)], a);
        const petal = shape(PETAL, pc, a + 42, sc);
        petals += `<path d="${roundPoly(petal, 5)}"/>`;
        const sc2 = rot([-9, -24], a);
        smalls += `<path d="${roundPoly(shape(SMALL, sc2, a + 20, k % 2 ? 0.8 : 1), 2.6)}"/>`;
        const nc = rot([-20, -(k % 2 ? 78 : 88)], a);
        nodes += `<path d="${roundPoly(shape(NODE, nc, a + 15, k % 2 ? 0.8 : 1), 2.4)}"/>`;
        const to = petal.reduce((b, q) => Math.hypot(q[0] - nc[0], q[1] - nc[1]) < Math.hypot(b[0] - nc[0], b[1] - nc[1]) ? q : b);
        const mid = [(nc[0] + to[0]) / 2 + (to[1] - nc[1]) * 0.18, (nc[1] + to[1]) / 2 - (to[0] - nc[0]) * 0.18];
        lines += `<path d="M${f(nc[0])} ${f(nc[1])}Q${f(mid[0])} ${f(mid[1])} ${f(to[0])} ${f(to[1])}"/>`;
    }
    const defs = mode === 'color' ? `<defs><linearGradient id="${idp}g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${C.orange1}"/><stop offset="1" stop-color="${C.orange2}"/></linearGradient></defs>` : '';
    return `${defs}<g fill="none" stroke="${fills.line}" stroke-width="2.6" stroke-linecap="round">${lines}</g><g fill="${fills.node}">${nodes}</g><g fill="${fills.petal}">${petals}</g><g fill="${fills.small}">${smalls}</g>`;
}

// ---------- teks → kurva ----------
function textPath(font, str, x, y, size, tracking = 0) {
    let d = '', cx = x;
    const glyphs = font.stringToGlyphs(str);
    glyphs.forEach((g, i) => {
        d += g.getPath(cx, y, size).toPathData(2);
        cx += g.advanceWidth / font.unitsPerEm * size + (i < glyphs.length - 1 ? tracking * size : 0);
        if (i < glyphs.length - 1) cx += font.getKerningValue(g, glyphs[i + 1]) / font.unitsPerEm * size;
    });
    return { d, width: cx - x };
}

// ---------- komposisi ----------
const svg = (w, h, body, bg) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f(w)} ${f(h)}" width="${f(w)}" height="${f(h)}">${bg ? `<rect width="100%" height="100%" fill="${bg}"/>` : ''}${body}</svg>\n`;
const files = {};

/** Logo horizontal: simbol + Re La [POS] + tagline */
function horizontal({ pos = true, theme = 'light', mono = null, bg = null, id = 'h' }) {
    const S = 220, gap = 34, size = 150, tagSize = 34;
    const reColor = mono === 'white' || theme === 'dark' ? C.white : mono === 'black' ? C.black : C.navy;
    const posColor = mono === 'white' ? C.white : mono === 'black' ? C.black : `url(#${id}t)`;
    const tagColor = mono === 'white' ? C.white : mono === 'black' ? C.black : theme === 'dark' ? '#C7CDD8' : C.tagline;
    const x0 = S + gap, base = 128;
    const rela = textPath(BOLD, 'ReLa', x0, base, size, -0.01);
    const p = pos ? textPath(BOLD, 'POS', x0 + rela.width + 4, base, size, -0.005) : { d: '', width: 0 };
    const total = rela.width + (pos ? p.width + 4 : 0);
    // tagline direntangkan sepanjang wordmark
    const raw = textPath(SEMI, 'REKAP LANCAR', 0, 0, tagSize, 0).width;
    const n = 'REKAP LANCAR'.length - 1;
    const tr = Math.max(0, (total * 0.8 - raw) / n / tagSize);
    // logo induk (tanpa POS) mengikuti "ReLa core Logo": tagline huruf besar-kecil, lebih besar, tanpa jarak lebar
    const tag = pos ? textPath(SEMI, 'REKAP LANCAR', x0 + 4, base + 58, tagSize, tr * 0.98) : textPath(SEMI, 'Rekap Lancar', x0 + 4, base + 66, 52, 0);
    const W = x0 + total + 10, H = S;
    const sym = `<g transform="translate(${S / 2} ${S / 2}) scale(${S / 200})">${symbol(mono || 'color', id)}</g>`;
    const tdef = mono ? '' : `<defs><linearGradient id="${id}t" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${C.orange1}"/><stop offset="1" stop-color="${C.orange2}"/></linearGradient></defs>`;
    const pad = bg ? 60 : 8;
    return svg(W + pad * 2, H + pad * 2, `${tdef}<g transform="translate(${pad} ${pad})">${sym}<path fill="${reColor}" d="${rela.d}"/><path fill="${posColor}" d="${p.d}"/><path fill="${tagColor}" d="${tag.d}"/></g>`, bg);
}

/** Logo bertumpuk: simbol di atas, teks di bawah (tengah) */
function stacked({ pos = true, id = 'st' }) {
    const size = 150, tagSize = 34;
    const rela = textPath(BOLD, 'ReLa', 0, 0, size, -0.01), p = pos ? textPath(BOLD, 'POS', 0, 0, size, -0.005) : { width: 0 };
    const total = rela.width + (pos ? p.width + 4 : 0), W = Math.max(total, 300) + 40, S = 300;
    const x0 = (W - total) / 2, base = S + 40 + 120;
    const r2 = textPath(BOLD, 'ReLa', x0, base, size, -0.01), p2 = pos ? textPath(BOLD, 'POS', x0 + rela.width + 4, base, size, -0.005) : { d: '' };
    const raw = textPath(SEMI, 'REKAP LANCAR', 0, 0, tagSize, 0).width, tr = Math.max(0, (total * 0.9 - raw) / 11 / tagSize);
    const tg = textPath(SEMI, 'REKAP LANCAR', 0, 0, tagSize, tr * 0.98), tag = textPath(SEMI, 'REKAP LANCAR', (W - tg.width) / 2, base + 60, tagSize, tr * 0.98);
    const tdef = `<defs><linearGradient id="${id}t" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${C.orange1}"/><stop offset="1" stop-color="${C.orange2}"/></linearGradient></defs>`;
    return svg(W, base + 80, `${tdef}<g transform="translate(${W / 2} ${S / 2 + 10}) scale(${S / 200})">${symbol('color', id)}</g><path fill="${C.navy}" d="${r2.d}"/><path fill="url(#${id}t)" d="${p2.d}"/><path fill="${C.tagline}" d="${tag.d}"/>`);
}

/** Ikon aplikasi 1024: kotak membulat (atau penuh untuk maskable) */
function appIcon(variant, { maskable = false } = {}) {
    const R = maskable ? 0 : 230, scale = maskable ? 3.0 : 3.9;
    const bgDef = variant === 'color'
        ? `<defs><linearGradient id="ibg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${C.orange1}"/><stop offset="1" stop-color="${C.orange2}"/></linearGradient></defs>` : '';
    const fill = variant === 'color' ? 'url(#ibg)' : variant === 'dark' ? C.navy : C.cream;
    const mode = variant === 'color' ? 'onOrange' : variant === 'dark' ? 'color' : 'color';
    return svg(1024, 1024, `${bgDef}<rect width="1024" height="1024" rx="${R}" fill="${fill}"/><g transform="translate(512 512) scale(${scale})">${symbol(mode, 'ic' + variant)}</g>`);
}

const sym = (mode, bg) => svg(220, 220, `<g transform="translate(110 110)">${symbol(mode, 'sy' + mode)}</g>`, bg);

files['rela-symbol.svg'] = sym('color');
files['rela-symbol-white.svg'] = sym('white');
files['rela-symbol-black.svg'] = sym('black');
files['relapos-logo.svg'] = horizontal({ id: 'a' });
files['relapos-logo-dark.svg'] = horizontal({ theme: 'dark', bg: C.navy, id: 'b' });
files['relapos-logo-dark-transparent.svg'] = horizontal({ theme: 'dark', id: 'c' });
files['relapos-logo-mono-white.svg'] = horizontal({ mono: 'white', bg: '#141821', id: 'd' });
files['relapos-logo-mono-white-transparent.svg'] = horizontal({ mono: 'white', id: 'e' });
files['relapos-logo-mono-black.svg'] = horizontal({ mono: 'black', id: 'f' });
files['relapos-logo-stacked.svg'] = stacked({ id: 'g' });
files['rela-core-logo.svg'] = horizontal({ pos: false, id: 'k' });
files['rela-core-logo-dark.svg'] = horizontal({ pos: false, theme: 'dark', bg: C.navy, id: 'l' });
files['rela-core-logo-stacked.svg'] = stacked({ pos: false, id: 'm' });
files['app-icon-color.svg'] = appIcon('color');
files['app-icon-light.svg'] = appIcon('light');
files['app-icon-dark.svg'] = appIcon('dark');
files['app-icon-maskable.svg'] = appIcon('color', { maskable: true });
// Gambar bagikan tautan (WhatsApp/medsos) 1200×630: logo + pesan utama
{
    const logo = horizontal({ id: 'og' });
    const inner = logo.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
    const [, lw] = logo.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/).map(Number);
    const sc = 820 / lw, msg = 'Kontrol banyak outlet dalam satu dashboard.';
    const mw = textPath(BOLD, msg, 0, 0, 40, 0).width, hl = textPath(BOLD, msg, (1200 - mw) / 2, 480, 40, 0);
    files['og-image-1200x630.svg'] = svg(1200, 630, `<g transform="translate(${f((1200 - lw * sc) / 2)} 155) scale(${f(sc)})">${inner}</g><path fill="${C.navy}" d="${hl.d}"/><rect x="560" y="525" width="80" height="6" rx="3" fill="${C.orangeFlat}"/>`, C.cream);
}
for (const [n, s] of Object.entries(files)) writeFileSync(join(OUT, 'svg', n), s);
console.log(Object.keys(files).length + ' svg');
