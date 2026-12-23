// Tampilan website yang bisa diubah pemilik (Back Office → Toko Online → Tampilan website).
// Dipakai dua Worker: POS (memeriksa & menyimpan) dan website (menampilkan). Tanpa dependensi.

/** Tema warna. Warna lengkapnya ada di shop/public/style.css ([data-theme]) dan latar bg-<id>.svg */
export const THEMES = [
    { id: 'kertas', name: 'Kertas lipat', sky: '#d9e8fb', colors: ['#2440c4', '#ffc83d', '#fb8fae'] },
    { id: 'senja', name: 'Senja', sky: '#fde5d8', colors: ['#9c2a49', '#ffb648', '#f08a6b'] },
    { id: 'hutan', name: 'Taman', sky: '#dff0e2', colors: ['#0d6048', '#f5cf4c', '#84c494'] },
    { id: 'lavender', name: 'Lavender', sky: '#ebe4fb', colors: ['#5a33ad', '#ffcf5c', '#c5a6f2'] },
    { id: 'kraft', name: 'Kertas kraft', sky: '#f0e5d3', colors: ['#7c3b10', '#f0b541', '#d9a273'] }
];
export const themeOf = id => THEMES.find(x => x.id === id) || THEMES[0];

export const HERO_TITLE = 'Mau baca apa minggu ini?';
export const PICKS_TITLE = 'Pilihan kami';
export const TAGLINE = 'Cari judulnya, pesan dari sini, lalu ambil di toko atau tunggu di rumah.';

/** Halaman info. Teks kosong di pengaturan = teks bawaan di bawah ini */
export const PAGES = {
    'cara-belanja': {
        title: 'Cara belanja',
        text: `1. Cari buku, lalu masukkan ke keranjang.
2. Isi nama dan nomor WhatsApp, lalu pilih cara menerima bukunya.
3. Bayar sesuai total yang tampil. Bila membayar lewat transfer, kirim foto atau tangkapan layar buktinya di halaman pesanan.
4. Kami cek pembayaran, menyiapkan buku, dan mengabarimu lewat WhatsApp.

## Berapa lama buku disimpan untuk saya?

Setelah pesanan dibuat, buku kami tahan selama {batas_bayar} jam. Lewat dari itu, pesanan yang belum dibayar dibatalkan otomatis.`
    },
    retur: {
        title: 'Retur dan pembatalan',
        text: `Pesanan yang belum dibayar bisa kamu batalkan sendiri dari halaman pesanan.

Kalau buku yang kamu terima salah, rusak, atau cacat cetak, hubungi kami lewat {whatsapp} dengan nomor pesanan dan foto bukunya. Kami akan menukar bukunya, atau mengembalikan uangmu bila stok pengganti tidak ada.

Untuk pembatalan setelah pembayaran, hubungi kami sebelum buku dikirim atau diambil.`
    },
    privasi: {
        title: 'Privasi',
        text: `Kami hanya meminta data yang dibutuhkan untuk memproses pesanan: nama, nomor WhatsApp, alamat bila buku dikirim, dan bukti transfer bila kamu membayar lewat transfer.

- Data dipakai untuk menyiapkan, mengirim, dan mengabari pesananmu.
- Alamat dan nomor telepon diteruskan ke kurir hanya untuk pengiriman.
- Pembayaran online diproses oleh Midtrans. Kami tidak menerima nomor kartumu.
- Keranjang disimpan di browser kamu. Data pemesan hanya diingat di perangkat bila kamu mencentang pilihannya.

Untuk melihat atau menghapus datamu, hubungi kami lewat {whatsapp}.`
    }
};
export const TOKENS = [['nama', 'Nama toko'], ['whatsapp', 'Tautan WhatsApp'], ['alamat', 'Alamat toko'], ['jam_buka', 'Jam buka'], ['batas_bayar', 'Batas waktu bayar (jam)']];

export const DEFAULT_LOOK = { theme: 'kertas', logo: null, logo_name: true, hero_title: '', banners: [], picks: { title: '', ids: [] }, pages: { 'cara-belanja': '', retur: '', privasi: '' } };
export const MAX_BANNERS = 6, MAX_PICKS = 12, MAX_PAGE = 8000;

const line = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, n);
const yes = v => v === true || v === 1 || v === '1';
const isDate = s => /^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;

/** Alamat tujuan banner: halaman di website sendiri (/…) atau https://…; selain itu null */
export function cleanLink(v) {
    const s = String(v ?? '').trim().slice(0, 300);
    if (!s) return '';
    if (/^\/(?![/\\])[^\s\\]*$/.test(s)) return s;
    try { const u = new URL(s); return u.protocol === 'https:' ? u.href : null; } catch { return null; }
}

