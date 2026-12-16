// Paket Promo (bundle menu) — dipakai bersama kasir (termasuk offline), halaman tamu QR, dan Worker.
// Paket = baris menu dengan kolom bundle: { items: [{menu_id, qty}], choices: [{name, min, max, options: [{id, menu_id, qty, price}]}],
//   days, start_time, end_time, start_date, end_date, outlet_ids, channels }.
// Pilihan isi tampil seperti varian: grup "virtual" ber-id negatif (tidak bentrok dengan grup modifier asli).
(function (root) {
    const CATEGORY_ID = -1; // kategori virtual "Paket Promo" di kasir & halaman tamu
    const MAX = { items: 10, choices: 5, options: 15, qty: 20 };

    /** ID grup virtual untuk pilihan ke-i paket */
    const groupId = (menuId, i) => -(Number(menuId) * 100 + i + 1);

    /** Pilihan isi paket → format grup modifier ({id, name, min_select, max_select, options:[{id, name, price, menu_id, qty}]}) */
    function groups(menu) {
        const b = menu && menu.bundle;
        if (!b || !Array.isArray(b.choices)) return [];
        return b.choices.map((c, i) => ({
            id: groupId(menu.id, i), name: c.name, min_select: c.min, max_select: c.max, bundle: true,
            options: (c.options || []).map(o => ({ id: o.id, name: o.name || '', price: Number(o.price) || 0, menu_id: o.menu_id, qty: o.qty || 1 }))
        }));
    }

    /** Berlaku saat ini? (hari/jam/tanggal di zona waktu outlet & channel) */
    function activeAt(b, outlet, channel, at) {
        if (!b) return true;
        const local = new Date(at + (Number(outlet && outlet.tz_offset_min) || 420) * 60000);
        const day = local.getUTCDay(), hhmm = local.toISOString().slice(11, 16), date = local.toISOString().slice(0, 10);
        if (b.days && b.days.length && !b.days.map(Number).includes(day)) return false;
        if (b.start_time && hhmm < b.start_time) return false;
        if (b.end_time && hhmm > b.end_time) return false;
        if (b.start_date && date < b.start_date) return false;
        if (b.end_date && date > b.end_date) return false;
        if (channel && b.channels && b.channels.length && !b.channels.includes(channel)) return false;
        return true;
    }

    /**
     * Isi paket untuk dapur & stok: isi tetap + pilihan terpilih.
     * Nama/stasiun diambil dari data paket (diisi server saat memuat menu); info(menu_id) opsional sebagai pengganti.
     */
    function components(menu, mods, info) {
        const b = menu.bundle || {};
        const known = new Map();
        for (const it of b.items || []) known.set(Number(it.menu_id), it);
        for (const c of b.choices || []) for (const o of c.options || []) if (!known.has(Number(o.menu_id))) known.set(Number(o.menu_id), o);
        const out = [];
        const push = (menuId, qty, label) => {
            const m = (info && info(menuId)) || known.get(Number(menuId)) || {};
            out.push({ menu_id: Number(menuId), name: String(m.name || label || 'Isi paket').slice(0, 120), qty: Math.max(1, Math.round(Number(qty) || 1)), station: m.station || 'Dapur', category_id: m.category_id || null });
        };
        for (const it of b.items || []) push(it.menu_id, it.qty);
        const opts = new Map();
        for (const g of groups(menu)) for (const o of g.options) opts.set(o.id, o);
        for (const md of mods || []) { const o = opts.get(md.option_id); if (o) push(o.menu_id, o.qty, o.name); }
        return out;
    }

    /** Daftar stasiun isi paket (untuk label item: "Dapur, Bar") */
    const stations = comps => [...new Set(comps.map(c => c.station || 'Dapur'))].join(', ').slice(0, 30) || 'Dapur';

    /** Baris tiket dapur: item biasa apa adanya; item paket dipecah per isi (dan per stasiun). */
    function kitchenLines(items) {
        const out = [];
        for (const i of items) {
            if (Array.isArray(i.bundle) && i.bundle.length) {
                i.bundle.forEach((c, n) => out.push({ id: i.id + ':b' + n, item_id: i.id, name: c.name, qty: c.qty * i.qty, per: c.qty, mods: ['Paket: ' + i.name], note: i.note || '', station: c.station || 'Dapur' }));
            } else {
                out.push({ id: i.id, name: i.name, qty: i.qty, mods: (i.mods || []).map(m => m.name), note: i.note || '', station: i.station || 'Dapur' });
            }
        }
        return out;
    }

    /** Teks isi paket untuk struk/keranjang: "Burger, 2× Kentang, Es Teh" */
    const summary = comps => (comps || []).map(c => (c.qty > 1 ? c.qty + '× ' : '') + c.name).join(', ');

    root.Bundle = { CATEGORY_ID, MAX, groupId, groups, activeAt, components, stations, kitchenLines, summary };
})(typeof globalThis !== 'undefined' ? globalThis : window);
