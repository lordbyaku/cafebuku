// Tampilan website (HTML dirender di server supaya cepat dan terbaca Google)
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const rp = n => 'Rp' + Math.round(Number(n) || 0).toLocaleString('id-ID');
export const slug = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
export const bookUrl = b => `/buku/${b.id}-${slug(b.title || b.name) || 'buku'}`;
export const catUrl = c => `/kategori/${c.id}-${slug(c.name) || 'kategori'}`;
const wa = (n, text) => `https://wa.me/${esc(n)}?text=${encodeURIComponent(text)}`;
const json = o => JSON.stringify(o).replace(/</g, '\\u003c');

const I = {
    search: '<path d="m21 21-4.3-4.3M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14Z"/>',
    bag: '<path d="M5 8h14l1 12H4L5 8Zm4 0V6a3 3 0 0 1 6 0v2"/>',
    truck: '<path d="M3 6h11v10H3zM14 10h4l3 3v3h-7M7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm10 0a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z"/>',
    store: '<path d="M4 9v11h16V9M3 9l2-5h14l2 5a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0Zm6 11v-6h6v6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    home: '<path d="M4 11 12 4l8 7v9h-5v-6H9v6H4z"/>',
    books: '<path d="M4 4h4v16H4zM8 6h4v14H8zM13 5.5l3.9-1 3.9 14.6-3.9 1z"/>',
    scissors: '<path d="M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm0 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12"/>'
};
export const icon = (n, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${I[n]}</svg>`;

// ---------------------------------------------------------------- sampul
// Buku tanpa foto mendapat sampul kolase kertas potong; bentuk & warnanya tetap untuk judul yang sama
const PAPERS = [['#2a46d4', '#ffc83d', '#f7a8b8', '#fff'], ['#e5385e', '#ffd9a0', '#1b2250', '#fff'], ['#12805c', '#c9ecd8', '#ffc83d', '#fff'], ['#ffc83d', '#2a46d4', '#e5385e', '#1b2250'], ['#bfe0f5', '#1b2250', '#e5385e', '#1b2250'], ['#6b3fa0', '#f7a8b8', '#ffc83d', '#fff'], ['#f7a8b8', '#12805c', '#1b2250', '#1b2250']];
const CUTS = [
    '<path fill="A" d="M0 150V98l18-14 22 16 20-24 24 18 16-12v68Z"/><circle fill="B" cx="74" cy="66" r="11"/>',
    '<path fill="A" d="M100 60 62 78l8 22-30 8 6 42h54Z"/><path fill="B" d="m18 104 14 10-6 18-18-2Z"/>',
    '<path fill="A" d="M10 150c0-34 16-58 40-58s40 24 40 58Z"/><path fill="B" d="M30 150c0-20 8-34 20-34s20 14 20 34Z"/>',
    '<path fill="A" d="M0 84 100 104v14L0 98Zm0 30 100 20v16H0Z"/><path fill="B" d="m70 62 9 13 15 2-11 11 3 15-14-7-14 7 3-15-11-11 15-2Z" transform="translate(0 4)"/>',
    '<path fill="A" d="M52 150V84c14-2 26 8 28 20-10 4-20 2-26-6v52Z"/><path fill="B" d="M52 122c-14-4-26 4-30 16 12 6 24 2 30-6Z"/>',
    '<path fill="A" d="M8 150V92h22v58ZM36 150V80h18v70ZM60 150v-50h14v50ZM80 150V86h12v64Z"/><path fill="B" d="M8 102h22v7H8ZM36 92h18v5H36Z"/>'
];
export function cover(b, eager = false) {
    const title = b.title || b.name || '';
    if (b.image) return `<span class="cv"><img src="/img/${esc(b.image)}" alt="Sampul ${esc(title)}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async" width="300" height="450"></span>`;
    const h = (Number(b.id) * 2654435761) >>> 0;
    const p = PAPERS[h % PAPERS.length], cut = CUTS[(h >>> 8) % CUTS.length];
    const size = title.length > 60 ? 's' : title.length > 28 ? 'm' : 'l';
    return `<span class="cv cv-auto" style="background:${p[0]};color:${p[3]}"><svg viewBox="0 0 100 150" preserveAspectRatio="none" aria-hidden="true">${cut.replace(/"A"/g, `"${p[1]}"`).replace(/"B"/g, `"${p[2]}"`)}</svg><b class="cv-${size}">${esc(title)}</b></span>`;
}

const priceTag = b => `<span class="price">${b.list_price > b.price ? `<b class="sale">${rp(b.price)}</b> <s>${rp(b.list_price)}</s>` : `<b>${rp(b.price)}</b>`}</span>`;
const buyData = b => `data-add="${b.id}" data-t="${esc(b.title)}"`;
export function card(b) {
    const off = b.list_price > b.price ? Math.round((1 - b.price / b.list_price) * 100) : 0;
    return `<li class="card"><a href="${bookUrl(b)}">${off ? cover(b).replace(/<\/span>$/, `<span class="off">Hemat ${off}%</span></span>`) : cover(b)}<span class="t">${esc(b.title)}</span><span class="au">${esc(b.author || b.publisher || '')}</span>${priceTag(b)}</a>
        ${b.stock > 0 ? `<button class="add" ${buyData(b)} aria-label="Tambah ${esc(b.title)} ke keranjang">${icon('plus')}</button>` : '<span class="gone">Stok habis</span>'}</li>`;
}
const grid = list => `<ul class="grid">${list.map(card).join('')}</ul>`;

// ---------------------------------------------------------------- kerangka
const DOCK = [['home', '/', 'Beranda', 'home'], ['list', '/katalog', 'Koleksi', 'books'], ['track', '/lacak', 'Lacak', 'truck'], ['cart', '/keranjang', 'Keranjang', 'bag']]; // menu bawah di HP
export function layout(c, { title, desc = '', path = '/', body, noindex = false, ld = null, page = '', q = '', image = '' }) {
    const { cfg, env, cats, host } = c;
    const site = env.SITE_URL, name = cfg.name || 'Buku Gunting Kertas';
    const full = title ? `${title} | ${name}` : `${name}, toko buku online`;
    const hide = noindex || new URL(site).host !== host;
    return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(full)}</title><meta name="description" content="${esc(desc.slice(0, 160))}">${hide ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${esc(site + path)}">`}
