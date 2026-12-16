# ReLa POS — Rekap Lancar

> **Kontrol banyak outlet dalam satu dashboard.** POS F&B yang mudah dipelajari, tetap siap melayani saat offline, lalu sinkron kembali saat online.

Produksi: **https://pos.rela.my.id**

POS untuk resto/kafe dengan banyak outlet: kasir tablet (tetap jalan saat offline), meja & open bill, kitchen display, printer Bluetooth, dashboard pusat realtime, inventori & resep. Berjalan sepenuhnya di **Cloudflare** (Workers + Durable Objects + D1).

Dokumen: [CHANGELOG.md](CHANGELOG.md) · [BRANDING/](BRANDING/PEDOMAN-MEREK.md) (pedoman merek, strategi, logo kit) · arsip perencanaan: [PLAN-CLOUDFLARE.md](PLAN-CLOUDFLARE.md), [PLAN.md](PLAN.md), [PERBANDINGAN-BACKEND.md](PERBANDINGAN-BACKEND.md)

## Aplikasi
| Halaman | Untuk |
|---|---|
| `/` | Login owner/manajer, daftar usaha, pairing perangkat |
| `/backoffice.html` | Dashboard pusat, transaksi, laporan lengkap (export Excel), menu, outlet, staff, inventori, promo & Paket Promo, pengaturan |
| `/pos.html` | Kasir/waiter di tablet (PIN staff) |
| `/kds.html` | Layar dapur |
| `/admin.html` | Superadmin (kelola tenant & langganan) |
| `/tutorial.html` | Panduan & training interaktif per peran (simulasi, kuis, sertifikat) + asisten "Tanya Panduan" |

## Menjalankan lokal
Butuh Node.js 20+.
```bash
npm install
npm run setup
npm run dev
```
Buka http://localhost:8787. Isi data demo (server harus berjalan; superadmin uji lokal dibuat otomatis lewat `scripts/superadmin.mjs --local`):
```bash
npm run seed
```
- Owner demo: `demo@relapos.local` / `demo12345`
- Superadmin: `admin@relapos.local` / `admin12345`
- PIN staff: manager `111111`, kasir `1234`, waiter `2222`

Uji tablet: Back office → Perangkat → buat kode → buka `/` di tab lain → "Perangkat Outlet".

Test:
```bash
npm test
```
```bash
npm run smoke
```
Simulasi menyeluruh (131 skenario + fuzz, hanya ke server lokal):
```bash
npm run scenarios
```

## Deploy ke Cloudflare
1. `npx wrangler login`
2. `npx wrangler d1 create relapos-core` → salin `database_id` ke `wrangler.jsonc`.
3. `npx wrangler secret put JWT_SECRET` (string acak ≥ 32 karakter). Opsional: `RESEND_API_KEY` + var `MAIL_FROM`.
4. Ubah `vars` di `wrangler.jsonc`: `APP_URL` (domain produksi), `SUPERADMIN_EMAILS`.
5. `npm run deploy`
6. Buat akun superadmin (email harus ada di `SUPERADMIN_EMAILS`; pendaftaran publik dengan email ini diblokir): `node scripts/superadmin.mjs <email>` — password diketik di terminal.

Domain produksi: **https://pos.rela.my.id** (`APP_URL`) — satu-satunya alamat (`routes` di `wrangler.jsonc`; `workers_dev` & `preview_urls` dimatikan agar tidak ada jalan pintas yang melewati aturan WAF rate limiting di zona rela.my.id).

