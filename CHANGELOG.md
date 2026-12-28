# Changelog

## [1.6.2] — 2026-12-28
### Domain
- Alamat utama POS menjadi **pos.bukuguntingkertas.com** (konfigurasi, tautan reset password, dan pratinjau tautan). Alamat lama `buku.kebabdotcom.id` tetap aktif dan membuka data yang sama, sampai semua tablet pindah.
- README: langkah pindah tablet (sinkron, pairing ulang, printer) dan cetak ulang QR meja.

## [1.6.1] — 2026-12-28
### Keamanan uang
- Retur buku yang dibayar **Kompliment** tidak bisa lagi dikembalikan sebagai uang (tunai maupun non-tunai); hanya kredit tukar barang. Bila sebagian dibayar uang, yang bisa kembali paling banyak sebesar uang yang diterima. Aturannya sama dengan voucher dan kredit tukar.

### Dokumentasi
- Panduan: pelajaran trial & langganan (tidak berlaku di edisi ini) diganti **Akun pemilik & login pertama**; rumus kas seharusnya mencakup retur, DP, dan voucher tunai; ditambah penjelasan Kompliment, kolom Diretur, dan aturan retur; FAQ dan kuis disesuaikan.
- README: daftar fitur, peran Superadmin, jumlah skenario tes, dan nama bucket foto diperbarui.

## [1.6.0] — 2026-12-28
### Laba-Rugi
- **Bahan kafe terbuang** dan **selisih opname/penyesuaian** bahan menjadi beban Kafe. Opname pertama suatu bahan, atau yang pertama setelah fitur Bahan Baku Kafe dinyalakan lagi, hanya menetapkan stok awal sehingga HPP tidak dibebankan dua kali.
- **Refund makanan**: bahan yang sudah terpakai tetap menjadi beban.
- **Voucher promo** gratis menjadi potongan pendapatan. **Kompliment** keluar dari pendapatan; HPP dan pajaknya menjadi beban promosi. Refund membalik nilai yang sama persis.
- **Buku titipan hilang/rusak** (opname, penyesuaian, kekurangan transfer) menjadi beban sebesar hak penitip, dan berbalik bila ditemukan lagi.
- **Komisi channel** pindah ke bawah laba kotor sebagai beban penjualan (laba bersih tetap sama).
- Berlaku untuk kejadian sejak versi ini; angka periode lama tidak diubah, kecuali letak komisi channel.

## [1.5.4] — 2026-12-28
### Laporan & keuangan
- Item Terjual: kolom **Diretur** dan **Nilai retur** (juga di Excel). Qty dan Total di ringkasan sudah dikurangi retur, sehingga cocok dengan Rekap Produk bila penjualan dan returnya di periode yang sama.
- Perbaikan Laba-Rugi: untuk outlet dengan harga **sudah termasuk pajak**, pajaknya tidak lagi ikut dihitung sebagai pendapatan (berlaku juga untuk data lama).
- Perbaikan Laba-Rugi: **DP hangus** dan voucher berbayar yang dibatalkan kini masuk sebagai **Pendapatan lain-lain** Buku. Pembatalan voucher promo tidak dihitung.

## [1.5.3] — 2026-12-28
### Laporan
- Grup **Menu** menjadi **Produk**, Rekap Menu menjadi **Rekap Produk**, karena isinya kafe dan buku.
- Tombol **Semua / Kafe / Buku & ATK** untuk Rekap Produk, Kategori, Item Terjual, dan Item Dibatalkan (muncul bila usaha punya kafe dan toko buku). Saat Buku & ATK dipilih, tab dan kolom khusus kafe disembunyikan. Excel mengikuti pilihan.
- Item Terjual & Item Dibatalkan: buku memakai kategori dari Katalog Buku (sebelumnya "Lainnya"), filter kategori berisi kategori kafe dan buku, Item Dibatalkan punya kolom Kategori.
- Perbaikan: jawaban server yang terlambat tidak lagi menimpa tampilan saat filter/tab diganti cepat; Item Terjual kembali ke halaman 1 saat periode, outlet, atau tab diganti.

## [1.5.2] — 2026-12-28
### Laporan
- Rekap Menu & Kategori: **filter kategori** (Semua kafe, Semua buku & ATK, atau satu kategori) dan **klik judul kolom untuk mengurutkan**. Total, chart, persentase, dan Excel mengikuti saringan.
- Perbaikan: buku & ATK selalu masuk kategori "Lainnya" di Rekap Menu dan Kategori; sekarang memakai kategori dari Katalog Buku, termasuk untuk transaksi lama.

## [1.5.1] — 2026-12-28
### Pre-order
- Bayar dengan **DP Pre-order** sekarang menampilkan **daftar DP aktif** di outlet itu, tidak perlu mengetik nomor PRE-…. Pesanan dengan nama atau judul yang sama dengan order tampil paling atas.
- **Pencarian longgar** (nama, no. HP, judul, potongan nomor; salah ketik 1–2 huruf tetap ketemu bila tidak ada yang cocok persis) saat memotong DP dan di daftar Pre-order.

## [1.5.0] — 2026-12-28
### Pre-order
- **Kembalikan sisa DP**: bila harga buku lebih murah dari DP, sisanya bisa dikembalikan tunai (dari laci shift) atau non-tunai. Ditawarkan otomatis setelah pembayaran, dan ada di daftar pre-order. Dari Back Office hanya non-tunai.
- Batal pre-order bisa mengembalikan sebagian DP; selisihnya dicatat hangus.
- Bukti pengembalian DP tercetak dengan kolom tanda tangan penerima dan kasir.
### PO & penerimaan
- Judul yang belum ada **didaftarkan langsung di form** PO/penerimaan. Kode yang belum dikenal langsung membuka form judul baru; harga beli bisa dihitung dari diskon supplier. ISBN tidak valid tetap diterima sebagai barcode.
- **Tempel / impor faktur Excel**: judul lama dicocokkan (data katalog tidak ditimpa), judul baru didaftarkan, semua diperiksa dulu sebelum disimpan.
- PO menolak campuran barang beli putus dan titipan (sebelumnya baru ditolak saat barang diterima, sehingga PO macet).
### Kasir
- **Riwayat transaksi bisa diklik** untuk melihat detail lengkap. Pilihan 7 hari terakhir, pencarian nomor/pelanggan/barang, dan cari nomor struk di semua tanggal. Cetak ulang, Retur, dan Refund pindah ke dalam detail.
### Diuji
- Unit test 51/51, buku & kafe 32/32, toko online 32/32, regresi ReLa 133/133 di database terpisah.

## [1.4.0] — 2026-12-23
### Toko online: tampilan bisa diedit sendiri
- Tab baru **Toko Online → Tampilan website** (pemilik): 5 tema warna, logo, judul & kalimat beranda, pengumuman, banner promo (gambar, link, tanggal tampil), rak buku pilihan, dan isi halaman Cara belanja, Retur, Privasi. Kalimat pembuka & pengumuman pindah ke tab ini dari Pengaturan toko.
- **Lihat website** langsung menampilkan perubahan yang baru disimpan. Butuh `SHOP_URL` di `wrangler.jsonc`.
### Chart
- Chart bisa dibuka/diminimalkan dengan mengklik judulnya; diingat per perangkat. Laporan dan Keuangan Departemen awalnya tertutup, Dashboard awalnya terbuka. Chart kategori sekarang di atas tabel.
### Kafe
- **Supplier dipisah per departemen** (toko buku / bahan kafe / keduanya). Data lama dikelompokkan otomatis dari pemakaiannya; yang belum pernah dipakai tetap tampil di keduanya. Usaha demo mendapat 5 supplier kafe saat transaksi demo berjalan.
- **Opname, waste, transfer**: bahan yang sudah dipilih tidak bisa dipilih lagi di baris lain. Server juga menolak opname dengan bahan ganda (sebelumnya baris kedua menimpa yang pertama).
### Diuji
- Unit test 51/51, toko online 32/32, buku & kafe 30/30, regresi ReLa 133/133 di database terpisah.

## [1.3.2] — 2026-12-23
### Toko online: tampilan kaca
- Desain baru: latar kolase kertas potong dengan panel **glassmorphism** (kaca buram) untuk isi, dan **liquid glass** (kaca yang membiaskan) untuk header, kotak pencarian, dan menu bawah. Struk pesanan tetap berupa kertas.
- **HP**: menu bawah Beranda, Koleksi, Lacak, Keranjang (dengan jumlah buku); tombol beli melayang di halaman buku; rak buku di beranda digeser ke samping; kategori dua kolom; baris keranjang lebih ringkas.
- Efek bias hanya tampil di Chrome, Edge, dan browser Chromium lain. Safari dan Firefox menampilkan kaca buram biasa. Pengaturan "kurangi transparansi" dan "kurangi gerakan" di perangkat dihormati.
- Hanya Worker website yang berubah (`npm run shop:deploy`); alur belanja, API, dan POS tidak berubah.
### Diuji
- Toko online 31/31 skenario di database terpisah. Tampilan dicek di lebar 320, 375, 768, dan 1280 px. Kontras teks terendah 4,8:1.

## [1.3.1] — 2026-12-23
### Hemat pembacaan baris (kuota Cloudflare Durable Objects)
- Cek shift terbuka, "perlu perhatian", rekap shift, tutup hari, dan Layar Dapur tidak lagi membaca seluruh riwayat (indeks parsial baru + kueri dibatasi). Tampilan tidak berubah.
- Catatan operasi lama dibersihkan seminggu sekali, bukan tiap malam.
- **Backup harian** dilewati bila data usaha tidak berubah sejak backup terakhir (tetap dibuat minimal seminggu sekali).
### Diperbaiki
- **Backup usaha dengan data besar (di atas ±16 MB) gagal** karena R2 mewajibkan semua bagian unggahan berukuran sama. Sekarang ukurannya tepat sama.
- Transaksi terakhir di Dashboard tidak lagi kosong saat hari berjalan baru berisi order yang belum dibayar.

