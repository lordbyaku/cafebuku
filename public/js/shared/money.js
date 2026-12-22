// Perhitungan uang — dipakai bersama oleh frontend (script biasa) dan Worker (import side-effect).
// Semua nilai dalam Rupiah integer.
(function (root) {
    const r = n => Math.round(n);
    const activeItems = items => (items || []).filter(i => i.status !== 'void');

    function lineGross(it) { return it.price * it.qty; }
    function lineNet(it) { return Math.max(0, lineGross(it) - (it.discount || 0)); }

    /**
     * Hitung total order.
     * order: { type, items[], discount: {type:'percent'|'amount', value} | null }
     * cfg  : { tax_rate, service_rate, tax_on_service, tax_inclusive }  (dari outlet)
     */
    function calc(order, cfg) {
        cfg = cfg || {};
        const items = activeItems(order.items);
        const gross = items.reduce((s, i) => s + lineGross(i), 0);
        const itemDiscount = items.reduce((s, i) => s + Math.min(i.discount || 0, lineGross(i)), 0);
        const subtotal = gross - itemDiscount;

        let orderDiscount = 0;
        const d = order.discount;
        if (d && d.value > 0) {
            orderDiscount = d.type === 'percent' ? r(subtotal * Math.min(d.value, 100) / 100) : Math.min(r(d.value), subtotal);
        }
        const net = subtotal - orderDiscount;
        const ratio = subtotal > 0 ? net / subtotal : 0;
        // Departemen: item buku/ritel (dept 'book') memakai pajak ritel (mis. PPN, bawaan 0%) & tidak kena service.
        // Item kafe (tanpa dept / 'cafe') memakai pajak restoran outlet (PBJT) & service.
        const taxable = i => i.taxable !== false && i.taxable !== 0;
        const sumNet = list => list.reduce((s, i) => s + lineNet(i), 0);
        const cafe = items.filter(i => !isBook(i)), book = items.filter(isBook);
        const cafeTaxableNet = r(sumNet(cafe.filter(taxable)) * ratio);
        const bookTaxableNet = r(sumNet(book.filter(taxable)) * ratio);
        const svcNet = r(sumNet(cafe) * ratio);

        const taxRate = Number(cfg.tax_rate) || 0;
        const retailRate = Number(cfg.retail_tax_rate) || 0;
        const serviceRate = order.type === 'dine_in' ? Number(cfg.service_rate) || 0 : 0;

        let service = 0, taxCafe = 0, taxBook = 0, total = 0, taxIncluded = 0;
        if (cfg.tax_inclusive) {
            // Harga sudah termasuk pajak: pajak diekstrak dari bagian kena pajak.
            const incCafe = taxRate ? r(cafeTaxableNet * taxRate / (100 + taxRate)) : 0;
            const incBook = retailRate ? r(bookTaxableNet * retailRate / (100 + retailRate)) : 0;
            taxIncluded = incCafe + incBook;
            service = r((svcNet - incCafe) * serviceRate / 100);
            const serviceTax = cfg.tax_on_service ? r(service * taxRate / 100) : 0;
            taxCafe = incCafe + serviceTax;
            taxBook = incBook;
            total = net + service + serviceTax;
        } else {
            service = r(svcNet * serviceRate / 100);
            taxCafe = r((cafeTaxableNet + (cfg.tax_on_service ? service : 0)) * taxRate / 100);
            taxBook = r(bookTaxableNet * retailRate / 100);
            total = net + service + taxCafe + taxBook;
        }
        const tax = taxCafe + taxBook;
        return { gross, item_discount: itemDiscount, subtotal, order_discount: orderDiscount, net, service, tax, tax_cafe: taxCafe, tax_book: taxBook, tax_included: taxIncluded, total };
    }

    const isBook = it => it && it.dept === 'book';

    /**
     * Pecah satu bill gabungan menjadi bagian per departemen (Buku / Kafe) — jumlahnya selalu persis sama dengan total bill.
     * Diskon bill dibagi proporsional subtotal; service & pajak restoran milik Kafe; pajak ritel milik Buku;
     * pembulatan tunai milik departemen dengan total terbesar.
     * Hasil: { book: {...}, cafe: {...}, lines: { itemId: neto setelah diskon bill } }
     */
    function split(order, totals) {
        const tt = totals || order.totals || calc(order, {});
        const items = activeItems(order.items);
        const empty = () => ({ items: 0, qty: 0, gross: 0, item_discount: 0, subtotal: 0, order_discount: 0, net: 0, service: 0, tax: 0, rounding: 0, total: 0 });
        const out = { book: empty(), cafe: empty(), lines: {} };
        for (const it of items) {
            const d = out[isBook(it) ? 'book' : 'cafe'];
            d.items++; d.qty += it.ship ? 0 : it.qty; /* ongkir bukan barang */ d.gross += lineGross(it); d.item_discount += Math.min(it.discount || 0, lineGross(it));
        }
        for (const k of ['book', 'cafe']) out[k].subtotal = out[k].gross - out[k].item_discount;
        // diskon bill: Buku dihitung dulu, Kafe = sisanya (nol selisih)
        out.book.order_discount = tt.subtotal > 0 ? r(tt.order_discount * out.book.subtotal / tt.subtotal) : 0;
        out.cafe.order_discount = tt.order_discount - out.book.order_discount;
        for (const k of ['book', 'cafe']) out[k].net = out[k].subtotal - out[k].order_discount;
        out.cafe.service = tt.service;
        out.book.tax = tt.tax_book !== undefined ? tt.tax_book : 0;
        out.cafe.tax = tt.tax - out.book.tax;
        out.book.total = out.book.net + (tt.tax_included ? 0 : out.book.tax);
        out.cafe.total = tt.total - out.book.total;
        const rounding = order.rounding || 0;
        if (rounding) out[out.book.total > out.cafe.total ? 'book' : 'cafe'].rounding = rounding;
        for (const k of ['book', 'cafe']) out[k].total += out[k].rounding;
        // neto per baris setelah diskon bill (untuk bagi hasil konsinyasi): sisa pembulatan ke baris terakhir tiap departemen
        for (const k of ['book', 'cafe']) {
            const list = items.filter(i => (k === 'book') === isBook(i));
            let left = out[k].net;
            list.forEach((it, idx) => {
                const v = idx === list.length - 1 ? left : (out[k].subtotal > 0 ? r(lineNet(it) * out[k].net / out[k].subtotal) : 0);
                out.lines[it.id] = v; left -= v;
            });
        }
        return out;
    }

    /**
     * Penyelesaian pembayaran. Pembulatan hanya untuk sisa yang dibayar tunai.
     * payments: [{method, type:'cash'|'noncash', amount}]
     */
    function settle(total, payments, step) {
        step = step || 0;
        const cashPaid = payments.filter(p => p.type === 'cash').reduce((s, p) => s + p.amount, 0);
        const nonCash = payments.filter(p => p.type !== 'cash').reduce((s, p) => s + p.amount, 0);
        const remainingForCash = Math.max(0, total - nonCash);
        let rounding = 0;
        const hasCash = payments.some(p => p.type === 'cash');
        if (hasCash && step > 0 && remainingForCash > 0) rounding = Math.round(remainingForCash / step) * step - remainingForCash;
        const due = total + rounding;
        const paid = cashPaid + nonCash;
        const change = Math.max(0, paid - due);
        // Tunai tidak boleh ditambahkan jika non-tunai sudah menutup seluruh tagihan
        const ok = nonCash <= total && paid >= due && change <= cashPaid && !(cashPaid > 0 && nonCash >= total && total > 0);
        return { due, paid, rounding, change, ok, remaining: Math.max(0, due - paid) };
    }

    /** Pembulatan pembayaran tunai penuh (untuk tombol "Uang pas"). */
    function cashDue(total, step) {
        return step > 0 ? Math.round(total / step) * step : total;
    }

    /**
     * Besar diskon order dalam persen subtotal (untuk batas diskon tanpa persetujuan).
     * Diskon nominal (Rp) dihitung setara persennya; subtotal 0 → 100%.
     */
    function discountPct(order, d) {
        if (!d || !(Number(d.value) > 0)) return 0;
        if (d.type === 'percent') return Math.min(100, Number(d.value));
        const sub = calc({ ...order, discount: null }, {}).subtotal;
        return sub > 0 ? Math.min(100, Number(d.value) / sub * 100) : 100;
    }

    root.Money = { calc, split, isBook, settle, cashDue, lineGross, lineNet, discountPct };
})(typeof globalThis !== 'undefined' ? globalThis : window);