## Ganti domain (saat sudah live)
Data (D1, Durable Object, backup R2) **tidak terikat domain** — tidak ada yang hilang. Yang perlu disesuaikan:
1. Domain baru masuk ke akun Cloudflare yang sama (DNS dikelola Cloudflare). **Jangan** membuat DNS record subdomainnya sendiri — custom domain Worker membuatnya saat deploy.
2. `wrangler.jsonc`: tambahkan pattern domain baru di `routes` (biarkan domain lama selama masa transisi) dan ubah `APP_URL` → commit & push.
3. Cloudflare → domain baru → **Security → WAF → Rate limiting**: buat ulang aturan dengan `http.host` domain baru.
4. **Semua perangkat & pengguna login ulang di alamat baru**: data login/tablet tersimpan di browser per alamat (localStorage), jadi tablet kasir & layar dapur dipasangkan ulang (kode 6 digit), PWA dipasang ulang, printer dipilih ulang. Pastikan tidak ada transaksi tertunda di tablet sebelum pindah.
5. Bila email sudah aktif: domain pengirim (`MAIL_FROM`) diverifikasi ulang bila ikut berganti.
6. Matikan Rocket Loader, Email Obfuscation, dan Bot Fight Mode di zona baru (mengubah HTML/JS atau menantang tablet).
7. Setelah semua outlet pindah (Back Office → Perangkat), hapus domain lama dari `routes`. Jangan memakai redirect 301 untuk `/api/*` selama masih ada tablet di alamat lama (permintaan POST akan rusak).

## Backup & pemulihan
**Status: aktif** (bucket `relapos-backup`). Untuk instalasi baru: aktifkan R2 di dashboard → `npx wrangler r2 bucket create relapos-backup` → binding `r2_buckets` di `wrangler.jsonc`.

Setelah aktif: backup otomatis tiap tenant setiap malam 03:30 WIB (`tenant-<id>/<tanggal>.ndjson`; dijalankan ulang di hari yang sama = menimpa file hari itu; file > 35 hari dihapus otomatis) berisi semua data termasuk hash PIN, kunci persetujuan, dan foto menu.
Superadmin → klik tenant → **Backup**: "Backup sekarang" dan **Pulihkan** (ketik nama usaha untuk konfirmasi; keadaan sebelum pulih dicadangkan otomatis).
Database inti (D1) punya Time Travel bawaan Cloudflare (pemulihan titik waktu 30 hari): `npx wrangler d1 time-travel restore relapos-core --timestamp <waktu>`.

## Landing page (rela.my.id) + CMS
Folder `site/`: halaman pemasaran di **https://rela.my.id** (Worker terpisah `rela-site`, tidak ikut Workers Builds aplikasi). `www.rela.my.id` dialihkan 301 ke domain utama; header keamanan (CSP tanpa script) & cache diatur di `site/src/index.js`.
- **Edit tanpa coding: Superadmin → Website.** Ubah teks hero, label promo & kartu harga, fitur (ikon/judul/teks, tambah/hapus), "Untuk pemilik/kasir", FAQ, ajakan penutup, nomor & pesan WhatsApp, SEO, serta **ganti gambar laptop & tablet** (unggah → dikompres WebP maks. 1600 px). Alur: **Simpan draf → Pratinjau** (tautan rahasia berlaku 30 menit) **→ Terbitkan**; "Batalkan draf" kembali ke versi tayang. Halaman publik diperbarui paling lambat ±1 menit (cache).
- Penyimpanan: D1 `site_content` (key `draft` / `published` / `preview`, migrasi 0007), gambar di R2 `relapos-media` dengan awalan `site/` (dilayani `rela.my.id/media/<id>`). API superadmin `/api/admin/site`, `/site/publish`, `/site/discard`, `/site/preview`, `/site/image`. Isi bawaan & pembersih input: `site/src/content.js` (teks polos, panjang dibatasi, kosong = isi bawaan); template: `site/src/render.js` + `site/public/site.css`.
- Gambar bawaan (`site/public/img/dashboard-owner.webp` & `pos-kasir.webp`) = screenshot asli aplikasi dengan data demo lokal (`scripts/demo-burger.mjs` ke localhost; foto menu demo dari Unsplash, lisensi Unsplash). Untuk mengganti tanpa CMS: timpa file dengan nama sama (rasio 16:10, lebar 1400–1600 px) lalu deploy ulang.
- Lokal: preview `site` di `.claude/launch.json` (`wrangler dev --config site/wrangler.jsonc --port 8790 --persist-to .wrangler/state`, berbagi D1/R2 lokal dengan aplikasi); isi `SITE_URL="http://localhost:8790"` di `.dev.vars` agar pratinjau & gambar Superadmin mengarah ke situs lokal.
- Deploy (akun Cloudflare ReLa): `npx wrangler d1 migrations apply CORE --remote` (sekali, bila ada migrasi baru) lalu `npx wrangler deploy --config site/wrangler.jsonc`. Perubahan teks/gambar lewat CMS **tidak** perlu deploy.
- Cek tampilan setelah mengubah `site.css`/template: `node scripts/site-audit.mjs` (lokal) — memeriksa 9 lebar layar (1920 → 360 px): tidak ada geser ke samping, elemen terpotong, gambar tertarik/terdistorsi, atau teks terlalu kecil. Naikkan `CSS_V` di `site/src/render.js` setiap kali `site.css` berubah agar browser tidak memakai CSS lama.
- Harga di halaman: promo terbatas "mulai Rp50rb/bulan" (syarat via WhatsApp) + catatan harga normal sesuai Syarat & Ketentuan. Ubah/matikan label promo di Superadmin → Website → Promo & harga bila promo berakhir.