## [1.3.0] — 2026-12-22
### Toko online "Buku Gunting Kertas"
- **Website belanja buku** (Worker terpisah di folder `shop/`): beranda, kategori, pencarian judul/penulis/ISBN dengan saran, halaman buku, keranjang, checkout satu halaman tanpa daftar akun, halaman pesanan, dan lacak pesanan. Buku tanpa foto mendapat sampul kolase otomatis.
- **Terhubung ke POS**: katalog, harga, promo, dan stok Toko Utama. Harga & stok dicek ulang ke POS di keranjang dan checkout. Hanya buku yang tampil (ATK dan menu kafe tidak).
- **Stok ditahan saat checkout** dan dilepas otomatis bila tidak dibayar sampai batas waktu. Buku yang ditahan tidak bisa dijual kasir, ditransfer, atau diretur ke supplier.
- **Ambil di toko atau kirim**, ongkir per zona provinsi × berat. Ongkir masuk omzet dan HPP sama besar sehingga laba tidak berubah.
- **Transfer bank** dengan unggah bukti dan konfirmasi manajer. **Payment gateway Midtrans** sudah dibuat, mati sampai kuncinya dipasang.
- **Back Office → Toko Online**: pesanan (cek bukti, siapkan, resi, batal & refund, kabari lewat WhatsApp, cetak label) dan pengaturan toko. **Tablet kasir**: Order → *Pesanan website*.
- Penjualan website tercatat di channel **Website**, departemen Buku, termasuk hak penitip konsinyasi.
- Katalog Buku: kolom **Berat (gram)** (juga di impor Excel) dan **Tampil di website**.
- Fitur bawaan **mati**; dinyalakan admin di Superadmin → Fitur.
### Diperbaiki
- Superadmin hanya menyimpan fitur yang dimatikan, sehingga fitur yang bawaannya mati tidak akan bisa dinyalakan.
### Diuji
- Toko online 31/31 skenario (`scripts/shop-scenarios.mjs`): stok ditahan vs kasir, rebutan buku terakhir, klik ganda, bukti transfer, hak akses, ongkir, pajak, konsinyasi, refund, promo berubah, notifikasi gateway palsu/telat/ganda (Midtrans tiruan), tutup hari.
- Batas waktu bayar: 4 uji baru di `test/webshop.test.js`. Unit test 46/46, toko buku 30/30, regresi 133/133, saklar fitur 16 kombinasi tanpa error.
- Belum diuji: Midtrans sungguhan (perlu akun) dan domain bukuguntingkertas.com.

## [1.2.9] — 2026-12-21
### Perbaikan chart
- **Area tidak lagi bertumpuk**: tiap outlet diukur dari nol, jadi outlet dengan penjualan lebih besar (mis. Toko Utama) selalu tampil lebih tinggi. Sebelumnya garis teratas menunjukkan total tumpukan sehingga terlihat seperti outlet kecil lebih tinggi.
- **Tooltip lebih jelas** di semua chart: menampilkan semua seri sekaligus (urut nilai terbesar) dengan format Rupiah Indonesia, ditambah baris **Total** untuk chart per outlet/per departemen.
- Label sumbu seragam (rb / jt / M, desimal koma).
### Pilihan tipe chart di semua laporan
- Tombol **Batang / Garis / Area** kini ada di Laporan Penjualan → Harian, Bulanan, Perbandingan, dan Keuangan Departemen → Penjualan per Departemen (chart juga diberi judul). Pilihan diingat per perangkat. Chart donat tetap donat.

## [1.2.8] — 2026-12-21
### Tampilan
- **Tabel lurus di layar lebar**: judul kolom kini mengikuti perataan isinya (kolom angka rata kanan), berlaku otomatis untuk semua tabel Back Office & Admin.
- **Dashboard**: chart Penjualan per Jam/Hari bisa ditampilkan sebagai **Batang / Garis / Area** (tombol di pojok chart, diingat per perangkat; bawaan Batang). Channel Penjualan tetap donat.

## [1.2.7] — 2026-12-21
### Dashboard
- Persentase **"vs periode sebelumnya"** di kartu KPI (Penjualan, Transaksi, Rata-rata, Tamu) bisa **dinyalakan/dimatikan** lewat tombol **% Bandingkan** di samping pilihan tanggal. Pilihan diingat per perangkat/browser (bawaan: **mati**, persentase disembunyikan).

## [1.2.6] — 2026-12-21
### Ditambahkan
- **Transaksi demo harian otomatis** untuk usaha demo (Superadmin → usaha → *Usaha demo* → saklar *Transaksi demo harian* + tombol *Isi transaksi sampai sekarang*). Cron Worker baru tiap jam (`20 * * * *`) melanjutkan transaksi dari penanda terakhir: shift pagi & sore per outlet atas nama kasir di tablet demo, ±50 transaksi/hari (buku, kafe, dan bill gabungan; tunai/QRIS/debit/transfer; harga mengikuti promo penerbit/kategori), tutup shift dengan kas pas, tutup hari setelah shift sore. Shift/hari lama yang tertinggal di usaha demo ikut ditutup. Penanda disimpan per shift sehingga aman bila terhenti; mengejar paling jauh 7 hari.
- Hanya usaha yang diaktifkan admin (kolom D1 `tenants.demo_daily`, migrasi `0008_tenant_demo.sql`); toko asli tidak tersentuh. Riwayat usaha mencatat saat fitur dinyalakan/dimatikan.
### Diuji
- Lokal: usaha demo dengan data s.d. 17 Des → +252 transaksi 17–21 Des, 18 shift dibuka & ditutup, 8 hari ditutup, *Perlu perhatian* bersih; jalan kedua tidak menggandakan dan shift yang berjalan diteruskan. Audit fitur 15 kombinasi 0 error, unit test 41/41.

## [1.2.5] — 2026-12-21
### Login lebih nyaman
- Kolom password di halaman login, buat password baru punya **tombol mata** untuk melihat / menyembunyikan password yang diketik (ikon bawaan Edge disembunyikan agar tidak dobel).
- Saat login gagal (mis. password salah), setelah dialog ditutup **kursor kembali ke kolom password** dengan teks terpilih, jadi bisa langsung diketik ulang.

## [1.2.4] — 2026-12-17
### Diperbaiki
- **Kuota baca baris Durable Objects cepat habis** (paket gratis ±5 juta baris/hari per akun). Saat kuota habis semua halaman error 500 (*Exceeded allowed rows read in Durable Objects free tier*), mis. Dashboard → klik outlet di Performa outlet. Pengukuran (header `x-rows-read`, data demo 10.400 judul):

| Permintaan | Sebelum | Sesudah |
|---|---|---|
| Sinkron katalog tablet (tiap 2 menit per tablet) | 10.403 | 3 |
| Bootstrap tablet (tiap 10 menit) | 21.479 | 136 |
| `/t/meta` (setiap halaman Back Office dibuka) | 10.747 | 81 |
| Dashboard — perlu perhatian | 2.617 | 223 |
| Konsinyasi — ringkasan | 10.669 | 533 |
| Konflik stok | 14.998 | 4 |
| Daftar produk / stok buku / nilai persediaan (dibuka ulang) | 10.571 / 52.205 / 104.519 | 171 / 205 / 7 |

- Penyebab utama: sinkron katalog tablet menghitung ulang total semua judul setiap 2 menit (kini hanya saat sinkron awal); cek saldo titipan memindai seluruh stok (kini `EXISTS` + indeks parsial, dan tidak dihitung dua kali di bootstrap).
- Indeks baru: produk titipan, hak penitip *pending*, stok minus, log per aksi; pesanan terbuka lama memakai indeks parsial.
- Hitungan total & ringkasan (daftar produk, stok buku, facet penerbit/pengarang, nilai persediaan, stok lambat) di-cache di memori Durable Object dan otomatis diperbarui bila produk atau stok berubah.
### Dokumentasi
- README: bagian *Kuota Cloudflare* (paket gratis vs Workers Paid, gejala kuota habis, jangan isi demo live di paket gratis, cara mengukur `DEBUG_METRICS`).

## [1.2.3] — 2026-12-17
### Ditambahkan
- `scripts/demo-buku.mjs --live`: mengisi data demo di situs live sebagai **usaha demo terpisah** (dibuat lewat akun admin; email & password admin diketik di terminal, password tidak ditampilkan dan tidak disimpan). Usaha asli tidak tersentuh. Kredensial usaha demo → `.demo-buku-live.md` (tidak ikut git). Mode live mengirim katalog 500 baris & operasi 25 per permintaan agar ringan.
- Data demo kini berjalan **1 Desember s/d hari ini** (sebelumnya tetap 1–16): tutup hari sampai kemarin, kegiatan "hari ini" (retur & tukar, PO, transfer, opname, settlement, pre-order, voucher) pada hari terakhir.

## [1.2.2] — 2026-12-17
### Dokumentasi
- **Panduan → Toko Buku → Konsinyasi (buku titipan)** diperluas: alur titipan (datang → terjual → rekap → settlement → tarik), tabel tiga skema bagi hasil dengan rumus & contoh angka, siapa yang menanggung diskon (ditanggung toko vs proporsional; harga nett selalu tetap), peringatan diskon besar pada harga nett, hal-hal otomatis (skema saat terjual, retur mengurangi hak, laba-rugi, settlement semua cabang), dan contoh rekap satu bulan. Semua angka contoh diverifikasi dengan mesin hitung aplikasi. Tiga soal kuis baru.

