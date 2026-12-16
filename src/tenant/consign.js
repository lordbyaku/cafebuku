// Mesin bagi hasil konsinyasi (fungsi murni, diuji di test/consign.test.js). Semua Rupiah integer, nol selisih:
// hak supplier dibulatkan, komisi toko = neto − hak supplier (jumlah keduanya selalu persis neto penjualan).

export const SCHEMES = {
    percent_revenue: { label: 'Bagi hasil % omzet', unit: '% untuk supplier' },
    fixed_fee: { label: 'Fee tetap toko per unit', unit: 'Rp per unit untuk toko' },
    net_price: { label: 'Harga titip nett', unit: 'Rp per unit untuk supplier' }
};

/**
 * cfg: { scheme, value, mode } — mode 'store' (bawaan): diskon ditanggung toko (hak supplier dari harga sebelum diskon);
 *      'proportional': diskon dibagi sesuai rasio (hak supplier dari harga setelah diskon). Skema harga titip nett selalu tetap.
 * line: { qty, gross (harga × qty sebelum diskon), net (setelah diskon item & bill, tanpa pajak) }
 */
export function consignShare(cfg, line) {
    const qty = Number(line.qty) || 0, gross = Math.round(Number(line.gross) || 0), net = Math.round(Number(line.net) || 0);
    const value = Number(cfg.value) || 0;
    const base = cfg.mode === 'proportional' ? net : gross;
    let supplier;
    if (cfg.scheme === 'fixed_fee') supplier = Math.max(0, base - Math.round(value * qty));
    else if (cfg.scheme === 'net_price') supplier = Math.round(value * qty);
    else supplier = Math.round(base * Math.min(100, Math.max(0, value)) / 100);
    return { supplier_share: supplier, store_commission: net - supplier };
}

/** Konfigurasi yang berlaku: override produk ?? bawaan supplier. */
export function consignConfig(product, supplier) {
    const scheme = product.consign_scheme && SCHEMES[product.consign_scheme] ? product.consign_scheme : (supplier && SCHEMES[supplier.consign_scheme] ? supplier.consign_scheme : 'percent_revenue');
    const value = product.consign_scheme && product.consign_value !== null && product.consign_value !== undefined ? Number(product.consign_value) : Number(supplier ? supplier.consign_value : 70);
    return { scheme, value, mode: supplier && supplier.discount_mode === 'proportional' ? 'proportional' : 'store' };
}