## Foto menu (R2)
Foto menu disimpan di bucket R2 `relapos-media` (binding `MEDIA`), kunci `<id usaha>/<id foto>` (acak, immutable, cache 1 tahun).
- **Dengan domain gambar** (disarankan): R2 → `relapos-media` → Settings → Custom Domains → mis. `img.rela.my.id` (atau `npx wrangler r2 bucket domain add relapos-media --domain img.rela.my.id --zone-id <Zone ID>`), lalu isi var `MEDIA_URL` = `https://img.rela.my.id` → deploy. Foto dilayani langsung dari cache Cloudflare: **tidak dihitung request Worker/Durable Object**.
- **Tanpa domain gambar** (`MEDIA_URL` kosong): foto lewat `/api/f/<id usaha>/<id foto>`, Worker membaca langsung dari R2 (tanpa Durable Object).
- Foto lama yang masih di SQLite tenant: tetap tampil, disalin ke R2 saat pertama dibuka, dipindahkan otomatis tiap malam (alarm), atau sekaligus dari Superadmin → Sistem → "Pindahkan foto lama sekarang".
- Instalasi baru: `npx wrangler r2 bucket create relapos-media`. Tablet menyimpan foto di cache perangkat (aman offline) dari kedua alamat.
- Catatan: foto di R2 tidak termasuk berkas ekspor/backup tenant (bucket terpisah & tetap ada).

## Email (reset password & ringkasan error)
Tanpa email, "Lupa password" menampilkan pesan untuk menghubungi admin (superadmin bisa reset dari panel).
Pilihan A — Cloudflare Email Service: Dashboard → Email Service → onboard domain pengirim (mis. `rela.my.id`), isi var `MAIL_FROM` (mis. `noreply@rela.my.id`), buka komentar `send_email` di `wrangler.jsonc`.
Pilihan B — Resend: `npx wrangler secret put RESEND_API_KEY` + isi `MAIL_FROM`.

## Keamanan anti-curang
- Persetujuan manager (void, diskon besar, refund) selalu diverifikasi server. Saat offline, tablet mengenkripsi PIN manager dengan kunci publik tenant (RSA-OAEP); server membuka & memverifikasi PIN saat sinkron. Bukti terikat ke satu transaksi, tidak bisa dipakai ulang; tebakan salah ikut terkunci 5×.
- Tablet tidak pernah menerima hash PIN server, hanya verifier terpisah (`pin_check`). Staff lama mendapat verifier setelah login online sekali (sebelum itu login offline belum tersedia untuk staff tersebut).
- Audit menandai persetujuan offline (`approval_offline`).

## Pemantauan
Superadmin → **Sistem**: error server 24 jam/7 hari, endpoint yang paling sering error, status email/backup/AI. Cron harian 08:00 WIB membersihkan log lama dan mengirim ringkasan error ke email superadmin (bila email aktif).

## Legal
`/syarat.html` dan `/privasi.html` (versi 16 Oktober 2026; sebaiknya ditinjau ahli hukum). Pendaftar wajib mencentang persetujuan; versinya dicatat (`TERMS_VERSION` di `src/auth.js`).

