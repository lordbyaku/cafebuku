// Retur & tukar barang (buku/ritel) dari kasir: cari order lunas (hari ini atau hari lain), pilih item & jumlah,
// alasan, cara pengembalian: tunai (dari laci), non-tunai (dicatat), atau kredit tukar (kode RET… untuk transaksi berikutnya).
const Returns = {
    REASONS: ['Cacat / rusak cetak', 'Salah beli / ganti judul', 'Halaman kurang', 'Duplikat hadiah', 'Lainnya'],

    async start() {
        if (!POS.online) return errorDialog(new Error('Retur hanya bisa saat online'));
        const no = await promptDialog('Retur / tukar barang', { label: 'Nomor order di struk', confirm: 'Cari', validate: v => !v.trim() && 'Isi nomor order' });
        if (!no) return;
        try {
            const r = await API.get(`/t/order-lookup?outlet=${POS.outlet.id}&no=${encodeURIComponent(no.trim())}`);
            this.dialog(r.order);
        } catch (e) { errorDialog(e); }
    },

    dialog(o) {
        if (!o) return;
        if (!POS.online) return errorDialog(new Error('Retur hanya bisa saat online'));
        if (o.status !== 'paid') return errorDialog(new Error(`Order ${o.order_no} berstatus ${ORDER_STATUS[o.status] || o.status} — tidak bisa diretur`));
        const items = o.items.filter(i => i.product_id && i.status !== 'void' && i.qty - (i.returned_qty || 0) > 0);
        if (!items.length) return errorDialog(new Error('Tidak ada item buku/ritel yang masih bisa diretur di order ini' + (o.items.some(i => i.product_id) ? ' (sudah diretur semua)' : '. Menu kafe tidak bisa diretur — gunakan Refund.')));
        const sel = Object.fromEntries(items.map(i => [i.id, 0]));
        const methods = POS.boot.payment_methods.filter(m => m.code !== 'compliment');
        const orig = (o.payments || [])[0];
        POS.modal({
            title: `Retur · ${esc(o.order_no)}`, size: 'max-w-2xl',
            body: `<div class="text-xs text-stone-500 mb-3">${fmtDay(o.business_date)} · ${esc((o.payments || []).map(p => p.name).join(', '))} · total ${rp(o.totals.total + (o.rounding || 0))}</div>
                <div class="space-y-2" id="rt-items">${items.map(i => {
                    const left = i.qty - (i.returned_qty || 0);
                    return `<div class="flex items-center gap-3 p-3 rounded-xl border border-stone-200"><div class="flex-1 min-w-0"><div class="font-semibold text-sm truncate">${esc(i.name)}</div>
                        <div class="text-xs text-stone-500">${rp(i.price)} · dibeli ${i.qty}${i.returned_qty ? ` · sudah diretur ${i.returned_qty}` : ''}</div></div>
                        <div class="flex items-center border border-stone-200 rounded-xl"><button data-m="${esc(i.id)}" class="w-9 h-9">−</button><b data-q="${esc(i.id)}" class="w-8 text-center">0</b><button data-p="${esc(i.id)}" data-max="${left}" class="w-9 h-9">+</button></div></div>`;
                }).join('')}</div>
                <div class="grid sm:grid-cols-2 gap-3 mt-4">
                    <div><label class="label">Alasan</label><select id="rt-reason" class="input">${this.REASONS.map(r => `<option>${r}</option>`).join('')}</select></div>
                    <div><label class="label">Pengembalian</label><select id="rt-method" class="input">
                        <option value="exchange">Kredit tukar barang (kode RET)</option>
                        ${methods.filter(m => m.code !== 'exchange').map(m => `<option value="${esc(m.code)}" ${orig && orig.method === m.code && m.code !== 'cash' ? '' : ''}>${esc(m.type === 'cash' ? 'Uang tunai dari laci' : 'Kembalikan via ' + m.name)}</option>`).join('')}</select></div>
                </div>
                <div class="mt-3 p-3 rounded-xl bg-stone-50 text-sm flex justify-between"><span>Perkiraan nilai retur <span class="text-xs text-stone-500">(setelah diskon & pajak, dihitung server)</span></span><b id="rt-est">${rp(0)}</b></div>
                <p class="text-xs text-stone-500 mt-2">Barang kembali ke stok outlet ini. Retur titipan (konsinyasi) otomatis mengurangi hak supplier. Menu kafe tidak bisa diretur — gunakan Refund untuk membatalkan seluruh transaksi.</p>`,
            foot: '<button id="rt-ok" class="btn-primary flex-1 py-3"><i class="fas fa-rotate-left"></i>Proses retur</button>'
        });
        const est = () => {
            // perkiraan: harga × jumlah dikurangi diskon item & porsi diskon bill (nilai pasti dari server)
            const sp = Money.split(o, o.totals);
            let sum = 0;
            for (const i of items) if (sel[i.id]) sum += Math.round((sp.lines[i.id] || 0) * sel[i.id] / i.qty);
            $('#rt-est').textContent = rp(sum);
        };
        const draw = id => { $(`[data-q="${CSS.escape(id)}"]`).textContent = sel[id]; est(); };
        $$('#rt-items [data-m]').forEach(b => b.onclick = () => { const id = b.dataset.m; sel[id] = Math.max(0, sel[id] - 1); draw(id); });
        $$('#rt-items [data-p]').forEach(b => b.onclick = () => { const id = b.dataset.p; sel[id] = Math.min(Number(b.dataset.max), sel[id] + 1); draw(id); });
        $('#rt-ok').onclick = async () => {
            const chosen = Object.entries(sel).filter(([, q]) => q > 0).map(([item_id, qty]) => ({ item_id, qty }));
            if (!chosen.length) return toast('Pilih item & jumlah yang diretur', 'error');
            const reason = $('#rt-reason').value, method = $('#rt-method').value;
            let ap = {};
            if (!POS.can('refund')) { ap = await POS.askApproval('refund', 'Persetujuan retur'); if (!ap) return; }
            if (method === 'cash' && !POS.shift) return Shift.openDialog();
            const return_id = 'RET' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase();
            $('#rt-ok').disabled = true;
            try {
                const r = await POS.execOnline('order.return', o.id, { return_id, items: chosen, reason, method, ...(ap.staff_id ? { approval: { staff_id: ap.staff_id, pin: ap.pin } } : {}) });
                POS.closeModal();
                Catalog.sync().catch(() => { });
                this.done(r.order, r.return);
            } catch (e) { $('#rt-ok').disabled = false; errorDialog(e); }
        };
    },

    done(o, ret) {
        const isEx = ret.method === 'exchange';
        const mname = (POS.idx.method[ret.method] || {}).name || ret.method;
        const lines = this.slip(o, ret);
        if (Printer.settings.driver !== 'browser') Printer.print({ label: 'Retur ' + ret.id, lines, drawer: ret.method === 'cash' }).catch(() => { });
        POS.modal({
            title: 'Retur tercatat',
            body: `<div class="text-center py-2"><div class="text-sm text-stone-500">${isEx ? 'Kredit tukar barang' : 'Kembalikan ke pelanggan (' + esc(mname) + ')'}</div>
                <div class="text-4xl font-extrabold text-emerald-600 mt-1">${rp(ret.amount)}</div>
                ${isEx ? `<div class="mt-4 p-4 rounded-2xl bg-amber-50 border border-amber-200"><div class="text-xs text-amber-800">Kode kredit (pakai metode bayar <b>Tukar barang</b>, isi di kolom No. ref)</div><div class="font-mono text-2xl font-bold tracking-wider mt-1 select-all">${esc(ret.id)}</div></div>` : ''}
                <div class="text-xs text-stone-500 mt-3">${ret.items.map(i => `${i.qty}× ${esc(i.name)}`).join(' · ')}</div></div>
                <div class="bg-stone-100 rounded-2xl p-4 mt-3 max-h-[40vh] overflow-y-auto thin-scroll"><div class="bg-white p-4 font-mono text-[11px] leading-snug shadow-sm">${Receipt.toHtml(lines)}</div></div>`,
            foot: `<button id="rt-print" class="btn-light"><i class="fas fa-print"></i>Cetak</button>${isEx ? '<button id="rt-new" class="btn-primary flex-1"><i class="fas fa-book"></i>Pilih buku pengganti</button>' : '<button data-close class="btn-primary flex-1">Selesai</button>'}`
        });
        $('#rt-print').onclick = () => Printer.print({ label: 'Retur ' + ret.id, lines }).catch(e => toast('Gagal cetak: ' + e.message, 'error'));
        const nw = $('#rt-new'); if (nw) nw.onclick = () => { POS.closeModal(); OrderView.newOrder({ channel: 'take_away' }); toast('Kode ' + ret.id + ' — pilih metode Tukar barang saat bayar', 'info', 6000); };
        $$('#pos-modal [data-close]').forEach(b => b.onclick = () => POS.closeModal());
    },

    /** Slip retur (struk) */
    slip(o, ret) {
        const L = [];
        L.push({ t: 'text', s: POS.boot.tenant.name, align: 'center', bold: true }, { t: 'text', s: POS.outlet.name, align: 'center' }, { t: 'hr' });
        L.push({ t: 'text', s: 'BUKTI RETUR BARANG', align: 'center', bold: true });
        L.push({ t: 'row', l: 'No. retur', r: ret.id }, { t: 'row', l: 'Order asal', r: o.order_no }, { t: 'row', l: 'Waktu', r: fmtDateTime(Date.now()) }, { t: 'row', l: 'Kasir', r: POS.staff.name }, { t: 'hr' });
        for (const i of ret.items) L.push({ t: 'row', l: `${i.qty}x ${i.name}`, r: rp(i.amount).replace('Rp ', '') });
        L.push({ t: 'hr' }, { t: 'row', l: ret.method === 'exchange' ? 'KREDIT TUKAR' : 'DIKEMBALIKAN', r: rp(ret.amount), bold: true });
        if (ret.method === 'exchange') L.push({ t: 'text', s: 'Tunjukkan kode ini saat menukar:', align: 'center' }, { t: 'text', s: ret.id, align: 'center', bold: true });
        L.push({ t: 'feed' });
        return L;
    }
};