## [1.2.1] — 2026-12-17
Audit ulang penuh (kode toko buku, keuangan, retur, deposit, multi-cabang) mencari celah sejenis "data ada tetapi tidak terlihat/tidak tertangani".

### Diperbaiki
- **Voucher bisa dicairkan lewat retur sebagian**: buku yang dibayar dengan voucher promo/gift card atau kredit tukar lalu diretur bisa dikembalikan sebagai *uang tunai*. Sekarang pengembalian uang dibatasi sebesar yang dibayar dengan uang (dikurangi pengembalian uang sebelumnya); sisanya wajib **Kredit tukar barang**.
- **Refund penuh menghanguskan kredit tukar**: transaksi yang dibayar dengan kode kredit tukar (RET…) lalu di-refund penuh tidak mengembalikan saldo kode itu. Sekarang saldonya dikembalikan.
- **Menu Konsinyasi hilang padahal buku titipan masih di rak** bila fitur Konsinyasi dimatikan admin setelah semua penjualan di-settle — buku tidak bisa ditarik ke penitip. Sekarang menu tetap ada selama masih ada stok titipan.
- **Pre-order tanpa DP hilang dari kasir** saat fitur Pre-order dimatikan — pesanan pelanggan yang masih terbuka tidak bisa diselesaikan/dibatalkan. Sekarang semua pre-order terbuka ikut dihitung.
- **Voucher kedaluwarsa menahan menu Voucher** selamanya walau fitur dimatikan. Voucher kedaluwarsa tidak dihitung lagi; ringkasan voucher memakai tanggal WIB (sebelumnya UTC, selisih sehari antara 00.00–07.00).
- **Barang hilang di perjalanan transfer tidak masuk laba-rugi**: kekurangan saat penerimaan transfer kini bernilai HPP dan masuk *selisih stok* cabang pengirim (dokumen transfer menampilkan nilainya, negatif).
- **Ganti penitip pada judul titipan yang masih ada stoknya** membuat buku titipan berpindah pemilik diam-diam. Sekarang ditolak — tarik dulu ke penitip lama.
- **Penyesuaian stok minus melebihi stok** (mis. "Hilang 10" padahal stok 3) membuat stok negatif. Sekarang ditolak.
- Persen bagi hasil > 100 bisa tersimpan bila hanya nilai yang diubah (skema lama). Sekarang ditolak.
- Batal transfer kini atomik (stok kembali & status dokumen dalam satu transaksi).
- Daftar katalog & kartu stok error 500 untuk manajer yang belum ditugaskan ke outlet mana pun.

### Diuji
- Skenario toko buku **30/30** (baru: K1 — voucher tidak bisa dicairkan lewat retur, kredit tukar penuh boleh, penyesuaian minus ditolak, nilai kekurangan transfer, ganti penitip ditolak, persen > 100 ditolak, menu Konsinyasi tetap ada selama stok titipan ada).
- Skenario regresi ReLa **133/133** (N10 disesuaikan: daftar fitur edisi Buku menambah consign/preorder/giftcard).
- Audit saklar fitur 15 kombinasi, unit test 41/41.

### Catatan (belum diubah, keputusan bisnis)
- Buku titipan yang hilang (selisih opname) belum otomatis menjadi hak penitip — terlihat di kolom *Lain* pada Stok titipan; bayar ke penitip sesuai kesepakatan.
- Retur sebagian hanya untuk buku/ritel. Setelah ada retur sebagian, menu kafe di bill yang sama tidak bisa di-refund penuh (refund penuh ditolak agar tidak dobel).
- Opname dihitung terhadap stok saat diposting; hindari penjualan judul yang sedang dihitung selama opname berlangsung.

## [1.2.0] — 2026-12-17
### Ditambahkan
- **Tarik titipan ke penitip (konsinyasi)**: Back Office → Konsinyasi → baris penitip → **Stok titipan**. Rekap per judul & cabang dari kartu stok — Masuk, Terjual (bersih setelah retur/refund), Ditarik, Lain (transfer/opname/penyesuaian), Sisa. Isi jumlah yang ditarik (atau *Isi semua sisa*) → **Tarik & cetak tanda terima** (dokumen *Pengembalian Barang Titipan* dengan kolom tanda tangan penitip; tercatat di Stok & Pembelian → Retur ke supplier tanpa nilai nota kredit). Opsi **Akhiri titipan**: judul yang stoknya habis di semua cabang dinonaktifkan; riwayat & laporan tetap utuh. Peringatan bila masih ada hak penitip yang belum di-settle. Tetap bisa dipakai walau fitur Konsinyasi dimatikan admin.
- API `GET /t/consign/stock?supplier=` dan `POST /t/consign/withdraw` (butuh hak inventori; cakupan outlet manajer berlaku).

### Diperbaiki
- Penitip yang bukunya **belum ada yang terjual** (atau semua penjualannya sudah di-settle) tidak muncul di halaman Konsinyasi walau stok titipannya masih ada di toko. Sekarang tetap tampil (tombol Settle muncul hanya bila ada penjualan).
- Retur ke supplier yang seluruhnya barang titipan kini tercatat sebagai dokumen konsinyasi (harga 0, judul cetak *Pengembalian Barang Titipan*).

### Diuji
- Skenario toko buku **29/29** (baru: J1 tarik titipan — penitip tanpa penjualan terlihat, rekap stok, tolak barang beli putus/melebihi stok/cabang kosong, tarik sebagian & semua, akhiri titipan, kasir ditolak).

## [1.1.2] — 2026-12-17
### Diperbaiki
- **Isi dari ISBN gagal untuk buku Indonesia**: Google Books tanpa kunci API selalu ditolak (kuota habis, 429) dan Open Library tidak memuat banyak terbitan Indonesia. Pencarian kini menanyai beberapa sumber sekaligus — **Open Library**, **Perpusnas ISBN** (penerbit Indonesia), **OneSearch Indonesia** (katalog perpustakaan) — lalu menggabungkan hasilnya per kolom; Google Books hanya dipakai bila secret `GOOGLE_BOOKS_KEY` diisi. Data Perpusnas dipakai untuk penerbit/tahun hanya bila judulnya cocok dengan sumber lain. Batas waktu 7 detik per sumber.

## [1.1.1] — 2026-12-16

### Diubah
- **Halaman awal tanpa pendaftaran**: tab & formulir *Daftar* dihapus, begitu juga daftar promosi versi langganan di panel kiri (judul kini "Toko Buku & Kafe dalam satu kasir"). Login & pairing perangkat tetap.

### Baru
- **Superadmin → Usaha baru**: admin membuat usaha (tenant) + akun pemilik (password sementara tampil sekali) + outlet pertama dengan pilihan departemen Buku/Kafe.
- **Panel Superadmin dirapikan untuk edisi pemilik**: kartu ringkasan tinggal Usaha / Aktif / Nonaktif / Trx & Omzet 30 hari; kolom tabel tinggal Usaha, Pemilik, Status (Aktif/Nonaktif), Outlet aktif (jumlah sebenarnya), Perangkat, Trx & Omzet 30 hari; filter status Aktif/Nonaktif. Sisa versi langganan (Trial, Tenggang, Kedaluwarsa, Paket, Berlaku s/d, badge Pro) dihapus; "Riwayat langganan" → "Riwayat perubahan".
- **Superadmin → detail usaha → Ubah**: nama usaha, telepon, nama & email login pemilik (sesi lama pemilik diakhiri bila email diganti), aktif/nonaktif usaha. Semua perubahan tercatat di riwayat.

### Tes
- Skenario Buku 28/28 (baru A5: admin menambah & mengubah usaha, data antar-usaha terpisah, pemilik tidak bisa menambah usaha).

## [1.1.0] — 2026-12-16

### Baru
- **Pre-order buku dengan DP** (C14): kasir → Order → *Pre-order & Voucher*. Judul boleh di luar katalog, DP + tambah DP, status Menunggu → Sudah datang (kabar WhatsApp) → Selesai/Batal, bukti pre-order tercetak. Pengambilan memakai metode bayar sistem **DP Pre-order** (nomor `PRE-YYMM-####`, hanya di outlet tempat memesan). Batal: DP dikembalikan (tunai dari laci / non-tunai) atau hangus; kasir tanpa izin refund butuh PIN manager.
- **Voucher & gift card** (C15): gift card dijual di kasir (kode acak 12 karakter, masa berlaku, saldo dipakai bertahap di semua outlet); voucher promo gratis (sampai 200 sekaligus) dari Back Office. Metode bayar sistem **Voucher** mengecek & memotong saldo; refund order mengembalikan saldo; voucher bisa dibatalkan (sisa dikembalikan non-tunai atau hangus).
- **Back Office → Pre-order & Voucher**: ringkasan titipan pelanggan (DP + saldo voucher, kedaluwarsa), mutasi per periode/outlet, daftar pre-order & voucher dengan aksi.
- DP & penjualan voucher dicatat sebagai titipan pelanggan (`deposit_moves`, migrasi v8), bukan penjualan; tunainya ikut "kas seharusnya" shift (`deposit_cash_in/out`).
- Fitur `preorder` & `giftcard` bisa dimatikan admin. Mematikan hanya menutup penerbitan baru; DP & voucher yang sudah dibayar pelanggan tetap bisa dipakai, dicek, dan dibatalkan sampai habis (menu & metode bayar tetap muncul selama masih ada saldo, dengan pemberitahuan).
- Konsinyasi yang dimatikan admin tetap membuka ringkasan & settlement selama masih ada penjualan titipan yang belum di-settle (sebelumnya hak supplier ikut terkunci).
- Menu Back Office: judul grup tanpa isi disembunyikan; halaman fitur mati yang masih punya saldo menampilkan pemberitahuan.
- **Ubah jenis supplier di tengah jalan** kini diperiksa: ditolak bila masih ada judul, PO terbuka, atau penjualan titipan belum di-settle yang bergantung pada jenis lama (`supplier_kind_in_use`); "Keduanya" selalu aman.

