import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../public/js/shared/features.js';

const { Features } = globalThis;

test('pesan mandiri (QR meja): hanya paket Pro; trial semua fitur; bisa dimatikan superadmin', () => {
    assert.ok(Features.KEYS.includes('selforder'));
    assert.equal(Features.effective(null, 'pro', 'active').selforder, true);
    assert.equal(Features.effective(null, 'basic', 'active').selforder, false, 'Basic tidak termasuk');
    assert.equal(Features.effective(null, 'basic', 'trial').selforder, true, 'trial memakai semua fitur');
    assert.equal(Features.effective({ selforder: false }, 'pro', 'active').selforder, false, 'saklar superadmin');
    assert.equal(Features.effective('{"selforder":false}', 'pro', 'trial').selforder, false);
});

test('paket: harga per outlet, Basic tanpa KDS/Inventori/QR', () => {
    assert.deepEqual(Features.PLANS.basic.excludes.sort(), ['inventory', 'kds', 'selforder']);
    assert.equal(Features.price('basic', 3, 1), 300000);
    assert.equal(Features.price('pro', 2, 12), 4000000);
});
