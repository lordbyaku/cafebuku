// Panel superadmin: kelola tenant, paket & masa aktif (pengganti WEB APP MANAGEMENT).
import { Router, json, readJson, bad, notFound, HttpError } from './lib/http.js';
import { hashSecret, randomToken } from './lib/crypto.js';
import { licenseOf, tenantFeatures, licClaim } from './license.js';
import { addDays } from './lib/time.js';
import { tenantStub, callDO, doKeyOf } from './do-client.js';
import '../public/js/shared/features.js';
import { systemStatus, dailyMaintenance } from './monitor.js';
import { pick, isEmail } from './lib/validate.js';
import { MAX_KEYS, getSettings, saveSettings, encryptKey, hintOf, testKey, decryptText, KEY_PURPOSE } from './ai-keys.js';

const DAY = 86400000;

/** Kirim fitur yang berlaku (pengaturan + paket + status lisensi) ke penyimpanan tenant (penegak aturan). */
async function syncFeatures(env, tenant) {
    const feats = tenantFeatures(tenant, env);
    await callDO(tenantStub(env, tenant.do_key), 'POST', '/internal/features', { features: feats }, { kind: 'system', tid: tenant.id, dk: tenant.do_key });
    return feats;
}

/** Konteks admin untuk memanggil data usaha (bertindak setara pemilik + admin). */
async function adminCtx(env, a, id) {
    const t = await env.CORE.prepare('SELECT * FROM tenants WHERE id = ?').bind(Number(id)).first();
    if (!t) throw notFound();
    const lic = licenseOf(t, env);
    return { t, stub: tenantStub(env, t.do_key), ctx: { kind: 'user', tid: t.id, dk: t.do_key, user_id: a.user_id, role: 'owner', name: a.name || 'Admin', outlet_ids: null, sa: true, lic: licClaim(lic) } };
}

