// Barcode EAN-13 (ISBN-13 & kode internal awalan 20) → SVG, untuk label harga/rak. Tanpa pustaka luar.
(function (root) {
    const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
    const G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
    const R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'];
    const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

    const valid = code => /^\d{13}$/.test(code) && (() => {
        let s = 0;
        for (let i = 0; i < 12; i++) s += Number(code[i]) * (i % 2 ? 3 : 1);
        return (10 - (s % 10)) % 10 === Number(code[12]);
    })();

    /** Pola bit (95 modul) */
    function bits(code) {
        const p = PARITY[Number(code[0])];
        let b = '101';
        for (let i = 1; i <= 6; i++) b += (p[i - 1] === 'L' ? L : G)[Number(code[i])];
        b += '01010';
        for (let i = 7; i <= 12; i++) b += R[Number(code[i])];
        return b + '101';
    }

    /** SVG EAN-13; kode tidak valid → SVG berisi teks kode saja (tetap bisa dibaca manusia). */
    function svg(code, { width = 190, height = 70, font = 11 } = {}) {
        code = String(code || '');
        if (!valid(code)) return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><text x="${width / 2}" y="${height / 2}" font-family="monospace" font-size="${font + 2}" text-anchor="middle">${code.replace(/[<&>"]/g, '')}</text></svg>`;
        const b = bits(code);
        const quiet = 9, total = 95 + quiet * 2;
        const m = width / total;
        const barH = height - font - 2;
        let rects = '';
        for (let i = 0; i < b.length; i++) {
            if (b[i] !== '1') continue;
            const guard = i < 3 || (i >= 45 && i < 50) || i >= 92;
            rects += `<rect x="${((quiet + i) * m).toFixed(2)}" y="0" width="${m.toFixed(2)}" height="${(guard ? barH + font / 2 : barH).toFixed(1)}"/>`;
        }
        const t = (x, s) => `<text x="${x.toFixed(1)}" y="${height - 1}" font-family="monospace" font-size="${font}" text-anchor="middle">${s}</text>`;
        const text = t(quiet * m / 2, code[0]) + t((quiet + 3 + 21) * m, code.slice(1, 7)) + t((quiet + 50 + 21) * m, code.slice(7));
        return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><g fill="#000">${rects}</g>${text}</svg>`;
    }

    root.Barcode = { svg, valid, bits };
})(typeof globalThis !== 'undefined' ? globalThis : window);
