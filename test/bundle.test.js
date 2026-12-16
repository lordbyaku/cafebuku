import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../public/js/shared/money.js';
import '../public/js/shared/order-ops.js';
import '../public/js/shared/bundle.js';

const { Bundle, OrderOps } = globalThis;
const paket = {
    id: 12, name: 'Paket Hemat', price: 40000,
    bundle: {
        items: [{ menu_id: 1, qty: 1, name: 'Burger', station: 'Dapur', category_id: 3 }, { menu_id: 2, qty: 2, name: 'Kentang', station: 'Dapur' }],
        choices: [{ name: 'Pilih minum', min: 1, max: 1, options: [{ id: 'oA', menu_id: 5, qty: 1, price: 0, name: 'Es Teh', station: 'Bar' }, { id: 'oB', menu_id: 6, qty: 1, price: 3000, name: 'Cola', station: 'Bar' }] }],
        days: [], start_time: '', end_time: '', start_date: '', end_date: '', outlet_ids: [], channels: []
    }
};
const outlet = { tz_offset_min: 420 };
const at = (iso) => Date.parse(iso) - 420 * 60000; // jam lokal WIB → epoch

test('groups: pilihan paket menjadi grup virtual ber-id negatif', () => {
    const g = Bundle.groups(paket);
    assert.equal(g.length, 1);
    assert.equal(g[0].id, -1201);
    assert.equal(g[0].min_select, 1);
    assert.deepEqual(g[0].options.map(o => [o.id, o.price, o.menu_id]), [['oA', 0, 5], ['oB', 3000, 6]]);
    assert.deepEqual(Bundle.groups({ id: 1 }), []);
});

test('components: isi tetap + pilihan terpilih dengan stasiun masing-masing', () => {
    const c = Bundle.components(paket, [{ option_id: 'oB' }]);
    assert.deepEqual(c.map(x => [x.menu_id, x.name, x.qty, x.station]), [[1, 'Burger', 1, 'Dapur'], [2, 'Kentang', 2, 'Dapur'], [6, 'Cola', 1, 'Bar']]);
    assert.equal(Bundle.stations(c), 'Dapur, Bar');
    assert.equal(Bundle.summary(c), 'Burger, 2× Kentang, Cola');
    assert.equal(Bundle.components(paket, [{ option_id: 'tidak-ada' }]).length, 2, 'pilihan tak dikenal diabaikan');
});

test('kitchenLines: item paket dipecah per isi (jumlah × qty paket), item biasa tetap', () => {
    const lines = Bundle.kitchenLines([
        { id: 'p1', name: 'Paket Hemat', qty: 2, note: 'pedas', bundle: Bundle.components(paket, [{ option_id: 'oA' }]) },
        { id: 'n1', name: 'Nasi', qty: 1, mods: [{ name: 'Telur' }], station: 'Dapur' }
    ]);
    assert.deepEqual(lines.map(l => [l.id, l.item_id || null, l.name, l.qty, l.station]), [
        ['p1:b0', 'p1', 'Burger', 2, 'Dapur'], ['p1:b1', 'p1', 'Kentang', 4, 'Dapur'], ['p1:b2', 'p1', 'Es Teh', 2, 'Bar'], ['n1', null, 'Nasi', 1, 'Dapur']
    ]);
    assert.deepEqual(lines[0].mods, ['Paket: Paket Hemat']);
    assert.equal(lines[1].per, 2);
    assert.equal(lines[0].note, 'pedas');
});

test('activeAt: hari, jam, tanggal & channel (zona waktu outlet)', () => {
    const b = { days: [1, 2, 3, 4, 5], start_time: '11:00', end_time: '14:00', start_date: '2026-10-01', end_date: '2026-10-31', channels: ['dine_in', 'take_away'] };
    assert.equal(Bundle.activeAt(b, outlet, 'dine_in', at('2026-10-20T12:00:00Z')), true, 'Selasa 12:00');
    assert.equal(Bundle.activeAt(b, outlet, 'dine_in', at('2026-10-20T15:00:00Z')), false, 'lewat jam');
    assert.equal(Bundle.activeAt(b, outlet, 'dine_in', at('2026-10-18T12:00:00Z')), false, 'Minggu');
    assert.equal(Bundle.activeAt(b, outlet, 'dine_in', at('2026-11-03T12:00:00Z')), false, 'lewat tanggal');
    assert.equal(Bundle.activeAt(b, outlet, 'gofood', at('2026-10-20T12:00:00Z')), false, 'channel lain');
    assert.equal(Bundle.activeAt({ days: [], channels: [] }, outlet, 'gofood', Date.now()), true, 'tanpa batas');
});

test('sanitizeItem: isi paket dibersihkan & dibatasi', () => {
    const it = OrderOps.sanitizeItem({ id: 'x1', name: 'Paket', qty: 1, price: 40000, bundle: [{ menu_id: '5', name: '<b>Es</b>'.repeat(40), qty: 500, station: 'Bar' }, { menu_id: -1, qty: 0 }] });
    assert.equal(it.bundle.length, 2);
    assert.equal(it.bundle[0].menu_id, 5);
    assert.equal(it.bundle[0].qty, 99);
    assert.equal(it.bundle[0].name.length, 120);
    assert.equal(it.bundle[1].menu_id, null);
    assert.equal(it.bundle[1].qty, 1);
    assert.equal('bundle' in OrderOps.sanitizeItem({ id: 'x2', name: 'Biasa', qty: 1, price: 1 }), false, 'item biasa tanpa kolom bundle');
});
