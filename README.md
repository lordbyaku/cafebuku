# ReLa POS - Buku & Cafe

> POS **toko buku + kafe multi-cabang** untuk satu pemilik. **Satu bill** boleh berisi buku dan menu kafe, sedangkan **laporan dan keuangan terpisah** per departemen (Buku & Ritel vs Kafe).

Produksi: **https://pos.bukuguntingkertas.com** (akun Cloudflare poskebabdotcom). Alamat lama `buku.kebabdotcom.id` tetap aktif selama masa pindah.

Fork dari ReLa POS v2.9.2 (kasir offline, meja, KDS, printer, shift, promo) ditambah modul Toko Buku. Aplikasi ini terpisah dari ReLa POS: Worker, D1, R2, dan domainnya sendiri. Berjalan sepenuhnya di **Cloudflare** (Workers + Durable Objects + D1 + R2).

Dokumen: [CHANGELOG.md](CHANGELOG.md) · PRD awal: `PRD OmniShelf POS — …md` (referensi; implementasi mengikuti arsitektur ReLa).

## Fitur utama
| Area | Isi |
|---|---|
| **Outlet & departemen** | Tiap outlet memilih *Toko buku & ritel* dan/atau *Kafe*. Outlet gabungan menjual keduanya dalam satu bill; cabang khusus buku tidak menampilkan menu kafe/meja. |
| **Katalog buku** | 10.000+ judul (diuji), data bibliografi, buku & ATK/merch, harga per outlet, harga coret, rak, stok minimum; isi otomatis dari ISBN (Open Library + Perpusnas ISBN + OneSearch Indonesia; Google Books opsional dengan secret `GOOGLE_BOOKS_KEY`); impor Excel bertahap; label barcode EAN-13 (A4/roll). |
| **Kasir** | Scan barcode/ISBN (pemindai keyboard), katalog tersimpan di tablet (IndexedDB, sinkron delta) sehingga cari & jual tetap jalan offline; cek stok cabang lain; retur sebagian & tukar barang (kode kredit RET…; bagian yang dibayar voucher/kredit tukar/Kompliment tidak bisa dicairkan menjadi uang); struk dengan harga coret & rincian Buku/Kafe. |
| **Pajak per departemen** | Kafe: PBJT/PB1 + service. Buku: bebas pajak; pajak ritel (mis. PPN) hanya untuk barang bertanda kena pajak. |
| **Stok & pembelian** | Judul baru didaftarkan langsung di form PO/penerimaan (scan ISBN) atau tempel/impor faktur Excel (`POST /products/resolve`: mencocokkan ISBN/barcode/nama, judul lama tidak ditimpa); PO → penerimaan sebagian → HPP rata-rata tertimbang & hutang supplier (jatuh tempo); retur ke supplier (nota kredit); transfer antar cabang (Dikirim → Diterima, selisih tercatat); stok opname scan per rak/kategori; penyesuaian; kartu stok. |
| **Konsinyasi** | 3 skema: bagi hasil % omzet, fee tetap toko per unit, harga titip nett. Hak supplier dicatat per penjualan (retur/refund mengurangi), settlement per supplier. **Stok titipan** per penitip (masuk/terjual/ditarik/sisa per judul & cabang) dan **tarik titipan** tidak laku ke penitip dengan tanda terima; opsi akhiri titipan (judul habis dinonaktifkan). |
| **Promo harga** | Diskon % per penerbit/kategori/pengarang/supplier/semua, periode & outlet; diskon terbesar yang dipakai, harga lama dicoret. |
| **Keuangan** | Laba-Rugi Buku vs Kafe (HPP, hak supplier, komisi channel, selisih stok, bahan terbuang, voucher promo & kompliment, buku titipan hilang, pendapatan lain-lain, pajak di dalam harga dikeluarkan, biaya per departemen + biaya bersama yang dialokasikan menurut porsi pendapatan); penjualan per departemen. |
| **Laporan Penjualan** | Harian, bulanan, perbandingan cabang, pembayaran, pajak; grup Produk dengan pilihan Semua/Kafe/Buku & ATK, filter kategori & urut kolom; Item Terjual dengan jumlah & nilai retur; semua bisa diekspor ke Excel. |
| **Laporan buku** | Terlaris per judul/penerbit/pengarang/kategori/supplier, nilai persediaan, stok lambat, saran pemesanan ulang, konflik stok offline. |
| **Toko online** | Website belanja buku (Worker terpisah, folder `shop/`): katalog, harga, promo & stok dari POS; ambil di toko atau kirim (ongkir per zona & berat); transfer bank dengan bukti, payment gateway Midtrans siap pakai; stok ditahan saat checkout; pesanan dikelola di Back Office & tablet. Lihat *Toko online*. |
| **Multi-cabang aman** | Kasir & perangkat hanya untuk outlet-nya; manajer dibatasi outlet yang ditugaskan (dokumen, stok, laporan, order); settlement konsinyasi hanya untuk akses semua outlet. |