### Tes
- Skenario Buku 27/27 (baru: I1–I6 pre-order, batal & kas shift, voucher, voucher promo & saklar fitur, perubahan jenis supplier, konsinyasi dimatikan). Data demo menambah 2 pre-order, 1 gift card, dan 5 voucher promo.
- **Audit saklar fitur** baru (`scripts/feature-audit.mjs`): 15 kombinasi fitur nyala/mati bergantian di atas data demo — 0 error server; semua halaman Back Office & kasir dicek tanpa error konsol dalam kondisi semua fitur aktif dan semua nonaktif.

## [1.0.1] — 2026-12-16

### Baru
- **Jenis supplier** (Stok & Pembelian → Supplier): *Beli putus*, *Konsinyasi (penitip)*, atau *Keduanya*. Skema bagi hasil hanya tampil untuk supplier konsinyasi. Pilihan supplier di PO, penerimaan, dan form judul menyesuaikan jenis barang; server menolak kombinasi yang tidak cocok (`supplier_kind`). Impor Excel membuat supplier baru dengan jenis yang sesuai. Supplier lama diisi otomatis dari produknya (migrasi v7).
- **Peran admin**: outlet baru dan aktif/nonaktif outlet hanya dari admin (panel Superadmin → usaha → Outlet, endpoint `/api/admin/tenants/:id/outlets`). Pemilik melihat keterangan "Outlet baru dibuat oleh admin". Panel admin edisi pemilik menyembunyikan blok langganan.
- **Fitur Konsinyasi** bisa dimatikan admin (menu, PO/penerimaan titipan, dan API `/t/consign/*` tertutup). *Inventori* berganti nama menjadi *Bahan baku kafe & resep*.

### Diubah
- `SUPERADMIN_EMAILS` dipindah dari `wrangler.jsonc` ke secret (`npx wrangler secret put SUPERADMIN_EMAILS`).
- Skenario Buku 21/21 (baru: A2 outlet khusus admin, A3 jenis supplier, A4 saklar fitur & outlet oleh admin); data demo membuat Cabang 1 lewat admin lokal.

## [1.0.0] — 2026-12-16 · ReLa POS - Buku & Cafe

Fork dari ReLa POS v2.9.2 sebagai aplikasi terpisah (Worker `relapos-buku`, D1 `relapos-buku-core`, R2 `relapos-buku-*`) di akun Cloudflare poskebabdotcom (`account_id` dikunci), domain **buku.kebabdotcom.id** untuk satu pemilik dengan banyak cabang. Riwayat di bawah versi ini adalah riwayat ReLa POS.

### Baru — Toko Buku & bill gabungan
- **Departemen per outlet** (`has_books`, `has_cafe`): outlet gabungan buku + kafe dalam satu bill, cabang khusus buku tanpa menu kafe/meja/dapur. Pajak ritel terpisah (`retail_tax_rate/label`) hanya untuk barang bertanda kena pajak; service & pajak kafe tidak dikenakan ke buku. `Money.calc` menghasilkan `tax_cafe`/`tax_book`, `Money.split` memecah bill per departemen tanpa selisih pembulatan.
- **Katalog**: produk (buku/ATK), ISBN-13 (ISBN-10 dikonversi), kode internal EAN-13 awalan 20, harga per outlet, harga coret, rak, stok minimum, kepemilikan beli putus/konsinyasi; isi dari ISBN (Open Library → Google Books); impor Excel bertahap (cek dulu, maks. 2.000 baris per kirim) + stok awal per outlet — baris dicocokkan lewat barcode/ISBN/SKU, barang tanpa kode lewat nama yang sama persis (impor stok cabang tidak membuat duplikat); label barcode A4/roll; kategori produk; **Promo Harga** per penerbit/kategori/pengarang/supplier.
- **Kasir**: katalog di IndexedDB (store `catalog`, DB v2) dengan sinkron delta `/t/catalog?since`, pencarian lokal, pemindai barcode keyboard, mode Buku/Kafe, cek stok cabang lain, dialog stok habis (offline tetap bisa jual), harga coret di keranjang & struk, rincian Buku/Kafe, tombol Kirim hanya untuk item kafe.
- **Retur & tukar barang** (`order.return`, online): retur sebagian per item, persetujuan manager, pengembalian tunai (mengurangi kas shift) / non-tunai / **kredit tukar** (kode RET… untuk metode bayar *Tukar barang*, sisa kredit dilacak). Stok & hak supplier dikembalikan, laporan dikurangi. Refund penuh ditolak bila order sudah ada retur.
- **Stok & pembelian**: PO, penerimaan sebagian (HPP rata-rata tertimbang, hutang + jatuh tempo dari termin supplier), retur ke supplier (nota kredit), transfer antar cabang Dikirim → Diterima (selisih tercatat), stok opname scan per rak/kategori (opsi tak terhitung = 0), penyesuaian beralasan, kartu stok, hutang per supplier.
- **Konsinyasi** 3 skema (bagi hasil % omzet, fee tetap per unit, harga titip nett; mode diskon ditanggung toko/bersama): ledger per penjualan, settlement per supplier (draf → dibayar/batal).
- **Keuangan per departemen**: `sales_dept_daily`, Laba-Rugi Buku vs Kafe (HPP, hak supplier, komisi channel, pembulatan, selisih stok, biaya per departemen + biaya bersama dialokasikan), biaya operasional, penjualan per departemen; rekap shift & tutup hari per departemen.
- **Laporan buku**: terlaris per judul/penerbit/pengarang/kategori/supplier, nilai persediaan, stok lambat, saran pemesanan ulang (bisa mengisi PO per supplier), konflik stok offline.
- **Harga offline**: promo buku diperiksa menurut tanggal transaksi di tablet (bukan tanggal sinkron), sehingga penjualan offline saat promo berjalan tidak tercatat sebagai selisih harga.
- **Stok offline**: penjualan offline yang membuat stok minus diterima & dicatat sebagai konflik stok; kasir online menolak stok tidak cukup kecuali *Kasir boleh menjual walau stok 0* diaktifkan.
- Back Office: menu baru Keuangan Departemen, Katalog Buku, Stok & Pembelian, Konsinyasi, Laporan Buku; menu kafe dikelompokkan (disembunyikan bila tidak ada outlet kafe). Panduan: modul Toko Buku, Kasir buku & retur, Keuangan per departemen.

### Diubah
- **Satu pemilik** (`SINGLE_OWNER=1`): lisensi aktif tanpa batas outlet, pendaftaran kedua ditolak (`registration_closed`). Landing page & CMS situs dihapus.
- Database & skrip memakai binding `CORE` (bukan nama database) sehingga nama D1 bebas.

### Keamanan multi-cabang
- Semua endpoint buku memeriksa cakupan outlet (`requireOutlet`/`scopeOutlets`); dokumen transfer terlihat oleh outlet asal & tujuan, penerimaan hanya oleh tujuan; settlement konsinyasi hanya untuk pengguna dengan akses semua outlet.

### Uji
- `test/books.test.js` (8), `scripts/books-scenarios.mjs` (18 skenario integrasi, termasuk impor 300 ISBN sekaligus), data demo `scripts/demo-buku.mjs` (10.000+ judul, ±2.300 transaksi 1–16 Des), regresi ReLa `scripts/scenarios.mjs` 133/133, unit 41/41.

## [2.9.2] — 2026-11-27

### Perbaikan tutup hari
- Tutup hari yang terlambat (mis. hari kemarin) tidak lagi ditolak karena shift **hari ini** sudah dibuka; yang menghalangi hanya shift pada hari bisnis itu atau sebelumnya. Skenario Q2.
- Panduan: syarat tutup hari diperjelas & cara menyelesaikan order/shift lama yang tertinggal dari Back Office.

### Baru — "Perlu perhatian" (lupa tutup shift / tutup hari)
- Dashboard Back Office (manager & pemilik): shift lama yang belum ditutup (tombol Tutup shift), order terbuka dari hari lalu, hari yang belum ditutup (tombol **Tutup hari** & **Tutup semua berurutan**, lalu cetak Z-report). Juga di Laporan → Tutup Hari.
- Tablet: banner kuning bila ada yang perlu diselesaikan; menu **Tutup hari** menawarkan hari yang terlewat lebih dulu (sebelumnya hanya hari ini).
- Laporan → Shift selalu menampilkan shift yang masih buka, apa pun filter tanggalnya.
- API `GET /api/t/attention`; tutup hari menolak tanggal yang belum berjalan / format salah. Skenario Q3. Data demo: hari riwayat ikut ditutup.

## [2.9.1] — 2026-11-16

### Layar pembayaran muat satu layar
- Keypad angka mengisi sisa tinggi layar (tablet landscape/potret & desktop), tombol metode bayar lebih ringkas, dan daftar pembayaran digulir sendiri sehingga **Dibayar / Sisa / Kembalian selalu terlihat**. Di HP layar tetap bisa digulir.

## [2.9.0] — 2026-11-06

