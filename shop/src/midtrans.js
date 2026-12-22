// Payment gateway Midtrans (Snap, halaman pembayaran di situs Midtrans). Aktif hanya bila secret MIDTRANS_SERVER_KEY terpasang
// DAN pemilik menyalakannya di Back Office → Toko Online → Pengaturan.
// Dokumentasi: https://docs.midtrans.com/docs/snap-snap-integration-guide
const live = env => env.MIDTRANS_PRODUCTION === '1';
// MIDTRANS_TEST_BASE hanya untuk uji lokal dengan server tiruan
const snapBase = env => env.MIDTRANS_TEST_BASE || (live(env) ? 'https://app.midtrans.com' : 'https://app.sandbox.midtrans.com');
const apiBase = env => env.MIDTRANS_TEST_BASE || (live(env) ? 'https://api.midtrans.com' : 'https://api.sandbox.midtrans.com');
const auth = env => 'Basic ' + btoa(env.MIDTRANS_SERVER_KEY + ':');

export const gatewayReady = env => !!env.MIDTRANS_SERVER_KEY;

export async function createPayment(env, order, site) {
    const res = await fetch(snapBase(env) + '/snap/v1/transactions', {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json', authorization: auth(env) },
        body: JSON.stringify({
            transaction_details: { order_id: order.doc_no, gross_amount: order.total },
            customer_details: { first_name: order.customer_name, phone: '+' + order.phone },
            credit_card: { secure: true },
            callbacks: { finish: `${site}/pesanan/${order.token}` },
            expiry: { unit: 'minutes', duration: Math.max(15, Math.floor((order.expires_at - Date.now()) / 60000)) }
        })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !/^https?:\/\//.test(data.redirect_url || '')) {
        console.error('Midtrans menolak pembuatan transaksi:', res.status, JSON.stringify(data.error_messages || data).slice(0, 300));
        throw Object.assign(new Error('Halaman pembayaran belum bisa dibuka. Coba lagi atau hubungi toko.'), { status: 502, code: 'gateway_error' });
    }
    return data.redirect_url;
}

async function sha512(s) {
    const b = await crypto.subtle.digest('SHA-512', new TextEncoder().encode(s));
    return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}
function same(a, b) {
    if (a.length !== b.length) return false;
    let d = 0;
    for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return d === 0;
}
export async function validSignature(env, n) {
    return same(String(n.signature_key || ''), await sha512(`${n.order_id}${n.status_code}${n.gross_amount}${env.MIDTRANS_SERVER_KEY}`));
}

/** Status sebenarnya langsung dari Midtrans (isi notifikasi tidak dipercaya begitu saja). null = belum lunas. */
export async function paidStatus(env, docNo) {
    const res = await fetch(`${apiBase(env)}/v2/${encodeURIComponent(docNo)}/status`, { headers: { accept: 'application/json', authorization: auth(env) } });
    const d = await res.json().catch(() => ({}));
    const ok = d.order_id === docNo && (d.transaction_status === 'settlement' || (d.transaction_status === 'capture' && d.fraud_status === 'accept'));
    return ok ? { amount: Math.round(Number(d.gross_amount)), ref: String(d.transaction_id || '') } : null;
}