Mode **satu pemilik** (`SINGLE_OWNER=1`): tanpa langganan/batas outlet. **Tidak ada pendaftaran publik** di halaman awal — usaha (tenant) baru dibuat admin di Superadmin → *Usaha baru*. API `/auth/register` hanya menerima pendaftaran pertama pada database kosong (dipakai skrip uji/demo), sesudahnya ditolak.

## Aplikasi
| Halaman | Untuk |
|---|---|
| `/` | Login pemilik/manajer, penyiapan pertama, pairing perangkat |
| `/backoffice.html` | Dashboard, transaksi, laporan, keuangan departemen, katalog buku, stok & pembelian, konsinyasi, pre-order & voucher, laporan buku, toko online, menu & bahan baku kafe, outlet, staff, pengaturan |
| `/pos.html` | Kasir di tablet (PIN staff) |
| `/kds.html` | Layar dapur/bar (outlet kafe) |
| `/admin.html` | Superadmin: usaha, outlet, saklar fitur, usaha demo, backup, Mode AI, sistem |
| `/tutorial.html` | Panduan & training per peran |

## Menjalankan lokal
Butuh Node.js 20+.
```bash
npm install
npm run setup
npm run dev
```
Buat `.dev.vars` berisi `JWT_SECRET=<acak ≥32 karakter>` dan `SUPERADMIN_EMAILS=<email admin>`, buat akun admin dengan `node scripts/superadmin.mjs <email> --local`, buka http://localhost:8787, login sebagai admin, lalu Superadmin → *Usaha baru*. (Atau jalankan `scripts/demo-buku.mjs` untuk data demo lengkap.)

Test:
```bash
npm test
```
Skenario toko buku (35 skenario, butuh database lokal kosong — hapus `.wrangler/state` lalu `npm run db:migrate:local`):
```bash
node scripts/books-scenarios.mjs http://localhost:8787
```
Audit saklar fitur (butuh data demo dari `scripts/demo-buku.mjs`): 15 kombinasi fitur nyala/mati bergantian — semua laporan, bootstrap tablet, transaksi buku+kafe, pre-order, voucher, konsinyasi, KDS, QR meja, Mode AI. Mencari error 500 & perilaku tak konsisten; fitur dikembalikan aktif di akhir.
```bash
node scripts/feature-audit.mjs http://localhost:8791
```
Skenario regresi ReLa (133 skenario; jalankan server dengan `--var SINGLE_OWNER:0` dan database kosong):
```bash
npm run scenarios
```
Data demo (Toko Utama buku+kafe, Cabang 1 buku saja, 10.000+ judul, transaksi harian): `node scripts/demo-buku.mjs http://localhost:8787` — akun demo ditulis ke `.demo-buku.md` (tidak ikut git).

