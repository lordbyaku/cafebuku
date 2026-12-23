// Keranjang (disimpan di browser), checkout, dan halaman pesanan
(() => {
    const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
    const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const rp = n => 'Rp' + Math.round(n).toLocaleString('id-ID');
    const body = document.body, page = body.dataset.page, MAX = Number(body.dataset.max) || 10;
    const mem = {};
    const store = { // mode privat tertentu menolak localStorage
        get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return mem[k] ?? null; } },
        set(k, v) { mem[k] = v; try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* tidak tersedia */ } }
    };
    const CART = 'bgk_cart', KEY = 'bgk_key', ME = 'bgk_me';
    const cart = {
        read() { const v = store.get(CART); return Array.isArray(v) ? v.filter(x => x && x.id > 0 && x.qty > 0) : []; },
        save(v) { store.set(CART, v); store.set(KEY, null); badge(); }, // isi berubah → pesanan baru
        add(id, n) { const v = this.read(), x = v.find(i => i.id === id); if (x) x.qty = Math.min(MAX, x.qty + n); else v.push({ id, qty: Math.min(MAX, n) }); this.save(v); },
        set(id, n) { this.save(n > 0 ? this.read().map(x => x.id === id ? { id, qty: n } : x) : this.read().filter(x => x.id !== id)); }
    };
    function badge() { const n = cart.read().reduce((s, x) => s + x.qty, 0); $$('.cart-n').forEach(el => { el.textContent = n; el.hidden = !n; el.parentElement.setAttribute('aria-label', `Keranjang, ${n} buku`); }); }
    let tt;
    function toast(html) { const el = $('#toast'); el.innerHTML = html; el.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => el.classList.remove('on'), 3500); }
    async function api(path, data, raw) {
        let res;
        try { res = await fetch('/api' + path, data === undefined ? {} : { method: 'POST', headers: { 'content-type': raw ? raw.type || 'image/jpeg' : 'application/json' }, body: raw || JSON.stringify(data) }); }
        catch { throw Object.assign(new Error('Tidak ada koneksi internet. Periksa jaringan lalu coba lagi.'), { code: 'network' }); }
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw Object.assign(new Error(d.error || 'Terjadi kesalahan. Coba lagi.'), { code: d.code, data: d });
        return d;
    }
    const showErr = (el, msg) => { if (el) { el.textContent = msg || ''; el.hidden = !msg; } };
    badge();
    addEventListener('storage', e => { if (e.key === CART) { badge(); if (page === 'cart') drawCart(); } });
    addEventListener('pageshow', e => { if (e.persisted) { badge(); if (page === 'cart') drawCart(); if (page === 'order') location.reload(); } });

    document.addEventListener('click', async e => {
        const add = e.target.closest('[data-add]');
        if (add) {
            const n = add.dataset.qty ? Math.max(1, Math.round(Number($(add.dataset.qty).value)) || 1) : 1;
            cart.add(Number(add.dataset.add), n);
            toast(`<span>${esc(add.dataset.t)} masuk keranjang</span><a href="/keranjang">Lihat keranjang</a>`);
        }
        const q = e.target.closest('[data-q]');
        if (q) { const i = $('input', q.parentElement); i.value = Math.min(Number(i.max) || MAX, Math.max(1, (Number(i.value) || 1) + Number(q.dataset.q))); i.dispatchEvent(new Event('change', { bubbles: true })); }
        const cp = e.target.closest('[data-copy]');
        if (cp) { try { await navigator.clipboard.writeText(cp.dataset.copy); toast('<span>Disalin</span>'); } catch { toast(`<span>Salin manual: ${esc(cp.dataset.copy)}</span>`); } }
    });

    // Kaca cair: peta pembiasan seukuran elemen, dipakai sebagai filter latar. Hanya Chromium yang mendukung; browser lain memakai kaca buram biasa.
    if (navigator.userAgentData && navigator.userAgentData.brands.some(b => b.brand === 'Chromium') && !matchMedia('(prefers-reduced-transparency: reduce)').matches) {
        const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), all = $$('[data-lens]'), size = [];
        svg.setAttribute('width', 0); svg.setAttribute('height', 0); svg.setAttribute('aria-hidden', 'true'); svg.style.position = 'absolute'; body.append(svg);
        const slots = all.map(() => svg.appendChild(document.createElementNS(NS, 'g')));
        const lens = (el, i) => {
            const w = Math.round(el.offsetWidth), h = Math.round(el.offsetHeight); if (!w || !h || size[i] === w + 'x' + h) return;
            size[i] = w + 'x' + h;
            const r = Math.min(h / 2, parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0), rim = Math.min(18, h * .22);
            const map = `<svg xmlns="${NS}" width="${w}" height="${h}"><defs><linearGradient id="x"><stop stop-color="#f00"/><stop offset="1" stop-color="#000"/></linearGradient><linearGradient id="y" x2="0" y2="1"><stop stop-color="#00f"/><stop offset="1" stop-color="#000"/></linearGradient><filter id="b" x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="${rim / 2}"/></filter></defs><rect width="${w}" height="${h}" fill="#000"/><rect width="${w}" height="${h}" fill="url(#x)"/><rect width="${w}" height="${h}" fill="url(#y)" style="mix-blend-mode:screen"/><rect x="${rim}" y="${rim}" width="${w - 2 * rim}" height="${h - 2 * rim}" rx="${Math.max(0, r - rim)}" fill="#800080" filter="url(#b)"/></svg>`;
            slots[i].innerHTML = `<filter id="lensa${i}" filterUnits="userSpaceOnUse" x="0" y="0" width="${w}" height="${h}" color-interpolation-filters="sRGB"><feImage href="data:image/svg+xml,${encodeURIComponent(map)}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="none" result="m"/><feDisplacementMap in="SourceGraphic" in2="m" scale="${el.dataset.lens}" xChannelSelector="R" yChannelSelector="B"/></filter>`;
            el.style.setProperty('--lens', `url(#lensa${i}) blur(${el.dataset.blur || 3}px) saturate(1.7)`);
        };
        const ro = new ResizeObserver(list => list.forEach(x => lens(x.target, all.indexOf(x.target))));
        all.forEach(el => ro.observe(el));
    }

    // saran pencarian
    $$('.search').forEach(f => {
        const inp = $('input', f), box = $('.sug', f); let timer, seq = 0;
        const hide = () => { box.hidden = true; };
        inp.addEventListener('input', () => {
            clearTimeout(timer); const v = inp.value.trim(), my = ++seq;
            if (v.length < 2) return hide();
            timer = setTimeout(async () => {
                try {
                    const { items } = await api('/saran?q=' + encodeURIComponent(v));
                    if (my !== seq) return;
                    box.innerHTML = items.map(b => `<a href="${esc(b.url)}"><span>${esc(b.title)}<small>${esc(b.author)}</small></span><b>${b.stock > 0 ? rp(b.price) : 'Habis'}</b></a>`).join('');
                    box.hidden = !items.length;
                } catch { hide(); }
            }, 220);
        });
        f.addEventListener('keydown', e => {
            if (e.key === 'Escape') { hide(); inp.focus(); }
            if (['ArrowDown', 'ArrowUp'].includes(e.key) && !box.hidden) { e.preventDefault(); const l = [inp, ...$$('a', box)], i = l.indexOf(document.activeElement); l[(i + (e.key === 'ArrowDown' ? 1 : -1) + l.length) % l.length].focus(); }
        });
        f.addEventListener('focusout', () => setTimeout(() => { if (!f.contains(document.activeElement)) hide(); }, 150));
    });

    // ------------------------------------------------------------ keranjang
    const totals = (q, ship) => `<dl><div><dt>Subtotal</dt><dd>${rp(q.subtotal)}</dd></div>${q.tax ? `<div><dt>Pajak</dt><dd>${rp(q.tax)}</dd></div>` : ''}${ship === undefined ? '' : `<div><dt>Ongkos kirim</dt><dd>${ship}</dd></div>`}<div class="tot"><dt>Total</dt><dd>${rp(q.total)}</dd></div></dl>`;
    let cartSeq = 0;
    async function drawCart() {
        const el = $('#cart'), items = cart.read(), my = ++cartSeq;
        if (!items.length) { el.innerHTML = '<p>Keranjangmu masih kosong.</p><a class="btn" href="/katalog">Cari buku</a>'; return; }
        let q;
        try { q = await api('/quote', { items }); } catch (e) { if (my === cartSeq) { el.innerHTML = `<p class="err">${esc(e.message)}</p><button class="btn line" id="again">Coba lagi</button>`; $('#again').onclick = drawCart; } return; }
        if (my !== cartSeq) return;
        el.innerHTML = q.lines.map(l => `<div class="ci" data-id="${l.id}"><a href="${esc(l.url)}" tabindex="-1" aria-hidden="true">${l.cover}</a><div><a class="nm" href="${esc(l.url)}">${esc(l.name)}</a><div class="au">${esc(l.author || '')}</div></div><span class="lt">${l.available ? rp(l.price * l.qty) : ''}</span>
            <div class="qx">${l.available ? `<div class="qty"><button type="button" data-q="-1" aria-label="Kurangi">−</button><input type="number" inputmode="numeric" min="1" max="${l.available}" value="${l.qty}" aria-label="Jumlah ${esc(l.name)}"><button type="button" data-q="1" aria-label="Tambah">+</button></div>` : ''}<button class="rm">Hapus</button></div><span></span>${l.issue ? `<p class="err">${esc(l.issue)}</p>` : ''}</div>`).join('')
            + `<div class="cb">${totals(q)}${q.ok ? '' : '<p class="err">Sesuaikan buku yang bertanda merah sebelum melanjutkan.</p>'}${body.dataset.open === '1' ? `<a class="btn full" ${q.ok ? 'href="/checkout"' : 'aria-disabled="true" style="opacity:.5;pointer-events:none"'}>Lanjut ke checkout</a>` : '<p>Pemesanan online belum dibuka.</p>'}</div>`;
        $$('.ci', el).forEach(r => {
            const id = Number(r.dataset.id), inp = $('input', r);
            $('.rm', r).onclick = () => { cart.set(id, 0); drawCart(); };
            if (inp) inp.onchange = () => { cart.set(id, Math.min(Number(inp.max), Math.max(1, Math.round(Number(inp.value)) || 1))); drawCart(); };
        });
    }
    if (page === 'cart') drawCart();

    // ------------------------------------------------------------ checkout
    if (page === 'checkout') {
        const f = $('#co'), go = $('#co-go'), addr = $('#addr');
        let quote = null, seq = 0, busy = false;
        const val = n => { const e = f.elements[n]; return e ? String(e.value || '').trim() : ''; };
        const FIELDS = ['name', 'phone', 'street', 'district', 'city', 'province', 'postal'];
        const me = store.get(ME);
        if (me) { for (const k of FIELDS) if (f.elements[k] && me[k]) f.elements[k].value = me[k]; $('#remember').checked = true; }
        const paint = () => {
            const ship = val('delivery') === 'ship';
            if (addr) addr.hidden = !ship;
            const el = $('#sum');
            if (!quote) return;
            const s = !ship ? undefined : quote.ship ? rp(quote.shipping) : 'Pilih provinsi';
            el.innerHTML = `<ul>${quote.lines.map(l => `<li><span>${l.qty} × ${esc(l.name)}${l.issue ? `<br><b class="err">${esc(l.issue)}</b>` : ''}</span><span>${rp(l.price * l.qty)}</span></li>`).join('')}</ul>${totals(quote, s)}${ship && quote.ship ? `<p class="fine">Berat ${quote.ship.kg} kg${quote.ship.eta ? `, perkiraan tiba ${esc(quote.ship.eta)}` : ''}.</p>` : ''}${quote.ok ? '' : '<a href="/keranjang">Perbaiki keranjang</a>'}`;
            go.disabled = busy || !quote.ok;
            go.textContent = busy ? 'Membuat pesanan…' : 'Buat pesanan';
        };
        const calc = async () => {
            const items = cart.read(), my = ++seq;
            if (!items.length) { location.replace('/keranjang'); return; }
            go.disabled = true;
            try { const q = await api('/quote', { items, delivery: val('delivery'), province: val('province') }); if (my === seq) { quote = q; showErr($('#co-err')); paint(); } }
            catch (e) { if (my === seq) { showErr($('#co-err'), e.message); $('#sum').innerHTML = '<button type="button" class="btn line full" id="again">Hitung lagi</button>'; $('#again').onclick = calc; } }
        };
        const fieldErr = (name, msg) => {
            const box = $(`[data-f="${name}"]`, f); if (!box) return false;
            box.classList.toggle('bad', !!msg); const p = $('.err', box); showErr(p, msg);
            const inp = $('input,textarea,select', box); if (inp && msg) { p.id ||= 'e-' + name; inp.setAttribute('aria-describedby', p.id); inp.setAttribute('aria-invalid', 'true'); } else if (inp) inp.removeAttribute('aria-invalid');
            return true;
        };
        const check = () => {
            const ship = val('delivery') === 'ship', bad = [];
            const rule = (n, ok, msg) => { fieldErr(n, ok ? '' : msg); if (!ok) bad.push(n); };
            rule('name', val('name').length >= 2, 'Isi nama penerima');
            rule('phone', /^(\+?62|0)?8\d{7,12}$/.test(val('phone').replace(/[\s().-]/g, '')), 'Nomor WhatsApp belum benar. Contoh: 081234567890');
            if (ship) {
                rule('street', val('street').length >= 8, 'Tulis alamat lengkap: jalan, nomor rumah, RT/RW'); rule('district', val('district'), 'Isi kecamatan'); rule('city', val('city'), 'Isi kota atau kabupaten');
                rule('province', val('province'), 'Pilih provinsi'); rule('postal', /^\d{5}$/.test(val('postal')), 'Kode pos terdiri dari 5 angka');
            }
            if (bad.length) { const i = $(`[data-f="${bad[0]}"] :is(input,textarea,select)`, f); i.focus(); i.scrollIntoView({ block: 'center' }); }
            return !bad.length;
        };
        f.addEventListener('input', () => store.set(KEY, null)); // data diubah setelah gagal kirim → pesanan baru, bukan data lama
        f.addEventListener('change', e => { if (['delivery', 'province'].includes(e.target.name)) { paint(); calc(); } const box = e.target.closest('.bad'); if (box) fieldErr(box.dataset.f, ''); });
        f.addEventListener('submit', async e => {
            e.preventDefault();
            if (busy || !quote || !check()) return;
            busy = true; showErr($('#co-err')); paint();
            const ship = val('delivery') === 'ship';
            let key = store.get(KEY); if (!key) { key = crypto.randomUUID(); store.set(KEY, key); } // sama saat dicoba ulang → tidak dobel
            try {
                const r = await api('/orders', {
                    client_key: key, items: cart.read(), expected_total: quote.total, name: val('name'), phone: val('phone'), note: val('note'), delivery: val('delivery'), pay_method: val('pay_method'),
                    address: ship ? { street: val('street'), district: val('district'), city: val('city'), province: val('province'), postal: val('postal') } : undefined
                });
                store.set(ME, $('#remember').checked ? Object.fromEntries(FIELDS.map(k => [k, val(k)])) : null);
                cart.save([]);
                location.replace('/pesanan/' + r.token);
            } catch (x) {
                busy = false;
                if (x.data && x.data.quote) quote = x.data.quote;
                paint();
                if (!fieldErr(x.code, x.message)) showErr($('#co-err'), x.message); else $(`[data-f="${x.code}"]`).scrollIntoView({ block: 'center' });
            }
        });
        calc();
    }

    // ------------------------------------------------------------ pesanan
    if (page === 'order') {
        const el = $('#order'), url = '/orders/' + el.dataset.token, bad = $('#up-err');
        const up = $('#proof');
        if (up) up.onchange = async () => {
            const file = up.files[0]; if (!file) return;
            showErr(bad); const lab = up.parentElement, txt = lab.firstChild.textContent; lab.firstChild.textContent = 'Mengirim…'; up.disabled = true;
            try { await api(url + '/proof', {}, await shrink(file)); location.reload(); }
            catch (e) { showErr(bad, e.message); lab.firstChild.textContent = txt; up.disabled = false; up.value = ''; }
        };
        const pay = $('#pay-go');
        if (pay) pay.onclick = async () => { pay.disabled = true; showErr(bad); try { location.href = (await api(url + '/pay', {})).url; } catch (e) { showErr(bad, e.message); pay.disabled = false; } };
        const c = $('#cancel');
        if (c) c.onclick = async () => { if (!confirm('Batalkan pesanan ini? Buku yang disimpan untukmu akan dilepas.')) return; c.disabled = true; try { await api(url + '/cancel', {}); location.reload(); } catch (e) { alert(e.message); c.disabled = false; } };
        // status berubah → muat ulang; berhenti saat tab tidak dilihat atau pesanan sudah selesai
        if (!['done', 'cancelled', 'expired', 'refunded'].includes(el.dataset.status)) {
            const every = el.dataset.pay === 'gateway' && el.dataset.status === 'waiting' ? 10000 : 60000;
            setInterval(async () => { if (document.hidden || (up && up.disabled)) return; try { if ((await api(url)).status !== el.dataset.status) location.reload(); } catch { /* coba lagi nanti */ } }, every);
        }
    }
    async function shrink(file) { // foto HP 5–10 MB → ±300 KB
        try {
            const img = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(img.width, img.height)), cv = document.createElement('canvas');
            cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
            const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(img, 0, 0, cv.width, cv.height);
            const b = await new Promise(r => cv.toBlob(r, 'image/jpeg', .82)); if (b) return b;
        } catch { /* format tidak dikenal browser: kirim apa adanya, server yang menolak */ }
        return file;
    }
    const tr = $('#track');
    if (tr) tr.onsubmit = async e => { e.preventDefault(); const er = $('#tr-err'), b = $('button', tr); showErr(er); if (!$('#doc').value.trim() || !$('#tp').value.trim()) return showErr(er, 'Isi nomor pesanan dan nomor WhatsApp.'); b.disabled = true; try { location.href = '/pesanan/' + (await api('/lacak', { doc_no: $('#doc').value.trim(), phone: $('#tp').value.trim() })).token; } catch (x) { showErr(er, x.message); b.disabled = false; } };
})();
