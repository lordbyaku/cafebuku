// Data demo ReLa POS - Buku & Cafe: Toko Utama (buku + kafe) & Cabang 1 (buku saja), 10.000+ judul fiktif,
// transaksi harian 1–16 Desember oleh akun kasir harian (shift pagi & sore, dikirim sebagai operasi offline bertanggal),
// tutup hari 1–15 Desember, biaya operasional, lalu kegiatan "hari ini" (retur & tukar, PO → penerimaan, transfer, opname, settlement).
//
//   node scripts/demo-buku.mjs http://localhost:8787 [--year 2026]
//   node scripts/demo-buku.mjs https://pos.bukuguntingkertas.com --live
//
// Lokal: database kosong (penyiapan pertama). Akun & PIN ditulis ke .demo-buku.md (tidak ikut git), tidak dicetak.
// --live: membuat USAHA DEMO TERPISAH lewat akun admin (email & password admin diketik di terminal, tidak disimpan);
//         usaha asli tidak tersentuh. Akun & PIN usaha demo ditulis ke .demo-buku-live.md. Transaksi 1 Des s/d hari ini.
import { writeFileSync } from 'node:fs';
import { randomUUID, randomBytes, randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import '../public/js/shared/money.js';
import '../public/js/shared/retail.js';

const { Retail } = globalThis;
const BASE = (process.argv.find(a => /^https?:\/\//.test(a)) || 'http://localhost:8787').replace(/\/$/, '');
const LIVE = process.argv.includes('--live');
const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE);
if (!LOCAL && !LIVE) { console.error('Server non-lokal: tambahkan --live (membuat usaha demo terpisah lewat akun admin).'); process.exit(1); }
if (LIVE && !LOCAL && !/^https:\/\//.test(BASE)) { console.error('--live hanya lewat https.'); process.exit(1); }
const YEAR = Number((process.argv.find(a => /^--year=/.test(a)) || '').split('=')[1]) || new Date().getFullYear();
// Hari "ini" = hari terakhir data demo (1 Des s/d hari ini bila masih Desember; selain itu 16 hari)
const TODAY_WIB = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
const DAYS = TODAY_WIB.startsWith(`${YEAR}-12-`) && Number(TODAY_WIB.slice(8)) >= 15 ? Number(TODAY_WIB.slice(8)) : 16;
const OPS_BATCH = LIVE ? 25 : 100, IMPORT_BATCH = LIVE ? 500 : 2000;
const log = (...x) => console.log(...x);

// ---------------------------------------------------------------- utilitas
let seed = 20261201;
const rand = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const rnd = n => Math.floor(rand() * n);
const pick = a => a[rnd(a.length)];
const weighted = list => { const s = list.reduce((x, [, w]) => x + w, 0); let r = rand() * s; for (const [v, w] of list) { if ((r -= w) < 0) return v; } return list[list.length - 1][0]; };
const r1000 = n => Math.round(n / 1000) * 1000;
const at = (day, h, m) => Date.UTC(YEAR, 11, day, h - 7, m, rnd(60)); // jam WIB → UTC
const ymd = day => `${YEAR}-12-${String(day).padStart(2, '0')}`;

async function call(method, path, body, headers = {}) {
    const res = await fetch(BASE + '/api' + path, { method, headers: { 'content-type': 'application/json', ...headers }, body: body != null ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => ({}));
    if (res.status >= 400) throw new Error(`${method} ${path} → ${res.status} ${JSON.stringify(data).slice(0, 300)}`);
    return data;
}
async function ops(H, list) {
    const out = [];
    for (let i = 0; i < list.length; i += OPS_BATCH) out.push(...(await call('POST', '/t/ops', { ops: list.slice(i, i + OPS_BATCH) }, H)).results);
    const bad = out.filter(r => !r.ok);
    if (bad.length) throw new Error('Operasi ditolak: ' + JSON.stringify(bad.slice(0, 3)).slice(0, 400));
    return out;
}
const op = (type, order_id, payload, extra = {}) => ({ op_id: randomUUID(), type, order_id, payload, ...extra });

// ---------------------------------------------------------------- 1. pemilik & outlet
let email = 'pemilik@bukucafe.test';
let password = randomBytes(9).toString('base64url');
let reg, A = null, adminEmail = '', adminPw = '';
if (LIVE) {
    // admin mengetik email & password di terminal (password tidak ditampilkan & tidak disimpan)
    const { createInterface } = await import('node:readline');
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: !!process.stdin.isTTY });
    const lines = [], waiting = [];
    rl.on('line', l => (waiting.length ? waiting.shift()(l) : lines.push(l)));
    let mute = false;
    const write = rl._writeToOutput ? rl._writeToOutput.bind(rl) : null;
    if (write) rl._writeToOutput = x => { if (!mute) write(x); };
    const ask = (q, hidden) => new Promise(res => {
        process.stdout.write(q);
        mute = !!hidden;
        const done = l => { if (mute) process.stdout.write('\n'); mute = false; res(String(l).trim()); };
        lines.length ? done(lines.shift()) : waiting.push(done);
    });
    log(`Membuat USAHA DEMO terpisah di ${BASE} (usaha asli tidak tersentuh).`);
    adminEmail = await ask('Email admin: ');
    const pw = await ask('Password admin: ', true);
    rl.close();
    const lg = await call('POST', '/auth/login', { email: adminEmail, password: pw });
    if (!lg.user || !lg.user.superadmin) { console.error('Akun ini bukan admin (SUPERADMIN_EMAILS).'); process.exit(1); }
    A = { authorization: 'Bearer ' + lg.access_token };
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '') + '-' + randomBytes(2).toString('hex');
    email = `demo-${stamp}@demo-bukucafe.test`;
    const c = await call('POST', '/admin/tenants', { business_name: 'Demo Toko Buku & Kafe Aksara', owner_name: 'Pemilik Demo', email, outlet_name: 'Toko Utama', has_books: true, has_cafe: true }, A);
    password = c.temp_password;
    reg = await call('POST', '/auth/login', { email, password });
} else {
    try {
        reg = await call('POST', '/auth/register', { accept_terms: true, business_name: 'Toko Buku & Kafe Aksara', owner_name: 'Pemilik Aksara', email, password, outlet_name: 'Toko Utama' });
    } catch (e) {
        if (/registration_closed/.test(e.message)) { console.error('Database lokal sudah berisi usaha. Hapus .wrangler/state lalu jalankan `npm run db:migrate:local`.'); process.exit(1); }
        throw e;
    }
}
const U = { authorization: 'Bearer ' + reg.access_token };
let meta = await call('GET', '/t/meta', null, U);
const oU = meta.outlets[0];
await call('PATCH', `/t/outlets/${oU.id}`, { code: 'UTM', address: 'Jl. Merdeka No. 12, Bandung', phone: '022-555-0112', has_books: true, has_cafe: true, tax_rate: 10, service_rate: 0, tax_on_service: false, tax_inclusive: false, cash_rounding: 0, retail_tax_rate: 11, retail_tax_label: 'PPN', receipt_footer: 'Terima kasih sudah membaca bersama kami\nTukar buku maks. 7 hari dengan struk' }, U);
// outlet baru hanya dari admin (superadmin lokal dari .dev.vars, dibuat lewat scripts/superadmin.mjs --local)
if (!LIVE) {
    adminEmail = (((readFileSync('.dev.vars', 'utf8').match(/^SUPERADMIN_EMAILS=(.*)$/m) || [])[1] || '').split(',')[0] || '').trim();
    adminPw = randomBytes(12).toString('base64url');
    const sa = spawnSync(process.execPath, ['scripts/superadmin.mjs', adminEmail, '--local'], { input: `Admin Demo\n${adminPw}\n${adminPw}\n`, encoding: 'utf8' });
    if (!adminEmail || sa.status !== 0) { console.error('Gagal membuat admin lokal — isi SUPERADMIN_EMAILS di .dev.vars'); process.exit(1); }
    A = { authorization: 'Bearer ' + (await call('POST', '/auth/login', { email: adminEmail, password: adminPw })).access_token };
}
const tid = (await call('GET', '/auth/me', null, U)).tenant.id;
const oC = (await call('POST', `/admin/tenants/${tid}/outlets`, { name: 'Cabang 1', code: 'CB1', address: 'Jl. Dipatiukur No. 45, Bandung', has_books: true, has_cafe: false }, A)).item;
await call('PATCH', `/t/outlets/${oC.id}`, { tax_rate: 0, service_rate: 0, retail_tax_rate: 11, retail_tax_label: 'PPN' }, U);
log('Outlet: Toko Utama (buku + kafe), Cabang 1 (buku saja)');

// ---------------------------------------------------------------- 2. supplier
const sup = async b => (await call('POST', '/t/suppliers', { dept: 'book', ...b }, U)).item;
const S = {
    dist: await sup({ name: 'PT Distribusi Buku Nusantara', phone: '022-700-1001', pay_terms: 30 }),
    ilmu: await sup({ name: 'CV Sumber Ilmu', phone: '022-700-1002', pay_terms: 14 }),
    edu: await sup({ name: 'PT Mitra Edukasi', phone: '022-700-1003', pay_terms: 45 }),
    atk: await sup({ name: 'CV Alat Tulis Jaya', phone: '022-700-1004', pay_terms: 7 }),
    indie: await sup({ name: 'Komunitas Penulis Indie Bandung', phone: '0812-0000-1101', kind: 'consign', consign_scheme: 'percent_revenue', consign_value: 70, discount_mode: 'store' }),
    zine: await sup({ name: 'Kolektif Zine & Merch Lokal', phone: '0812-0000-1102', kind: 'consign', consign_scheme: 'fixed_fee', consign_value: 6000, discount_mode: 'store' }),
    kayu: await sup({ name: 'Kayu Manis Press', phone: '0812-0000-1103', kind: 'consign', consign_scheme: 'net_price', consign_value: 42000, discount_mode: 'store' })
};
for (const [name, phone, note] of [['Kopi Priangan Roastery', '022-700-2001', 'Biji kopi, teh, bubuk cokelat & matcha'], ['Peternakan Susu Lembang Segar', '022-700-2002', 'Susu segar & telur, kirim tiap pagi'], ['Toko Bahan Kue Manis Rasa', '022-700-2003', 'Gula aren, croissant beku, cheesecake, roti'], ['Pasar Segar Cihapit', '0812-0000-2004', 'Lemon, pisang, kentang, beras, mie'], ['CV Kemasan Praktis', '022-700-2005', 'Cup, tutup, air mineral botol']]) await sup({ name, phone, note, dept: 'cafe', pay_terms: 14 });

// ---------------------------------------------------------------- 3. katalog 10.000+ judul fiktif
const PUB = ['Pustaka Nusantara', 'Cahaya Ilmu', 'Lentera Aksara', 'Bentang Kata', 'Pena Muda', 'Rumah Baca Press', 'Aksara Timur', 'Bumi Literasi', 'Kanal Pustaka', 'Sinar Edukasi', 'Kertas Biru', 'Mitra Sekolah', 'Komika Studio', 'Arunika', 'Langit Jingga', 'Penerbit Mandala', 'Galeri Kata', 'Nalar Media', 'Pelita Anak', 'Bahasa Kita', 'Samudra Ilmu', 'Dapur Aksara'];
const FN = ['Ayu', 'Bima', 'Citra', 'Dewi', 'Eka', 'Fajar', 'Gita', 'Hendra', 'Indah', 'Joko', 'Kirana', 'Lukman', 'Maya', 'Nanda', 'Oki', 'Putri', 'Raka', 'Sekar', 'Tegar', 'Utami', 'Wulan', 'Yudha', 'Zahra', 'Arif', 'Bunga', 'Damar', 'Elang', 'Fitri', 'Galih', 'Hana', 'Intan', 'Kemal', 'Laras', 'Mahesa', 'Nadia', 'Pramudya', 'Ratih', 'Satria', 'Tiara', 'Wira'];
const LN = ['Pratama', 'Wijaya', 'Lestari', 'Saputra', 'Kusuma', 'Hidayat', 'Permata', 'Santoso', 'Anggraini', 'Nugroho', 'Maharani', 'Setiawan', 'Purnama', 'Rahman', 'Syahputra', 'Handayani', 'Wibowo', 'Ramadhani', 'Siregar', 'Harahap', 'Nasution', 'Sitompul', 'Pangestu', 'Halim', 'Gunawan', 'Utomo', 'Sasmita', 'Kartika', 'Mahardika', 'Suryadi'];
const W1 = ['Senja', 'Hujan', 'Laut', 'Rumah', 'Langit', 'Jejak', 'Bulan', 'Angin', 'Kabut', 'Cahaya', 'Rindu', 'Pelangi', 'Sungai', 'Gunung', 'Kota', 'Lentera', 'Daun', 'Bintang', 'Pelabuhan', 'Halaman', 'Surat', 'Musim', 'Taman', 'Jendela', 'Mimpi', 'Waktu', 'Peta', 'Kisah', 'Lagu', 'Embun', 'Ombak', 'Teduh', 'Fajar', 'Kenangan', 'Perahu', 'Dermaga', 'Ilalang', 'Gerimis', 'Jingga', 'Kereta'];
const W2 = ['Terakhir', 'Pertama', 'yang Hilang', 'di Ujung Jalan', 'Tanpa Nama', 'dari Timur', 'di Bawah Hujan', 'Kecil', 'Biru', 'yang Pulang', 'Sore Itu', 'Panjang', 'Abadi', 'dari Utara', 'Merah', 'di Pelabuhan', 'Seribu Malam', 'dan Aku', 'Musim Kemarau', 'Kota Tua', 'yang Tertinggal', 'di Balik Kabut', 'untuk Ibu', 'Sepanjang Jalan', 'Tak Bertuan'];
const HERO = ['Garuda Muda', 'Si Kancil Detektif', 'Ksatria Bambu', 'Pendekar Awan', 'Robot Rangga', 'Klub Misteri Kenari', 'Nusa Guardians', 'Sekolah Penyihir Kayu', 'Kucing Oren Petualang', 'Legenda Naga Laut', 'Tim Sepak Bola Cilik', 'Agen Rahasia Pipit', 'Penjaga Hutan Rimba', 'Planet Kopi', 'Si Bolang Angkasa', 'Pasukan Tempe'];
const BIZ1 = ['Strategi', 'Panduan Praktis', 'Rahasia', 'Seni', 'Dasar-Dasar', 'Manajemen', 'Mengelola', 'Membangun', 'Memulai', 'Menguasai', 'Psikologi', 'Etika'];
const BIZ2 = ['UMKM', 'Keuangan Keluarga', 'Pemasaran Digital', 'Investasi Pemula', 'Kepemimpinan', 'Toko Ritel', 'Ekspor', 'Negosiasi', 'Bisnis Kuliner', 'Produktivitas', 'Tim Kecil', 'Merek Lokal', 'Startup', 'Pajak Usaha', 'Layanan Pelanggan', 'Waralaba'];
const SELF1 = ['Seni Bersikap', 'Berani', 'Hidup', 'Belajar', 'Pelan-Pelan', 'Menata', 'Merawat', 'Menemukan', 'Berdamai dengan', 'Kekuatan'];
const SELF2 = ['Tenang', 'Sederhana', 'Gagal', 'Bahagia', 'Diri Sendiri', 'Kebiasaan Kecil', 'Pagi Hari', 'Rasa Cemas', 'Waktu Luang', 'Mimpi Besar', 'Kesepian', 'Fokus'];
const MAPEL = ['Matematika', 'Bahasa Indonesia', 'Bahasa Inggris', 'IPA', 'IPS', 'Fisika', 'Kimia', 'Biologi', 'Sejarah', 'Ekonomi', 'Geografi', 'PPKn'];
const SCI = ['Alam Semesta', 'Tubuh Manusia', 'Gunung Berapi', 'Laut Dalam', 'Dinosaurus', 'Iklim', 'Serangga', 'Hutan Tropis', 'Energi Surya', 'Kecerdasan Buatan', 'Robotika', 'Bintang & Planet', 'Gempa Bumi', 'Mikroba', 'Otak'];
const HIST = ['Majapahit', 'Sriwijaya', 'Jalur Rempah', 'Kota Bandung', 'Pergerakan Nasional', 'Batavia', 'Pelabuhan Nusantara', 'Kerajaan Mataram', 'Pers Indonesia', 'Kereta Api di Jawa', 'Kopi Nusantara', 'Batik'];
const COOK = ['Masakan Rumahan', 'Kue Tradisional', 'Sambal Nusantara', 'Menu Sehat Anak', 'Roti & Pastry', 'Masakan Padang', 'Bekal Kantor', 'Hidangan Lebaran', 'Kopi Manual Brew', 'Minuman Segar', 'Masakan Sunda', 'Camilan Sore'];
const ANIM = ['Kelinci', 'Kura-Kura', 'Gajah', 'Burung Hantu', 'Kucing', 'Beruang', 'Kancil', 'Jerapah', 'Penguin', 'Rusa'];
const ACT = ['Belajar Berbagi', 'Tidak Mau Tidur', 'Pergi ke Sekolah', 'Menanam Pohon', 'Mencari Teman', 'Berani Mencoba', 'Ulang Tahun', 'Membereskan Mainan', 'Menjaga Kebersihan', 'Bermain Hujan'];
const REL = ['Tafsir Ringkas', 'Kisah Teladan', 'Doa Harian', 'Renungan', 'Hikmah', 'Akhlak Mulia', 'Sirah', 'Fikih Praktis'];
const REL2 = ['untuk Keluarga', 'untuk Remaja', 'Sehari-hari', 'Para Nabi', 'Anak Muslim', 'di Era Digital', 'Pemula', 'dan Kehidupan'];

const titles = []; // { name, author, publisher, category, price, cost, year, kind, own, supplier, compare }
const seen = new Set();
const pr = (lo, hi) => r1000(lo + rand() * (hi - lo)) - (rand() < 0.6 ? 0 : 1000);
function add(category, name, lo, hi, extra = {}) {
    if (seen.has(name.toLowerCase())) return;
    seen.add(name.toLowerCase());
    const price = Math.max(5000, pr(lo, hi));
    titles.push({ category, name, price, cost: r1000(price * (0.6 + rand() * 0.1)) - 0, author: extra.author ?? `${pick(FN)} ${pick(LN)}`, publisher: extra.publisher ?? pick(PUB), year: 2015 + rnd(12), kind: extra.kind || 'buku', own: extra.own || 'owned', supplier: extra.supplier || '', compare: rand() < 0.05 ? r1000(price * 1.25) : '', format: extra.format || pick(['Paperback', 'Paperback', 'Paperback', 'Hardcover']) });
}
for (const a of W1) for (const b of W2) add('Novel', `${a} ${b}`, 69000, 129000);
for (const a of W1) for (const b of W1) if (a !== b && rand() < 0.35) add('Novel', `${a} & ${b}`, 69000, 119000);
for (const h of HERO) for (let v = 1; v <= 24; v++) add('Komik', `${h} Vol. ${v}`, 25000, 45000, { publisher: v % 3 ? 'Komika Studio' : 'Arunika', author: `${pick(FN)} ${pick(LN)}` });
for (const a of BIZ1) for (const b of BIZ2) add('Bisnis & Ekonomi', `${a} ${b}`, 79000, 149000);
for (const a of BIZ1) for (const b of BIZ2) add('Bisnis & Ekonomi', `${a} ${b}: Edisi Revisi`, 89000, 159000);
for (const a of SELF1) for (const b of SELF2) add('Pengembangan Diri', `${a} ${b}`, 69000, 109000);
for (const m of MAPEL) for (let k = 1; k <= 12; k++) for (const t of ['Buku Siswa', 'Latihan Soal', 'Ringkasan Materi', 'Bank Soal']) {
    if (k <= 6 && ['Fisika', 'Kimia', 'Biologi', 'Ekonomi', 'Geografi', 'Sejarah'].includes(m)) continue;
    add('Pelajaran', `${t} ${m} Kelas ${k}`, 45000, 95000, { publisher: pick(['Mitra Sekolah', 'Sinar Edukasi', 'Samudra Ilmu']), author: 'Tim Penyusun ' + pick(['Mitra Sekolah', 'Sinar Edukasi', 'Samudra Ilmu']) });
}
for (const s of SCI) for (const t of ['Ensiklopedia', 'Mengenal', 'Rahasia', 'Atlas', 'Sains Seru:', 'Fakta Unik']) add('Sains', `${t} ${s}`, 59000, 159000);
for (const h of HIST) for (const t of ['Sejarah', 'Jejak', 'Kronik', 'Riwayat', 'Membaca Ulang', 'Arsip']) add('Sejarah & Budaya', `${t} ${h}`, 69000, 139000);
for (const c of COOK) for (const t of ['Resep', '100 Resep', 'Rahasia', 'Buku Pintar', 'Kreasi']) add('Masak & Kuliner', `${t} ${c}`, 49000, 99000, { publisher: pick(['Dapur Aksara', 'Galeri Kata']) });
for (const a of ANIM) for (const b of ACT) add('Buku Anak', `${a} ${b}`, 35000, 75000, { publisher: pick(['Pelita Anak', 'Arunika', 'Pena Muda']), format: pick(['Board Book', 'Paperback']) });
for (const a of REL) for (const b of REL2) add('Agama', `${a} ${b}`, 49000, 110000);
for (const l of ['Inggris', 'Arab', 'Jepang', 'Mandarin', 'Korea', 'Jerman', 'Prancis', 'Belanda']) for (const t of ['Kamus Lengkap', 'Kamus Saku', 'Belajar Cepat Bahasa', 'Percakapan Sehari-hari Bahasa', 'Tata Bahasa']) add('Kamus & Bahasa', `${t} ${l}`, 59000, 189000, { publisher: 'Bahasa Kita' });
// judul lanjutan sampai ≥ 10.000: seri & jilid
for (let n = 2; titles.length < 10200; n++) {
    const base = titles[rnd(Math.min(titles.length, 2200))];
    if (base.category === 'Pelajaran' || base.category === 'Komik') continue;
    add(base.category, `${base.name} ${pick(['Jilid', 'Buku', 'Bagian'])} ${n % 7 + 2}`, base.price - 10000, base.price + 15000, { publisher: base.publisher, author: base.author });
}
// konsinyasi (3 skema)
for (let i = 1; i <= 60; i++) add('Sastra Indie', `${pick(W1)} ${pick(['dan Secangkir Kopi', 'di Kota Kembang', 'Kumpulan Puisi', 'Catatan Kecil', 'Cerita Pendek', 'Antologi'])} #${i}`, 55000, 95000, { own: 'konsinyasi', supplier: S.indie.name, publisher: 'Penerbit Indie' });
for (let i = 1; i <= 40; i++) add('Zine & Merch', `${pick(['Zine', 'Zine', 'Stiker Pack', 'Kartu Pos'])} ${pick(W1)} #${i}`, 25000, 45000, { own: 'konsinyasi', supplier: S.zine.name, publisher: 'Kolektif Zine', kind: 'buku' });
for (let i = 1; i <= 30; i++) { seen.delete(''); add('Sastra Indie', `Kayu Manis: ${pick(W1)} ${pick(W2)} (${i})`, 65000, 65000, { own: 'konsinyasi', supplier: S.kayu.name, publisher: 'Kayu Manis Press' }); }
for (const t of titles) if (t.supplier === S.kayu.name) t.price = 65000;
// ATK & merchandise (kena PPN)
const ATK = [['Pulpen Gel 0,5 mm Hitam', 6000], ['Pulpen Gel 0,5 mm Biru', 6000], ['Pensil 2B', 4000], ['Penghapus', 3000], ['Rautan', 5000], ['Buku Tulis 38 Lembar', 5000], ['Buku Tulis 58 Lembar', 7500], ['Binder A5', 45000], ['Isi Binder A5', 15000], ['Stabilo Kuning', 9000], ['Stabilo Hijau', 9000], ['Spidol Papan Tulis', 12000], ['Penggaris 30 cm', 6000], ['Lem Stik', 8000], ['Gunting Kecil', 14000], ['Map Plastik', 4000], ['Sticky Notes', 12000], ['Pembatas Buku Kayu', 15000], ['Totebag Kanvas Aksara', 85000], ['Tumbler Aksara', 125000], ['Kartu Ucapan', 10000], ['Kertas Kado', 6000], ['Agenda 2027', 65000], ['Planner Mingguan', 55000], ['Cat Air 12 Warna', 48000], ['Krayon 24 Warna', 36000], ['Kalkulator Saku', 75000], ['Tas Buku Anak', 95000], ['Stiker Aksara', 8000], ['Pin Enamel Buku', 25000]];
for (const [n, p] of ATK) for (const v of ['', ' (Pak isi 3)', ' (Pak isi 12)']) {
    const mul = v.includes('12') ? 10 : v.includes('3') ? 2.8 : 1;
    if (mul > 1 && p > 20000) continue;
    seen.add((n + v).toLowerCase());
    const price = Math.max(3000, Math.round(p * mul / 500) * 500);
    titles.push({ category: p > 40000 && /Totebag|Tumbler|Pin|Stiker|Tas/.test(n) ? 'Merchandise' : 'Alat Tulis', name: n + v, price, cost: Math.round(price * 0.62 / 100) * 100, author: '', publisher: '', year: '', kind: 'atk', own: 'owned', supplier: S.atk.name, compare: '', format: '' });
}
// supplier beli putus per kategori
for (const t of titles) if (t.own === 'owned' && !t.supplier) t.supplier = t.category === 'Pelajaran' || t.category === 'Kamus & Bahasa' ? S.edu.name : t.category === 'Komik' || t.category === 'Buku Anak' ? S.ilmu.name : S.dist.name;
// ISBN-13 fiktif (978-623-99…) untuk buku; ATK memakai kode internal dari sistem
const isbn = i => { const d = `9786239${String(10000 + i).padStart(5, '0')}`.split('').map(Number); const s = d.reduce((x, v, k) => x + v * (k % 2 ? 3 : 1), 0); return d.join('') + ((10 - s % 10) % 10); };
titles.forEach((t, i) => { t.isbn = t.kind === 'atk' ? '' : isbn(i); });
// peringkat laku (acak, kategori populer lebih sering di atas) → stok & bobot penjualan
const POP = { Novel: 3, Komik: 3, 'Buku Anak': 2.5, 'Pengembangan Diri': 2.5, 'Alat Tulis': 4, Pelajaran: 1.5, 'Bisnis & Ekonomi': 1.2, Merchandise: 1.5, 'Sastra Indie': 1.5, 'Zine & Merch': 1.2 };
titles.forEach(t => { t.score = rand() * (POP[t.category] || 1); });
const ranked = [...titles].sort((a, b) => b.score - a.score);
ranked.forEach((t, r) => { t.rank = r; });
const stockFor = (t, cab) => {
    const r = t.rank;
    const q = r < 25 ? 36 : r < 120 ? 18 : r < 500 ? 8 : r < 2000 ? 4 : 1 + rnd(3);
    return cab ? Math.max(1, Math.round(q * 0.55)) : t.kind === 'atk' ? q * 3 : q;
};
const shelfOf = t => ({ Novel: 'A', Komik: 'B', 'Buku Anak': 'C', 'Pengembangan Diri': 'D', 'Bisnis & Ekonomi': 'E', Pelajaran: 'F', Sains: 'G', 'Sejarah & Budaya': 'G', 'Masak & Kuliner': 'H', Agama: 'I', 'Kamus & Bahasa': 'J', 'Sastra Indie': 'K', 'Zine & Merch': 'K', 'Alat Tulis': 'L', Merchandise: 'L' }[t.category] || 'Z') + '-' + String(1 + rnd(12)).padStart(2, '0');
const rowOf = (t, i, cab) => ({ _line: i + 2, name: t.name, isbn: t.isbn, author: t.author, publisher: t.publisher, year: t.year, category: t.category, price: t.price, compare_price: t.compare, cost: t.own === 'owned' ? t.cost : '', shelf: shelfOf(t), stock: stockFor(t, cab), min_stock: t.rank < 500 ? 3 : 1, ownership: t.own, supplier: t.supplier, kind: t.kind, format: t.format, language: 'Indonesia' });
// Cabang 1: 4.500 judul paling laku + semua ATK (tanpa titipan Kayu Manis)
const atCab = t => (t.rank < 4500 || t.kind === 'atk') && t.supplier !== S.kayu.name;
const t0 = Date.now();
const upload = async (rows, outlet) => {
    let created = 0, updated = 0;
    for (let i = 0; i < rows.length; i += IMPORT_BATCH) {
        const r = await call('POST', '/t/products/import', { outlet_id: outlet.id, rows: rows.slice(i, i + IMPORT_BATCH) }, U);
        if (r.errors && r.errors.length) throw new Error('Impor gagal: ' + JSON.stringify(r.errors.slice(0, 3)));
        created += r.create; updated += r.update;
    }
    return { created, updated };
};
const impU = await upload(titles.map((t, i) => rowOf(t, i, false)), oU);
const impC = await upload(titles.filter(atCab).map((t, i) => rowOf(t, i, true)), oC);
log(`Katalog: ${impU.created} produk baru (Toko Utama), Cabang 1 ${impC.updated} judul berstok — ${((Date.now() - t0) / 1000).toFixed(0)} dtk`);

// id produk & pajak ATK
const prodByName = new Map();
for (let page = 1; ; page++) {
    const r = await call('GET', `/t/products?limit=200&page=${page}`, null, U);
    for (const p of r.items) prodByName.set(p.name, p);
    if (r.items.length < 200) break;
}
for (const t of titles) { const p = prodByName.get(t.name); if (!p) throw new Error('Produk tidak ditemukan setelah impor: ' + t.name); t.id = p.id; t.category_id = p.category_id; t.supplier_id = p.supplier_id; }
for (const t of titles.filter(x => x.kind === 'atk')) await call('PATCH', `/t/products/${t.id}`, { taxable: true }, U);
// promo harga: Pekan Pustaka Nusantara 20% (10–20 Des) di semua outlet, Komik 10% di Cabang 1 (1–31 Des)
const catKomik = titles.find(t => t.category === 'Komik').category_id;
await call('POST', '/t/price-rules', { name: 'Pekan Pustaka Nusantara', scope: 'publisher', target: 'Pustaka Nusantara', pct: 20, start_date: ymd(10), end_date: ymd(20), outlet_ids: [] }, U);
await call('POST', '/t/price-rules', { name: 'Diskon Komik Cabang 1', scope: 'category', target: String(catKomik), pct: 10, start_date: ymd(1), end_date: ymd(31), outlet_ids: [oC.id] }, U);
const rules = (await call('GET', '/t/price-rules', null, U)).items;
log(`Katalog total ${titles.length} produk; promo harga 2 aturan; ATK kena PPN`);

// ---------------------------------------------------------------- 4. kafe (Toko Utama): bahan, resep, menu
const cat = async (name, station, sort) => (await call('POST', '/t/categories', { name, station, color: station === 'Bar' ? '#92400e' : '#eab308', sort }, U)).item.id;
const cKopi = await cat('Kopi', 'Bar', 1), cNon = await cat('Non-Kopi', 'Bar', 2), cPastry = await cat('Pastry & Snack', 'Dapur', 3), cMakan = await cat('Makanan', 'Dapur', 4);
const ing = async (name, unit, cost) => (await call('POST', '/t/ingredients', { name, unit, cost, min_stock: 0 }, U)).item.id;
const I = {
    kopi: await ing('Biji kopi espresso', 'gr', 260), susu: await ing('Susu segar', 'ml', 20), aren: await ing('Gula aren cair', 'ml', 45), matcha: await ing('Bubuk matcha', 'gr', 900),
    coklat: await ing('Bubuk cokelat', 'gr', 180), teh: await ing('Teh hitam', 'gr', 120), lemon: await ing('Lemon', 'pcs', 3500), air: await ing('Air mineral botol', 'pcs', 3200),
    croissant: await ing('Croissant beku', 'pcs', 9500), roti: await ing('Roti tawar', 'lembar', 1200), pisang: await ing('Pisang kepok', 'pcs', 1500), kentang: await ing('Kentang beku', 'gr', 38),
    beras: await ing('Beras', 'gr', 15), telur: await ing('Telur', 'pcs', 2200), mie: await ing('Mie telur', 'pcs', 3000), keju: await ing('Cheesecake potong', 'pcs', 14000), cup: await ing('Cup & tutup', 'pcs', 900)
};
const MENU = [
    ['Espresso', cKopi, 22000, [[I.kopi, 18], [I.cup, 1]]], ['Americano', cKopi, 25000, [[I.kopi, 18], [I.cup, 1]]], ['Kafe Latte', cKopi, 30000, [[I.kopi, 18], [I.susu, 180], [I.cup, 1]]],
    ['Cappuccino', cKopi, 30000, [[I.kopi, 18], [I.susu, 150], [I.cup, 1]]], ['Kopi Susu Aren', cKopi, 28000, [[I.kopi, 18], [I.susu, 150], [I.aren, 25], [I.cup, 1]]], ['Mocha', cKopi, 33000, [[I.kopi, 18], [I.susu, 150], [I.coklat, 20], [I.cup, 1]]],
    ['Matcha Latte', cNon, 32000, [[I.matcha, 8], [I.susu, 200], [I.cup, 1]]], ['Cokelat Hangat', cNon, 30000, [[I.coklat, 30], [I.susu, 200], [I.cup, 1]]], ['Teh Tarik', cNon, 22000, [[I.teh, 6], [I.susu, 80], [I.cup, 1]]],
    ['Lemon Tea', cNon, 20000, [[I.teh, 5], [I.lemon, 0.5], [I.cup, 1]]], ['Air Mineral', cNon, 8000, [[I.air, 1]]],
    ['Croissant Mentega', cPastry, 25000, [[I.croissant, 1]]], ['Roti Bakar Cokelat Keju', cPastry, 24000, [[I.roti, 3], [I.coklat, 10]]], ['Pisang Goreng', cPastry, 20000, [[I.pisang, 3]]],
    ['Kentang Goreng', cPastry, 25000, [[I.kentang, 200]]], ['Cheesecake', cPastry, 35000, [[I.keju, 1]]], ['Nasi Goreng Kampung', cMakan, 38000, [[I.beras, 200], [I.telur, 1]]], ['Mie Goreng Jawa', cMakan, 35000, [[I.mie, 1], [I.telur, 1]]]
];
const menus = [];
for (const [i, [name, category_id, price, recipe]] of MENU.entries()) menus.push((await call('POST', '/t/menus', { name, category_id, price, sort: i, recipe: recipe.map(([ingredient_id, qty]) => ({ ingredient_id, qty })) }, U)).item);
await call('POST', '/t/stock/moves', { outlet_id: oU.id, type: 'purchase', note: 'Stok awal kafe', items: [[I.kopi, 30000], [I.susu, 200000], [I.aren, 15000], [I.matcha, 3000], [I.coklat, 8000], [I.teh, 3000], [I.lemon, 200], [I.air, 400], [I.croissant, 350], [I.roti, 1200], [I.pisang, 900], [I.kentang, 50000], [I.beras, 60000], [I.telur, 500], [I.mie, 300], [I.keju, 220], [I.cup, 5000]].map(([ingredient_id, qty]) => ({ ingredient_id, qty })) }, U);
const MENU_W = { 'Kopi Susu Aren': 10, 'Kafe Latte': 8, Americano: 6, Cappuccino: 5, 'Matcha Latte': 5, 'Air Mineral': 4, 'Croissant Mentega': 4, 'Kentang Goreng': 3, 'Nasi Goreng Kampung': 3, 'Teh Tarik': 3 };
const menuPick = () => weighted(menus.map(m => [m, MENU_W[m.name] || 2]));
log(`Kafe: ${menus.length} menu dengan resep, ${Object.keys(I).length} bahan`);

// ---------------------------------------------------------------- 5. staf (akun kasir harian)
const pins = new Set();
const newPin = () => { let p; do { p = String(randomInt(100000, 999999)); } while (pins.has(p)); pins.add(p); return p; };
const staff = async (name, role, outlet) => { const pin = newPin(); const item = (await call('POST', '/t/staff', { name, role, pin, outlet_ids: [outlet.id] }, U)).item; return { ...item, pin, outletName: outlet.name }; };
const T = {
    [oU.id]: { mgr: await staff('Ayu (Manajer Utama)', 'manager', oU), pagi: await staff('Rina', 'cashier', oU), sore: await staff('Dimas', 'cashier', oU) },
    [oC.id]: { mgr: await staff('Bayu (Manajer Cabang 1)', 'manager', oC), pagi: await staff('Sari', 'cashier', oC), sore: await staff('Yoga', 'cashier', oC) }
};

// ---------------------------------------------------------------- 6. transaksi harian 1 Desember s/d hari ini (DAYS)
async function device(o) {
    const pc = await call('POST', '/t/pair-codes', { outlet_id: o.id, type: 'pos', name: 'Kasir 1' }, U);
    const dev = await call('POST', '/auth/pair', { code: pc.code });
    const D = { authorization: 'Bearer ' + dev.access_token };
    const login = async s => ({ ...D, 'x-staff-token': (await call('POST', '/t/staff-login', { staff_id: s.id, pin: s.pin }, D)).staff_token });
    return { dev, D, login };
}
const stock = { [oU.id]: new Map(), [oC.id]: new Map() };
for (const t of titles) { stock[oU.id].set(t.id, stockFor(t, false)); }
// stok Cabang 1 dari impor kedua (stockFor memakai rnd: baca stok sebenarnya dari server)
for (let page = 1; ; page++) {
    const r = await call('GET', `/t/book-stock?outlet=${oC.id}&limit=500&page=${page}`, null, U);
    for (const s of r.items) stock[oC.id].set(s.product_id ?? s.id, s.qty);
    if (r.items.length < 500) break;
}
for (let page = 1; ; page++) {
    const r = await call('GET', `/t/book-stock?outlet=${oU.id}&limit=500&page=${page}`, null, U);
    for (const s of r.items) stock[oU.id].set(s.product_id ?? s.id, s.qty);
    if (r.items.length < 500) break;
}
const pool = o => {
    const list = titles.filter(t => (stock[o.id].get(t.id) || 0) > 0).sort((a, b) => a.rank - b.rank);
    return list.map(t => [t, 1 / Math.pow(t.rank + 8, 0.9) * (t.kind === 'atk' ? 1.4 : 1)]);
};
const NOW = Date.now();
const stats = { orders: 0, book: 0, cafe: 0, mixed: 0, conflicts: 0, shifts: 0 };
const VOL = { [oU.id]: { book: 46, cafe: 58 }, [oC.id]: { book: 30, cafe: 0 } };
const HOURS_BOOK = [[9, 3], [10, 5], [11, 7], [12, 8], [13, 7], [14, 6], [15, 6], [16, 8], [17, 9], [18, 9], [19, 8], [20, 5]];
const HOURS_CAFE = [[8, 6], [9, 7], [10, 6], [11, 5], [12, 8], [13, 8], [14, 5], [15, 6], [16, 8], [17, 7], [18, 6], [19, 5], [20, 3]];
const shiftRanges = [['pagi', 8, 15], ['sore', 15, 21.5]];
const lastOrders = { [oU.id]: [], [oC.id]: [] };

function bookItem(o, t, day, qty) {
    const s = Retail.priceOf({ ...t, outlet_price: null }, rules, o.id, ymd(day));
    return { id: randomUUID(), product_id: t.id, name: t.name, price: s.price, base_price: s.price, list_price: s.list_price, qty, mods: [], dept: 'book', taxable: t.kind === 'atk', station: 'Ritel', ...(s.rule ? { promo: s.rule.name } : {}) };
}
const cafeItem = m => ({ id: randomUUID(), menu_id: m.id, name: m.name, price: m.price, base_price: m.price, qty: rand() < 0.12 ? 2 : 1, mods: [], category_id: m.category_id, station: m.category_id === cKopi || m.category_id === cNon ? 'Bar' : 'Dapur', taxable: true, note: '' });

for (const o of [oU, oC]) {
    const { dev, login } = await device(o);
    const H = await login(T[o.id].mgr);
    let seq = 0, weights = pool(o), sinceRefresh = 0;
    for (let day = 1; day <= DAYS; day++) {
        const dow = new Date(Date.UTC(YEAR, 11, day)).getUTCDay();
        const f = (dow === 6 ? 1.45 : dow === 0 ? 1.35 : dow === 5 ? 1.15 : 1) * (0.85 + rand() * 0.3) * (day >= 10 && day <= 16 ? 1.1 : 1);
        for (const [shiftName, h0, h1] of shiftRanges) {
            const kasir = T[o.id][shiftName];
            const openAt = at(day, h0 === 8 ? 8 : 15, h0 === 8 ? 30 : 0);
            if (openAt > NOW - 60000) continue;
            const shiftId = 'SH' + randomUUID().replace(/-/g, '').slice(0, 16);
            const off = t => ({ offline: true, at: t, staff_id: kasir.id });
            await ops(H, [op('shift.open', null, { shift_id: shiftId, opening_cash: 500000 }, off(openAt))]);
            stats.shifts++;
            // daftar order shift ini
            const plan = [];
            const n = dept => Math.round(VOL[o.id][dept] * f * 0.5);
            for (const dept of o === oU ? ['book', 'cafe'] : ['book']) for (let k = 0; k < n(dept); k++) {
                const hour = weighted((dept === 'book' ? HOURS_BOOK : HOURS_CAFE).filter(([h]) => h >= h0 && h < h1));
                const t = at(day, hour, rnd(60));
                if (t > NOW - 120000 || t < openAt) continue;
                plan.push({ dept, t });
            }
            plan.sort((a, b) => a.t - b.t);
            const opened = [];
            const first = [];
            for (const p of plan) {
                const id = randomUUID();
                const items = [];
                const mixed = o === oU && (p.dept === 'cafe' ? rand() < 0.12 : rand() < 0.18);
                if (p.dept === 'book' || mixed) {
                    const count = weighted([[1, 60], [2, 28], [3, 9], [4, 3]]);
                    for (let j = 0; j < count; j++) {
                        let t = null;
                        for (let tries = 0; tries < 25 && !t; tries++) { const c = weighted(weights); if ((stock[o.id].get(c.id) || 0) > 0 && !items.some(x => x.product_id === c.id)) t = c; }
                        if (!t) continue;
                        const qty = t.kind === 'atk' && rand() < 0.3 ? 2 + rnd(3) : 1;
                        const q = Math.min(qty, stock[o.id].get(t.id));
                        stock[o.id].set(t.id, stock[o.id].get(t.id) - q);
                        items.push(bookItem(o, t, day, q));
                    }
                }
                if (p.dept === 'cafe' || mixed) for (let j = 0; j < weighted([[1, 45], [2, 35], [3, 15], [4, 5]]); j++) items.push(cafeItem(menuPick()));
                // konflik stok offline yang disengaja: Cabang 1, 12 Des — buku terakhir terjual dua kali dari tablet offline
                if (o === oC && day === 12 && shiftName === 'sore' && !stats.conflicts && items.length && items[0].product_id) {
                    const t = titles.find(x => x.id === items[0].product_id);
                    const left = stock[o.id].get(t.id);
                    items[0].qty += left + 2; stock[o.id].set(t.id, -2); stats.conflicts++;
                }
                if (!items.length) continue;
                const channel = p.dept === 'cafe' || mixed ? (rand() < 0.7 ? 'dine_in' : 'take_away') : 'take_away';
                first.push(op('order.open', id, { id, order_no: `${dev.device.code}${String(++seq).padStart(5, '0')}`, channel, guests: channel === 'dine_in' ? 1 + rnd(3) : 0, shift_id: shiftId }, off(p.t)));
                first.push(op('order.add_items', id, { items }, off(p.t)));
                opened.push({ id, t: p.t, dept: mixed ? 'mixed' : p.dept, hasCafe: items.some(i => i.menu_id) });
                if (++sinceRefresh > 150) { weights = pool(o); sinceRefresh = 0; }
            }
            const res = await ops(H, first);
            const totals = new Map();
            res.forEach((r, i) => { if (first[i].type === 'order.add_items') totals.set(first[i].order_id, r.order.totals.total + (r.order.rounding || 0)); });
            const second = [];
            let cash = 0;
            for (const x of opened) {
                const total = totals.get(x.id);
                const method = weighted(x.dept === 'book' ? [['cash', 38], ['qris', 40], ['debit', 15], ['transfer', 5], ['credit', 2]] : [['cash', 35], ['qris', 52], ['debit', 13]]);
                const amount = method === 'cash' ? (rand() < 0.35 ? total : Math.ceil(total / 50000) * 50000) : total;
                if (method === 'cash') cash += total;
                if (x.hasCafe) second.push(op('order.send', x.id, {}, off(x.t + 30000)));
                second.push(op('order.pay', x.id, { payments: [{ method, amount }], shift_id: shiftId }, off(x.t + 60000 + rnd(240000))));
                stats.orders++; stats[x.dept === 'mixed' ? 'mixed' : x.dept]++;
                lastOrders[o.id].push({ id: x.id, day, dept: x.dept });
            }
            // kas keluar kecil sesekali (beli galon/es batu) & satu selisih kas di Cabang 1, 9 Des
            let out = 0;
            if (o === oU && shiftName === 'pagi' && day % 4 === 2) { out = 45000; second.push(op('shift.cash', null, { shift_id: shiftId, type: 'out', amount: out, note: 'Beli es batu & galon', id: 'CM' + randomUUID().slice(0, 12) }, off(openAt + 3600000))); }
            await ops(H, second);
            const closeAt = at(day, shiftName === 'pagi' ? 15 : 21, shiftName === 'pagi' ? 0 : 35);
            if (closeAt > NOW - 60000) { T[o.id].openShift = shiftId; continue; } // shift hari ini masih berjalan
            const short = o === oC && day === 9 && shiftName === 'sore' ? 10000 : 0;
            await ops(H, [op('shift.close', null, { shift_id: shiftId, closing_cash: 500000 + cash - out - short, note: short ? 'Uang kurang Rp10.000, sudah dicatat' : '' }, off(closeAt))]);
        }
        process.stdout.write(`\r${o.name}: hari ${day}/${DAYS}, ${stats.orders} order`);
    }
    process.stdout.write('\n');
    T[o.id].device = dev;
    T[o.id].H = H;
}
log(`Transaksi: ${stats.orders} order (buku ${stats.book}, kafe ${stats.cafe}, gabungan ${stats.mixed}), ${stats.shifts} shift`);

// ---------------------------------------------------------------- 7. biaya operasional & tutup hari 1 s/d kemarin
const EXP = [
    [oU, 'shared', 'Sewa', 12000000, 1, 'Sewa ruko Desember'], [oU, 'shared', 'Listrik & Air', 1850000, 5, 'PLN & PDAM'], [oU, 'shared', 'Internet', 450000, 5, 'Internet toko'],
    [oU, 'book', 'Gaji', 3500000, 15, 'Gaji staf buku 1–15 Des'], [oU, 'cafe', 'Gaji', 3000000, 15, 'Gaji barista 1–15 Des'], [oU, 'cafe', 'Kemasan', 650000, 8, 'Cup & paper bag'],
    [oU, 'book', 'Perlengkapan', 250000, 3, 'Kantong belanja & plastik sampul'], [oU, 'shared', 'Kebersihan', 300000, 10, 'Jasa kebersihan'],
    [oC, 'book', 'Sewa', 5000000, 1, 'Sewa kios Desember'], [oC, 'book', 'Listrik & Air', 700000, 5, 'PLN'], [oC, 'book', 'Gaji', 3000000, 15, 'Gaji staf 1–15 Des'], [oC, 'book', 'Perlengkapan', 150000, 4, 'Kantong belanja']
];
for (const [o, dept, category, amount, day, note] of EXP) await call('POST', '/t/expenses', { outlet_id: o.id, dept, category, amount, business_date: ymd(day), note }, U);
let closedDays = 0;
for (const o of [oU, oC]) for (let day = 1; day < DAYS; day++) { await call('POST', '/t/days/close', { outlet_id: o.id, business_date: ymd(day) }, U); closedDays++; }
log(`Biaya: ${EXP.length} catatan; tutup hari: ${closedDays} (1–${DAYS - 1} Des per outlet)`);

// ---------------------------------------------------------------- 8. kegiatan hari ini (hari terakhir demo, online)
const notes = [];
const today = new Date(NOW + 7 * 3600000).toISOString().slice(0, 10);
if (today === ymd(DAYS)) {
    const H = T[oU.id].H;
    const sh = T[oU.id].openShift ? { id: T[oU.id].openShift } : null;
    // retur buku dari order 14 Des → kredit tukar → dipakai membayar buku pengganti
    const src = lastOrders[oU.id].find(x => x.day === 14 && x.dept === 'book');
    if (sh && src) {
        const full = await call('GET', `/t/orders/${src.id}`, null, U);
        const ord = full.order;
        const it = ord.items.find(i => i.product_id);
        const rid = 'RET' + Date.now().toString(36).toUpperCase();
        const r = (await ops(H, [op('order.return', src.id, { return_id: rid, items: [{ item_id: it.id, qty: 1 }], reason: 'Halaman cetak terbalik', method: 'exchange' }, { at: Date.now() })]))[0];
        const credit = r.return.amount;
        const t = ranked.find(x => x.kind !== 'atk' && (stock[oU.id].get(x.id) || 0) > 3 && x.price >= credit);
        const id = randomUUID();
        const o2 = (await ops(H, [op('order.open', id, { id, order_no: `${T[oU.id].device.device.code}T0001`, channel: 'take_away', shift_id: sh.id }, { at: Date.now() }), op('order.add_items', id, { items: [{ id: randomUUID(), product_id: t.id, name: t.name, price: t.price, qty: 1 }] }, { at: Date.now() })]))[1].order;
        await ops(H, [op('order.pay', id, { payments: [{ method: 'exchange', amount: credit, ref: rid }, { method: 'qris', amount: o2.totals.total - credit }], shift_id: sh.id }, { at: Date.now() })]);
        notes.push(`Retur & tukar: ${it.name} (kredit ${credit.toLocaleString('id-ID')}) → ${t.name}`);
    }
    // PO dari saran pemesanan ulang → penerimaan sebagian
    const reorder = (await call('GET', `/t/reports/reorder?outlet=${oU.id}&supplier=${S.dist.id}`, null, U)).items.slice(0, 12);
    if (reorder.length) {
        const po = (await call('POST', '/t/stock-docs/po', { outlet_id: oU.id, supplier_id: S.dist.id, items: reorder.map(x => ({ product_id: x.id, qty: Math.max(5, x.suggest), cost: x.cost })) }, U)).item;
        const grn = await call('POST', '/t/stock-docs/grn', { po_id: po.id, invoice_no: 'INV-DBN-1216', items: reorder.slice(0, 8).map(x => ({ product_id: x.id, qty: Math.max(5, x.suggest), cost: x.cost })) }, U);
        notes.push(`PO ${po.doc_no} (${reorder.length} judul) diterima sebagian: ${(grn.item || grn).doc_no}`);
    }
    // transfer Toko Utama → Cabang 1 untuk judul laris yang menipis di cabang
    const low = ranked.filter(t => t.kind !== 'atk' && t.own === 'owned' && (stock[oC.id].get(t.id) ?? 0) <= 1 && (stock[oU.id].get(t.id) || 0) >= 8).slice(0, 6);
    if (low.length) {
        const tf = (await call('POST', '/t/stock-docs/transfer', { outlet_id: oU.id, to_outlet_id: oC.id, items: low.map(t => ({ product_id: t.id, qty: 4 })) }, U)).item;
        await call('POST', `/t/stock-docs/${tf.id}/receive`, { items: low.map((t, i) => ({ product_id: t.id, qty: i === 0 ? 3 : 4 })) }, U);
        notes.push(`Transfer ${tf.doc_no}: ${low.length} judul ke Cabang 1 (1 eksemplar kurang saat diterima)`);
    }
    // opname rak komik Cabang 1
    const so = (await call('POST', '/t/stock-docs/opname', { outlet_id: oC.id, category_id: catKomik, note: 'Opname rak komik' }, U)).item;
    const komik = titles.filter(t => t.category === 'Komik' && (stock[oC.id].get(t.id) || 0) > 0);
    await call('PUT', `/t/stock-docs/${so.id}/counts`, { mode: 'set', counts: komik.map((t, i) => ({ product_id: t.id, qty: Math.max(0, stock[oC.id].get(t.id) - (i === 3 ? 1 : 0)) })) }, U);
    const posted = await call('POST', `/t/stock-docs/${so.id}/post`, { zero_uncounted: false }, U);
    notes.push(`Opname komik Cabang 1: ${komik.length} judul dihitung (${(posted.item || posted).doc_no})`);
    // settlement konsinyasi s.d. 15 Des: Komunitas Penulis Indie dibayar, Zine menunggu
    for (const [s, pay] of [[S.indie, true], [S.zine, false], [S.kayu, false]]) {
        try {
            const st = (await call('POST', '/t/consign/settlements', { supplier_id: s.id, to: ymd(15) }, U)).item;
            if (pay) await call('POST', `/t/consign/settlements/${st.id}/pay`, { method: 'transfer', note: 'Transfer BCA' }, U);
            notes.push(`Settlement ${s.name}: Rp${Number(st.total_supplier).toLocaleString('id-ID')} untuk supplier ${pay ? '(dibayar)' : '(draf)'}`);
        } catch (e) { notes.push(`Settlement ${s.name}: ${e.message.slice(0, 120)}`); }
    }
    // pre-order dengan DP (kasir Toko Utama & Cabang 1) dan voucher
    try {
        const pU = (await call('POST', '/t/preorders', { id: randomUUID(), customer_name: 'Ibu Laras', phone: '081200004401', items: [{ title: 'Sejarah Kopi Nusantara (edisi hard cover)', author: 'Penerbit luar', qty: 1, price: 245000 }], due_date: ymd(23), deposit: 100000, method: 'cash', shift_id: sh && sh.id }, H)).item;
        const hC = T[oC.id].H;
        const pC = (await call('POST', '/t/preorders', { id: randomUUID(), customer_name: 'Raka (komunitas baca)', phone: '081200004402', items: [{ title: 'Seri Fantasi Lengkap 1–5', qty: 1, price: 450000 }, { title: 'Peta Dunia Lipat', qty: 2, price: 35000 }], due_date: ymd(20), deposit: 200000, method: 'qris' }, hC)).item;
        await call('POST', `/t/preorders/${pC.id}/status`, { status: 'ready' }, hC);
        const g = (await call('POST', '/t/gift-cards', { id: randomUUID(), kind: 'gift', amount: 200000, method: 'cash', shift_id: sh && sh.id, customer_name: 'Kado ulang tahun Dita' }, H)).items[0];
        const promo = (await call('POST', '/t/gift-cards', { kind: 'promo', amount: 25000, count: 5, outlet_id: oU.id, customer_name: 'Bazar Buku Desember', expires_on: ymd(31) }, U)).items;
        notes.push(`Pre-order ${pU.doc_no} (DP 100rb tunai) & ${pC.doc_no} (DP 200rb QRIS, sudah datang); gift card ${g.code_fmt} 200rb; ${promo.length} voucher promo 25rb`);
    } catch (e) { notes.push('Pre-order/voucher: ' + e.message.slice(0, 160)); }
} else notes.push(`Hari ini bukan ${ymd(DAYS)} — kegiatan "hari ini" dilewati`);
for (const n of notes) log('  ' + n);

// ---------------------------------------------------------------- 9. kredensial (tidak dicetak)
const rows = [[oU, 'mgr'], [oU, 'pagi'], [oU, 'sore'], [oC, 'mgr'], [oC, 'pagi'], [oC, 'sore']].map(([o, k]) => { const s = T[o.id][k]; return `| ${o.name} | ${s.name} | ${k === 'mgr' ? 'manajer' : 'kasir ' + k} | ${s.pin} |`; });
const OUT = LIVE ? '.demo-buku-live.md' : '.demo-buku.md';
writeFileSync(OUT, `# Demo ReLa POS - Buku & Cafe (${LIVE ? 'LIVE — usaha demo terpisah' : 'lokal'}, ${BASE})

${LIVE ? `Usaha: Demo Toko Buku & Kafe Aksara (dibuat ${TODAY_WIB}). Nonaktifkan dari Superadmin → usaha → Ubah bila tidak dipakai lagi.
Password pemilik di bawah adalah password sementara — ganti di Pengaturan → Akun Saya.` : `Admin lokal (panel /admin.html): ${adminEmail} / ${adminPw}`}

JANGAN di-commit. Dibuat oleh scripts/demo-buku.mjs.

| Akun | Email | Password |
|---|---|---|
| Pemilik | ${email} | ${password} |

| Outlet | Nama | Peran | PIN |
|---|---|---|---|
${rows.join('\n')}

Shift: pagi 08.30–15.00, sore 15.00–21.35 · Tablet demo: "Kasir 1" per outlet (pasangkan tablet sendiri dari Back Office → Perangkat).
`);
log(`\nSelesai. Akun & PIN tersimpan di ${OUT}`);