Data demo di **situs live** (hanya untuk akun **Workers Paid** — lihat *Kuota Cloudflare*) sebagai **usaha demo terpisah** (usaha asli tidak tersentuh): `node scripts/demo-buku.mjs https://pos.bukuguntingkertas.com --live`. Skrip meminta email & password **admin** di terminal (password tidak ditampilkan/disimpan), membuat usaha *Demo Toko Buku & Kafe Aksara* lewat Superadmin, lalu mengisi katalog, staff, dan transaksi 1 Desember s/d hari ini. Akun pemilik demo (password sementara) & PIN ditulis ke `.demo-buku-live.md` (tidak ikut git). Nonaktifkan usaha demo dari Superadmin → usaha → Ubah bila tidak dipakai lagi.

## Deploy ke Cloudflare
1. `npx wrangler login`
2. `npx wrangler d1 create relapos-buku-core` → salin `database_id` ke `wrangler.jsonc`.
3. `npx wrangler r2 bucket create relapos-buku-backup` dan `npx wrangler r2 bucket create relapos-buku-media`.
4. `npx wrangler secret put JWT_SECRET` (string acak ≥ 32 karakter).
5. Domain & akun sudah diatur di `wrangler.jsonc`: `account_id` dikunci ke akun Cloudflare poskebabdotcom, domain `pos.bukuguntingkertas.com` dan `buku.kebabdotcom.id` (custom domain — DNS & sertifikat dibuat otomatis saat deploy, subdomain **tidak** perlu dibuat manual; kedua zona harus berstatus Active di akun yang sama, dan belum ada record DNS `pos` di zona bukuguntingkertas.com). 
6. `npm run deploy`, lalu buka domain itu dan lakukan penyiapan pertama (akun pemilik).
7. Admin: `npx wrangler secret put SUPERADMIN_EMAILS` → isi email admin (boleh email akun pemilik; beberapa email dipisah koma). Email admin **tidak** ditulis di `wrangler.jsonc` karena repo bisa publik. Setelah itu akun tersebut logout lalu login lagi agar menu **Superadmin** muncul.

### Pre-order (DP) & voucher
- **Pre-order**: kasir → Order → *Pre-order & Voucher* — pesan judul yang belum ada (boleh di luar katalog) dengan DP, tambah DP, tandai datang + kabar WhatsApp, diambil dengan metode bayar sistem **DP Pre-order** (pilih dari daftar DP aktif outlet; pencarian longgar nama/HP/judul/nomor `PRE-YYMM-####`). Buku lebih murah dari DP: **Kembalikan sisa DP** (tunai dari laci/non-tunai, `POST /preorders/:id/settle`) dengan bukti bertanda tangan. Batal: DP dikembalikan semua/sebagian atau hangus (PIN manager untuk kasir). DP hanya dipotong di outlet tempat memesan.
- **Voucher / gift card**: dijual di kasir (kode acak 12 karakter, saldo bisa dipakai bertahap di semua outlet, masa berlaku); voucher promo gratis (banyak sekaligus) dari Back Office. Bayar dengan metode sistem **Voucher**; refund order mengembalikan saldo. Voucher promo yang dipakai = potongan pendapatan; gift card = penjualan penuh.
- **Kompliment**: tidak dihitung pendapatan (HPP & pajaknya beban promosi) dan returnya hanya bisa menjadi kredit tukar barang, bukan uang (`refund_credit_only`, `src/tenant/orders.js`).
- **Laba-Rugi**: beban di luar rekap penjualan ditulis sekali saat kejadian ke `pnl_entries` (`src/tenant/pnl-entries.js`) dan dibalik persis saat refund. Opname bahan kafe pertama, atau yang pertama setelah fitur `inventory` dinyalakan lagi, hanya stok awal (`stock.counted_at` vs meta `inventory_resumed_at`).
- **Akuntansi**: DP & penjualan voucher = titipan pelanggan (tabel `deposit_moves`), **bukan** penjualan; pendapatan diakui saat dipakai bayar. DP hangus dan voucher berbayar yang dibatalkan tanpa pengembalian = pendapatan lain-lain. Tunai DP/voucher masuk/keluar laci dan ikut "kas seharusnya" shift. Back Office → *Pre-order & Voucher* → Ringkasan menampilkan saldo titipan & mutasi.
- Keduanya bisa dinyalakan/dimatikan admin (fitur `preorder` & `giftcard`). Semua aksi butuh koneksi internet.