## Tenant demo
`node scripts/demo-burger.mjs <URL> --email <email-owner> [--days 14] [--activate wrangler|admin]` membuat tenant **Burger Mantul** (Jogja, Solo, Semarang) lengkap: menu & varian, resep & stok, promo, member, staff, riwayat ±14 hari (tutup hari, void, refund), serta kondisi hari ini (shift buka, meja terisi, tiket dapur). Kredensial ditulis ke `.demo-burger-mantul.md` (diabaikan git). Langganan demo: 3 outlet.
`node scripts/demo-close.mjs <URL>` merapikan demo: order terbuka dibayar, semua shift ditutup, semua tablet demo dicabut → Tutup Hari bisa langsung dilakukan; buka kasir lagi dengan memasangkan tablet sendiri.

## Impor menu
Back Office → Menu & Harga → **Impor Excel**: unduh template .xlsx (sheet Menu + Petunjuk; daftar pilihan kategori/stasiun/pajak diambil dari data usaha, harga divalidasi angka), isi, lalu unggah .xlsx langsung (CSV tetap diterima; dibaca di browser dengan ExcelJS). Kolom: nama, harga, kategori, stasiun, sku, deskripsi, pajak, varian. Sheet **Varian** (grup, pilihan, harga tambahan, min/maks pilih) membuat/memperbarui grup modifier — dicocokkan lewat nama; pilihan bernama sama mempertahankan ID (tablet & transaksi offline) dan resepnya. Pratinjau dulu (error menyebut nomor baris Excel); SKU/nama sama → diperbarui; kategori baru dibuat otomatis; maks. 1000 baris. **Unduh menu saat ini** (termasuk varian) → ubah massal di Excel → impor kembali.
Template umum (tanpa data usaha, untuk dibagikan): [templates/template-impor-menu.xlsx](templates/template-impor-menu.xlsx) — buat ulang dengan `node scripts/menu-template.mjs` (isi dari `public/js/shared/menu-template.js`, sama dengan tombol di aplikasi).

## Paket & harga (lihat /syarat.html)
| Paket | Bulanan / outlet | Tahunan / outlet | Atur di Superadmin → tenant → Fitur |
|---|---|---|---|
| Basic | Rp 100.000 | Rp 1.000.000 | matikan **Layar Dapur (KDS)**, **Inventori & resep** & **Pesan mandiri (QR meja)** |
| Pro | Rp 200.000 | Rp 2.000.000 | semua fitur aktif |

Harga **per outlet aktif** (`OUTLETS_PER_PACK = 1`; kolom `tenants.outlet_packs` = jumlah outlet berlangganan), mis. 3 outlet Basic = Rp 300.000/bulan. Trial 14 hari: 1 outlet. Pembayaran: transfer SeaBank a.n. Haritrisna Suryadimarta, konfirmasi via WhatsApp; aktifkan lewat Superadmin → Perpanjang langganan.

## Fitur per tenant
Superadmin → klik tenant → **Fitur**: KDS, Meja & denah, Inventori & resep, Promo/pelanggan/poin, Pesan mandiri (QR meja), Asisten AI bisa dimatikan per usaha
(mis. usaha yang hanya butuh transaksi). Ditegakkan di server; tablet menyesuaikan saat memuat ulang data. Definisi: `public/js/shared/features.js`.

## Paket Promo (bundle menu)
Back Office → Promo & Pelanggan → **Paket Promo**: beberapa menu dengan satu harga (isi tetap + grup pilihan, mis. "Pilih minuman" dengan tambahan harga), jadwal (hari/jam/tanggal/outlet/channel), harga per channel opsional. Ikut fitur **Promo/pelanggan/poin** (Basic & Pro).
- Disimpan sebagai baris `menus` dengan kolom `bundle` (JSON); tidak tampil di Menu & Harga/impor Excel (endpoint `/t/bundles`). Hapus = nonaktif + disembunyikan agar transaksi offline lama tetap diterima.
- Kasir & halaman tamu: kategori virtual **Paket Promo** (id -1); pilihan isi = grup modifier virtual ber-id negatif (`public/js/shared/bundle.js`), sehingga dialog varian, pesan QR & offline memakai jalur yang sama.
- Server menghitung ulang harga, pilihan, jadwal, dan isi (`priceBundle`); item order membawa `bundle` (isi + stasiun). Tiket dapur dipecah per isi ke stasiun masing-masing (`Bundle.kitchenLines`, void sebagian ikut mengurangi), stok dipotong dari resep tiap isi (hanya bila Inventori aktif), laporan menu mencatat porsi isi di kolom `bundle_qty` ("Lewat Paket Promo"), HPP paket = isi tetap + pilihan termurah.
- Isi habis → paket HABIS; isi nonaktif/tidak dijual di outlet → paket tidak tampil.

