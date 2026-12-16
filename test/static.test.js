// Pemeriksaan statis kode browser: kesalahan yang tidak tertangkap uji API (halaman tidak dijalankan di tes).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const files = [];
(function walk(dir) {
    for (const f of readdirSync(dir)) {
        const p = join(dir, f);
        if (statSync(p).isDirectory()) walk(p); else if (p.endsWith('.js')) files.push(p);
    }
})('public/js');

test('$() mengembalikan satu elemen: tidak boleh dipakai seperti daftar ($$ untuk banyak elemen)', () => {
    // contoh salah: $('[data-x]').map(...)  → TypeError "$(...).map is not a function"
    const bad = [];
    for (const f of files) {
        readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
            if (/(^|[^$\w])\$\((['"`])[^)]*\)\.(map|forEach|filter|reduce|some|every|find|length)\b/.test(line)) bad.push(`${f}:${i + 1}`);
        });
    }
    assert.deepEqual(bad, []);
});
