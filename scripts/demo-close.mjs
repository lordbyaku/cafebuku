// Rapikan tenant demo Burger Mantul: bayar order terbuka, tutup semua shift, cabut semua tablet demo.
// Setelah ini Tutup Hari bisa langsung dilakukan; buka shift lagi dari tablet sendiri bila perlu.
//
//   node scripts/demo-close.mjs <BASE_URL>
//
// Kredensial dibaca dari .demo-burger-mantul.md (dibuat scripts/demo-burger.mjs), tidak dicetak.
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const BASE = (process.argv.find(a => /^https?:\/\//.test(a)) || 'http://localhost:8787').replace(/\/$/, '');
const md = readFileSync('.demo-burger-mantul.md', 'utf8');
const rows = md.split('\n').filter(l => l.startsWith('|') && !l.startsWith('|---')).map(l => l.split('|').slice(1, -1).map(c => c.trim()));
const ownerRow = rows.find(r => r[0].startsWith('Pemilik'));
const staffRows = rows.filter(r => r.length === 4 && /^\d{4,6}$/.test(r[3])); // [outlet, nama, peran, PIN]

async function call(method, path, body, headers = {}) {
    const res = await fetch(BASE + '/api' + path, { method, headers: { 'content-type': 'application/json', ...headers }, body: body != null ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => ({}));
    if (res.status >= 400) throw new Error(`${method} ${path} → ${res.status} ${JSON.stringify(data).slice(0, 200)}`);
    return data;
}

const owner = await call('POST', '/auth/login', { email: ownerRow[1], password: ownerRow[2] });
const U = { authorization: 'Bearer ' + owner.access_token };
const meta = await call('GET', '/t/meta', null, U);
const staff = (await call('GET', '/t/staff', null, U)).items;
let paid = 0, closed = 0, revoked = 0;

for (const o of meta.outlets) {
    // 1. order terbuka → dibayar (QRIS, nominal pas) lewat tablet sementara dengan PIN manager outlet
    const open = (await call('GET', `/t/orders?outlet=${o.id}`, null, U)).items.filter(x => x.status === 'open');
    if (open.length) {
        const mgrRow = staffRows.find(r => r[0] === o.name && r[3].length === 6) || staffRows.find(r => r[0] === o.name);
        const mgr = staff.find(s => s.name === mgrRow[1]);
        const pc = await call('POST', '/t/pair-codes', { outlet_id: o.id, type: 'pos', name: 'Tutup-Demo' }, U);
        const dev = await call('POST', '/auth/pair', { code: pc.code });
        const D = { authorization: 'Bearer ' + dev.access_token };
        const sl = await call('POST', '/t/staff-login', { staff_id: mgr.id, pin: mgrRow[3] }, D);
        const S = { ...D, 'x-staff-token': sl.staff_token };
        for (const x of open) {
            const total = x.totals ? x.totals.total : x.total;
            const r = (await call('POST', '/t/ops', { ops: [{ op_id: randomUUID(), type: 'order.pay', order_id: x.id, payload: { payments: [{ method: 'qris', amount: total }] }, at: Date.now() }] }, S)).results[0];
            if (!r.ok) throw new Error(`Bayar ${x.order_no} gagal: ${r.code} ${r.error}`);
            paid++;
        }
    }
    // 1b. pesanan QR meja yang belum dikonfirmasi → ditolak (menahan tutup hari)
    const qr = await call('GET', `/t/self-orders?outlet=${o.id}`, null, U).catch(() => ({ items: [] }));
    for (const x of qr.items.filter(x => x.status === 'pending')) await call('POST', `/t/self-orders/${x.id}/reject`, { reason: 'Demo dirapikan' }, U);
    // 2. semua shift yang masih buka → ditutup dengan kas aktual = kas seharusnya
    const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
    const shifts = (await call('GET', `/t/reports/shifts?from=2000-01-01&to=${today}&outlets=${o.id}`, null, U)).items.filter(s => s.status === 'open');
    for (const s of shifts) {
        const live = (await call('GET', `/t/shifts/${encodeURIComponent(s.id)}`, null, U)).live || {};
        await call('POST', `/t/shifts/${encodeURIComponent(s.id)}/close`, { closing_cash: live.expected_cash || 0, note: 'Demo dirapikan (scripts/demo-close.mjs)' }, U);
        closed++;
    }
}
// 3. cabut semua tablet/layar demo (pasangkan perangkat sendiri bila ingin membuka kasir)
for (const d of (await call('GET', '/t/devices', null, U)).devices.filter(d => !d.revoked_at)) {
    await call('POST', `/t/devices/${d.id}/revoke`, undefined, U);
    revoked++;
}
console.log(`Selesai: ${paid} order dibayar, ${closed} shift ditutup, ${revoked} perangkat dicabut.`);