<meta property="og:title" content="${esc(title || name)}"><meta property="og:description" content="${esc(desc.slice(0, 160))}"><meta property="og:type" content="website"><meta property="og:url" content="${esc(site + path)}">${image ? `<meta property="og:image" content="${esc(site + image)}">` : ''}
<meta name="theme-color" content="#d9e8fb"><link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="preload" href="/fonts/bricolage.woff2" as="font" type="font/woff2" crossorigin><link rel="stylesheet" href="/style.css?v=2"><script src="/app.js?v=2" defer></script>
${ld ? `<script type="application/ld+json">${json(ld)}</script>` : ''}</head><body data-page="${page}" data-open="${cfg.open ? 1 : 0}" data-max="${cfg.max_qty || 10}">
<a class="skip" href="#isi">Langsung ke isi</a>
${cfg.announcement ? `<p class="note">${esc(cfg.announcement)}</p>` : ''}${cfg.open ? '' : '<p class="note closed">Pemesanan online belum dibuka. Kamu tetap bisa melihat koleksi kami.</p>'}
<header class="top liquid" data-lens="26" data-blur="9">
<a class="logo" href="/" aria-label="${esc(name)}, ke beranda">${icon('scissors')}<span>${esc(name)}</span></a>
${page === 'home' ? '<span class="sp"></span>' : searchForm(q)}
<nav><a href="/katalog">Koleksi</a><a href="/lacak">Lacak<span class="w"> pesanan</span></a></nav>
<a class="cart" href="/keranjang" aria-label="Keranjang">${icon('bag')}<span class="cart-n" hidden>0</span></a>
</header><main id="isi">${body}</main>
<footer class="glass"><div class="ft"><div><b>${esc(name)}</b><p>${esc(cfg.address || '')}</p>${cfg.hours ? `<p>Buka ${esc(cfg.hours)}</p>` : ''}</div>
<div><b>Belanja</b><a href="/katalog">Semua buku</a><a href="/katalog?urut=terlaris">Terlaris</a>${(cats || []).slice(0, 4).map(x => `<a href="${catUrl(x)}">${esc(x.name)}</a>`).join('')}</div>
<div><b>Bantuan</b><a href="/cara-belanja">Cara belanja</a><a href="/lacak">Lacak pesanan</a><a href="/retur">Retur dan pembatalan</a><a href="/privasi">Privasi</a>${cfg.wa ? `<a href="${wa(cfg.wa, 'Halo ' + name + ', saya mau bertanya.')}" rel="noopener">Chat WhatsApp</a>` : ''}${cfg.instagram ? `<a href="https://instagram.com/${encodeURIComponent(cfg.instagram.replace(/^@/, ''))}" rel="noopener">Instagram</a>` : ''}</div></div></footer>
<nav class="dock liquid" data-lens="22" data-blur="7" aria-label="Menu utama">${DOCK.map(([k, href, label, ic]) => `<a href="${href}" ${page === k ? 'aria-current="page"' : ''}>${icon(ic)}<span>${label}</span>${k === 'cart' ? '<span class="cart-n" hidden>0</span>' : ''}</a>`).join('')}</nav>
<div id="toast" role="status" aria-live="polite"></div></body></html>`;
}
export const searchForm = (q = '', big = false) => `<form class="search ${big ? 'big' : ''}" action="/katalog" role="search"><label class="sr" for="q${big ? 'b' : ''}">Cari buku</label><input id="q${big ? 'b' : ''}" name="q" type="search" value="${esc(q)}" placeholder="Judul, penulis, atau ISBN" autocomplete="off" maxlength="80"><button aria-label="Cari">${icon('search')}</button><div class="sug" hidden></div></form>`;

// ---------------------------------------------------------------- halaman
export function home(c, d) {
    const { cfg } = c;
    const fan = d.hero.slice(0, 5);
    return layout(c, {
        page: 'home', desc: cfg.tagline || `Belanja buku online di ${cfg.name}. Ambil di toko atau kirim ke rumah.`,
        ld: { '@context': 'https://schema.org', '@type': 'BookStore', name: cfg.name, url: c.env.SITE_URL, address: cfg.address || undefined },
        body: `<section class="hero"><div class="wrap"><div class="hx"><h1>Mau baca apa minggu ini?</h1><p>${esc(cfg.tagline || 'Cari judulnya, pesan dari sini, lalu ambil di toko atau tunggu di rumah.')}</p></div>
        <div class="fan">${fan.map((b, i) => `<a href="${bookUrl(b)}" class="f${i}" aria-label="${esc(b.title)}">${cover(b, true)}</a>`).join('')}</div>
        <div class="slab liquid" data-lens="60">${searchForm('', true)}</div></div></section>
        <div class="wrap">
        ${d.cats.length ? `<nav class="cats" aria-label="Kategori">${d.cats.map(x => `<a href="${catUrl(x)}">${esc(x.name)}<small>${Number(x.n).toLocaleString('id-ID')}</small></a>`).join('')}</nav>` : ''}
        ${d.top.length ? row('Paling banyak dibeli', '/katalog?urut=terlaris', d.top) : ''}
        ${d.fresh.length ? row('Baru datang', '/katalog?urut=terbaru', d.fresh) : ''}
        ${!d.top.length && !d.fresh.length ? '<p class="empty glass">Koleksi sedang disiapkan. Coba kembali sebentar lagi.</p>' : ''}
        <section class="how glass pad">${cfg.pickup ? `<div>${icon('store')}<h2>Ambil di toko</h2><p>${esc(cfg.address || 'Kami kabari lewat WhatsApp saat bukumu siap diambil.')}</p></div>` : ''}${cfg.ship ? `<div>${icon('truck')}<h2>Kirim ke rumah</h2><p>Ongkir dihitung dari berat buku dan provinsi tujuan, tampil sebelum kamu bayar.</p></div>` : ''}<div>${icon('bag')}<h2>Tanpa daftar akun</h2><p>Cukup nama dan nomor WhatsApp. Pesanan bisa dilacak kapan saja.</p></div></section></div>`
    });
}
const row = (title, href, list) => `<section class="row glass pad"><div class="rh"><h2>${title}</h2><a href="${href}">Lihat semua</a></div>${grid(list)}</section>`;

const SORTS = [['terbaru', 'Terbaru'], ['terlaris', 'Terlaris'], ['termurah', 'Harga terendah'], ['termahal', 'Harga tertinggi']];
export function listing(c, d) {
    const cur = d.cat ? catUrl(d.cat) : '/katalog';
    const link = o => { const p = new URLSearchParams(); if (d.q) p.set('q', d.q); if (o.urut && o.urut !== 'terbaru') p.set('urut', o.urut); if (o.hal > 1) p.set('hal', o.hal); const s = p.toString(); return esc(cur + (s ? '?' + s : '')); };
    const title = d.q ? `Hasil untuk “${d.q}”` : d.cat ? d.cat.name : 'Semua buku';
    return layout(c, {
        title, path: cur, q: d.q, page: 'list', noindex: !!d.q || d.page > 1, desc: `${d.cat ? 'Buku ' + d.cat.name : 'Koleksi buku'} di ${c.cfg.name}. Cek harga dan stok, pesan online.`,
        body: `<div class="wrap list"><aside class="glass"><details ${d.cat ? '' : ''}><summary>Kategori</summary><nav><a href="/katalog" ${!d.cat && !d.q ? 'aria-current="page"' : ''}>Semua buku</a>${d.cats.map(x => `<a href="${catUrl(x)}" ${d.cat && d.cat.id === x.id ? 'aria-current="page"' : ''}>${esc(x.name)}</a>`).join('')}</nav></details></aside>
        <div class="glass pad"><div class="lh"><h1>${esc(title)}</h1>${d.q ? '' : `<nav class="sort" aria-label="Urutkan">${SORTS.map(([k, l]) => `<a href="${link({ urut: k })}" ${d.sort === k ? 'aria-current="true"' : ''}>${l}</a>`).join('')}</nav>`}</div>
        ${d.items.length ? grid(d.items) : `<div class="empty"><p>${d.q ? 'Belum ada buku yang cocok. Coba kata yang lebih pendek, atau cari nama penulisnya.' : 'Belum ada buku yang tersedia di sini.'}</p>${d.q && c.cfg.wa ? `<a class="btn line" href="${wa(c.cfg.wa, `Halo, apakah ada buku "${d.q}"?`)}" rel="noopener">Tanyakan lewat WhatsApp</a>` : ''}</div>`}
        ${d.page > 1 || d.more ? `<nav class="pg" aria-label="Halaman">${d.page > 1 ? `<a class="btn line" rel="prev" href="${link({ urut: d.sort, hal: d.page - 1 })}">Sebelumnya</a>` : '<span></span>'}<span>Halaman ${d.page}</span>${d.more ? `<a class="btn line" rel="next" href="${link({ urut: d.sort, hal: d.page + 1 })}">Berikutnya</a>` : '<span></span>'}</nav>` : ''}</div></div>`
    });
}

export function book(c, b, more) {
    const { cfg } = c, cat = c.cats.find(x => x.id === b.category_id);
    const stock = b.stock <= 0 ? '<p class="st no">Stok habis</p>' : b.stock <= 3 ? `<p class="st low">Sisa ${b.stock} buku</p>` : '<p class="st ok">Stok tersedia</p>';
    const facts = [['Penulis', b.author], ['Penerbit', b.publisher], ['Tahun terbit', b.year], ['ISBN', b.isbn], ['Format', b.format], ['Bahasa', b.language], ['Jumlah halaman', b.pages], ['Berat', b.weight ? b.weight + ' gram' : '']].filter(x => x[1]);
    const u = bookUrl(b);
    return layout(c, {
        title: b.author ? `${b.title}, ${b.author}` : b.title, path: u, page: 'book', image: b.image ? '/img/' + b.image : '',
        desc: b.description || `${b.title}${b.author ? ' karya ' + b.author : ''}. ${rp(b.price)} di ${cfg.name}.`,
        ld: { '@context': 'https://schema.org', '@type': ['Product', 'Book'], name: b.title, isbn: b.isbn || undefined, author: b.author ? { '@type': 'Person', name: b.author } : undefined, image: b.image ? c.env.SITE_URL + '/img/' + b.image : undefined, description: b.description || undefined, offers: { '@type': 'Offer', priceCurrency: 'IDR', price: b.price, availability: 'https://schema.org/' + (b.stock > 0 ? 'InStock' : 'OutOfStock'), url: c.env.SITE_URL + u } },
        body: `<div class="wrap"><nav class="crumb" aria-label="Posisi halaman"><a href="/katalog">Koleksi</a>${cat ? ` <a href="${catUrl(cat)}">${esc(cat.name)}</a>` : ''}</nav>
        <article class="book"><div class="bc">${cover(b, true)}</div><div class="bi glass pad"><h1>${esc(b.title)}</h1>${b.author ? `<p class="by"><a href="/katalog?q=${encodeURIComponent(b.author)}">${esc(b.author)}</a></p>` : ''}
        <div class="buy">${priceTag(b)}${stock}${b.stock > 0 && cfg.open ? `<div class="bb liquid" data-lens="22" data-blur="7"><div class="qty"><button type="button" data-q="-1" aria-label="Kurangi">−</button><input id="bq" type="number" inputmode="numeric" value="1" min="1" max="${Math.min(b.stock, cfg.max_qty || 10)}" aria-label="Jumlah"><button type="button" data-q="1" aria-label="Tambah">+</button></div><button class="btn" ${buyData(b)} data-qty="#bq">Masukkan keranjang</button></div>` : cfg.wa ? `<a class="btn line" href="${wa(cfg.wa, `Halo, saya mencari buku "${b.title}"${b.isbn ? ` (ISBN ${b.isbn})` : ''}. Apakah bisa dipesankan?`)}" rel="noopener">Tanyakan lewat WhatsApp</a>` : ''}</div>
        ${b.description ? `<section class="syn"><h2>Tentang buku ini</h2><p>${esc(b.description).replace(/\n/g, '<br>')}</p></section>` : ''}
        <section><h2>Detail</h2><dl>${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl></section></div></article>
        ${more.length ? row(cat ? `Lainnya di ${esc(cat.name)}` : 'Buku lainnya', cat ? catUrl(cat) : '/katalog', more) : ''}</div>`
    });
}

export const cartPage = c => layout(c, {
    title: 'Keranjang', noindex: true, page: 'cart',
    body: '<div class="wrap narrow glass pad"><h1>Keranjang</h1><div id="cart"><p class="load">Memeriksa harga dan stok…</p></div></div>'
});

export function checkoutPage(c) {
    const { cfg, env, gateway } = c;
    const f = (id, label, attr = '', help = '') => `<div class="fd" data-f="${id}"><label for="${id}">${label}</label><input id="${id}" name="${id}" ${attr}>${help ? `<small>${help}</small>` : ''}<p class="err" hidden></p></div>`;
    const radio = (name, v, title, text, on, ic) => `<label class="opt"><input type="radio" name="${name}" value="${v}" ${on ? 'checked' : ''}><span>${ic ? icon(ic) : ''}<b>${title}</b><small>${text}</small></span></label>`;
    return layout(c, {
        title: 'Checkout', noindex: true, page: 'checkout',
        body: `<div class="wrap"><h1>Checkout</h1><form id="co" class="co" novalidate><div>
        <fieldset class="glass pad"><legend>Data pemesan</legend>${f('name', 'Nama lengkap', 'autocomplete="name" maxlength="80" required')}${f('phone', 'Nomor WhatsApp', 'type="tel" inputmode="tel" autocomplete="tel" placeholder="081234567890" maxlength="20" required', 'Kabar pesanan kami kirim ke nomor ini.')}</fieldset>
        <fieldset class="glass pad" data-f="delivery"><legend>Cara menerima buku</legend><div class="opts">${cfg.pickup ? radio('delivery', 'pickup', 'Ambil di toko', esc(cfg.address || cfg.outlet || 'Gratis') + (cfg.hours ? `. Buka ${esc(cfg.hours)}` : ''), true, 'store') : ''}${cfg.ship ? radio('delivery', 'ship', 'Kirim ke alamat', 'Ongkir sesuai berat dan provinsi', !cfg.pickup, 'truck') : ''}</div><p class="err" hidden></p>
        ${cfg.ship ? `<div id="addr" ${cfg.pickup ? 'hidden' : ''}><div class="fd" data-f="street"><label for="street">Alamat lengkap</label><textarea id="street" name="street" rows="2" autocomplete="street-address" maxlength="300" placeholder="Jalan, nomor rumah, RT/RW, patokan"></textarea><p class="err" hidden></p></div>
        <div class="two">${f('district', 'Kecamatan', 'maxlength="80"')}${f('city', 'Kota atau kabupaten', 'autocomplete="address-level2" maxlength="80"')}</div>
        <div class="two"><div class="fd" data-f="province"><label for="province">Provinsi</label><select id="province" name="province"><option value="">Pilih provinsi</option>${(cfg.provinces || []).map(p => `<option>${esc(p)}</option>`).join('')}</select><p class="err" hidden></p></div>${f('postal', 'Kode pos', 'inputmode="numeric" autocomplete="postal-code" maxlength="5"')}</div></div>` : ''}</fieldset>
        <fieldset class="glass pad" data-f="pay_method"><legend>Pembayaran</legend><div class="opts">${cfg.pay_transfer ? radio('pay_method', 'transfer', 'Transfer bank', 'Nomor rekening tampil setelah pesanan dibuat', true) : ''}${gateway ? radio('pay_method', 'gateway', 'QRIS, e-wallet, virtual account, kartu', 'Terkonfirmasi otomatis lewat Midtrans', !cfg.pay_transfer) : ''}</div><p class="err" hidden></p></fieldset>
        <fieldset class="glass pad"><legend>Catatan</legend>${f('note', 'Catatan untuk toko (opsional)', 'maxlength="200"')}<label class="chk"><input type="checkbox" id="remember"> Ingat data saya di perangkat ini</label></fieldset></div>
        <aside class="sum glass pad"><h2>Ringkasan</h2><div id="sum"><p class="load">Menghitung…</p></div><p class="err" id="co-err" role="alert" hidden></p><button class="btn full" id="co-go" disabled>Buat pesanan</button><p class="fine">Dengan memesan, kamu setuju dengan <a href="/retur">ketentuan retur</a> dan <a href="/privasi">kebijakan privasi</a>.</p></aside></form></div>`
    });
}

// ---------------------------------------------------------------- pesanan
const STEPS = { pickup: [['paid', 'Pembayaran diterima'], ['packing', 'Buku disiapkan'], ['ready', 'Siap diambil'], ['done', 'Sudah diambil']], ship: [['paid', 'Pembayaran diterima'], ['packing', 'Buku disiapkan'], ['shipped', 'Dikirim'], ['done', 'Diterima']] };
const HEAD = {
    waiting: ['Menunggu pembayaran', 'Selesaikan pembayaran agar bukunya kami siapkan.'], verifying: ['Bukti transfer sedang dicek', 'Kami cocokkan dengan mutasi rekening pada jam buka toko.'],
    paid: ['Pembayaran diterima', 'Bukumu segera kami siapkan.'], packing: ['Bukumu sedang disiapkan', 'Kami kabari lewat WhatsApp begitu selesai.'], ready: ['Siap diambil di toko', 'Tunjukkan nomor pesanan ini ke kasir.'],
    shipped: ['Pesanan dalam perjalanan', 'Pakai nomor resi untuk melacak kiriman.'], done: ['Pesanan selesai', 'Terima kasih, selamat membaca.'], cancelled: ['Pesanan dibatalkan', ''], expired: ['Batas waktu pembayaran lewat', 'Bukunya sudah kami lepas untuk pembeli lain. Silakan pesan lagi.'], refunded: ['Pesanan dikembalikan', 'Uang dikembalikan oleh toko ke rekeningmu.']
};
const wib = ms => new Date(ms).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) + ' WIB';
export function orderPage(c, o) {
    const [h, sub] = HEAD[o.status] || [o.status, ''];
    const steps = STEPS[o.delivery], at = steps.findIndex(s => s[0] === o.status);
    const unpaid = ['waiting', 'verifying'].includes(o.status);
    const a = o.address;
    return layout(c, {
        title: 'Pesanan ' + o.doc_no, noindex: true, page: 'order',
        body: `<div class="wrap narrow" id="order" data-token="${esc(o.token)}" data-status="${esc(o.status)}" data-pay="${esc(o.pay_method)}"><header class="oh glass pad"><p class="no">${esc(o.doc_no)}</p><h1>${h}</h1>${sub ? `<p>${sub}</p>` : ''}${o.cancel_reason ? `<p>Alasan: ${esc(o.cancel_reason)}</p>` : ''}${at >= 0 ? `<ol class="steps">${steps.map(([k, l], i) => `<li class="${i < at ? 'past' : i === at ? 'now' : ''}" ${i === at ? 'aria-current="step"' : ''}>${l}</li>`).join('')}</ol>` : ''}</header>
        ${o.proof_note && o.status === 'waiting' ? `<div class="box warn glass pad"><b>Bukti transfer sebelumnya belum bisa kami terima</b><p>${esc(o.proof_note)}</p></div>` : ''}
        ${unpaid && o.pay_method === 'transfer' ? `<section class="box pay glass pad"><h2>${o.status === 'waiting' ? 'Transfer tepat sebesar' : 'Rincian transfer'}</h2><p class="amt">${rp(o.total)} <button class="mini" data-copy="${o.total}">Salin</button></p>
            ${o.banks.map(b => `<div class="bank"><div><b>${esc(b.bank)}</b><span class="num">${esc(b.number)}</span><small>a.n. ${esc(b.holder)}</small></div><button class="mini" data-copy="${esc(b.number.replace(/\s/g, ''))}">Salin nomor</button></div>`).join('')}
            <p>Tulis <b>${esc(o.doc_no)}</b> di berita transfer. ${o.status === 'waiting' ? `Batas waktu ${wib(o.expires_at)}.` : ''}</p>
            <label class="btn full up">${o.proof ? 'Kirim ulang bukti transfer' : 'Kirim bukti transfer'}<input type="file" id="proof" accept="image/*"></label><p class="err" id="up-err" role="alert" hidden></p></section>` : ''}
        ${unpaid && o.pay_method === 'gateway' ? `<section class="box pay glass pad"><h2>Total pembayaran</h2><p class="amt">${rp(o.total)}</p><button class="btn full" id="pay-go">Bayar sekarang</button><p class="err" id="up-err" role="alert" hidden></p><p>Batas waktu ${wib(o.expires_at)}.</p></section>` : ''}
        ${o.status === 'shipped' || (o.resi && o.status === 'done') ? `<section class="box glass pad"><h2>Pengiriman</h2><p>${esc(o.courier)}${o.resi ? `, resi <b class="num">${esc(o.resi)}</b> <button class="mini" data-copy="${esc(o.resi)}">Salin</button>` : ''}</p></section>` : ''}
        <section class="slip"><ul>${o.items.map(l => `<li><span>${esc(l.name)}<small>${l.qty} × ${rp(l.price)}</small></span><b>${rp(l.qty * l.price)}</b></li>`).join('')}</ul>
        <dl><div><dt>Subtotal</dt><dd>${rp(o.subtotal)}</dd></div>${o.tax ? `<div><dt>Pajak</dt><dd>${rp(o.tax)}</dd></div>` : ''}${o.delivery === 'ship' ? `<div><dt>Ongkos kirim</dt><dd>${rp(o.shipping)}</dd></div>` : ''}<div class="tot"><dt>Total</dt><dd>${rp(o.total)}</dd></div></dl>
        <p>${o.delivery === 'ship' && a ? `<b>Dikirim ke</b><br>${esc(o.customer_name)}<br>${esc(a.street)}, ${esc(a.district)}, ${esc(a.city)}, ${esc(a.province)} ${esc(a.postal)}` : `<b>Diambil di</b><br>${esc(o.store.name)}${o.store.address ? '<br>' + esc(o.store.address) : ''}${o.store.hours ? '<br>Buka ' + esc(o.store.hours) : ''}`}</p></section>
        <div class="oa">${o.wa ? `<a class="btn line" href="${wa(o.wa, `Halo, saya mau bertanya tentang pesanan ${o.doc_no}.`)}" rel="noopener">Tanya lewat WhatsApp</a>` : ''}${o.status === 'waiting' ? '<button class="btn quiet" id="cancel">Batalkan pesanan</button>' : ''}</div><p class="fine">Simpan alamat halaman ini untuk melihat status pesananmu, atau buka menu Lacak pesanan.</p></div>`
    });
}

export const trackPage = c => layout(c, {
    title: 'Lacak pesanan', path: '/lacak', page: 'track', desc: 'Lihat status pesanan bukumu.',
    body: '<div class="wrap narrow glass pad"><h1>Lacak pesanan</h1><form id="track" novalidate><div class="fd"><label for="doc">Nomor pesanan</label><input id="doc" placeholder="WEB-261222-0001" maxlength="30" autocapitalize="characters"></div><div class="fd"><label for="tp">Nomor WhatsApp saat memesan</label><input id="tp" type="tel" inputmode="tel" maxlength="20" autocomplete="tel"></div><p class="err" id="tr-err" role="alert" hidden></p><button class="btn full">Lihat pesanan</button></form></div>'
});

export function infoPage(c, key) {
    const { cfg } = c;
    const chat = cfg.wa ? ` lewat <a href="${wa(cfg.wa, 'Halo, saya butuh bantuan.')}" rel="noopener">WhatsApp</a>` : '';
    const P = {
        'cara-belanja': ['Cara belanja', `<ol><li>Cari buku, lalu masukkan ke keranjang.</li><li>Isi nama dan nomor WhatsApp. Pilih ${cfg.pickup && cfg.ship ? 'ambil di toko atau kirim ke alamat' : cfg.ship ? 'alamat pengiriman' : 'ambil di toko'}.</li><li>Bayar sesuai total yang tampil${cfg.pay_transfer ? ', lalu kirim foto atau tangkapan layar bukti transfer di halaman pesanan' : ''}.</li><li>Kami cek pembayaran, menyiapkan buku, dan mengabarimu lewat WhatsApp.</li></ol><h2>Berapa lama buku disimpan untuk saya?</h2><p>Setelah pesanan dibuat, buku kami tahan selama ${cfg.hold_hours || 24} jam. Lewat dari itu, pesanan yang belum dibayar dibatalkan otomatis.</p>`],
        retur: ['Retur dan pembatalan', `<p>Pesanan yang belum dibayar bisa kamu batalkan sendiri dari halaman pesanan.</p><p>Kalau buku yang kamu terima salah, rusak, atau cacat cetak, hubungi kami${chat} dengan nomor pesanan dan foto bukunya. Kami akan menukar bukunya, atau mengembalikan uangmu bila stok pengganti tidak ada.</p><p>Untuk pembatalan setelah pembayaran, hubungi kami sebelum buku dikirim atau diambil.</p>`],
        privasi: ['Privasi', `<p>Kami hanya meminta data yang dibutuhkan untuk memproses pesanan: nama, nomor WhatsApp, alamat bila buku dikirim, dan bukti transfer bila kamu membayar lewat transfer.</p><ul><li>Data dipakai untuk menyiapkan, mengirim, dan mengabari pesananmu.</li><li>Alamat dan nomor telepon diteruskan ke kurir hanya untuk pengiriman.</li><li>Pembayaran online diproses oleh Midtrans. Kami tidak menerima nomor kartumu.</li><li>Keranjang disimpan di browser kamu. Data pemesan hanya diingat di perangkat bila kamu mencentang pilihannya.</li></ul><p>Untuk melihat atau menghapus datamu, hubungi kami${chat}.</p>`]
    };
    const p = P[key];
    return layout(c, { title: p[0], path: '/' + key, desc: p[0] + ' di ' + cfg.name, body: `<div class="wrap narrow prose glass pad"><h1>${p[0]}</h1>${p[1]}</div>` });
}
export const message = (c, title, text) => layout(c, { title, noindex: true, body: `<div class="wrap narrow empty glass"><h1>${esc(title)}</h1><p>${esc(text)}</p><a class="btn" href="/katalog">Lihat koleksi buku</a></div>` });