### Baru: situs rela.my.id + CMS di Superadmin
- Landing page **https://rela.my.id** (Worker `rela-site`, folder `site/`): hero dengan laptop berisi dashboard pemilik & tablet berisi layar kasir (screenshot asli, data demo; foto menu demo dari Unsplash), fitur utama, untuk pemilik/kasir, promo "mulai Rp50rb/bulan", FAQ, tombol WhatsApp. www dialihkan ke domain utama; tanpa JavaScript, header keamanan ketat.
- **Superadmin → Website**: edit teks hero, promo & harga, fitur, FAQ, ajakan, kontak WhatsApp, SEO, dan ganti gambar laptop/tablet. Simpan draf → Pratinjau (tautan rahasia 30 menit) → Terbitkan; batalkan draf. Konten di D1 `site_content` (migrasi 0007), gambar di R2 (`site/`).
- Perbaikan tampilan: gambar "Untuk pemilik/kasir" tidak lagi tertarik (bingkai 16:10 + `object-fit`), kartu harga tidak terpotong di HP kecil, fitur 2 kolom di tablet, judul hero seimbang. Audit tata letak 9 lebar layar: `scripts/site-audit.mjs`.
- Teks dari CMS selalu di-escape dan dibatasi panjangnya; teks kosong memakai isi bawaan. Unit test `test/site.test.js`.

## [2.8.1] — 2026-10-28

### Mode AI
- Fitur tanya-jawab panduan kini bernama **Mode AI**: centang **Aktifkan Mode AI**, status "Mode AI aktif", keterangan jawaban, pesan gangguan & kuota, serta nama fitur di Back Office memakai istilah yang sama.
- Mode AI memperkenalkan diri sebagai Mode AI ReLa POS.
- Kebijakan Privasi & Syarat Ketentuan menyebut pengiriman pertanyaan ke penyedia layanan AI pihak ketiga (tanpa perubahan cara data diproses).

## [2.8.0] — 2026-10-25

### Baru: "Wajib buka shift" bisa dimatikan per outlet
- Back Office → Outlet → ubah outlet → bagian **Kasir**: saklar **Wajib buka shift sebelum menerima pembayaran** (bawaan menyala, perilaku lama).
- Bila dimatikan, kasir langsung bisa transaksi tanpa diminta buka shift; shift tetap bisa dibuka manual. Penjualan tetap masuk semua laporan, tetapi transaksi tanpa shift tidak ikut rekap kas & selisih per kasir.
- Server mengikuti saklar ini (sebelumnya pembayaran online tanpa shift selalu ditolak). Skenario D8b (total 131).

### Perbaikan
- Audit transaksi dari tablet yang sempat offline kini tercatat pada **waktu kejadian** (keterangan "disinkron …" menunjukkan kapan data masuk). Sebelumnya void/batal/diskon/selisih kas tercatat di tanggal sinkron sehingga tidak ditemukan saat mencari audit per tanggal. "Kunjungan terakhir" pelanggan memakai waktu bayar.
- Halaman Audit memfilter outlet & hak akses di server sebelum batas baris (sebelumnya 1000 catatan terbaru diambil dulu, outlet yang sepi bisa tidak tampil); batas 2000 catatan dengan pemberitahuan bila terpotong.

## [2.7.2] — 2026-10-21

### Keamanan
- Judul dialog konfirmasi/isian/info kini ditampilkan sebagai teks biasa. Sebelumnya judul yang memuat data ketikan pengguna (mis. nama pelanggan, meja, menu) bisa ditafsirkan sebagai HTML saat dibuka pengguna lain (mis. owner).

## [2.7.1] — 2026-10-21

### Diskon nominal mengikuti batas persen
- Diskon manual **nominal (Rp)** kini dihitung setara persen dari subtotal: di bawah "Batas diskon tanpa persetujuan" tidak perlu PIN manager (sebelumnya diskon nominal selalu butuh PIN — menyulitkan outlet tanpa manager).
- Bila item dikurangi setelah diskon nominal dipasang sehingga diskonnya melewati batas, pembayaran ditahan sampai diskon diatur ulang atau disetujui manager (dicek di tablet & server; transaksi offline dicatat di audit).
- Status persetujuan diskon ditentukan server (nilai dari tablet diabaikan).
- Panduan & keterangan di Pengaturan diperbarui; skenario C1b (total 130) & unit test `discountPct`.

## [2.7.0] — 2026-10-20

### Baru: Paket Promo (bundle menu)
- Back Office → Promo & Pelanggan → tab **Paket Promo**: beberapa menu dijual dengan satu harga. **Isi tetap** (menu + jumlah) dan **pilihan** (mis. "Pilih minuman": Es Teh / Cola +Rp 3.000; min/maks pilih), foto, deskripsi, harga per channel, pajak, urutan.
- Form menampilkan **harga normal isi** dan berapa pelanggan **hemat**; kartu paket memberi peringatan bila ada isi yang nonaktif.
- **Jadwal berlaku** seperti promo: hari, jam, tanggal, outlet, channel. Di luar jadwal paket tidak tampil di kasir maupun pesan QR, dan ditolak server.
- Kasir & halaman pesan QR: kategori **Paket Promo** (label PAKET), pilihan isi seperti varian, isi tampil di keranjang, struk, riwayat transaksi, dan pesanan meja.
- **Tiket dapur per stasiun**: isi paket dipecah ke Dapur/Bar masing-masing ("Paket: …"), termasuk cetak printer dapur dari tablet; void sebagian ikut mengurangi isi di tiket/KDS.
- **Stok & HPP**: stok dipotong dari resep tiap isi (hanya bila Inventori aktif; Inventori nonaktif = paket tetap terjual tanpa potong stok). Laporan HPP & Margin memuat paket (isi tetap + pilihan termurah).
- **Laporan**: paket di kategori "Paket Promo"; Rekap Menu punya kolom **Lewat Paket Promo** (porsi menu yang terjual sebagai isi paket); Menu Tidak Terjual menghitung penjualan lewat paket; Item Terjual menampilkan isi paket & waktu dapur gabungan.
- Isi habis → paket HABIS; isi nonaktif/tidak dijual di outlet → paket disembunyikan. Ikut fitur "Promo, pelanggan & poin" (Basic & Pro). Transaksi offline yang membawa paket tetap diterima walau paket diubah/dihapus.
- Panduan: pelajaran "Paket Promo (bundle menu)", langkah kasir, kuis & FAQ. Skenario uji PK1–PK7 (total 129) dan unit test `bundle.test.js`.

## [2.6.0] — 2026-10-19

### Pembulatan tunai bisa dinyalakan/dimatikan
- Back Office → Outlet → Pengaturan: **Pembulatan tunai** kini berupa sakelar on/off; bila menyala, pilih kelipatan Rp 100 / Rp 500 / Rp 1.000.
- **Default mati** untuk usaha & outlet baru (sebelumnya Rp 100). Outlet yang sudah ada tidak berubah.
- Pembulatan tetap hanya untuk bagian yang dibayar tunai; QRIS/kartu/online ditagih persis. Panduan diperbarui.

## [2.5.0] — 2026-10-16

### Foto menu pindah ke R2
- Foto menu baru disimpan di bucket R2 **`relapos-media`** (bukan lagi di database tenant), kunci `<id usaha>/<id foto>`, cache permanen.
- **Domain gambar** (var `MEDIA_URL`, custom domain R2): foto untuk halaman tamu QR, kasir, dan Back Office dilayani langsung dari cache Cloudflare — tidak dihitung request Worker/Durable Object. Tanpa domain, foto lewat `/api/f/` dan dibaca Worker langsung dari R2 (tanpa membangunkan Durable Object).
- Foto lama tetap tampil: disalin ke R2 saat pertama dibuka, dipindahkan otomatis tiap malam, atau sekaligus dari Superadmin → Sistem ("Pindahkan foto lama sekarang"); status foto tampil di panel Sistem.
- Tablet menyimpan foto dari domain gambar di cache perangkat (aman offline).
- Skenario uji MD1 (unggah, tayang, validasi, menu tamu) — total 122 skenario.

## [2.4.0] — 2026-10-16

### Baru: Pesan mandiri (QR meja) — paket Pro
- **QR per meja** (kode rahasia acak): Back Office → Outlet & Meja → tombol **QR** → cetak semua (A4/PDF), uji, **Ganti kode** (QR lama langsung tidak berlaku). Saklar per outlet "Terima pesanan dari QR meja".
- **Halaman tamu** `/pesan.html` (tanpa aplikasi/login): menu & harga dine-in outlet, kategori, cari, varian wajib/opsional dengan batas pilihan, catatan, nama panggilan, keranjang tersimpan di HP; status pesanan (menunggu → diterima + nomor order → atau ditolak + alasan) dengan pesan **"silakan lakukan pembayaran di kasir"**.
- **Tablet kasir**: pop-up + bunyi + lencana "Pesanan QR"; **Terima & kirim ke dapur** (klaim atomik, satu tablet; order meja baru atau ditambahkan ke order meja yang terbuka; tiket dapur/KDS/printer seperti biasa) atau **Tolak** dengan alasan.
- Fitur baru di panel superadmin ("Pesan mandiri (QR meja)"), bisa dimatikan per usaha; **tidak termasuk paket Basic**; butuh fitur Meja. Bekerja dengan KDS aktif maupun nonaktif.
- Pengaman: batas per meja/outlet, rate limit WAF, kirim ulang tanpa dobel, harga & ketersediaan dihitung ulang server, resep/data lain tidak terlihat tamu, status pesanan hanya dari QR meja yang sama.
- Syarat & Ketentuan (fitur paket) dan Kebijakan Privasi (nama panggilan tamu, simpan 14 hari) versi 16 Oktober 2026; panduan: modul "Pesan mandiri (QR meja)" + FAQ.