## Pesan mandiri (QR meja) — paket Pro
- Back Office → Outlet & Meja → tombol **QR** pada kartu outlet: QR per meja (kode rahasia acak per meja), **Cetak semua QR** (A4, 2 per baris / Simpan PDF), **Ganti kode** (QR lama langsung tidak berlaku). Saklar per outlet: Pengaturan outlet → "Terima pesanan dari QR meja".
- Tamu membuka `/pesan.html#<id usaha>.<kode meja>` (kode di hash agar tidak tercatat di log/Referer): menu & harga dine-in, varian, catatan, nama panggilan → **Kirim** → status (menunggu / diterima + nomor order / ditolak + alasan). Pembayaran di kasir.
- API publik `/api/public/<id usaha>/menu|orders|orders/:id`: Worker cek usaha + paket/fitur (D1), Durable Object cek kode meja, saklar outlet, lisensi, menu/varian/stok. Batas: 30 baris & 50 porsi per item, 3 pesanan menunggu per meja, 8 pesanan/10 menit per meja, 60 menunggu per outlet, ditambah rate limit WAF per IP; `client_id` mencegah dobel saat kirim ulang.
- Pesanan masuk antrean `self_orders` (bukan order). Tablet kasir: pop-up + bunyi + lencana; **Terima** = klaim atomik (satu tablet saja) lalu tablet membuat order lewat operasi biasa (buka meja / tambah ke order meja yang terbuka → kirim dapur), sehingga harga dihitung ulang server, tiket dapur/KDS/printer & offline sama seperti input kasir. **Tolak** dengan alasan. Tutup hari ditahan bila masih ada pesanan QR menunggu. Antrean dibersihkan setelah 14 hari.
- Foto menu di halaman tamu memakai domain gambar R2 (lihat **Foto menu (R2)**) sehingga tidak menambah request Worker.