### Peran admin
- Admin **menambah usaha (tenant) baru** (Superadmin → *Usaha baru*: nama usaha, pemilik, email login, outlet pertama & departemennya). Akun pemilik dibuat dengan **password sementara** yang tampil sekali — pemilik menggantinya di Back Office → Pengaturan → Akun Saya. Data setiap usaha terpisah penuh (penyimpanan sendiri).
- Admin **mengubah data usaha** (detail usaha → *Ubah*): nama usaha, telepon, nama & email login pemilik (email baru → pemilik login ulang), serta **aktif/nonaktif** usaha (nonaktif = tidak bisa membuat transaksi baru; data tetap).
- Hanya admin yang **membuat outlet baru** dan **mengaktifkan/menonaktifkan outlet** (Superadmin → usaha → Outlet). Pemilik tetap mengatur alamat, pajak, struk, meja, dsb. di Back Office → Outlet.
- Admin **menyalakan/mematikan fitur** per usaha (Superadmin → usaha → Fitur): Pre-order (DP), Voucher & gift card, Konsinyasi, Bahan Baku Kafe & resep, Layar Dapur, Paket Promo, Pesan mandiri, dsb. Fitur yang mati tertutup di menu dan ditolak server.
- **Mematikan fitur tidak mengunci uang yang sudah ada.** Pre-order, voucher, dan konsinyasi yang dimatikan hanya menutup *penerbitan baru* (pre-order/tambah DP, jual voucher/voucher promo, judul & penerimaan titipan). Selama masih ada saldo (DP aktif, voucher bersaldo, penjualan titipan belum di-settle — `pending` di `/t/meta` & bootstrap), menu dan metode bayarnya tetap muncul dengan pemberitahuan "hanya untuk menyelesaikan saldo": DP tetap bisa diambil/dibatalkan, voucher tetap bisa dipakai/dibatalkan, hak supplier tetap bisa di-settle. Data bahan baku tetap bisa dilihat saat fiturnya mati, tetapi tidak bisa diubah.
- **Transaksi demo harian** (Superadmin → usaha → *Usaha demo*), **hanya untuk usaha demo**: cron Worker tiap jam (menit 20) membuat transaksi buku & kafe sesuai jam buka (±50/hari: Toko Utama ±16 buku + ±20 kafe, cabang buku ±15), membuka/menutup shift pagi 08.30–15.00 & sore 15.00–21.35 dengan kas pas, lalu menutup hari. Memakai tablet POS pertama tiap outlet & staf kasirnya; melanjutkan dari penanda terakhir (maks. 7 hari ke belakang) dan menutup shift/hari lama yang tertinggal. Tombol *Isi transaksi sampai sekarang* menjalankannya seketika. Kolom D1 `tenants.demo_daily` (migrasi `0008`).
- Lokal: isi `SUPERADMIN_EMAILS` di `.dev.vars`; skrip skenario/demo membuat akun admin lokal lewat `node scripts/superadmin.mjs <email> --local`.

Catatan: aplikasi ini memakai Worker `relapos-buku`, D1 `relapos-buku-core`, R2 `relapos-buku-*`, dan cache service worker `relapos-buku-*`, sehingga tidak bercampur dengan ReLa POS walau di akun Cloudflare yang sama. Setelah dipakai, **jangan mengganti** nama Worker (data Durable Object terikat ke Worker), nama IndexedDB `relapos`, maupun salt HKDF di `src/lib/crypto.js`.

## Toko online (website)
Website **Buku Gunting Kertas** adalah Worker kedua, `bukuguntingkertas`, di folder `shop/`. Ia memanggil POS lewat *service binding* internal (`src/shop-entry.js`); POS tidak punya alamat publik baru.

