// Pintu masuk khusus Worker website (service binding, entrypoint "ShopApi"). Tidak punya alamat publik: hanya Worker di akun
// Cloudflare yang sama dan memakai binding ini yang bisa memanggilnya.
import { WorkerEntrypoint } from 'cloudflare:workers';
import { tenantStub } from './do-client.js';
import { licenseOf, licClaim, tenantFeatures } from './license.js';

const OPEN_PATHS = /^\/(config|catalog|top|quote|orders|lookup|gateway|tick)(\/|\?|$)/;
/** Tetap jalan walau fitur dimatikan admin: melacak, membayar, dan melepas pesanan yang sudah ada */
const ALWAYS = /^\/(orders\/[a-f0-9]{32}(\/|$)|lookup$|gateway$|tick$)/;

export class ShopApi extends WorkerEntrypoint {
    /** Hasil: { status, data }. path relatif terhadap /internal/shop */
    async call(tid, method, path, body) {
        const fail = (status, error, code) => ({ status, data: { error, code } });
        if (!OPEN_PATHS.test(path) || path.includes('..')) return fail(404, 'Tidak ditemukan', 'not_found');
        const tenant = await this.env.CORE.prepare('SELECT * FROM tenants WHERE id = ?').bind(Number(tid)).first();
        if (!tenant || !tenant.do_key) return fail(404, 'Toko belum terhubung', 'not_found');
        const lic = licenseOf(tenant, this.env);
        if (!ALWAYS.test(path) && (!tenantFeatures(tenant, this.env).webshop || !lic.writable)) return fail(409, 'Toko online sedang tutup', 'shop_closed');
        const res = await tenantStub(this.env, tenant.do_key).fetch(new Request('https://tenant/internal/shop' + path, {
            method,
            headers: { 'content-type': 'application/json', 'x-rp-ctx': JSON.stringify({ kind: 'system', tid: tenant.id, dk: tenant.do_key, lic: licClaim(lic) }) },
            body: body ? JSON.stringify(body) : undefined
        }));
        return { status: res.status, data: await res.json().catch(() => ({ error: 'Server POS tidak menjawab', code: 'bad_response' })) };
    }
}