### Perbaikan dari audit alur transaksi
- **Pembayaran dengan shift yang sudah ditutup** (mis. ditutup paksa dari Back Office saat tablet offline) atau shift outlet lain kini dialihkan ke shift yang sedang buka di tablet tersebut — sebelumnya uang bisa tercatat di shift yang sudah tutup sehingga tidak masuk hitungan kas mana pun. Dicatat di Audit ("Bayar ke shift yang sudah tutup").
- **Tutup hari** ditahan bila masih ada pesanan QR yang menunggu konfirmasi.
- `scripts/demo-close.mjs` ikut menolak pesanan QR yang menunggu.
- Skenario uji baru: SO1–SO5 (pesan mandiri, termasuk KDS nonaktif), AU1 (shift tertutup) — total 121 skenario.

## [2.3.0] — 2026-10-16

### Impor varian dari Excel
- Template impor punya sheet **Varian** (Grup, Pilihan, Harga tambahan, Min pilih, Maks pilih; satu baris per pilihan, validasi angka) dan kolom **Varian** di sheet Menu (nama grup dipisah koma, mis. `Level Pedas, Topping`). Contoh: Level Pedas, Topping, Ukuran.
- Server: grup varian dibuat/diperbarui lewat nama; pilihan bernama sama **mempertahankan ID** (dipakai tablet & transaksi offline) dan resepnya; grup yang tidak ditulis tidak berubah; kolom Varian kosong tidak mengubah varian menu.
- Validasi dengan nama sheet & nomor baris: grup belum ada, min > maks, min melebihi jumlah pilihan, pilihan dobel, harga tambahan bukan angka (boleh negatif). Batas 200 grup × 40 pilihan.
- **Unduh menu saat ini** ikut mengekspor varian & hubungannya → bisa diubah lalu diimpor balik tanpa mengubah ID.
- Panduan, README, template umum diperbarui; skenario uji baru O1b (impor varian dipakai kasir: wajib pilih & harga tambahan).

## [2.2.0] — 2026-10-16

### Impor menu dari Excel
- Menu & Harga → **Impor Excel** (sebelumnya Impor CSV):
  - **Unduh template Excel** (.xlsx): sheet *Menu* dengan judul kolom & catatan, contoh, **daftar pilihan** kategori/stasiun (dari data usaha) & pajak (ya/tidak), validasi harga angka, header terkunci; sheet *Petunjuk*.
  - **Unggah .xlsx langsung** (CSV tetap diterima), baris kosong dilewati; pesan error menyebut **nomor baris di Excel**.
  - **Unduh menu saat ini** dalam format yang sama → ubah massal di Excel → impor kembali (menu dicocokkan lewat SKU/nama, tidak dobel).
- Template umum untuk dibagikan: `templates/template-impor-menu.xlsx` (`node scripts/menu-template.mjs`); isi template di `public/js/shared/menu-template.js` dipakai bersama aplikasi & skrip.
- Panduan: pelajaran "Impor banyak menu dari Excel" + FAQ (bisa dicari "impor", "upload", "template menu").
- Unit test template (sheet, kolom, daftar pilihan, validasi).

## [2.1.1] — 2026-10-16

### Perbaikan
- Back Office → Pengaturan → **Simpan channel, pembayaran & aturan** gagal dengan "$(...).map is not a function" (target waktu dapur per stasiun dibaca dengan `$` alih-alih `$$`). Sekarang tersimpan normal.
- Unit test baru (`test/static.test.js`) memindai kode browser agar kesalahan `$(...)` dipakai seperti daftar tidak terulang.

## [2.1.0] — 2026-10-16

### Harga langganan per outlet
- Langganan kini dihitung **per outlet aktif** (sebelumnya per paket 5 outlet). Harga per outlet: **Basic Rp 100.000/bulan** (Rp 1.000.000/tahun), **Pro Rp 200.000/bulan** (Rp 2.000.000/tahun). Trial tetap 14 hari untuk 1 outlet.
- `OUTLETS_PER_PACK = 1`; kolom `tenants.outlet_packs` kini berarti jumlah outlet berlangganan (tanpa migrasi data).
- Panel superadmin: "Jumlah outlet berlangganan", tagihan per outlet; Back Office → Pengaturan → Langganan menampilkan outlet berlangganan; pesan kuota outlet & ajakan upgrade Pro diperbarui.
- Syarat & Ketentuan versi 16 Oktober 2026 (`TERMS_VERSION`), halaman login, panduan (harga per outlet, bisa dicari "harga"), README, pedoman merek.
- Skenario uji: langganan 2 outlet = maksimal 2 outlet aktif, outlet ke-3 ditolak (`outlet_quota`).

## [2.0.0] — 2026-10-16

**ReLa POS — Rekap Lancar**: rilis bersih dengan merek, alamat, dan infrastruktur baru (belum ada data pelanggan yang perlu dipindah).

### Merek
- Nama produk **ReLa POS** (induk: ReLa — Rekap Lancar). Pesan utama: *Kontrol banyak outlet dalam satu dashboard.* Teks aplikasi: produk = "ReLa POS", penyedia = "admin ReLa".
- Logo kit (`BRANDING/logo-kit/`): ikon aplikasi, maskable, `favicon.ico`, ikon iPhone, logo SVG di `public/brand/`, sertifikat training memakai logo lengkap.
- Halaman login sesuai Brand Strategy v1.2; meta pratinjau tautan (Open Graph, `og-image.png`); manifest, judul tab, panduan, asisten AI, email, export Excel, struk tes printer, Syarat & Privasi memakai nama baru.
- Nama berkas backup `relapos-backup-YYYY-MM-DD.json`.

### Infrastruktur
- Alamat **https://pos.rela.my.id**.
- Worker `relapos`, D1 `relapos-core`, R2 `relapos-backup`; penyimpanan tablet (IndexedDB, cache service worker, kunci sinkron) dan salt enkripsi memakai nama `relapos`.
- `scripts/superadmin.mjs --local` menerima email superadmin uji dari `.dev.vars` (akun uji lokal `*@relapos.local`).
- Ikon kini berkas tetap dari logo kit (generator ikon lama dihapus).

## [1.6.0] — 2026-10-13

Laporan lengkap + ekspor Excel.

### Baru
- **Laporan dikelompokkan**: Penjualan · Menu · Kasir & Kas · Kontrol.
- **Bulanan**: 12 bulan per tahun (transaksi, tamu, kotor, diskon, bersih, service, pajak, total, komisi, HPP, refund, rata-rata/trx) dibandingkan tahun lalu (% pertumbuhan) + rincian per outlet.
- **Perbandingan**: bulan × outlet berdampingan + tahun lalu, grafik garis; ukuran total/bersih/transaksi/tamu/rata-rata.
- **Kategori**: jumlah menu, produk terjual (%), penjualan (%), HPP, margin + grafik donat.
- **Item Terjual**: detail per item (waktu pesan, selesai dapur, durasi, terlambat, channel, varian, catatan, harga, qty, diskon, kasir), filter kategori/menu/channel/status/cari, per halaman; maksimal 31 hari.
- **Target waktu dapur per stasiun** (Pengaturan) untuk menandai item terlambat.
- **Item Dibatalkan**: void & order batal dengan alasan, penyetuju, sudah ke dapur atau belum.
- **Modifier & Varian**, **Menu Tidak Terjual** (dengan tanggal terakhir terjual), **Pajak per bulan**.
- **Transaksi**: filter metode pembayaran; kolom dibayar, kembalian, promo, catatan; paginasi di server.
- Tombol **◀ ▶** di filter periode untuk menggeser periode (hari/minggu/bulan sebelumnya).
- **Export Excel (.xlsx)** di semua laporan, transaksi, mutasi stok & pelanggan: judul + usaha/outlet/periode/filter, header berwarna, kolom & header dibekukan, autofilter, format Rupiah/persen/tanggal, baris TOTAL dengan rumus SUBTOTAL, multi-sheet. Menggantikan CSV.
- Panduan: materi & FAQ untuk semua laporan baru (bisa dicari).
- Pesan ramah saat terkena batas permintaan (HTTP 429).

## [1.5.4] — 2026-10-12

### Perbaikan
- **"Hari ini" di Back Office mengikuti hari bisnis outlet** (zona waktu + jam pergantian hari, default 04:00). Sebelumnya memakai tanggal kalender perangkat, sehingga lewat tengah malam penjualan seolah Rp 0 karena transaksi masih tercatat di hari bisnis sebelumnya. Keterangan "Hari bisnis masih … sampai pukul 04:00" tampil di filter tanggal. Tanggal default laporan & statistik superadmin di server memakai aturan yang sama.
- **Hanya domain sendiri**: alamat `*.workers.dev` dan URL pratinjau versi dimatikan (tidak ada jalan pintas melewati aturan WAF); domain produksi dicatat di `wrangler.jsonc`. README: panduan ganti domain.

## [1.5.3] — 2026-10-12

### Perbaikan
- Superadmin yang dibuat lewat `scripts/superadmin.mjs` (tanpa usaha/tenant) tidak bisa membuka panel admin ("Akun ini bukan superadmin"). Akun superadmin tanpa usaha kini diterima untuk panel admin; data usaha, realtime & asisten AI tetap butuh akun yang terhubung ke usaha.
- `scripts/superadmin.mjs` berjalan di Windows (SQL lewat file sementara, tanpa shell; hash tidak tampil).

## [1.5.2] — 2026-10-12

Audit keamanan & bug menyeluruh.