| Bagian | Isi |
|---|---|
| `shop/src/sync.js` | Menyalin katalog ke D1 website tiap 5 menit (hanya baris yang berubah). Pengunjung membaca salinan ini, jadi ramainya website tidak memakan kuota Durable Objects kasir. |
| `shop/src/index.js`, `views.js` | Halaman (HTML dari server) dan API. Harga, stok & total selalu dihitung ulang oleh POS di keranjang dan checkout. |
| `shop/src/midtrans.js` | Payment gateway (mati sampai secret dipasang). |
| `src/lib/shop-look.js` | Tampilan yang bisa diedit pemilik (tema, teks bawaan, banner, halaman info); dipakai POS dan website. |
| `src/tenant/webshop.js` | Sisi POS: pengaturan, tahan stok, pesanan, konfirmasi, status, pembatalan. |

### Memasang website
Urutannya penting: POS lebih dulu, karena website menunjuk ke Worker POS.
1. `npm run deploy` (POS).
2. `npm run shop:deploy` (website). Database katalognya dibuat otomatis pada deploy pertama. Bila wrangler menolak membuatnya: `npx wrangler d1 create bukuguntingkertas-katalog`, salin `database_id` ke `shop/wrangler.jsonc`, ulangi.
3. Superadmin → usaha → **Fitur** → nyalakan *Toko online (website)*. Website terhubung ke usaha dengan id `TENANT_ID` di `shop/wrangler.jsonc` (bawaan `1`, usaha asli).
4. Back Office → **Toko Online → Pengaturan toko** → isi WhatsApp, rekening, ongkir → buka toko.
5. Uji di alamat `https://bukuguntingkertas.<subdomain>.workers.dev` yang tampil setelah deploy (sengaja tidak diindeks Google).

Cron website memakai 1 jadwal; paket gratis Cloudflare membatasi 5 jadwal per akun.

### Memakai domain bukuguntingkertas.com
1. Cloudflare → *Add a domain* → `bukuguntingkertas.com` → ganti nameserver di tempat membeli domain → tunggu status **Active**.
2. Di `shop/wrangler.jsonc`: hapus `//` pada blok `routes` dan ubah `workers_dev` menjadi `false` → `npm run shop:deploy`. Isi juga `SHOP_URL` di `wrangler.jsonc` POS agar tautan *Buka website* muncul di Back Office.
3. POS memakai `pos.bukuguntingkertas.com` (sudah di `routes` pada `wrangler.jsonc`), berdampingan dengan `buku.kebabdotcom.id`; keduanya membuka data yang sama. Tablet menyimpan data per alamat: tutup shift dan pastikan semua transaksi tersinkron di alamat lama, buka alamat baru, pairing ulang, atur ulang printer, dan pasang ulang aplikasinya. QR meja memuat alamat saat dicetak: cetak ulang dari alamat baru. Setelah semuanya pindah, baru hapus alamat lama dari `routes`.

### Menyalakan Midtrans
1. `npx wrangler secret put MIDTRANS_SERVER_KEY -c shop/wrangler.jsonc` (Server Key **Sandbox** untuk uji coba).
2. Dashboard Midtrans → Settings → Payment → Notification URL: `https://bukuguntingkertas.com/api/midtrans`.
3. Back Office → Toko Online → Pengaturan toko → nyalakan **Payment gateway**.
4. Setelah uji coba berhasil: ganti secret dengan Server Key **Production** dan ubah `MIDTRANS_PRODUCTION` menjadi `"1"` di `shop/wrangler.jsonc`, lalu deploy.

Notifikasi diperiksa tanda tangannya, lalu statusnya ditanyakan ulang ke Midtrans; nominal harus sama dengan tagihan. Uang yang masuk setelah pesanan batal tetap tercatat sebagai lunas agar tidak hilang; staf yang memutuskan refund.

### Tampilan (kaca)
Gaya ada di `shop/public/style.css`: `.glass` = kaca buram untuk panel isi, `.liquid` = kaca yang membiaskan untuk header, pencarian, dan menu bawah. Lensa biasnya dibuat di `shop/public/app.js` (atribut `data-lens` = kekuatan bias, `data-blur` = keburaman) dan hanya aktif di browser Chromium; browser lain otomatis memakai kaca buram. Latar kolase: `bg.svg` (layar lebar) dan `bg-m.svg` (HP tegak). Setelah mengubah CSS/JS, naikkan `?v=` di `shop/src/views.js`.

