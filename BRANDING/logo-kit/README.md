# ReLa POS — Logo Kit

Versi **vektor** dari *ReLa POS Brand Identity Board* dan *ReLa core Logo*. Lihat semuanya sekaligus di [PREVIEW.png](PREVIEW.png).

- **SVG** = sumber utama (bisa diperbesar tanpa batas, untuk percetakan/desainer). Teks sudah dikonversi menjadi kurva, jadi tidak butuh font terpasang.
- **PNG** = siap pakai, latar transparan (kecuali yang memang ber-latar).

## Isi

| Folder / berkas | Isi | Pakai untuk |
|---|---|---|
| `svg/relapos-logo.svg` · `png/logo/relapos-logo-4000w.png` | Logo utama horizontal, latar terang | Website, dokumen, presentasi |
| `relapos-logo-dark*` | Versi gelap (teks putih, POS oranye); ada versi ber-latar navy & transparan | Latar gelap |
| `relapos-logo-mono-white*` · `relapos-logo-mono-black` | Monokrom | Stempel, sablon, cetak 1 warna, watermark |
| `relapos-logo-stacked` | Simbol di atas, teks di bawah | Ruang persegi, poster, kemasan |
| `rela-core-logo*` | Logo induk **ReLa — Rekap Lancar** (tanpa POS) | Merek perusahaan/ekosistem |
| `png/symbol/rela-symbol*` | Simbol saja (warna, putih, hitam) 2048 & 512 px | Watermark, stiker, elemen desain |
| `png/app-icon/app-icon-{color,light,dark}-{1024,512,192}.png` | Ikon aplikasi sudut membulat | Ikon app, Play Store (512) |
| `png/app-icon/app-icon-maskable-*.png` | Ikon latar penuh (aman dipotong bulat) | Android / PWA maskable |
| `png/app-icon/apple-touch-icon-180.png` | Ikon iPhone/iPad | Pintasan layar utama iOS |
| `png/app-icon/favicon.ico` · `favicon-32/16.png` | Favicon | Tab browser |
| `png/social/profile-1080.png` | Foto profil | Instagram, WhatsApp Business, TikTok |
| `png/social/og-image-1200x630.png` | Logo + pesan utama | Pratinjau saat tautan dibagikan |

## Spesifikasi

| Elemen | Nilai |
|---|---|
| Navy (teks "ReLa") | `#0E1A33` |
| Gradasi oranye (simbol, "POS") | `#FFA41B` → `#F2541B` |
| Oranye datar (bila gradasi tidak bisa) | `#F97316` |
| Abu node | `#D5D8DE`, garis `#A9AEB8` |
| Abu tagline | `#5B6576` |
| Krem (ikon terang, latar promosi) | `#FFF6EC` |
| Huruf | **Urbanist** ExtraBold (wordmark) & Bold (tagline) — gratis, Google Fonts |

**Makna simbol:** delapan lembar struk yang berputar mengelilingi pusat = rekap transaksi yang lancar dari banyak outlet ke satu dashboard; node abu-abu yang terhubung = outlet/perangkat yang tersinkron.

## Catatan

- Di ukuran sangat kecil (favicon 16–32 px) detail simbol menyatu. Bila terasa kurang tegas, desainer bisa membuat versi favicon yang disederhanakan (mis. 4 lembar tanpa node).
- Ini rekonstruksi vektor yang bersih, bukan salinan piksel dari board (board berisi efek render/3D). Untuk spanduk besar atau neon box, mintalah desainer memeriksa ulang SVG-nya.
- `_generator/` berisi skrip pembuat aset ini (tidak dipakai aplikasi). Untuk membuat ulang: salin ke folder lain, `npm i opentype.js@1.3.4 @fontsource/urbanist@5.1.0`, lalu `node build.mjs out && node export.mjs out && node sheet.mjs out` (butuh Google Chrome).
