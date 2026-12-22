// Entry point Worker: aset statis + API.
import '../public/js/shared/money.js';
import '../public/js/shared/order-ops.js';
import '../public/js/shared/pricing.js';
import { json, errorResponse, unauthorized, forbidden, notFound, HttpError } from './lib/http.js';
import { verifyJwt } from './lib/jwt.js';
import { authRouter, bearer } from './auth.js';
import { adminRouter } from './admin.js';
import { coreTenantRouter } from './core-tenant.js';
import { forwardToDO, doKeyOf } from './do-client.js';
import { handleAssist } from './assist.js';
import { logError, dailyMaintenance } from './monitor.js';
import { licenseOf, licClaim, tenantFeatures } from './license.js';
import { mediaKey, putMedia, MEDIA_CACHE } from './lib/media.js';

export { TenantDO } from './tenant/tenant-do.js';

/** Bangun konteks auth dari token user/perangkat (+ token staff opsional). */
async function authContext(env, token, staffToken) {
    if (!token) throw unauthorized();
    const payload = await verifyJwt(token, env.JWT_SECRET);
    if (payload.typ === 'user') {
        // Superadmin boleh tanpa usaha (akun dibuat lewat scripts/superadmin.mjs); selain itu wajib terhubung ke usaha
        if (!payload.tid && !payload.sa) throw forbidden('Akun ini tidak terhubung ke usaha mana pun');
        return { kind: 'user', tid: payload.tid || null, dk: payload.tid ? payload.dk || 'tenant:' + payload.tid : null, user_id: payload.sub, role: payload.role, name: payload.name, outlet_ids: payload.oids ?? null, sa: !!payload.sa, lic: payload.lic };
    }
    if (payload.typ === 'device') {
        const ctx = { kind: 'device', tid: payload.tid, dk: payload.dk || 'tenant:' + payload.tid, device_id: payload.sub, device_type: payload.dtype, device_code: payload.code, device_name: payload.name, outlet_id: payload.oid, outlet_ids: [payload.oid], lic: payload.lic, staff: null };
        if (staffToken) {
            const s = await verifyJwt(staffToken, env.JWT_SECRET, 'staff');
            if (s.tid !== ctx.tid || s.did !== ctx.device_id) throw unauthorized('Sesi staff tidak cocok dengan perangkat', 'staff_invalid');
            ctx.staff = { id: s.sub, name: s.name, role: s.role, perms: s.perms };
        }
        return ctx;
    }
    throw unauthorized('Jenis token salah', 'invalid_token');
}

/** Jalur data usaha butuh akun yang terhubung ke usaha (superadmin tanpa usaha hanya untuk panel admin). */
function tenantContext(a) {
    if (!a.tid) throw forbidden('Akun ini tidak terhubung ke usaha mana pun');
    return a;
}