export const adminRouter = new Router()
    .on('GET', '/overview', async (req, env, a) => {
        const since = addDays(new Date().toISOString().slice(0, 10), -30);
        const [tenants, users, devices, stats] = await Promise.all([
            env.CORE.prepare('SELECT * FROM tenants ORDER BY created_at DESC').all(),
            env.CORE.prepare('SELECT tenant_id, COUNT(*) AS n FROM users GROUP BY tenant_id').all(),
            env.CORE.prepare('SELECT tenant_id, COUNT(*) AS n, SUM(CASE WHEN revoked_at IS NULL THEN 1 ELSE 0 END) AS active FROM devices GROUP BY tenant_id').all(),
            env.CORE.prepare('SELECT tenant_id, SUM(trx) AS trx, SUM(sales) AS sales, MAX(outlets) AS outlets, MAX(date) AS last_date FROM tenant_stats WHERE date >= ? GROUP BY tenant_id').bind(since).all()
        ]);
        const by = (rows, k = 'tenant_id') => Object.fromEntries(rows.results.map(r => [r[k], r]));
        const u = by(users), d = by(devices), s = by(stats);
        const owners = await env.CORE.prepare("SELECT tenant_id, email, name FROM users WHERE role = 'owner'").all();
        const o = by(owners);
        const list = tenants.results.map(t => ({
            ...t, license: licenseOf(t, env), owner: o[t.id] || null, features: tenantFeatures(t, env), features_manual: globalThis.Features.resolve(t.features),
            users: u[t.id]?.n || 0, devices: d[t.id]?.active || 0,
            trx_30d: s[t.id]?.trx || 0, sales_30d: s[t.id]?.sales || 0, outlets: s[t.id]?.outlets || 0, last_stat: s[t.id]?.last_date || null
        }));
        await Promise.all(list.map(async t => {
            try { const { stub, ctx } = await adminCtx(env, a, t.id); t.outlets_active = (await callDO(stub, 'GET', '/outlets', null, ctx)).items.filter(o => o.is_active).length; }
            catch { t.outlets_active = null; }
        }));
        const count = st => list.filter(t => t.license.state === st).length;
        return json({
            summary: { tenants: list.length, trial: count('trial'), active: count('active'), grace: count('grace'), expired: count('expired'), suspended: count('suspended'), trx_30d: list.reduce((a, t) => a + t.trx_30d, 0), sales_30d: list.reduce((a, t) => a + t.sales_30d, 0) },
            tenants: list
        });
    })
    // ---- Tambah usaha (tenant) baru: akun pemilik dibuat dengan password sementara (diganti pemilik setelah login)
    .on('POST', '/tenants', async (req, env, a) => {
        const d = pick(await readJson(req, 10000), {
            business_name: { type: 'str', required: true, max: 80, label: 'Nama usaha' },
            owner_name: { type: 'str', required: true, max: 80, label: 'Nama pemilik' },
            email: { type: 'str', required: true, max: 120, label: 'Email pemilik' },
            phone: { type: 'str', max: 30, default: '' },
            outlet_name: { type: 'str', max: 80, default: 'Toko Utama' },
            has_books: { type: 'bool', default: true },
            has_cafe: { type: 'bool', default: true }
        });
        const email = d.email.trim().toLowerCase();
        if (!isEmail(email)) throw bad('Format email tidak valid');
        if (!d.has_books && !d.has_cafe) throw bad('Pilih minimal satu departemen untuk outlet pertama');
        if (await env.CORE.prepare('SELECT id FROM users WHERE email = ?').bind(email).first()) throw bad('Email sudah dipakai akun lain', 'email_taken');
        const now = Date.now();
        const t = await env.CORE.prepare("INSERT INTO tenants (name, phone, status, trial_ends_at, outlet_packs, created_at, do_key) VALUES (?, ?, 'active', ?, 0, ?, ?) RETURNING *")
            .bind(d.business_name, d.phone, now, now, 'tenant:' + randomToken(18)).first();
        const temp = randomToken(8);
        const user = await env.CORE.prepare("INSERT INTO users (email, password_hash, name, tenant_id, role, created_at) VALUES (?, ?, ?, ?, 'owner', ?) RETURNING id")
            .bind(email, await hashSecret(temp, Number(env.PBKDF2_ITERATIONS || 60000)), d.owner_name, t.id, now).first();
        await env.CORE.prepare('UPDATE tenants SET owner_user_id = ? WHERE id = ?').bind(user.id, t.id).run();
        await env.CORE.prepare('INSERT INTO subscription_logs (tenant_id, action, detail, by_user, created_at) VALUES (?, ?, ?, ?, ?)')
            .bind(t.id, 'create', `Usaha dibuat admin; pemilik ${d.owner_name} <${email}>`, a.user_id, now).run();
        await callDO(tenantStub(env, t.do_key), 'POST', '/internal/init', { tenant_id: t.id, business_name: d.business_name, outlet_name: d.outlet_name, phone: d.phone }, { kind: 'system', tid: t.id, dk: t.do_key });
        // Departemen outlet pertama sesuai pilihan admin (bawaan penyiapan: buku + kafe)
        if (!d.has_books || !d.has_cafe) {
            const { stub, ctx } = await adminCtx(env, a, t.id);
            const o = (await callDO(stub, 'GET', '/outlets', null, ctx)).items[0];
            if (o) await callDO(stub, 'PATCH', '/outlets/' + o.id, { has_books: !!d.has_books, has_cafe: !!d.has_cafe }, ctx);
        }
        return json({ ok: true, tenant: { id: t.id, name: t.name }, owner_email: email, temp_password: temp }, 201);
    })
    // ---- Ubah data usaha: nama, telepon, pemilik (nama/email), aktif/nonaktif
    .on('PATCH', '/tenants/:id', async (req, env, a, p) => {
        const t = await env.CORE.prepare('SELECT * FROM tenants WHERE id = ?').bind(Number(p.id)).first();
        if (!t) throw notFound();
        const d = pick(await readJson(req, 10000), {
            name: { type: 'str', max: 80, label: 'Nama usaha' },
            phone: { type: 'str', max: 30 },
            owner_name: { type: 'str', max: 80, label: 'Nama pemilik' },
            owner_email: { type: 'str', max: 120, label: 'Email pemilik' },
            active: { type: 'bool' }
        }, { partial: true });
        const notes = [], now = Date.now();
        if (d.name !== undefined) {
            if (!d.name.trim()) throw bad('Nama usaha wajib diisi');
            if (d.name !== t.name) notes.push(`Nama usaha: ${t.name} → ${d.name}`);
        }
        const owner = t.owner_user_id ? await env.CORE.prepare('SELECT * FROM users WHERE id = ?').bind(t.owner_user_id).first()
            : await env.CORE.prepare("SELECT * FROM users WHERE tenant_id = ? AND role = 'owner' ORDER BY id LIMIT 1").bind(t.id).first();
        let email = null;
        if (d.owner_email !== undefined && owner) {
            email = d.owner_email.trim().toLowerCase();
            if (!isEmail(email)) throw bad('Format email tidak valid');
            if (email === owner.email) email = null;
            else if (await env.CORE.prepare('SELECT id FROM users WHERE email = ? AND id != ?').bind(email, owner.id).first()) throw bad('Email sudah dipakai akun lain', 'email_taken');
        }
        if (d.owner_name !== undefined && !d.owner_name.trim()) throw bad('Nama pemilik wajib diisi');
        const stmts = [];
        if (d.name !== undefined || d.phone !== undefined) stmts.push(env.CORE.prepare('UPDATE tenants SET name = ?, phone = ? WHERE id = ?').bind(d.name ?? t.name, d.phone ?? t.phone, t.id));
        if (d.phone !== undefined && d.phone !== (t.phone || '')) notes.push('Telepon diubah');
        if (owner && (d.owner_name !== undefined || email)) {
            stmts.push(env.CORE.prepare('UPDATE users SET name = ?, email = ? WHERE id = ?').bind(d.owner_name ?? owner.name, email || owner.email, owner.id));
            if (d.owner_name !== undefined && d.owner_name !== owner.name) notes.push(`Nama pemilik: ${owner.name} → ${d.owner_name}`);
            if (email) {
                notes.push(`Email pemilik: ${owner.email} → ${email}`);
                stmts.push(env.CORE.prepare('UPDATE refresh_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').bind(now, owner.id)); // login ulang dengan email baru
            }
        }
        if (d.active !== undefined) d.active = !!d.active; // pick() → 1/0
        if (d.active !== undefined && d.active !== (t.status !== 'suspended')) {
            stmts.push(env.CORE.prepare('UPDATE tenants SET status = ? WHERE id = ?').bind(d.active ? 'active' : 'suspended', t.id));
            notes.push(d.active ? 'Usaha diaktifkan kembali' : 'Usaha dinonaktifkan');
        }
        if (!stmts.length) return json({ ok: true, changed: false });
        stmts.push(env.CORE.prepare('INSERT INTO subscription_logs (tenant_id, action, detail, by_user, created_at) VALUES (?, ?, ?, ?, ?)').bind(t.id, 'edit', notes.join('; ') || 'Data usaha diubah', a.user_id, now));
        await env.CORE.batch(stmts);
        if (d.name !== undefined && d.name !== t.name) await callDO(tenantStub(env, t.do_key), 'POST', '/internal/tenant-name', { name: d.name }, { kind: 'system', tid: t.id, dk: t.do_key });
        if (d.active !== undefined && d.active !== (t.status !== 'suspended')) await syncFeatures(env, await env.CORE.prepare('SELECT * FROM tenants WHERE id = ?').bind(t.id).first());
        return json({ ok: true, changed: true });
    })
    .on('GET', '/tenants/:id', async (req, env, a, p) => {
        const t = await env.CORE.prepare('SELECT * FROM tenants WHERE id = ?').bind(p.id).first();
        if (!t) throw notFound();
        const [users, devices, logs, stats] = await Promise.all([
            env.CORE.prepare('SELECT id, email, name, role, is_active, last_login_at FROM users WHERE tenant_id = ?').bind(t.id).all(),
            env.CORE.prepare('SELECT id, outlet_id, name, type, code, revoked_at, last_seen_at FROM devices WHERE tenant_id = ?').bind(t.id).all(),
            env.CORE.prepare('SELECT * FROM subscription_logs WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 50').bind(t.id).all(),
            env.CORE.prepare('SELECT * FROM tenant_stats WHERE tenant_id = ? ORDER BY date DESC LIMIT 30').bind(t.id).all()
        ]);
        return json({ tenant: { ...t, license: licenseOf(t, env), features: tenantFeatures(t, env), features_manual: globalThis.Features.resolve(t.features) }, users: users.results, devices: devices.results, logs: logs.results, stats: stats.results });
    })
    // Usaha demo: transaksi demo harian otomatis (cron tiap jam) + isi sampai sekarang
    .on('GET', '/tenants/:id/demo', async (req, env, a, p) => {
        const t = await env.CORE.prepare('SELECT * FROM tenants WHERE id = ?').bind(Number(p.id)).first();
        if (!t) throw notFound();
        const state = await callDO(tenantStub(env, t.do_key), 'GET', '/internal/demo', null, { kind: 'system', tid: t.id, dk: t.do_key });
        return json({ enabled: !!t.demo_daily, state });
    })
    .on('PUT', '/tenants/:id/demo', async (req, env, a, p) => {
        const t = await env.CORE.prepare('SELECT * FROM tenants WHERE id = ?').bind(Number(p.id)).first();
        if (!t) throw notFound();
        const { enabled } = await readJson(req);
        const { configDemoTenant } = await import('./demo-runner.js');
        const state = await configDemoTenant(env, t, !!enabled);
        await env.CORE.prepare('INSERT INTO subscription_logs (tenant_id, action, detail, by_user, created_at) VALUES (?, ?, ?, ?, ?)').bind(t.id, 'demo_daily', enabled ? 'Transaksi demo harian diaktifkan' : 'Transaksi demo harian dimatikan', a.user_id, Date.now()).run();
        return json({ enabled: !!enabled, state });
    })
    .on('POST', '/tenants/:id/demo/run', async (req, env, a, p) => {
        const t = await env.CORE.prepare('SELECT * FROM tenants WHERE id = ?').bind(Number(p.id)).first();
        if (!t) throw notFound();
        if (!t.demo_daily) throw bad('Aktifkan dulu "Transaksi demo harian" untuk usaha ini');
        const { runDemoTenant } = await import('./demo-runner.js');
        const r = await runDemoTenant(env, t);
        await callDO(tenantStub(env, t.do_key), 'POST', '/internal/push-stats', {}, { kind: 'system', tid: t.id, dk: t.do_key }).catch(() => { });
        return json(r);
    })
    .on('POST', '/tenants/:id/subscription', async (req, env, a, p) => {
        const body = await readJson(req);
        const t = await env.CORE.prepare('SELECT * FROM tenants WHERE id = ?').bind(p.id).first();
        if (!t) throw notFound();
        const now = Date.now();
        let { status, paid_until, outlet_packs, trial_ends_at, plan } = t;
        const notes = [];
        const P = globalThis.Features.PLANS;
        if (body.plan !== undefined) {
            if (!P[body.plan]) throw bad('Paket tidak dikenal');
            if (body.plan !== plan) notes.push(`Paket ${P[plan] ? P[plan].label : plan} → ${P[body.plan].label}`);
            plan = body.plan;
        }
        if (body.action === 'plan') {
            if (body.plan === undefined) throw bad('Pilih paket');
        } else if (body.action === 'extend') {
            const months = Math.round(Number(body.months || 1));
            if (months < 1 || months > 36) throw bad('Jumlah bulan 1–36');
            const from = Math.max(paid_until || 0, now);
            const d = new Date(from); d.setUTCMonth(d.getUTCMonth() + months);
            paid_until = d.getTime(); status = 'active';
            if (body.packs) outlet_packs = Math.max(1, Math.round(Number(body.packs)));
            if (!outlet_packs) outlet_packs = 1;
            const amount = globalThis.Features.price(plan, outlet_packs, months);
            notes.push(`Perpanjang ${months} bulan s/d ${new Date(paid_until).toISOString().slice(0, 10)}, ${outlet_packs} outlet ${P[plan].label} (Rp ${amount.toLocaleString('id-ID')})`);
        } else if (body.action === 'packs') {
            outlet_packs = Math.max(0, Math.round(Number(body.packs)));
            notes.push(`Jumlah outlet berlangganan → ${outlet_packs}`);
        } else if (body.action === 'extend_trial') {
            const days = Math.round(Number(body.days || 7));
            trial_ends_at = Math.max(trial_ends_at, now) + days * DAY;
            notes.push(`Trial +${days} hari s/d ${new Date(trial_ends_at).toISOString().slice(0, 10)}`);
        } else if (body.action === 'suspend') {
            status = 'suspended'; notes.push('Suspend: ' + String(body.reason || '-').slice(0, 120));
        } else if (body.action === 'unsuspend') {
            status = paid_until && paid_until > now ? 'active' : 'trial'; notes.push('Aktifkan kembali');
        } else throw bad('Aksi tidak dikenal');

        await env.CORE.batch([
            env.CORE.prepare('UPDATE tenants SET status = ?, paid_until = ?, outlet_packs = ?, trial_ends_at = ?, plan = ? WHERE id = ?').bind(status, paid_until, outlet_packs, trial_ends_at, plan, t.id),
            env.CORE.prepare('INSERT INTO subscription_logs (tenant_id, action, detail, by_user, created_at) VALUES (?, ?, ?, ?, ?)').bind(t.id, body.action, notes.join('; ') || 'Tanpa perubahan', a.user_id, now)
        ]);
        const nt = await env.CORE.prepare('SELECT * FROM tenants WHERE id = ?').bind(t.id).first();
        // Paket/status berubah → fitur yang berlaku di tenant ikut berubah
        const feats = await syncFeatures(env, nt);
        return json({ tenant: { ...nt, license: licenseOf(nt, env), features: feats } });
    })
    .on('PUT', '/tenants/:id/features', async (req, env, a, p) => {
        const F = globalThis.Features;
        const t = await env.CORE.prepare('SELECT * FROM tenants WHERE id = ?').bind(p.id).first();
        if (!t) throw notFound();
        const body = await readJson(req, 10000);
        const before = F.resolve(t.features);
        const next = F.resolve({ ...before, ...F.sanitize(body.features) });
        const lic = licenseOf(t, env);
        // Meminta fitur yang tidak termasuk paket → tolak dengan jelas (bukan diam-diam tidak berubah)
        const asked = F.sanitize(body.features);
        const blocked = F.planOf(lic.plan).excludes.filter(k => asked[k] === true);
        if (blocked.length && lic.state !== 'trial') throw bad(`${blocked.map(k => F.LIST.find(f => f.key === k).label).join(' & ')} hanya tersedia di paket Pro. Ubah paket tenant ke Pro terlebih dahulu.`, 'plan_required');
        const changes = F.LIST.filter(f => before[f.key] !== next[f.key]).map(f => `${f.label} ${next[f.key] ? 'aktif' : 'nonaktif'}`);
        if (!changes.length) return json({ features: tenantFeatures(t, env) });
        // D1 = sumber kebenaran (pengaturan manual); hanya yang dimatikan disimpan → fitur baru otomatis aktif
        const stored = Object.fromEntries(F.KEYS.filter(k => !next[k]).map(k => [k, false]));
        const nt = { ...t, features: Object.keys(stored).length ? JSON.stringify(stored) : null };
        await env.CORE.batch([
            env.CORE.prepare('UPDATE tenants SET features = ? WHERE id = ?').bind(nt.features, t.id),
            env.CORE.prepare('INSERT INTO subscription_logs (tenant_id, action, detail, by_user, created_at) VALUES (?, ?, ?, ?, ?)').bind(t.id, 'features', 'Fitur: ' + changes.join(', '), a.user_id, Date.now())
        ]);
        return json({ features: await syncFeatures(env, nt) });
    })
    // Outlet usaha: hanya admin yang membuat outlet baru & mengaktifkan/menonaktifkan outlet
    .on('GET', '/tenants/:id/outlets', async (req, env, a, p) => {
        const { stub, ctx } = await adminCtx(env, a, p.id);
        return json(await callDO(stub, 'GET', '/outlets', null, ctx));
    })
    .on('POST', '/tenants/:id/outlets', async (req, env, a, p) => {
        const { stub, ctx, t } = await adminCtx(env, a, p.id);
        const b = await readJson(req, 10000);
        const r = await callDO(stub, 'POST', '/outlets', { name: b.name, code: b.code, address: b.address, phone: b.phone, has_books: !!b.has_books, has_cafe: !!b.has_cafe, tax_rate: b.has_cafe ? 10 : 0, service_rate: 0, retail_tax_rate: 0 }, ctx);
        await env.CORE.prepare('INSERT INTO subscription_logs (tenant_id, action, detail, by_user, created_at) VALUES (?, ?, ?, ?, ?)').bind(t.id, 'outlet', 'Outlet baru: ' + r.item.name, a.user_id, Date.now()).run();
        return json(r, 201);
    })
    .on('PATCH', '/tenants/:id/outlets/:oid', async (req, env, a, p) => {
        const { stub, ctx, t } = await adminCtx(env, a, p.id);
        const b = await readJson(req, 10000);
        if (typeof b.is_active !== 'boolean') throw bad('is_active wajib true/false');
        const r = await callDO(stub, 'PATCH', '/outlets/' + Number(p.oid), { is_active: b.is_active }, ctx);
        await env.CORE.prepare('INSERT INTO subscription_logs (tenant_id, action, detail, by_user, created_at) VALUES (?, ?, ?, ?, ?)').bind(t.id, 'outlet', `Outlet ${r.item.name} ${b.is_active ? 'diaktifkan' : 'dinonaktifkan'}`, a.user_id, Date.now()).run();
        return json(r);
    })
    .on('GET', '/tenants/:id/backups', async (req, env, a, p) => {
        if (!env.BACKUP) return json({ enabled: false, items: [] });
        const list = await env.BACKUP.list({ prefix: `tenant-${Number(p.id)}/` });
        return json({ enabled: true, items: list.objects.map(o => ({ key: o.key, size: o.size, uploaded: o.uploaded.getTime() })).sort((x, y) => y.uploaded - x.uploaded) });
    })
    .on('POST', '/tenants/:id/backup', async (req, env, a, p) => {
        const dk = await doKeyOf(env, p.id);
        return json(await callDO(tenantStub(env, dk), 'POST', '/internal/backup', {}, { kind: 'system', tid: Number(p.id), dk }));
    })
    // Pindahkan foto menu lama (SQLite tenant) ke R2 untuk semua usaha sekaligus (biasanya otomatis tiap malam)
    .on('POST', '/media-migrate', async (req, env) => {
        if (!env.MEDIA) throw new HttpError(503, 'Bucket foto (R2 MEDIA) belum dipasang', 'media_disabled');
        const { results } = await env.CORE.prepare('SELECT id, do_key FROM tenants WHERE do_key IS NOT NULL').all();
        let moved = 0, left = 0;
        for (const tn of results) {
            const r = await callDO(tenantStub(env, tn.do_key), 'POST', '/internal/media-migrate', {}, { kind: 'system', tid: tn.id, dk: tn.do_key });
            moved += r.moved; left += r.left;
        }
        return json({ tenants: results.length, moved, left });
    })
    .on('POST', '/tenants/:id/restore', async (req, env, a, p) => {
        if (!env.BACKUP) throw new HttpError(503, 'Penyimpanan backup (R2) belum diaktifkan', 'backup_disabled');
        const body = await readJson(req, 10000);
        const t = await env.CORE.prepare('SELECT id, name, do_key FROM tenants WHERE id = ?').bind(p.id).first();
        if (!t) throw notFound();
        if (String(body.confirm || '').trim() !== t.name) throw bad('Ketik nama usaha persis untuk konfirmasi pemulihan');
        const key = String(body.key || '');
        if (!key.startsWith(`tenant-${t.id}/`)) throw bad('Backup bukan milik tenant ini');
        const obj = await env.BACKUP.get(key);
        if (!obj) throw notFound('Berkas backup tidak ditemukan');
        // Simpan keadaan sekarang dulu, supaya pemulihan bisa dibatalkan
        const ctx = { kind: 'system', tid: t.id, dk: t.do_key };
        const stub = tenantStub(env, t.do_key);
        const safety = `tenant-${t.id}/sebelum-pulih-${new Date().toISOString().replace(/[:.]/g, '-')}.ndjson`;
        await callDO(stub, 'POST', '/internal/backup', { key: safety }, ctx);
        const res = await stub.fetch(new Request('https://tenant/internal/restore', { method: 'POST', headers: { 'content-type': 'application/json', 'x-rp-ctx': JSON.stringify(ctx) }, body: obj.body }));
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new HttpError(res.status, data.error || 'Pemulihan gagal', data.code || 'restore_failed');
        await env.CORE.prepare('INSERT INTO subscription_logs (tenant_id, action, detail, by_user, created_at) VALUES (?, ?, ?, ?, ?)')
            .bind(t.id, 'restore', `Pulihkan dari ${key} (cadangan sebelum pulih: ${safety})`, a.user_id, Date.now()).run();
        return json({ ok: true, counts: data.counts, safety });
    })
    .on('GET', '/system', (req, env) => systemStatus(env))
    .on('POST', '/system/maintenance', async (req, env) => json(await dailyMaintenance(env)))
    .on('POST', '/tenants/:id/refresh-stats', async (req, env, a, p) => {
        const dk = await doKeyOf(env, p.id);
        await callDO(tenantStub(env, dk), 'POST', '/internal/push-stats', {}, { kind: 'system', tid: Number(p.id), dk });
        return json({ ok: true });
    })
    .on('POST', '/users/:id/reset-password', async (req, env, a, p) => {
        const u = await env.CORE.prepare('SELECT id FROM users WHERE id = ?').bind(p.id).first();
        if (!u) throw notFound();
        const temp = randomToken(6);
        await env.CORE.batch([
            env.CORE.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(await hashSecret(temp, Number(env.PBKDF2_ITERATIONS || 60000)), u.id),
            env.CORE.prepare('UPDATE refresh_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').bind(Date.now(), u.id)
        ]);
        return json({ ok: true, temp_password: temp });
    })
    // ---- Asisten AI: API key Gemini (round robin) & pengaturan ----
    .on('GET', '/ai', async (req, env) => {
        const keys = (await env.CORE.prepare('SELECT id, label, key_hint, is_active, uses, fails, last_used_at, last_ok_at, last_error, last_error_at, cooldown_until, created_at FROM ai_keys ORDER BY id').all()).results;
        const usage = await env.CORE.prepare("SELECT count, window_start FROM login_attempts WHERE key = 'ai:all'").first();
        const live = usage && Date.now() - usage.window_start < 86400000;
        return json({ keys, max: MAX_KEYS, env_key: !!env.GEMINI_API_KEY, settings: await getSettings(env), usage: { count: live ? usage.count : 0, since: live ? usage.window_start : null } });
    })
    .on('POST', '/ai/keys', async (req, env) => {
        const body = await readJson(req, 10000);
        const key = String(body.key || '').trim();
        const label = String(body.label || '').trim().slice(0, 60) || 'Kunci';
        // format lama "AIza…" & format baru "AQ.…"
        if (!/^[\w.-]{20,300}$/.test(key)) throw bad('Format API key tidak valid', 'key_invalid');
        const rows = (await env.CORE.prepare('SELECT key_enc FROM ai_keys').all()).results;
        if (rows.length >= MAX_KEYS) throw bad(`Maksimal ${MAX_KEYS} API key. Hapus salah satu dulu.`, 'key_limit');
        for (const r of rows) {
            const k = await decryptText(r.key_enc, env.JWT_SECRET, KEY_PURPOSE).catch(() => null);
            if (k === key) throw bad('API key ini sudah terdaftar', 'key_duplicate');
        }
        const test = await testKey(env, key);
        if (!test.ok && /ditolak Google/.test(test.error || '')) throw bad(test.error, 'key_rejected');
        const now = Date.now();
        const row = await env.CORE.prepare('INSERT INTO ai_keys (label, key_enc, key_hint, created_at, last_ok_at, last_error, last_error_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id')
            .bind(label, await encryptKey(env, key), hintOf(key), now, test.ok ? now : null, test.ok ? null : test.error, test.ok ? null : now).first();
        return json({ id: row.id, test }, 201);
    })
    .on('PATCH', '/ai/keys/:id', async (req, env, a, p) => {
        const body = await readJson(req, 10000);
        const k = await env.CORE.prepare('SELECT id FROM ai_keys WHERE id = ?').bind(p.id).first();
        if (!k) throw notFound();
        if (body.label !== undefined) await env.CORE.prepare('UPDATE ai_keys SET label = ? WHERE id = ?').bind(String(body.label).trim().slice(0, 60) || 'Kunci', k.id).run();
        if (body.is_active !== undefined) await env.CORE.prepare('UPDATE ai_keys SET is_active = ? WHERE id = ?').bind(body.is_active ? 1 : 0, k.id).run();
        if (body.reset) await env.CORE.prepare('UPDATE ai_keys SET cooldown_until = NULL, last_error = NULL, last_error_at = NULL WHERE id = ?').bind(k.id).run();
        return json({ ok: true });
    })
    .on('DELETE', '/ai/keys/:id', async (req, env, a, p) => {
        await env.CORE.prepare('DELETE FROM ai_keys WHERE id = ?').bind(p.id).run();
        return json({ ok: true });
    })
    .on('POST', '/ai/keys/:id/test', async (req, env, a, p) => {
        const k = await env.CORE.prepare('SELECT key_enc FROM ai_keys WHERE id = ?').bind(p.id).first();
        if (!k) throw notFound();
        const key = await decryptText(k.key_enc, env.JWT_SECRET, KEY_PURPOSE).catch(() => null);
        if (!key) throw bad('Kunci tidak bisa dibuka (JWT_SECRET berubah?). Hapus lalu masukkan ulang.', 'key_unreadable');
        const test = await testKey(env, key);
        const now = Date.now();
        if (test.ok) await env.CORE.prepare('UPDATE ai_keys SET last_ok_at = ?, last_error = NULL, cooldown_until = NULL WHERE id = ?').bind(now, p.id).run();
        else await env.CORE.prepare('UPDATE ai_keys SET last_error = ?, last_error_at = ?, cooldown_until = ? WHERE id = ?').bind(test.error, now, test.cooldown ? now + test.cooldown : null, p.id).run();
        return json(test);
    })
    .on('PUT', '/ai/settings', async (req, env) => {
        const body = await readJson(req, 10000);
        const model = String(body.model || '').trim();
        const tenantDaily = Math.round(Number(body.tenant_daily)), dailyLimit = Math.round(Number(body.daily_limit));
        if (!/^[\w.-]{3,80}$/.test(model)) throw bad('Nama model tidak valid');
        if (!(tenantDaily >= 0 && tenantDaily <= 100000) || !(dailyLimit >= 0 && dailyLimit <= 1000000)) throw bad('Batas harian tidak valid');
        await saveSettings(env, { ai_model: model, ai_tenant_daily: tenantDaily, ai_daily_limit: dailyLimit });
        return json({ settings: await getSettings(env) });
    });