### Mengubah tampilan tanpa kode
Back Office → **Toko Online → Tampilan website** (pemilik): tema warna, logo, teks beranda, banner promo terjadwal, rak buku pilihan, serta isi halaman Cara belanja, Retur, dan Privasi. Tombol **Lihat website** muncul setelah `SHOP_URL` diisi di `wrangler.jsonc` POS (boleh alamat `workers.dev`); lewat tombol itu (`?lihat=`) website langsung mengambil pengaturan terbaru tanpa menunggu sinkron 5 menit. Menambah tema: daftarkan di `src/lib/shop-look.js`, warnanya di `[data-theme]` pada `style.css`, dan latarnya `bg-<id>.svg` + `bg-<id>-m.svg`.

### Menjalankan & menguji lokal
`npm run dev` di satu terminal, `npm run shop:dev` di terminal lain → http://localhost:8792. Skenario transaksi (32 skenario, database lokal kosong, syarat `shop/.dev.vars` ada di kepala skrip):
```bash
node scripts/shop-scenarios.mjs http://localhost:8787 http://localhost:8792
```

## Backup & pemulihan
**Status: aktif** (bucket `relapos-buku-backup`). Untuk instalasi baru: aktifkan R2 di dashboard → `npx wrangler r2 bucket create relapos-buku-backup` → binding `r2_buckets` di `wrangler.jsonc`.

Setelah aktif: backup otomatis tiap tenant setiap malam 03:30 WIB (`tenant-<id>/<tanggal>.ndjson`; dijalankan ulang di hari yang sama = menimpa file hari itu; file > 35 hari dihapus otomatis) berisi semua data termasuk hash PIN, kunci persetujuan, dan foto menu. Malam tanpa perubahan data dilewati (tetap dibuat minimal seminggu sekali), jadi tanggal yang tidak ada di daftar berarti datanya sama dengan backup sebelumnya.
Superadmin → klik tenant → **Backup**: "Backup sekarang" dan **Pulihkan** (ketik nama usaha untuk konfirmasi; keadaan sebelum pulih dicadangkan otomatis).
Database inti (D1) punya Time Travel bawaan Cloudflare (pemulihan titik waktu 30 hari): `npx wrangler d1 time-travel restore relapos-buku-core --timestamp <waktu>`.

## Foto menu & sampul buku (R2)
Foto menu disimpan di bucket R2 `relapos-buku-media` (binding `MEDIA`), kunci `<id usaha>/<id foto>` (acak, immutable, cache 1 tahun).
- **Dengan domain gambar** (disarankan): R2 → `relapos-buku-media` → Settings → Custom Domains → mis. `img-buku.kebabdotcom.id` (atau `npx wrangler r2 bucket domain add relapos-buku-media --domain img-buku.kebabdotcom.id --zone-id <Zone ID>`), lalu isi var `MEDIA_URL` = `https://img-buku.kebabdotcom.id` → deploy. Foto dilayani langsung dari cache Cloudflare: **tidak dihitung request Worker/Durable Object**.
- **Tanpa domain gambar** (`MEDIA_URL` kosong): foto lewat `/api/f/<id usaha>/<id foto>`, Worker membaca langsung dari R2 (tanpa Durable Object).
- Foto lama yang masih di SQLite tenant: tetap tampil, disalin ke R2 saat pertama dibuka, dipindahkan otomatis tiap malam (alarm), atau sekaligus dari Superadmin → Sistem → "Pindahkan foto lama sekarang".
- Instalasi baru: `npx wrangler r2 bucket create relapos-buku-media`. Tablet menyimpan foto di cache perangkat (aman offline) dari kedua alamat.
- Catatan: foto di R2 tidak termasuk berkas ekspor/backup tenant (bucket terpisah & tetap ada).