async function handleApi(request, env, url, ctx) {
    const path = url.pathname.replace(/^\/api/, '');

    if (path === '/health') return json({ ok: true, app: env.APP_NAME, time: Date.now() });

    if (path.startsWith('/auth/')) {
        const m = authRouter.match(request.method, path.slice(5));
        if (!m) throw notFound('Endpoint tidak ditemukan');
        return m.handler(request, env, m.params);
    }

    if (path.startsWith('/admin/')) {
        const a = await authContext(env, bearer(request));
        if (!a.sa) throw forbidden('Khusus superadmin');
        const m = adminRouter.match(request.method, path.slice(6));
        if (!m) throw notFound('Endpoint tidak ditemukan');
        return m.handler(request, env, a, m.params);
    }

    // Asisten panduan (Gemini): status publik, pertanyaan wajib login akun atau perangkat
    if (path === '/assist') return handleAssist(request, env, async () => tenantContext(await authContext(env, bearer(request))));

    // File publik (foto menu) — id acak, tanpa auth agar bisa dipakai di <img>
    const file = path.match(/^\/f\/(\d+)\/([\w-]+)$/);
    if (file && request.method === 'GET') {
        // Utama: langsung dari R2 (tanpa membangunkan Durable Object). Domain gambar (MEDIA_URL) bahkan tidak lewat Worker.
        if (env.MEDIA) {
            const obj = await env.MEDIA.get(mediaKey(file[1], file[2]));
            if (obj) return new Response(obj.body, { headers: { 'content-type': (obj.httpMetadata && obj.httpMetadata.contentType) || 'image/webp', 'cache-control': MEDIA_CACHE, etag: obj.httpEtag } });
        }
        // Foto lama yang masih di penyimpanan tenant: layani, lalu salin ke R2 agar berikutnya tidak lewat tenant
        const res = await forwardToDO(env, request, `/files/${file[2]}`, { kind: 'public', tid: Number(file[1]), dk: await doKeyOf(env, file[1]) });
        if (!res.ok || !env.MEDIA) return res;
        const buf = await res.arrayBuffer();
        ctx.waitUntil(putMedia(env, file[1], file[2], res.headers.get('content-type') || 'image/webp', buf));
        return new Response(buf, res);
    }

    // Pesan mandiri (QR meja) — tanpa login. Kode rahasia meja dicek di Durable Object; di sini cek usaha, paket & fitur.
    const pub = path.match(/^\/public\/(\d{1,9})(\/[\w/-]*)$/);
    if (pub) {
        const tenant = await env.CORE.prepare('SELECT * FROM tenants WHERE id = ?').bind(Number(pub[1])).first();
        if (!tenant || !tenant.do_key) throw notFound('QR meja tidak dikenali. Minta bantuan pelayan.');
        if (!tenantFeatures(tenant, env).selforder) throw new HttpError(409, 'Pemesanan lewat QR sedang tidak tersedia. Silakan pesan ke kasir/pelayan.', 'feature_disabled');
        return forwardToDO(env, request, '/public' + pub[2], { kind: 'public', tid: tenant.id, dk: tenant.do_key, lic: licClaim(licenseOf(tenant, env)) });
    }

    // Realtime: token lewat query (browser tidak bisa set header WebSocket)
    if (path === '/ws') {
        if (request.headers.get('upgrade') !== 'websocket') throw new HttpError(426, 'Butuh WebSocket', 'upgrade_required');
        const a = tenantContext(await authContext(env, url.searchParams.get('token'), url.searchParams.get('staff')));
        return forwardToDO(env, request, '/ws', a);
    }

    if (path.startsWith('/t/')) {
        const a = tenantContext(await authContext(env, bearer(request), request.headers.get('x-staff-token')));
        const sub = path.slice(2);
        const core = coreTenantRouter.match(request.method, sub);
        if (core) {
            if (a.kind !== 'user') throw forbidden('Hanya untuk akun pemilik/manajer');
            return core.handler(request, env, a, core.params);
        }
        return forwardToDO(env, request, sub, a);
    }

    throw notFound('Endpoint tidak ditemukan');
}

export { ShopApi } from './shop-entry.js'; // jalur internal Worker website (service binding)

export default {
    async fetch(request, env, ctx) {
        const url = new URL(request.url);
        if (url.pathname === '/') return env.ASSETS.fetch(new Request(url.origin + '/index.html', request));
        if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
        let res, message;
        try {
            res = await handleApi(request, env, url, ctx);
        } catch (e) {
            res = errorResponse(e);
            message = e && e.message;
        }
        // Error server (termasuk dari Durable Object) dicatat untuk panel superadmin
        if (res.status >= 500 && res.status !== 503) ctx.waitUntil(logError(env, request, res.status, message || 'HTTP ' + res.status));
        if (res.status === 101) return res; // WebSocket
        const out = new Response(res.body, res);
        out.headers.set('X-Content-Type-Options', 'nosniff');
        out.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
        out.headers.set('Strict-Transport-Security', 'max-age=31536000');
        if (url.pathname.startsWith('/api/f/')) out.headers.set('Content-Security-Policy', "default-src 'none'; sandbox");
        return out;
    },

    // Cron harian (lihat "triggers" di wrangler.jsonc)
    async scheduled(event, env, ctx) {
        if (event.cron === '20 * * * *') { const { demoHourly } = await import('./demo-runner.js'); ctx.waitUntil(demoHourly(env)); return; }
        ctx.waitUntil(dailyMaintenance(env));
    }
};