### Keamanan
- **[Kritis] Pendaftaran email superadmin diblokir.** Status superadmin berasal dari daftar email tanpa verifikasi; email superadmin yang belum terdaftar bisa didaftarkan siapa pun (lewat halaman daftar maupun akun manajer tenant) dan langsung menjadi superadmin. Kini ditolak; akun superadmin dibuat lewat `node scripts/superadmin.mjs <email>`.
- **[Tinggi] XSS tersimpan lewat ID order/item/shift** dari tablet yang dimanipulasi ke dashboard pemilik: server kini hanya menerima ID & nomor order berkarakter aman, ID payload harus sama dengan ID operasi; tampilan juga meng-escape ID.
- **[Sedang] Data pelanggan (nama, HP), bahan & supplier** tidak lagi bisa dibaca layar dapur/staf tanpa izin.
- **[Sedang] Login**: batas percobaan per email+IP dan per IP (tidak bisa lagi mengunci akun pemilik dari mana saja; tebak banyak email dari satu IP diblokir); waktu respons sama untuk email terdaftar/tidak.
- **[Sedang] Langganan habis tidak bisa diakali** dengan menandai transaksi sebagai offline (offline hanya diterima untuk transaksi sebelum langganan berakhir + tenggang).
- PIN salah 5× terkunci 15 menit (sebelumnya 5) dan tercatat di audit.
- Ekspor CSV: sel berawalan = + - @ dinetralkan (CSV/formula injection di Excel).
- Header keamanan: HSTS dan `nosniff` pada semua respons; foto menu disajikan dengan CSP sandbox.

### Perbaikan bug
- Pembayaran order yang shift-nya sudah ditutup masuk ke shift yang sedang buka (sebelumnya kas tercatat di shift yang sudah tutup sehingga rekap kas salah).
- Transaksi (offline) yang masuk ke hari yang sudah ditutup dicatat di audit (`after_day_close`).

### Pengujian
- Skenario S1–S8 (uji serangan) + F1 diperbarui; 113 skenario lulus 2× berturut-turut; smoke, unit, pemulihan lulus.

## [1.5.1] — 2026-10-12

### Perbaikan
- **Printer BLE di HP**: data dikirim per 20 byte (ukuran aman semua HP; sebelumnya 180 byte yang hanya cocok di tablet tertentu), daftar layanan BLE ditambah (chip FFE0, AE30, FEE7, FF80, FFB0), karakteristik tulis tanpa respons diutamakan, sambung ulang otomatis setelah halaman dimuat ulang (bila browser mendukung), deteksi Bluetooth mati, dan petunjuk jelas (iPhone tidak didukung, printer masih tersambung ke perangkat lain, izin Lokasi/Perangkat sekitar).
- **Shift tertinggal tidak lagi memblokir tutup hari**: Laporan → Shift → **Tutup shift** dari Back Office (pemilik/manajer, isi kas aktual, tercatat di audit) untuk tablet rusak/hilang/dicabut atau kasir lupa tutup.
- **Order terbuka yang tertinggal** bisa dibatalkan dari Transaksi → detail → **Batalkan order**. Pesan gagal tutup hari kini menunjukkan cara menyelesaikannya.

### Pengujian
- Skenario Q1 (shift di tablet yang dicabut → tutup dari Back Office → tutup hari); 105 skenario lulus.

## [1.5.0] — 2026-10-05

### Baru
- **Paket Basic / Pro otomatis.** Kolom `plan` per tenant (migrasi `0006`). Basic menonaktifkan Layar Dapur (KDS) & Inventori; Pro semua fitur; masa trial selalu semua fitur. Fitur berlaku = pengaturan manual superadmin **dan** batas paket, ditegakkan di server, dihitung ulang tiap malam (mis. saat trial berakhir).
- Superadmin: pilih paket saat perpanjang dengan **hitung tagihan otomatis** (bulanan/tahunan × jumlah paket, tercatat di riwayat), tombol "Ubah ke Basic/Pro", lencana paket di daftar tenant, fitur di luar paket dikunci ("Paket Pro"). Back Office menampilkan paket & ajakan upgrade.
- `scripts/capacity.mjs`: simulasi kapasitas & proyeksi kuota Cloudflare.

### Perbaikan bottleneck (ditemukan simulasi kapasitas)
- **Backup, pemulihan & ekspor dialirkan** (NDJSON, unggahan multipart R2, paginasi keyset). Sebelumnya seluruh data dijadikan satu teks di memori → backup tenant besar akan gagal setelah ±1–2 bulan (batas memori 128 MB). Backup lama (v1) tetap bisa dipulihkan.
- **Dashboard & daftar transaksi** tidak lagi dimuat ulang setiap penjualan: paling sering tiap 60/30 detik dan hanya saat tab terlihat. "Transaksi terakhir" per outlet dari cache (sebelumnya membaca semua order 7 hari tiap muat). Pada outlet ramai ini mencegah jutaan baris dibaca per hari.
- **Daftar transaksi** memakai halaman di database (LIMIT/OFFSET + COUNT), tidak memuat seluruh rentang tanggal.
- **Pairing tablet**: batas percobaan hanya menghitung kode yang salah — memasangkan banyak tablet sekaligus dari satu lokasi tidak lagi terblokir.
- Paket Basic: meminta aktifkan KDS/Inventori sekarang ditolak dengan jelas (sebelumnya diam-diam "tanpa perubahan").

### Pengujian
- Skenario P1–P2 (paket); total 104 skenario lulus; uji unit backup streaming 30 MB (multipart) + pemulihan; simulasi kapasitas 10 outlet × 100 transaksi bersamaan: 0 error.

## [1.4.0] — 2026-10-04

Perbaikan tahap 1 dari audit kelayakan jual.

### Keamanan (anti-curang)
- **Persetujuan manager offline tidak bisa dipalsukan lagi.** Sebelumnya operasi offline cukup membawa ID manager. Kini tablet mengenkripsi PIN manager untuk server (RSA-OAEP per tenant); server memverifikasi PIN saat sinkron, bukti terikat ke satu operasi (tidak bisa dipakai ulang), tebakan salah ikut kunci 5×. Format lama tanpa bukti ditolak.
- **Hash PIN server tidak lagi dikirim ke tablet.** Tablet memakai verifier terpisah (`pin_check`, PBKDF2 100.000 iterasi, salt berbeda). Staff lama mendapat verifier setelah login online sekali.
- PIN manager tidak pernah tersimpan terbuka di antrean tablet (sebelumnya bisa, bila operasi tertunda saat online).
- Audit menandai persetujuan offline (`approval_offline`).

### Baru
- **Backup & pemulihan**: backup harian ke R2 (35 hari, termasuk PIN, kunci, foto), "Backup sekarang" & "Pulihkan" di superadmin (konfirmasi nama usaha, cadangan otomatis sebelum pulih). Aktif setelah R2 diaktifkan.
- **Impor menu CSV** dengan pratinjau, validasi per baris, kategori otomatis, pembaruan berdasarkan SKU/nama.
- **Superadmin → Sistem**: log error server, status email/backup/AI; cron harian (bersih-bersih + ringkasan error via email).
- **Email**: dukungan Cloudflare Email Service (binding `EMAIL`) selain Resend. "Lupa password" kini jujur bila email belum aktif.
- **Syarat & Ketentuan** dan **Kebijakan Privasi** (draf, UU PDP); persetujuan wajib saat daftar dan versinya dicatat.
- Domain produksi sendiri (APP_URL).

### Perbaikan (ditemukan simulasi)
- Impor: harga berupa teks (mis. "gratis") sempat lolos sebagai Rp 0 — kini ditolak.
- Impor: kategori sama beda huruf besar/kecil sempat dibuat dua kali — kini satu.

### Pengujian
- Skenario G7–G10 (anti-curang) & O1–O3: total 102 skenario, 3× berturut-turut lulus; uji pemulihan backup end-to-end; smoke & unit lulus.
- Migrasi: D1 `0005_error_events.sql`; skema tenant v2 (`staff.pin_check`) otomatis.

## [1.3.1] — 2026-10-03

Simulasi lanjutan fitur per tenant (96 skenario + 13 uji round robin AI, 3× berturut-turut lulus).

### Perbaikan
- Meja nonaktif: pasang/pindah meja dari tablet yang belum memuat ulang data kini ditolak jelas saat online (sebelumnya diterima). Operasi offline tetap diterima.
- Pelanggan nonaktif: id pelanggan juga dibuang saat **buka order** (sebelumnya hanya saat ubah order).
- Inventori dinyalakan lagi setelah sempat nonaktif: Back Office menampilkan **pengingat stock opname** beserta periodenya (bisa ditutup setelah opname).
- Asisten AI: tenant yang fiturnya dimatikan mendapat pesan "tidak aktif untuk usaha Anda" (sebelumnya tertutup pesan "belum diaktifkan").
- Status fitur di panel superadmin diselaraskan ulang dari tenant setiap malam / saat "Perbarui statistik"; kegagalan pencatatan memberi pesan jelas.

### Pengujian
- Skenario N1–N10: promo & pelanggan saat offline, order berjalan saat fitur dimatikan, WebSocket KDS ditolak, tiket dapur tetap untuk printer, pengingat opname, AI per usaha, input superadmin aneh, cermin panel menyimpang, semua fitur mati sekaligus.
- test/ai-keys.test.js: giliran merata, limit per menit/harian, kunci ditolak, gangguan jaringan, model salah, semua kunci istirahat, secret berganti, 30 permintaan bersamaan.

## [1.3.0] — 2026-10-03