/** Periksa kiriman editor. `fail(pesan)` harus melempar. Bagian yang tidak dikirim memakai nilai lama. */
export function cleanLook(b, cur, fail) {
    const c = { ...DEFAULT_LOOK, ...cur };
    const image = v => { if (!v) return null; if (!/^[\w-]{1,60}$/.test(String(v))) fail('Gambar tidak valid, unggah ulang'); return String(v); };
    if (b.theme !== undefined) { if (!THEMES.some(x => x.id === b.theme)) fail('Tema tidak dikenal'); c.theme = b.theme; }
    if (b.logo !== undefined) c.logo = image(b.logo);
    if (b.logo_name !== undefined) c.logo_name = yes(b.logo_name);
    if (b.hero_title !== undefined) c.hero_title = line(b.hero_title, 80);
    if (b.banners !== undefined) {
        const list = Array.isArray(b.banners) ? b.banners : [];
        if (list.length > MAX_BANNERS) fail(`Banner paling banyak ${MAX_BANNERS}`);
        c.banners = list.map((x, i) => {
            const at = `Banner ${i + 1}: `, x_ = x || {};
            const o = { on: x_.on === undefined || yes(x_.on), image: image(x_.image), only_image: yes(x_.only_image), title: line(x_.title, 80), text: line(x_.text, 200), button: line(x_.button, 30), link: cleanLink(x_.link), start: x_.start || '', end: x_.end || '' };
            if (!o.title) fail(at + 'judul wajib diisi');
            if (o.only_image && !o.image) fail(at + 'unggah gambarnya dulu, atau matikan "Tampilkan gambarnya saja"');
            if (o.link === null) fail(at + 'link harus diawali https:// atau / (halaman di website ini)');
            for (const k of ['start', 'end']) if (o[k] && !isDate(o[k])) fail(at + 'tanggal tidak valid');
            if (o.start && o.end && o.end < o.start) fail(at + 'tanggal selesai lebih awal dari tanggal mulai');
            return o;
        });
    }
    if (b.picks !== undefined) {
        const p = b.picks || {}, ids = [...new Set((Array.isArray(p.ids) ? p.ids : []).map(x => Math.round(Number(x))).filter(x => x > 0))];
        if (ids.length > MAX_PICKS) fail(`Buku pilihan paling banyak ${MAX_PICKS}`);
        c.picks = { title: line(p.title, 60), ids };
    }
    if (b.pages !== undefined) {
        const next = { ...c.pages };
        for (const k of Object.keys(PAGES)) {
            if (!b.pages || b.pages[k] === undefined) continue;
            const s = String(b.pages[k] ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim();
            if (s.length > MAX_PAGE) fail(`Halaman ${PAGES[k].title} terlalu panjang (maksimal ${MAX_PAGE} huruf)`);
            next[k] = s === PAGES[k].text ? '' : s; // sama dengan bawaan → ikut pembaruan teks bawaan
        }
        c.pages = next;
    }
    return c;
}

/** Banner yang tampil pada tanggal `ymd` */
export const activeBanners = (list, ymd) => (Array.isArray(list) ? list : []).filter(b => b.on && (!b.start || b.start <= ymd) && (!b.end || b.end >= ymd));

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/**
 * Teks halaman → HTML aman. Yang dikenali: "## " subjudul, "- " poin, "1. " langkah, **tebal**, alamat https, dan {isian}.
 * tokens: { nama: 'html aman', … }
 */
export function renderText(text, tokens = {}) {
    const inline = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
        .replace(/https?:\/\/(?:(?!&quot;|&lt;|&gt;|&#39;)[^\s<*])+/g, u => { const tail = (u.match(/[.,;:!?)]+$/) || [''])[0], a = u.slice(0, u.length - tail.length); return `<a href="${a}" rel="noopener">${a}</a>${tail}`; })
        .replace(/\{(\w+)\}/g, (m, k) => Object.hasOwn(tokens, k) ? tokens[k] : m);
    const out = [];
    let para = [], list = null;
    const flush = () => {
        if (para.length) out.push(`<p>${para.join('<br>')}</p>`);
        if (list) out.push(`<${list.tag}>${list.items.map(x => `<li>${x}</li>`).join('')}</${list.tag}>`);
        para = []; list = null;
    };
    for (const raw of String(text || '').split('\n')) {
        const s = raw.trim();
        let m;
        if (!s) { flush(); continue; }
        if ((m = s.match(/^#{1,3}\s+(.+)$/))) { flush(); out.push(`<h2>${inline(m[1])}</h2>`); continue; }
        if ((m = s.match(/^[-•]\s+(.+)$/)) || (m = s.match(/^\d{1,2}[.)]\s+(.+)$/))) {
            const tag = /^\d/.test(s) ? 'ol' : 'ul';
            if (!list || list.tag !== tag) { flush(); list = { tag, items: [] }; }
            list.items.push(inline(m[1]));
            continue;
        }
        if (list) flush();
        para.push(inline(s));
    }
    flush();
    return out.join('');
}
