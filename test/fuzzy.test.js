import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../public/js/core/utils.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const start = src.indexOf('function fuzzyFilter'), fn = src.slice(start, src.indexOf('\n}\n', start) + 2);
const fuzzyFilter = new Function(fn + '; return fuzzyFilter;')();

const list = [
    ['PRE-2612-0006', 'Tini Wulandari', '0812000444', 'Peta Kuno'],
    ['PRE-2612-0012', 'Budi Santoso', '085711112222', 'Laskar Pelangi'],
    ['PRE-2611-0106', 'Rahmat', '081355556666', 'Bumi Manusia']
];
const find = q => fuzzyFilter(list, q, x => x).map(x => x[0].slice(-4));

test('pencarian DP: potongan nomor, nama, HP, judul', () => {
    assert.deepEqual(find(''), ['0006', '0012', '0106']);
    assert.deepEqual(find('0006'), ['0006']);
    assert.deepEqual(find('pre26120012'), ['0012']);
    assert.deepEqual(find('PRE-2612-0012'), ['0012']);
    assert.deepEqual(find('0857-1111'), ['0012']);
    assert.deepEqual(find('pelangi budi'), ['0012']);
    assert.deepEqual(find('bumi'), ['0106']);
});
test('pencarian DP: salah ketik ditoleransi, angka tidak', () => {
    assert.deepEqual(find('lasker pelagi'), ['0012']);
    assert.deepEqual(find('wulandri'), ['0006']);
    assert.deepEqual(find('rahamt'), ['0106']);
    assert.deepEqual(find('0007'), []);
    assert.deepEqual(find('zzzz'), []);
});
