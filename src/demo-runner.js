// Pemicu transaksi demo harian: dipanggil cron tiap jam & tombol Superadmin. Hanya usaha dengan tenants.demo_daily = 1.
import { tenantStub, callDO } from './do-client.js';
import { licenseOf, licClaim } from './license.js';

/** Tablet POS aktif pertama per outlet (dipakai sebagai "tablet demo"). */
async function demoDevices(env, tenantId) {
    const rows = (await env.CORE.prepare("SELECT id, outlet_id, name, code FROM devices WHERE tenant_id = ? AND type = 'pos' AND revoked_at IS NULL ORDER BY created_at").bind(tenantId).all()).results;
    const map = {};
    for (const d of rows) if (!map[d.outlet_id]) map[d.outlet_id] = { id: d.id, code: d.code, name: d.name };
    return map;
}

export async function runDemoTenant(env, t) {
    const devices = await demoDevices(env, t.id);
    return callDO(tenantStub(env, t.do_key), 'POST', '/internal/demo/tick', { devices, lic: licClaim(licenseOf(t, env)) }, { kind: 'system', tid: t.id, dk: t.do_key });
}

export async function configDemoTenant(env, t, enabled) {
    await env.CORE.prepare('UPDATE tenants SET demo_daily = ? WHERE id = ?').bind(enabled ? 1 : 0, t.id).run();
    return callDO(tenantStub(env, t.do_key), 'POST', '/internal/demo/config', { enabled: !!enabled }, { kind: 'system', tid: t.id, dk: t.do_key });
}

/** Cron tiap jam */
export async function demoHourly(env) {
    const rows = (await env.CORE.prepare("SELECT * FROM tenants WHERE demo_daily = 1 AND status != 'suspended'").all()).results;
    for (const t of rows) {
        try { await runDemoTenant(env, t); } catch (e) { console.error('demo harian gagal', t.id, e.message); }
    }
}
