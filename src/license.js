import '../public/js/shared/features.js';

const DAY = 86400000;

/** Mode satu pemilik (ReLa POS - Buku & Cafe): SINGLE_OWNER = "1" di wrangler.jsonc. */
export const singleOwner = env => String(env.SINGLE_OWNER || '') === '1';

/**
 * Status lisensi tenant.
 * state: trial | active | grace | expired | suspended
 * writable: boleh membuat transaksi baru
 */
export function licenseOf(tenant, env, now = Date.now()) {
    // Edisi pemakaian sendiri (satu pemilik): tanpa masa langganan & batas outlet; hanya bisa dinonaktifkan manual
    if (singleOwner(env)) {
        if (tenant.status === 'suspended') return { state: 'suspended', plan: 'pro', writable: false, max_outlets: 999, until: 0 };
        return { state: 'active', plan: 'pro', writable: true, max_outlets: 999, until: Date.UTC(2099, 11, 31) };
    }
    const perPack = Number(env.OUTLETS_PER_PACK || 1); // langganan per outlet (kolom outlet_packs = jumlah outlet)
    const grace = Number(env.GRACE_DAYS || 3) * DAY;
    const packs = Number(tenant.outlet_packs || 0);
    const paidMax = Math.max(packs, 1) * perPack;
    const trialEnd = Number(tenant.trial_ends_at || 0);
    const paidEnd = Number(tenant.paid_until || 0);

    const plan = tenant.plan === 'basic' ? 'basic' : 'pro';
    if (tenant.status === 'suspended') return { state: 'suspended', plan, writable: false, max_outlets: packs ? paidMax : 1, until: paidEnd || trialEnd };
    if (paidEnd > now) return { state: 'active', plan, writable: true, max_outlets: paidMax, until: paidEnd };
    if (trialEnd > now) return { state: 'trial', plan, writable: true, max_outlets: packs ? paidMax : 1, until: trialEnd };
    const end = Math.max(paidEnd, trialEnd);
    if (now < end + grace) return { state: 'grace', plan, writable: true, max_outlets: packs ? paidMax : 1, until: end, grace_until: end + grace };
    return { state: 'expired', plan, writable: false, max_outlets: packs ? paidMax : 1, until: end };
}

/** Bentuk ringkas untuk disisipkan di token. */
export const licClaim = l => ({ s: l.state, p: l.plan, w: l.writable ? 1 : 0, mo: l.max_outlets, u: l.until });

/** Fitur yang berlaku untuk tenant (pengaturan manual superadmin + batas paket). */
export function tenantFeatures(tenant, env, now = Date.now()) {
    const lic = licenseOf(tenant, env, now);
    return globalThis.Features.effective(tenant.features, lic.plan, lic.state);
}
