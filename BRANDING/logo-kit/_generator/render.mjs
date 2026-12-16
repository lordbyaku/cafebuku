// render.mjs: SVG → PNG (transparan) memakai Chrome headless. Pemakaian: import { render } ...
import { spawnSync } from 'node:child_process';
import { writeFileSync, rmSync, readFileSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
/** render(svgPath, pngPath, width, height?) — tinggi otomatis dari rasio viewBox */
export function render(svgPath, pngPath, w, h) {
    const svg = readFileSync(svgPath, 'utf8');
    const [, , vw, vh] = svg.match(/viewBox="([^"]+)"/)[1].split(/\s+/).map(Number);
    h = h || Math.round(w * vh / vw);
    const html = join(dirname(resolve(pngPath)), `_r${Date.now()}.html`);
    writeFileSync(html, `<html><body style="margin:0;background:transparent"><img src="${pathToFileURL(resolve(svgPath))}" style="width:${w}px;height:${h}px;display:block"></body></html>`);
    const r = spawnSync(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--default-background-color=00000000', '--force-device-scale-factor=1',
        `--window-size=${w},${h}`, `--screenshot=${resolve(pngPath)}`, pathToFileURL(html).href], { encoding: 'utf8' });
    rmSync(html, { force: true });
    if (r.status !== 0) throw new Error(r.stderr);
    return [w, h];
}

if (process.argv[1] && process.argv[1].endsWith('render.mjs')) console.log(render(process.argv[2], process.argv[3], Number(process.argv[4]), Number(process.argv[5]) || 0));
