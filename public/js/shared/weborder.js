// Pesanan website: label status & pesan WhatsApp — dipakai Back Office dan tablet kasir.
(function (root) {
    const ST = {
        waiting: ['Belum dibayar', 'bg-stone-100 text-stone-600'], verifying: ['Cek bukti transfer', 'bg-amber-50 text-amber-700'], paid: ['Perlu disiapkan', 'bg-sky-50 text-sky-700'],
        packing: ['Sedang disiapkan', 'bg-sky-50 text-sky-700'], ready: ['Siap diambil', 'bg-violet-50 text-violet-700'], shipped: ['Dikirim', 'bg-violet-50 text-violet-700'],
        done: ['Selesai', 'bg-emerald-50 text-emerald-700'], cancelled: ['Dibatalkan', 'bg-red-50 text-red-600'], expired: ['Tidak dibayar', 'bg-stone-100 text-stone-500'], refunded: ['Dikembalikan', 'bg-red-50 text-red-600']
    };
    const PAY = { transfer: 'Transfer bank', gateway: 'Pembayaran online' };
    const badge = s => `<span class="badge whitespace-nowrap ${(ST[s] || ['', ''])[1]}">${(ST[s] || [s])[0]}</span>`;
    const address = o => (o.address ? `${o.address.street}, ${o.address.district}, ${o.address.city}, ${o.address.province} ${o.address.postal}` : '');
    function waText(o, shop) {
        const hi = `Halo ${o.customer_name}, ini ${shop}. Pesanan ${o.doc_no}`;
        const t = {
            waiting: `${hi} sebesar ${rp(o.total)} belum kami terima pembayarannya. Jika sudah transfer, mohon kirim buktinya di halaman pesanan ya.`,
            verifying: `${hi}: bukti transfernya sedang kami cek.`,
            paid: `${hi}: pembayaran ${rp(o.total)} sudah kami terima. Bukunya segera kami siapkan. Terima kasih!`,
            packing: `${hi} sedang kami siapkan.`,
            ready: `${hi} sudah siap diambil di toko. Tunjukkan nomor pesanan ini ke kasir ya. Terima kasih!`,
            shipped: `${hi} sudah kami kirim lewat ${o.courier}${o.resi ? ` dengan nomor resi ${o.resi}` : ''}. Terima kasih!`,
            refunded: `${hi} sudah kami batalkan dan uangnya kami kembalikan.${o.cancel_reason ? ` Alasan: ${o.cancel_reason}.` : ''}`,
            cancelled: `${hi} dibatalkan.${o.cancel_reason ? ` Alasan: ${o.cancel_reason}.` : ''}`
        }[o.status] || hi;
        return `https://wa.me/${encodeURIComponent(o.phone)}?text=${encodeURIComponent(t)}`;
    }
    /** Langkah berikutnya yang wajar untuk staf: [status, label, ikon] */
    const next = o => ({
        paid: ['packing', 'Mulai siapkan', 'fa-box-open'],
        packing: o.delivery === 'ship' ? ['shipped', 'Sudah dikirim', 'fa-truck'] : ['ready', 'Siap diambil', 'fa-bag-shopping'],
        ready: ['done', 'Sudah diambil', 'fa-check'], shipped: ['done', 'Sudah diterima', 'fa-check']
    }[o.status] || null);
    root.WebOrder = { ST, PAY, badge, address, waText, next };
})(typeof globalThis !== 'undefined' ? globalThis : window);