## Email (reset password & ringkasan error)
Tanpa email, "Lupa password" menampilkan pesan untuk menghubungi admin (superadmin bisa reset dari panel).
Pilihan A — Cloudflare Email Service: Dashboard → Email Service → onboard domain pengirim (mis. `kebabdotcom.id`), isi var `MAIL_FROM` (mis. `noreply@kebabdotcom.id`), buka komentar `send_email` di `wrangler.jsonc`.
Pilihan B — Resend: `npx wrangler secret put RESEND_API_KEY` + isi `MAIL_FROM`.

## Keamanan anti-curang
- Persetujuan manager (void, diskon besar, refund) selalu diverifikasi server. Saat offline, tablet mengenkripsi PIN manager dengan kunci publik tenant (RSA-OAEP); server membuka & memverifikasi PIN saat sinkron. Bukti terikat ke satu transaksi, tidak bisa dipakai ulang; tebakan salah ikut terkunci 5×.
- Tablet tidak pernah menerima hash PIN server, hanya verifier terpisah (`pin_check`). Staff lama mendapat verifier setelah login online sekali (sebelum itu login offline belum tersedia untuk staff tersebut).
- Audit menandai persetujuan offline (`approval_offline`).

## Kuota Cloudflare (paket gratis vs Workers Paid)
Semua data usaha disimpan di Durable Objects (SQLite). Paket **gratis** membatasi pembacaan **±5 juta baris per hari untuk seluruh akun** (reset 00.00 UTC = 07.00 WIB). Bila habis, semua permintaan gagal dengan error 500 *"Exceeded allowed rows read in Durable Objects free tier"* (terlihat di Superadmin → Sistem) sampai kuota reset — data tetap aman.
- Untuk pemakaian harian dengan katalog 10.000+ judul dan beberapa tablet, gunakan **Workers Paid (US$5/bulan, 25 miliar baris/bulan)**.
- **Jangan** menjalankan `scripts/demo-buku.mjs --live` di akun paket gratis — pengisian 10.000 judul + ribuan transaksi menghabiskan kuota harian.
- Sejak v1.3.1: cek shift, rekap shift, tutup hari & Layar Dapur tidak membaca seluruh riwayat, dan backup malam dilewati bila data tidak berubah.
- Aplikasi dirancang hemat baca (v1.2.4): sinkron katalog tablet tiap 2 menit hanya membaca baris yang berubah, cek saldo/titipan memakai indeks parsial, dan hitungan total katalog/stok/nilai persediaan di-cache di memori Durable Object sampai katalog atau stok berubah. Ukur sendiri dengan `DEBUG_METRICS=1` di `.dev.vars` → header `x-rows-read` di setiap respons `/api/t/...`.

## Pemantauan
Superadmin → **Sistem**: error server 24 jam/7 hari, endpoint yang paling sering error, status email/backup/AI. Cron harian 08:00 WIB membersihkan log lama dan mengirim ringkasan error ke email superadmin (bila email aktif).

## Paket Promo (bundle menu)
Back Office → Promo & Pelanggan → **Paket Promo**: beberapa menu dengan satu harga (isi tetap + grup pilihan, mis. "Pilih minuman" dengan tambahan harga), jadwal (hari/jam/tanggal/outlet/channel), harga per channel opsional. 
- Disimpan sebagai baris `menus` dengan kolom `bundle` (JSON); tidak tampil di Menu & Harga/impor Excel (endpoint `/t/bundles`). Hapus = nonaktif + disembunyikan agar transaksi offline lama tetap diterima.
- Kasir & halaman tamu: kategori virtual **Paket Promo** (id -1); pilihan isi = grup modifier virtual ber-id negatif (`public/js/shared/bundle.js`), sehingga dialog varian, pesan QR & offline memakai jalur yang sama.
- Server menghitung ulang harga, pilihan, jadwal, dan isi (`priceBundle`); item order membawa `bundle` (isi + stasiun). Tiket dapur dipecah per isi ke stasiun masing-masing (`Bundle.kitchenLines`, void sebagian ikut mengurangi), stok dipotong dari resep tiap isi (hanya bila Inventori aktif), laporan menu mencatat porsi isi di kolom `bundle_qty` ("Lewat Paket Promo"), HPP paket = isi tetap + pilihan termurah.
- Isi habis → paket HABIS; isi nonaktif/tidak dijual di outlet → paket tidak tampil.

