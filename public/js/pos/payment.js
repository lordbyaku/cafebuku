// Pembayaran: promo otomatis, multi metode / split payment, pembulatan tunai, struk, refund
const Payment = {
    receiptCtx(o, copy = false) {
        const st = POS.idx.staff[o.closed_by || o.staff_id];
        return { outlet: POS.outlet, tenantName: POS.boot.tenant.name, staffName: st ? st.name : POS.staff.name, channels: POS.boot.channels, copy };
    },

    /** Sama dengan aturan server (promoActive) */
    promoOk(p, o) {
        const local = new Date(Date.now() + POS.outlet.tz_offset_min * 60000);
        const day = local.getUTCDay(), hhmm = local.toISOString().slice(11, 16), date = local.toISOString().slice(0, 10);
        if (p.days.length && !p.days.map(Number).includes(day)) return false;
        if (p.start_time && hhmm < p.start_time) return false;
        if (p.end_time && hhmm > p.end_time) return false;
        if (p.start_date && date < p.start_date) return false;
        if (p.end_date && date > p.end_date) return false;
        if (p.channels.length && !p.channels.includes(o.channel)) return false;
        return (o.totals ? o.totals.subtotal : 0) >= p.min_subtotal;
    },

    async applyAutoPromo(o) {
        if (o.discount && !o.discount.promo_id) return o; // diskon manual dipertahankan
        const sub = o.totals ? o.totals.subtotal : 0;
        const value = p => p.type === 'percent' ? Math.round(sub * p.value / 100) : Math.min(p.value, sub);
        const best = POS.boot.promos.filter(p => p.auto_apply && this.promoOk(p, o)).sort((a, b) => value(b) - value(a))[0];
        const curId = o.discount ? o.discount.promo_id : null;
        if ((best ? best.id : null) === curId) return o;
        if (curId && !best && !POS.boot.promos.find(p => p.id === curId && p.auto_apply)) return o; // promo manual
        await POS.exec('order.discount', o.id, { discount: best ? { type: best.type, value: best.value, name: best.name, promo_id: best.id } : null }, { render: false });
        if (best) toast('Promo diterapkan: ' + best.name, 'success');
        return POS.orders.get(o.id);
    },

    async open(o) {
        if (!POS.can('pay')) return toast('Anda tidak punya izin menerima pembayaran', 'error');
        if (!POS.shift && POS.shiftRequired()) return Shift.openDialog();
        o = POS.orders.get(o.id) || o;
        if (!o.items.some(i => i.status !== 'void')) return toast('Order masih kosong');
        o = await this.applyAutoPromo(o);
        // Diskon nominal dalam batas bisa melewati batas bila item dikurangi setelahnya (server menolak juga)
        const d = o.discount, limit = POS.boot.settings.discount_limit_pct;
        if (d && d.by_limit && !POS.can('discount') && Money.discountPct(o, d) > limit + 0.001) return errorDialog(new Error(`Diskon "${d.name}" kini melebihi batas ${limit}% dari subtotal karena item berkurang. Atur ulang diskon (ketuk Diskon) atau minta persetujuan manager.`));
        const total = o.totals.total;
        const step = POS.outlet.cash_rounding;
        const methods = POS.boot.payment_methods;
        const lines = [];
        let method = methods[0].code, buf = '', fresh = true;
        const typeOf = code => (POS.idx.method[code] || {}).type === 'cash' ? 'cash' : 'noncash';
        const icon = m => m.type === 'cash' ? 'fa-money-bill-wave' : m.code === 'qris' ? 'fa-qrcode' : /debit|credit|kartu/i.test(m.code + m.name) ? 'fa-credit-card' : m.code === 'voucher' ? 'fa-ticket' : m.code === 'deposit' ? 'fa-clipboard-list' : m.code === 'exchange' ? 'fa-right-left' : m.code === 'compliment' ? 'fa-gift' : m.code === 'online' ? 'fa-mobile-screen' : 'fa-wallet';

        POS.modal({
            title: `Pembayaran · ${esc(o.order_no)}`, size: 'max-w-4xl', fill: true,
            // Layar tablet: keypad mengisi sisa tinggi; daftar bayar digulir sendiri sehingga Dibayar/Sisa/Kembalian selalu terlihat
            body: `<div class="grid md:grid-cols-[260px_1fr] gap-4 md:h-full md:min-h-[400px]">
                <div class="bg-stone-50 rounded-2xl p-4 flex flex-col md:min-h-0">
                    <div class="text-xs text-stone-500">${esc((POS.idx.channel[o.channel] || {}).name || '')}${o.table_name ? ' · Meja ' + esc(o.table_name) : ''}${o.customer_name ? ' · ' + esc(o.customer_name) : ''}</div>
                    <div class="text-sm text-stone-500 mt-3">Total tagihan</div><div class="text-3xl font-extrabold">${rp(total)}</div>
                    ${o.discount ? `<div class="text-xs text-emerald-700 mt-1"><i class="fas fa-tag mr-1"></i>${esc(o.discount.name)} −${rp(o.totals.order_discount)}</div>` : ''}
                    <div class="text-sm font-semibold mt-4">Pembayaran</div><div id="py-lines" class="mt-2 space-y-2 flex-1 min-h-[48px] md:min-h-0 overflow-y-auto thin-scroll"></div>
                    <div class="border-t border-stone-200 pt-3 mt-2 space-y-1 text-sm shrink-0">
                        <div class="flex justify-between"><span>Dibayar</span><b id="py-paid"></b></div>
                        <div class="flex justify-between" id="py-round-row"><span>Pembulatan</span><b id="py-round"></b></div>
                        <div class="flex justify-between"><span>Sisa</span><b id="py-remain" class="text-red-500"></b></div>
                        <div class="flex justify-between text-lg"><span>Kembalian</span><b id="py-change" class="text-emerald-600"></b></div>
                    </div>
                </div>
                <div class="flex flex-col md:min-h-0">
                    <div class="grid grid-cols-3 lg:grid-cols-6 gap-2 shrink-0" id="py-methods">${methods.map(m => `<button data-m="${m.code}" class="py-2 px-1 rounded-xl border-2 text-xs font-semibold flex items-center justify-center gap-1.5 leading-tight"><i class="fas ${icon(m)} text-base"></i><span>${esc(m.name)}</span></button>`).join('')}</div>
                    <div class="flex items-end gap-2 mt-3 shrink-0"><div class="flex-1 min-w-0"><div class="text-xs text-stone-500">Nominal <span id="py-mlabel"></span></div><div id="py-input" class="text-2xl md:text-3xl font-bold border-b-2 border-brand-500 py-0.5 truncate">Rp 0</div></div><input id="py-ref" class="input !w-36" placeholder="No. ref (opsional)"></div>
                    <div id="py-quick" class="grid grid-cols-4 gap-2 mt-2 shrink-0"></div>
                    <div class="numpad pay-pad grid grid-cols-3 grid-rows-4 gap-2 mt-2 md:flex-1 md:min-h-0">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '000', '0', '⌫'].map(k => `<button data-k="${k}" class="rounded-xl bg-stone-100 hover:bg-stone-200 text-xl font-semibold">${k}</button>`).join('')}</div>
                </div></div>`,
            foot: `<button id="py-split" class="btn-outline"><i class="fas fa-plus"></i>Split payment</button><button id="py-done" class="btn-success flex-1 py-3 text-base"><i class="fas fa-check"></i>Selesaikan</button>`
        });

        const calc = () => {
            const all = [...lines];
            if (Number(buf) > 0 || (typeOf(method) === 'cash' && buf === '0')) all.push({ method, type: typeOf(method), amount: Number(buf) });
            return { all, s: Money.settle(total, all, step) };
        };
        const remainingFor = m => {
            const nonCash = lines.filter(l => l.type !== 'cash').reduce((a, l) => a + l.amount, 0);
            const cash = lines.filter(l => l.type === 'cash').reduce((a, l) => a + l.amount, 0);
            const rem = Math.max(0, total - nonCash - cash);
            return typeOf(m) === 'cash' ? Money.cashDue(rem, step) : rem;
        };
        const draw = () => {
            const { s } = calc();
            $$('#py-methods [data-m]').forEach(b => b.className = `py-2 px-1 rounded-xl border-2 text-xs font-semibold flex items-center justify-center gap-1.5 leading-tight ${b.dataset.m === method ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-stone-200'}`);
            $('#py-mlabel').textContent = '(' + (POS.idx.method[method] || {}).name + ')';
            $('#py-input').textContent = rp(Number(buf) || 0);
            const rem = remainingFor(method);
            const quick = typeOf(method) === 'cash' ? [rem, 20000, 50000, 100000, 150000, 200000, 300000, 500000].filter((v, i, a) => v >= rem && a.indexOf(v) === i).slice(0, 4) : [rem];
            $('#py-quick').innerHTML = quick.map((v, i) => `<button data-q="${v}" class="py-2 rounded-xl bg-brand-50 text-brand-700 font-semibold text-sm leading-tight">${i === 0 ? 'Uang pas · ' + rp(v).replace('Rp ', '') : rp(v)}</button>`).join('');
            $$('#py-quick [data-q]').forEach(b => b.onclick = () => { buf = b.dataset.q; fresh = true; draw(); });
            $('#py-lines').innerHTML = lines.map((l, i) => `<div class="flex justify-between bg-white rounded-lg px-3 py-2 text-sm border border-stone-200"><span>${esc((POS.idx.method[l.method] || {}).name)}${l.ref ? ' · ' + esc(l.ref) : ''}</span><span class="font-semibold">${rp(l.amount)} <button data-del="${i}" class="ml-1 text-red-500"><i class="fas fa-xmark"></i></button></span></div>`).join('') || '<div class="text-xs text-stone-400">Pilih metode & nominal</div>';
            $$('#py-lines [data-del]').forEach(b => b.onclick = () => { lines.splice(Number(b.dataset.del), 1); draw(); });
            $('#py-paid').textContent = rp(s.paid);
            $('#py-round-row').classList.toggle('hidden', !s.rounding);
            $('#py-round').textContent = rp(s.rounding);
            $('#py-remain').textContent = rp(s.remaining);
            $('#py-change').textContent = rp(s.change);
        };
        $$('#py-methods [data-m]').forEach(b => b.onclick = async () => {
            // Voucher / DP pre-order: cek saldo ke server, langsung jadi baris pembayaran sebesar min(saldo, sisa tagihan)
            if (b.dataset.m === 'voucher' || b.dataset.m === 'deposit') return this.useStored(o, b.dataset.m, lines, remainingFor, () => {
                method = (methods.find(m => !m.system) || methods[0]).code; buf = typeOf(method) === 'cash' ? '' : String(remainingFor(method)); fresh = true; draw();
            });
            method = b.dataset.m; buf = typeOf(method) === 'cash' ? '' : String(remainingFor(method)); fresh = true; draw();
            if (method === 'exchange') { $('#py-ref').placeholder = 'Kode RET…'; $('#py-ref').focus(); } else $('#py-ref').placeholder = 'No. ref (opsional)';
        });
        $$('.numpad [data-k]', $('#pos-modal-body')).forEach(b => b.onclick = () => {
            const k = b.dataset.k;
            // Ketikan pertama mengganti nominal yang terisi otomatis
            if (fresh && k !== '⌫') buf = '';
            fresh = false;
            buf = k === '⌫' ? buf.slice(0, -1) : (buf === '0' ? '' : buf) + k;
            if (buf.length > 10) buf = buf.slice(0, 10);
            draw();
        });
        $('#py-split').onclick = () => {
            if (!(Number(buf) > 0)) return toast('Masukkan nominal dulu');
            const amt = typeOf(method) === 'cash' ? Number(buf) : Math.min(Number(buf), remainingFor(method));
            lines.push({ method, type: typeOf(method), amount: amt, ref: $('#py-ref').value.trim() });
            $('#py-ref').value = '';
            method = (methods.find(m => m.code !== method) || methods[0]).code;
            buf = typeOf(method) === 'cash' ? '' : String(remainingFor(method));
            fresh = true;
            draw();
        };
        $('#py-done').onclick = async () => {
            const { all, s } = calc();
            if (!s.ok) return toast(s.remaining > 0 ? 'Pembayaran kurang ' + rp(s.remaining) : 'Nominal non-tunai melebihi tagihan', 'error');
            if (Number(buf) > 0) all[all.length - 1].ref = $('#py-ref').value.trim();
            const payments = all.map(l => ({ method: l.method, name: (POS.idx.method[l.method] || {}).name, type: l.type, amount: l.amount, ref: l.ref || '' }));
            // Kredit tukar barang (dari retur): wajib kode RET…, dicek server saat online
            const ex = payments.filter(x => x.method === 'exchange');
            const sv = payments.filter(x => x.method === 'voucher' || x.method === 'deposit');
            if ((ex.length || sv.length) && !POS.online) return errorDialog(new Error('Pembayaran dengan kredit tukar, voucher, atau DP pre-order butuh koneksi internet'));
            if (sv.some(x => !x.ref)) return toast('Pilih ulang metode Voucher/DP untuk mengisi kodenya', 'error', 4000);
            if (ex.some(x => !/^RET/i.test(x.ref))) return toast('Isi kode kredit tukar (RET…) di kolom No. ref', 'error', 4000);
            $('#py-done').disabled = true;
            try {
                // Item yang belum dikirim → kirim ke dapur dulu (tiket tercetak & masuk KDS)
                if ((POS.orders.get(o.id) || o).items.some(i => i.status === 'new')) await OrderView.send(POS.orders.get(o.id) || o, true);
                const pay = { payments, shift_id: POS.shift ? POS.shift.id : null };
                // tukar barang: langsung ke server agar kode kredit tervalidasi sebelum transaksi selesai
                const paid = ex.length || sv.length ? (await POS.execOnline('order.pay', o.id, pay)).order : await POS.exec('order.pay', o.id, pay, { keepCurrent: true });
                Catalog.adjustLocal(paid);
                POS.closeModal();
                this.done(paid);
            } catch (e) { $('#py-done').disabled = false; errorDialog(e); }
        };
        buf = typeOf(method) === 'cash' ? '' : String(total);
        draw();
    },

    /** Pakai saldo voucher/DP: minta kode (voucher) atau pilih dari daftar (DP), cek saldo di server, tambah baris pembayaran. */
    async useStored(o, kind, lines, remainingFor, after) {
        if (!POS.online) return errorDialog(new Error('Voucher & DP pre-order butuh koneksi internet'));
        const isV = kind === 'voucher';
        const code = isV ? await promptDialog('Bayar dengan voucher', { label: 'Kode voucher (scan/ketik)', placeholder: 'XXXX-XXXX-XXXX', confirm: 'Cek saldo', validate: v => !v.trim() && 'Wajib diisi' })
            : await Deposits.pick(o, lines.filter(l => l.method === 'deposit').map(l => l.ref));
        if (!code) return;
        try {
            const { item } = await API.get(`/t/deposits/lookup?kind=${kind}&code=${encodeURIComponent(code.trim())}`);
            const ref = isV ? item.code_fmt : item.doc_no;
            if (isV && item.status !== 'active') throw new Error(`Voucher ${ref} sudah dibatalkan`);
            if (isV && item.expired) throw new Error(`Voucher ${ref} kedaluwarsa sejak ${fmtDay(item.expires_on)}`);
            if (!isV && !['open', 'ready'].includes(item.status)) throw new Error(`Pre-order ${ref} sudah ${item.status === 'done' ? 'selesai' : 'dibatalkan'}`);
            if (!isV && item.outlet_id !== POS.outlet.id) throw new Error(`DP ${ref} tersimpan di outlet lain — ambil di outlet tempat memesan`);
            if (lines.some(l => l.method === kind && l.ref === ref)) throw new Error('Kode ini sudah dipakai di pembayaran ini');
            if (!(item.balance > 0)) throw new Error(`Saldo ${ref} sudah habis`);
            const amt = Math.min(item.balance, remainingFor(kind));
            if (!amt) return toast('Tagihan sudah terbayar penuh');
            lines.push({ method: kind, type: 'noncash', amount: amt, ref });
            toast(`${isV ? 'Voucher' : 'DP'} ${ref}: saldo ${rp(item.balance)} · dipakai ${rp(amt)}${item.balance > amt ? ' · sisa ' + rp(item.balance - amt) : ''}`, 'success', 5000);
            after();
        } catch (e) { errorDialog(e); }
    },

    done(o) {
        const hasCash = o.payments.some(p => p.type === 'cash');
        // Cetak otomatis hanya untuk printer thermal langsung (print browser selalu membuka dialog)
        if (Printer.settings.auto !== false && Printer.settings.driver !== 'browser') this.print(o, false, hasCash);
        else if (hasCash && Printer.settings.drawer && Printer.settings.driver !== 'browser') Printer.print({ label: 'Laci', lines: [], drawer: true }).catch(() => { });
        POS.currentId = null;
        OrderView.draft = { ...OrderView.draft, table_id: null, customer_name: '', customer_id: null };
        POS.modal({
            title: '', size: 'max-w-3xl',
            body: `<div class="grid md:grid-cols-2 gap-6"><div class="flex flex-col items-center justify-center text-center py-4">
                <div class="w-20 h-20 rounded-full bg-emerald-100 text-emerald-600 grid place-items-center text-4xl"><i class="fas fa-check"></i></div>
                <h3 class="text-2xl font-extrabold mt-4">Pembayaran Berhasil</h3>
                <div class="text-stone-500 mt-1">Kembalian</div><div class="text-4xl font-extrabold text-emerald-600">${rp(o.change)}</div>
                ${o.points_earned ? `<div class="mt-2 text-amber-600 text-sm"><i class="fas fa-star"></i> +${o.points_earned} poin</div>` : ''}
                ${!POS.online ? '<div class="mt-2 text-xs text-amber-700"><i class="fas fa-wifi mr-1"></i>Tersimpan offline, akan disinkronkan otomatis</div>' : ''}
                <div id="dn-dp" class="w-full"></div>
                <div class="grid grid-cols-2 gap-2 mt-6 w-full"><button id="dn-print" class="btn-light py-3"><i class="fas fa-print"></i>Cetak</button><button id="dn-wa" class="btn-light py-3"><i class="fab fa-whatsapp"></i>WhatsApp</button></div>
                <button id="dn-new" class="btn-primary w-full mt-2 py-3">Order baru</button></div>
                <div class="bg-stone-100 rounded-2xl p-4 max-h-[60vh] overflow-y-auto thin-scroll"><div class="bg-white p-4 font-mono text-[11px] leading-snug shadow-sm">${Receipt.toHtml(Receipt.order(o, this.receiptCtx(o)))}</div></div></div>`
        });
        $('#dn-print').onclick = () => this.print(o, true);
        Deposits.offerSettle(o, $('#dn-dp'));
        $('#dn-wa').onclick = () => this.shareWa(o);
        $('#dn-new').onclick = () => { POS.closeModal(); OrderView.newOrder(); };
    },

    print(o, copy, drawer) {
        Printer.print({ label: 'Struk ' + o.order_no, lines: Receipt.order(o, this.receiptCtx(o, copy)), drawer: !!drawer })
            .catch(e => toast('Gagal cetak: ' + e.message, 'error', 5000));
    },

    reprint(o) {
        if (!POS.can('reprint') && !POS.can('pay')) return toast('Tidak punya izin cetak ulang', 'error');
        this.print(o, true);
    },

    shareWa(o) {
        const lines = Receipt.order(o, this.receiptCtx(o));
        const text = lines.map(l => l.t === 'hr' ? '------------------------' : l.t === 'row' ? `${l.l}  ${l.r}` : l.t === 'feed' ? '' : l.s).join('\n');
        window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank');
    },

    async printBill(o) {
        o = POS.orders.get(o.id) || o;
        try { await POS.exec('order.print_bill', o.id, {}); } catch (e) { return errorDialog(e); }
        o = POS.orders.get(o.id) || o;
        Printer.print({ label: 'Pre-bill ' + o.order_no, lines: Receipt.order(o, this.receiptCtx(o), 'bill') }).catch(e => toast('Gagal cetak: ' + e.message, 'error'));
        toast('Pre-bill dicetak');
    },

    async refund(o) {
        if (!POS.online) return errorDialog(new Error('Refund hanya bisa saat online'));
        const reason = await promptDialog('Refund ' + o.order_no + ' (' + rp(o.totals.total + (o.rounding || 0)) + ')', { label: 'Alasan refund (wajib)', validate: v => !v.trim() && 'Alasan wajib', confirm: 'Lanjut' });
        if (!reason) return;
        const ap = await POS.askApproval('refund', 'Persetujuan refund');
        if (!ap) return;
        try {
            await POS.execOnline('order.refund', o.id, { reason, ...(ap.staff_id ? { approval: { staff_id: ap.staff_id, pin: ap.pin } } : {}) });
            toast('Refund dicatat. Kembalikan uang ke pelanggan.', 'success', 4000);
            OrdersView.render();
        } catch (e) { errorDialog(e); }
    }
};