## Asisten panduan (Tanya Panduan)
Tombol **Tanya Panduan** di `/tutorial.html` menjawab pertanyaan dari isi panduan.
- **Tanpa pengaturan apa pun:** pencarian panduan (gratis, jalan offline) — menampilkan potongan pelajaran paling relevan + tautan ke pelajarannya.
- **Opsional, jawaban AI (Gemini, gratis):** buat API key di [Google AI Studio](https://aistudio.google.com/apikey), lalu masukkan di
  **Superadmin → Asisten AI → Tambah API key** (maks. 5 kunci, langsung diuji ke Google, disimpan terenkripsi).
  - Kunci dipakai **bergiliran (round robin)**. Kunci yang kena limit per menit diistirahatkan sesuai saran Google, kuota harian habis → sampai reset harian, kunci ditolak → 6 jam; permintaan otomatis pindah ke kunci berikutnya.
  - Di panel yang sama: model, batas pertanyaan per usaha & total per 24 jam, status/riwayat error tiap kunci, tombol Uji/Pulihkan/Nonaktifkan.
  - Alternatif lewat terminal: `npx wrangler secret put GEMINI_API_KEY` (ikut bergiliran).
  - Kuota gratis Google dihitung **per project**, bukan per kunci: beberapa kunci dari project yang sama tetap berbagi satu kuota.
  - Kunci dienkripsi dengan `JWT_SECRET`; jika secret itu diganti, kunci AI harus dimasukkan ulang.

  Jawaban AI hanya untuk pengguna yang login (akun Back Office atau tablet yang sudah dipasangkan); tanpa login/offline/kuota habis otomatis kembali ke pencarian.
  Catatan: di tier gratis, Google boleh memakai isi pertanyaan untuk meningkatkan produknya — jangan ketik data pribadi/rahasia di chat.

## Tablet & printer
- Android + **Chrome ≥ 138**, buka aplikasi lalu "Install/Tambahkan ke layar utama".
- Pengaturan perangkat → Printer: **Web Serial** (Bluetooth Classic, printer thermal umum), **BLE**, atau **RawBT**. Pasangkan printer di Bluetooth Android dulu.
- Laci kas dibuka lewat printer (ESC/POS).

## Offline
Transaksi, kirim dapur, bayar, dan shift tetap bisa saat internet putus; data disimpan di tablet dan dikirim otomatis saat online. Pindah/gabung/split bill, refund, tutup shift & tutup hari butuh online. Jangan hapus data browser selama header menampilkan "tertunda".

## Kapasitas & kuota Cloudflare (hasil `scripts/capacity.mjs`)
Diukur dengan alur tablet asli (1 request per aksi kasir, layar dapur, back office), `DEBUG_METRICS=1` di `.dev.vars`:
per transaksi ±8,3 request, ±10 baris ditulis, ±150 baris dibaca. Proyeksi **3 tenant × 10 outlet × 100 trx/hari**:

| Kuota Free (per hari) | Pemakaian | |
|---|---|---|
| Worker requests 100.000 | ±31.000 | 31% |
| Durable Object requests 100.000 | ±37.000 | 37% |
| Baris ditulis 100.000 | ±30.000 (bisa ±2× bila indeks dihitung) | 30–60% |
| Baris dibaca 5.000.000 | 1,0 jt (hari 1) → ±5 jt (±1 tahun, karena backup harian membaca semua data) | 21% → 100% |

Di paket Free, melewati satu batas = operasi **gagal** sampai 07:00 WIB. Rekomendasi: **Workers Paid ($5/bln)** saat tenant berbayar pertama;
kebutuhan skenario di atas (±0,9 jt req Worker, ±1,1 jt req DO, ±0,9 jt baris tulis per bulan) masih di dalam kuota Paid (± $5,02/bln).
Satu tenant = satu Durable Object: simulasi 10 outlet bersamaan memproses ±105 request/detik tanpa error (kebutuhan puncak ±1 request/detik).

### Proyeksi biaya Workers Paid ($5/bln, harga Okt 2026)
Per outlet (100 trx/hari): ±31 rb request Worker, ±37 rb request DO, 30–60 rb baris ditulis per bulan; data tumbuh ±15 MB/bulan, backup ±9 MB/bulan.
Durasi Durable Object hampir nol: WebSocket Hibernation + auto-response ping (tablet tersambung tidak ditagih).

| Jatah Paid | Terlampaui saat | Tarif lebih |
|---|---|---|
| R2 penyimpanan backup 10 GB (35 salinan harian per tenant) | ±30 outlet-bulan data | $0,015/GB-bln |
| Request DO 1 jt/bln | ±27 outlet | $0,15/jt |
| Penyimpanan SQLite DO 5 GB | ±330 outlet-bulan | $0,20/GB-bln |
| Workers Logs 20 jt/bln | ±290 outlet | $0,60/jt |
| Request Worker 10 jt / CPU 30 jt ms | ±300 outlet | $0,30/jt |

Perkiraan total setelah 12 bulan: 10 outlet ±$5,4 · 30 outlet ±$6,8 · 100 outlet ±$13,6 · 300 outlet ±$34 per bulan (2–9% dari pendapatan langganan Basic).
Kelebihan dibulatkan ke atas per satuan (mis. 1 jt request). Pengeluaran terbesar jangka panjang = salinan backup R2; bisa dihemat dengan retensi 7 harian + 4 mingguan + 3 bulanan.

## Nama teknis
Worker `relapos`, D1 `relapos-core`, R2 `relapos-backup`, IndexedDB `relapos` & cache service worker `relapos-*` di tablet. **Setelah ada pelanggan, jangan mengganti** nama IndexedDB/cache/lock (antrian transaksi offline di tablet hilang), salt HKDF di `src/lib/crypto.js` (data terenkripsi tidak bisa dibuka), maupun nama Worker (Durable Object = data tenant terikat ke Worker).

## Update aplikasi
Push ke branch `main` → Cloudflare otomatis build & deploy. **Jika ada file baru di `migrations/`, jalankan dulu sebelum push:**
```bash
npm run db:migrate:remote
```