## Pesan mandiri (QR meja, outlet kafe)
- Back Office → Outlet & Meja → tombol **QR** pada kartu outlet: QR per meja (kode rahasia acak per meja), **Cetak semua QR** (A4, 2 per baris / Simpan PDF), **Ganti kode** (QR lama langsung tidak berlaku). Saklar per outlet: Pengaturan outlet → "Terima pesanan dari QR meja".
- Tamu membuka `/pesan.html#<id usaha>.<kode meja>` (kode di hash agar tidak tercatat di log/Referer): menu & harga dine-in, varian, catatan, nama panggilan → **Kirim** → status (menunggu / diterima + nomor order / ditolak + alasan). Pembayaran di kasir.
- API publik `/api/public/<id usaha>/menu|orders|orders/:id`: Worker cek usaha + paket/fitur (D1), Durable Object cek kode meja, saklar outlet, lisensi, menu/varian/stok. Batas: 30 baris & 50 porsi per item, 3 pesanan menunggu per meja, 8 pesanan/10 menit per meja, 60 menunggu per outlet, ditambah rate limit WAF per IP; `client_id` mencegah dobel saat kirim ulang.
- Pesanan masuk antrean `self_orders` (bukan order). Tablet kasir: pop-up + bunyi + lencana; **Terima** = klaim atomik (satu tablet saja) lalu tablet membuat order lewat operasi biasa (buka meja / tambah ke order meja yang terbuka → kirim dapur), sehingga harga dihitung ulang server, tiket dapur/KDS/printer & offline sama seperti input kasir. **Tolak** dengan alasan. Tutup hari ditahan bila masih ada pesanan QR menunggu. Antrean dibersihkan setelah 14 hari.
- Foto menu di halaman tamu memakai domain gambar R2 (lihat **Foto menu & sampul buku (R2)**) sehingga tidak menambah request Worker.

## Asisten panduan (Tanya Panduan)
Tombol **Tanya Panduan** di `/tutorial.html` menjawab pertanyaan dari isi panduan.
- **Tanpa pengaturan apa pun:** pencarian panduan (gratis, jalan offline) — potongan pelajaran paling relevan + tautan ke pelajarannya.
- **Opsional, Mode AI:** masukkan API key di **Superadmin → Mode AI** (maks. 5 kunci, diuji saat disimpan, dienkripsi dengan `JWT_SECRET`; kunci dipakai bergiliran). Di panel yang sama: model, batas pertanyaan per hari, status tiap kunci.
- Jawaban Mode AI hanya untuk pengguna yang login; tanpa login/offline/kuota habis otomatis kembali ke pencarian. Jangan ketik data pribadi/rahasia di chat.

## Tablet & printer
- Android + **Chrome ≥ 138**, buka aplikasi lalu "Install/Tambahkan ke layar utama".
- Pengaturan perangkat → Printer: **Web Serial** (Bluetooth Classic, printer thermal umum), **BLE**, atau **RawBT**. Pasangkan printer di Bluetooth Android dulu.
- Laci kas dibuka lewat printer (ESC/POS).

## Offline
Transaksi, kirim dapur, bayar, dan shift tetap bisa saat internet putus; data disimpan di tablet dan dikirim otomatis saat online. Pindah/gabung/split bill, refund, tutup shift & tutup hari butuh online. Jangan hapus data browser selama header menampilkan "tertunda".

## Update aplikasi
Push ke branch `main` → Cloudflare otomatis build & deploy. **Jika ada file baru di `migrations/`, jalankan dulu sebelum push:**
```bash
npm run db:migrate:remote
```