### Baru
- **Fitur per tenant** — Superadmin → detail tenant → bagian **Fitur**: aktifkan/nonaktifkan per usaha
  (tercatat di riwayat langganan, tampil di daftar tenant):
  | Fitur | Jika dinonaktifkan |
  |---|---|
  | Layar Dapur (KDS) | Perangkat KDS tidak bisa dipasangkan; KDS yang sudah terpasang ditolak. Kasir tetap bisa "Kirim" & mencetak tiket dapur. Peran "Dapur" disembunyikan. |
  | Meja & denah | Tab Meja, pilih/pindah meja, dan kelola Area & Meja disembunyikan & ditolak server. Dine-in tetap bisa ("Makan di tempat"). |
  | Inventori & resep | Menu Inventori & editor resep disembunyikan; penjualan tidak memotong stok; endpoint stok ditolak. Resep lama tetap tersimpan. |
  | Promo, pelanggan & poin | Promo tidak dikirim ke kasir & ditolak server, data pelanggan/poin tidak dipakai (cukup nama pemesan). Diskon manual tetap ada. |
  | Asisten AI panduan | Panduan hanya memakai pencarian. |
- Penegakan di server (Durable Object), bukan hanya disembunyikan di layar. Default semua aktif (tenant lama tidak berubah).
- Migrasi `0004_tenant_features.sql`. Skenario simulasi M1–M4 (86 skenario).


## [1.2.1] — 2026-10-03

### Perbaikan
- API key Gemini format baru (`AQ.…`, mengandung titik) ditolak "Format API key tidak valid". Kini format lama `AIza…` dan baru `AQ.…` diterima.
- Batas token jawaban AI dinaikkan (model Gemini 3 memakai sebagian token untuk "berpikir", jawaban bisa terpotong).


## [1.2.0] — 2026-10-03

### Baru
- **Superadmin → Asisten AI**: kelola sampai **5 API key Gemini** dari panel (tanpa terminal).
  - Kunci diuji ke Google sebelum disimpan, disimpan terenkripsi AES-GCM (turunan `JWT_SECRET`), hanya 4 karakter terakhir yang ditampilkan.
  - **Round robin + failover**: tiap pertanyaan memakai kunci giliran berikutnya; bila gagal langsung pindah ke kunci lain.
    Kunci kena limit per menit / kuota harian / ditolak otomatis diistirahatkan (cooldown) lalu dipakai lagi.
  - Status per kunci (jumlah panggilan, gagal, error terakhir), tombol Uji, Pulihkan, Nonaktifkan, Ganti nama, Hapus.
  - Model Gemini dan batas harian (per usaha & total) bisa diubah dari panel; nilai di `wrangler.jsonc` menjadi default.
- Migrasi `0003_ai_keys.sql` (tabel `ai_keys`, `app_settings`).


## [1.1.0] — 2026-10-03

### Baru
- **Asisten "Tanya Panduan"** di halaman tutorial (tombol mengambang, layar penuh di HP).
  - Pencarian panduan berbahasa Indonesia (BM25 + sinonim istilah kasir: void/batal, struk/nota, QRIS/non-tunai, dll.).
    Gratis, tanpa login, tetap jalan offline. Jawaban berisi potongan pelajaran + tautan langsung ke pelajarannya.
  - Jawaban AI opsional lewat **Gemini** (`POST /api/assist`): Worker memilih potongan panduan yang relevan, Gemini merangkum
    jawaban hanya dari potongan tersebut dan mencantumkan sumbernya. Aktif bila secret `GEMINI_API_KEY` diisi;
    wajib login akun/perangkat; dibatasi per usaha (`AI_TENANT_DAILY`) dan total (`AI_DAILY_LIMIT`).
    Gagal/kuota habis/offline → otomatis kembali ke pencarian.
- Isi panduan dipisah ke `public/js/tutorial-content.js` (dipakai halaman tutorial dan Worker).


## [1.0.1] — 2026-10-03

Hasil simulasi menyeluruh (`npm run scenarios`, 82 skenario: harga, modifier, void, diskon, promo, pembayaran,
refund, meja, offline, hak akses, input aneh, operasi bersamaan, fuzz 120 order + cek konsistensi laporan & kas).

### Keamanan
- **Kunci penyimpanan acak per tenant** (`tenants.do_key`, migrasi `0002`). Sebelumnya data tenant dialamatkan
  dengan nomor urut ID; jika database inti dibuat ulang, tenant baru bisa mendapat penyimpanan tenant lama.
  Tenant lama tetap memakai kunci `tenant:<id>`. Durable Object kini menolak konteks tenant yang tidak cocok
  dan menolak inisialisasi ulang oleh tenant lain.

### Perbaikan
- Request yang ditolak Durable Object sebelum body dibaca membuat request **berikutnya** gagal 500
  ("Can't read from request stream"). Body kini dibaca penuh di Worker sebelum diteruskan.
- Sisa tagihan < setengah satuan pembulatan setelah non-tunai (mis. QRIS 103.910 dari 103.950) tidak bisa
  diselesaikan karena "uang pas" tunai Rp 0 ditolak. Baris tunai Rp 0 kini dihitung untuk pembulatan.
- Approval offline dengan manager tidak dikenal/tidak berwenang membuat operasi tersangkut di antrean tablet;
  kini ditolak sebagai aturan bisnis (tersimpan, tidak diulang terus).
- Diskon persen > 100% ditolak.
- Jumlah item harus bilangan bulat 1–9999 (teks/pecahan sebelumnya diam-diam jadi 1).
- Nominal pembayaran negatif/bukan angka ditolak dengan pesan jelas (sebelumnya diam-diam dibuang).
- Superadmin lokal dipisah lewat `.dev.vars` (`SUPERADMIN_EMAILS`) agar tidak bentrok dengan produksi.

## [1.0.0] — 2026-10-02

Rilis pertama (Cloudflare Full). Plan: [PLAN-CLOUDFLARE.md](PLAN-CLOUDFLARE.md).

### Fase 1 — Fondasi
- Worker tunggal (API + aset statis), D1 `CORE`, Durable Object `TenantDO` (SQLite per tenant), migrasi skema berversi.
- Auth owner/manajer (PBKDF2 + JWT + refresh token berotasi), lupa/reset password (Resend opsional), rate limit login/pairing.
- Lisensi: trial 14 hari (1 outlet), paket per 5 outlet, masa tenggang 3 hari.
- Outlet (pajak PBJT, service, pembulatan tunai, zona waktu, jam tutup hari), area & meja, staff + PIN (manager wajib 6 digit, lockout 5x salah), hak akses per peran/kustom.
- Pairing perangkat dengan kode 6 digit, cabut perangkat seketika.
- Master menu: kategori, menu, grup modifier/varian, foto (WebP), override harga/ketersediaan per outlet.
- Panel superadmin (`admin.html`) menggantikan WEB APP MANAGEMENT.

### Fase 2 — Kasir (POS)
- Login PIN (online & offline), shift (modal, kas masuk/keluar, buka laci, tutup + selisih), tutup hari (Z-report).
- Order dine-in/take away/online, modifier & catatan, open bill, kirim dapur per stasiun, tahan item, void (PIN manager), diskon item/order, promo, pelanggan.
- Pembayaran multi metode & split, pembulatan khusus tunai, struk (ESC/POS Web Serial/BLE/RawBT/print browser), WhatsApp, cetak ulang, refund.
- Meja: denah per area, status realtime, pindah/gabung/split bill.

### Fase 3 — Dashboard pusat & laporan
- Dashboard multi-outlet realtime (KPI vs periode sebelumnya, per jam/hari per outlet, channel, status outlet, feed transaksi).
- Transaksi lintas outlet (filter, detail, refund, CSV), laporan harian/menu/kasir/shift/pembayaran & channel/pajak/tutup hari/audit/HPP.

### Fase 4 — Dapur
- KDS realtime (timer warna, Mulai/Siap, centang item, riwayat & panggil ulang, suara, cetak tiket otomatis).

### Fase 5 — Offline
- Cache bootstrap IndexedDB, outbox operasi idempotent, sinkron otomatis, operasi offline dicatat atas nama staff pelakunya, service worker cache-first.

### Fase 6 — Inventori
- Bahan baku, resep per menu & opsi modifier, potong stok otomatis (teragregasi per order), pembelian (harga rata-rata), waste, opname, transfer antar outlet, HPP & margin.

### Fase 7 — Lanjutan
- Harga per channel & komisi (penjualan neto), promo otomatis terjadwal, poin pelanggan, backup JSON, statistik superadmin.

### Panduan & training (`/tutorial.html`)
- 15 modul per peran (Pemilik, Manager, Kasir, Waiter, Dapur): 54 pelajaran langkah demi langkah dengan petunjuk lokasi menu, tips & peringatan.
- 11 simulator latihan yang aman (login PIN, buka shift, kalkulator pajak, pairing, membuat pesanan, pembayaran split, void dengan PIN manager, status meja, tutup shift, layar dapur, mode offline) — memakai rumus `money.js` yang sama dengan kasir.
- Kuis per modul (32 soal, lulus ≥ 70%) dengan pembahasan, pencarian topik, FAQ, progres tersimpan di perangkat, dan sertifikat yang bisa dicetak/PDF.
- Tautan dari halaman login, menu Back Office, dan menu kasir; tersedia offline.

### Perbaikan selama pengujian
- Numpad pembayaran kini mengganti nominal terisi otomatis; tunai ditolak jika non-tunai sudah melunasi (aturan bersama server).
- Render POS memakai `setTimeout` (bukan rAF) agar tidak macet saat layar tidak aktif.
- Cetak otomatis hanya untuk printer thermal (print browser tidak memblokir kasir).
- Tiket dapur memakai waktu asli transaksi offline; KDS hanya menampilkan tiket 16 jam terakhir; tutup hari menuntaskan tiket.
- Kegagalan approval/izin tidak membuat outbox macet atau membuang data.
