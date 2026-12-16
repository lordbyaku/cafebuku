# **PRD: OmniShelf POS — Multi-Outlet Bookstore & Café POS System**

Spesifikasi Teknis & Panduan Eksekusi Lengkap untuk Claude Code di Atas Cloudflare Workers Ecosystem

# **1\. Header & Metadata Dokumen**

| Parameter | Spesifikasi |
| :---- | :---- |
| Versi Dokumen | 1.0.0 (Release Architecture Baseline) |
| Target Implementation Agent | Claude Code (CLI / Automated Workspace) |
| Bahasa UI & Dokumen | Bahasa Indonesia |
| Standar Mata Uang | Indonesian Rupiah (IDR, Rp) — Disimpan sebagai INTEGER (Satuan Penuh) |
| Runtime Target | Cloudflare Workers (V8 Isolate) \+ Cloudflare D1 (SQLite) \+ Cloudflare R2 |
| Frontend Deployment | Cloudflare Workers Static Assets (Single Monorepo Bundle) |
| Target SLA Offline | Local-first PWA dengan IndexedDB sync & Idempotency Key validation |

## **1.1 Tujuan Produk**

OmniShelf POS adalah sistem Point of Sale (POS) dan manajemen inventaris multi-cabang terpadu yang memadukan operasi ritel toko buku dan bisnis *food & beverage* (F\&B) kafe. Setiap outlet memiliki profil fungsional mandiri yang dikendalikan melalui sakelar biner (*feature flags* `has_books` dan `has_cafe`), memungkinkan antarmuka kasir dan mesin inventaris beradaptasi secara otomatis. Sistem menyediakan pelaporan lintas cabang terkonsolidasi, kalkulasi komisi konsinyasi multi-skema yang presisi, serta panduan operasional berbantuan AI via Google Gemini API dengan standar keamanan edge computing tanpa beban dependensi serverless tradisional.

# **2\. Arsitektur & Tech Stack Rekomendasi (Edge-Native Zero Bug)**

Pemilihan arsitektur didasarkan pada eliminasi mutlak masalah kompatibilitas runtime Node.js di Cloudflare Workers. Arsitektur tidak menggunakan lapisan adapter seperti OpenNext atau polyfill crypto yang membebani cold-start V8 isolates.

```
+-----------------------------------------------------------------------------------------+
|                               CLOUDFLARE WORKERS (EDGE)                                 |
|                                                                                         |
|  +-------------------------------------+    +----------------------------------------+  |
|  |     Static Assets (SPA Frontend)    |    |          Hono Backend REST API         |  |
|  |  React 19 + Vite + Tailwind + PWA   |    |  Zod OpenAPI + Web Crypto Security     |  |
|  +-------------------------------------+    +----------------------------------------+  |
|                     |                                          |                        |
|                     +--------------------+---------------------+                        |
|                                          |                                              |
|            +-----------------------------+-----------------------------+                |
|            |                             |                             |                |
|            v                             v                             v                |
|  +-------------------+         +-------------------+         +--------------------+     |
|  |   Cloudflare D1   |         |   Cloudflare R2   |         | Google Gemini API  |     |
|  | SQLite Relational |         |   Media & Storage |         | Proxy via WebCrypto|     |
|  +-------------------+         +-------------------+         +--------------------+     |
+-----------------------------------------------------------------------------------------+
```

## **2.1 Backend & Edge Runtime**

* Framework: Hono v4 (TypeScript) dengan adapter native Cloudflare Workers (`hono/cloudflare-workers`).  
* Validasi: `@hono/zod-validator` untuk request payloads dan query params dengan inferensi tipe end-to-end.  
* Keunggulan Runtime: Waktu inisiasi 0ms (cold-start terabaikan), eksekusi Web Standard APIs (`fetch`, `Request`, `Response`, `SubtleCrypto`), dan footprint memori di bawah 10 MB.

## **2.2 Database Relasional di Edge: Cloudflare D1**

* Engine: Cloudflare D1 berbasis SQLite di edge global Cloudflare.  
* ORM: Drizzle ORM (`drizzle-orm/d1`) untuk operasi query type-safe dan migrasi skema deterministik via Wrangler.  
* Aturan Integritas Moneter & Stok:  
  * Tidak menggunakan tipe data floating point (`REAL` / `FLOAT`) untuk uang dan persediaan.  
  * Uang disimpan dalam satuan Rupiah bulat (`INTEGER`, contoh: `Rp 55.000` disimpan `55000`).  
  * Stok bahan baku disimpan dalam unit terkecil integer (contoh: gram, mililiter, lembar, pcs) untuk menghindari penyimpangan komputasi desimal.  
* Eksekusi Atomik: Menggunakan `db.batch([...])` untuk operasi mutasi multi-entitas (misal: penyesuaian stok buku, pengurangan stok resep kafe, penulisan transaksi, dan ledger konsinyasi dalam 1 batch commit).  
* Idempotency Engine: Setiap request checkout membawa header atau payload `idempotency_key` (UUIDv4) yang divalidasi dengan constraint `UNIQUE` di tabel transaksi untuk mencegah double charge saat sinkronisasi PWA.

## **2.3 Object Storage: Cloudflare R2**

* Penyimpanan Terdesentralisasi: Cloudflare R2 (`STORAGE` binding) untuk media statis tanpa biaya transfer egress.  
* Use Case: Sampul buku (ISBN lookup cache), foto menu minuman/makanan, PDF tanda terima konsinyasi, lampiran bukti transfer settlement, serta file SQL dump harian dari Cron Trigger.

## **2.4 Frontend & Progressive Web App (PWA)**

* Framework & Bundler: React 19 \+ TypeScript \+ Vite.  
* Styling: Tailwind CSS v3 / v4 dengan arsitektur UI berbasis komponen fungsional terisolasi.  
* State & Server Cache: TanStack Query v5 (pengelolaan remote cache dan auto-refetch saat koneksi pulih) \+ Zustand (state lokal UI, keranjang kasir, dan status shift).  
* Penyajian: Disajikan langsung via Workers Static Assets (`[assets]` config di Wrangler) dalam host domain yang sama. Menghilangkan masalah CORS (*Cross-Origin Resource Sharing*) dan cookie lintas domain.

## **2.5 Autentikasi & Keamanan Kriptografi Edge**

* Sesi: HTTP-only, Secure, SameSite=Strict cookies yang memuat stateless JWT bertanda tangan HMAC-SHA256 melalui Web Crypto API native (`crypto.subtle.sign`).  
* Hashing Kata Sandi: Menggunakan algoritma PBKDF2 native edge (`PBKDF2-HMAC-SHA256` dengan 100.000 iterasi via `crypto.subtle.deriveBits`), menghilangkan library bcrypt eksternal berbasis C++/Node yang rawan crash di Workers.  
* Enkripsi Gemini API Key: Kunci API tersimpan di database dalam bentuk ciphertext terenkripsi AES-256-GCM. Kunci master dekripsi dikelola melalui Cloudflare Workers Secrets (`wrangler secret put ENCRYPTION_MASTER_KEY`).

# **3\. Skema Sakelar Modul per Cabang & Role-Based Access Control (RBAC)**

## **3.1 Matriks Sakelar Modul Cabang**

Logika antarmuka POS dan validasi backend ditentukan oleh nilai flag `has_books` dan `has_cafe` pada tabel `outlets`.

| Profil Cabang | has\_books | has\_cafe | Perilaku Antarmuka POS | Validasi Transaksi Backend |
| :---- | :---- | :---- | :---- | :---- |
| Cabang A: Bookstore & Café | 1 | 1 | Tampilan dual-tab (Buku & Kafe). Kasir dapat memasukkan novel dan kopi dalam 1 keranjang gabungan. | Memvalidasi stok unit buku dan ketersediaan bahan baku kafe secara bersamaan. |
| Cabang B: Bookstore Only | 1 | 0 | Tampilan tunggal Ritel Buku. UI difokuskan pada pemindaian barcode ISBN, katalog judul, dan pengarang. Tab Kafe disembunyikan total. | Menolak penambahan item berkategori F\&B atau item bermodifier kafe. |
| Cabang C: Standalone Café | 0 | 1 | Tampilan tunggal F\&B Grid. UI difokuskan pada kartu menu cepat, pemilihan modifier (size, sugar, milk), dan status bar. Input ISBN ditiadakan. | Menolak penambahan item buku ber-ISBN atau lookup konsinyasi buku. |

## **3.2 Matriks Hak Akses (RBAC)**

Sistem membatasi hak operasional menjadi tiga peran baku: `ADMIN`, `OWNER`, dan `KASIR`.

| Lingkup Fitur | ADMIN | OWNER | KASIR |
| :---- | :---- | :---- | :---- |
| Manajemen Cabang & Konfigurasi Modul | Ya | Ya | Tidak |
| Manajemen Akun Pengguna & Hak Akses | Ya | Terbatas (Kasir) | Tidak |
| Konfigurasi Kunci API Gemini & AI Settings | Ya | Ya (Uji & Pakai) | Tidak (Hanya Chat) |
| Konsolidasi Laporan Multi-Cabang | Ya | Ya | Tidak (Hanya Shift Sendiri) |
| Manajemen Master Produk, Resep & Bahan | Ya | Ya | Baca Saja (Katalog) |
| Manajemen Supplier & Skema Konsinyasi | Ya | Ya | Tidak |
| Persetujuan Settlement Konsinyasi | Ya | Ya | Tidak |
| Buka/Tutup Shift Kasir & Hitung Laci | Ya | Ya | Ya (Cabang Sendiri) |
| Transaksi Checkout & Cetak Struk / Tiket | Ya | Ya | Ya (Cabang Sendiri) |
| Otorisasi Pengembalian Dana (Refund Approval) | Ya | Ya | Memerlukan PIN Approval |
| Akses Trigger Backup Database Manual | Ya | Tidak | Tidak |

# **4\. Spesifikasi Fitur Inti**

## **4.1 Kasir Terpadu (Unified Checkout)**

* Pemuatan Cepat & Pemindaian Buku:  
  * Dukungan pemindai barcode USB/Bluetooth (input keyboard wedge) yang mengenali ISBN-10 / ISBN-13 secara instan.  
  * Auto-add ke keranjang dengan verifikasi ketersediaan stok fisik outlet `outlet_stock.quantity > 0`.  
  * Visualisasi peringatan stok rendah apabila persediaan berada di bawah ambang batas minimum.  
* Sistem Modifier & Formula Resep Kafe:  
  * Dialog kustomisasi item F\&B dinamis: Ukuran (Regular / Large), Suhu (Hot / Iced), Opsi Susu (Dairy Fresh Milk / Oat Milk), Tingkat Gula (Normal 100%, Less 50%, None 0%), dan Catatan Barista.  
  * Pengali Resep Otomatis: Opsi Large secara deterministik mengalikan kebutuhan bahan dasar resep sebesar 1,3x.  
  * Substitusi Komposisi Otomatis: Memilih varian Oat Milk secara otomatis mencoret alokasi stok Dairy Fresh Milk dan mengalihkannya ke inventaris Oat Milk pada saat mutasi stok.  
* Pelunasan Transaksi & Logika Pemisahan Cetak:  
  * Diskon fleksibel: Nominal tetap (Rp) atau persentase (%) yang dapat diterapkan pada level keranjang atau spesifik per baris item.  
  * Multi-Metode Pembayaran: Tunai (menghitung uang kembali), QRIS Dinamis/Statis, Debit/Kredit EDC, dan Transfer Bank.  
  * Splitting Output Cetak: Jika keranjang belanja memuat kombinasi item buku dan minuman kafe, sistem kasir memproduksi 2 jenis cetakan via thermal printer:  
    1. Struk Pelanggan: Merangkum seluruh transaksi finansial gabungan.  
    2. Tiket Dapur / Kitchen Bar Ticket: Hanya mencantumkan item bertipe F\&B beserta rincian modifier untuk antrean peracikan barista.  
  * Penandaan Departemen: Setiap record item menyimpan metadata `department` (`BOOK` / `CAFE`) dan `ownership` (`OWNED` / `CONSIGNMENT`) untuk isolasi laporan akuntansi.

## **4.2 Manajemen Shift & Laci Kas (Cash Drawer)**

1. Pembukaan Shift (Shift Start): Kasir wajib memasukkan nominal kas awal laci (`opening_cash`) sebelum dapat mengakses layar katalog checkout.  
2. Pelacakan Kas Berjalan: Sistem menghitung saldo laci kas teoretis secara real-time dengan formula baku:  
   \$\$\\text{Kas Teoretis Sistem} \= \\text{Kas Awal} \+ \\sum \\text{Penjualan Tunai} \- \\sum \\text{Pengembalian Tunai}\$\$  
3. Penutupan Shift (Shift Close): Kasir menghitung fisik uang tunai di laci (`closing_cash_counted`). Sistem secara otomatis mencatat selisih (*variance*):  
   \$\$\\text{Selisih Kas} \= \\text{Kas Fisik Dihitung} \- \\text{Kas Teoretis Sistem}\$\$  
   Perbedaan nilai positif/negatif langsung dilaporkan ke log audit tanpa memberikan celah manipulasi angka teoretis sebelum penginputan kas fisik.

## **4.3 Manajemen Inventaris Ganda (Dual-Track Inventory)**

* Track 1: Ritel Buku (Unit-Based SKU):  
  * Pengelolaan berbasis unit per cabang (`outlet_stock`).  
  * Alur: Penerimaan barang (*Goods Receipt*), transfer antar cabang (*Inter-branch Transfer*), stok opname periodik, dan pencatatan retur rusak.  
* Track 2: Bahan Baku Kafe (Ingredient & Recipe Deduction):  
  * Master bahan baku (`ingredients`) dikelola dalam satuan dasar: Biji Kopi (gram), Susu (ml), Sirup (ml), Paper Cup (pcs), Sedotan (pcs).  
  * Struktur Resep (`recipes`): Menghubungkan satu menu kafe ke beberapa komponen bahan baku.  
  * Pengurangan Otomatis Atomik: Transaksi satu cangkir Cafe Latte Large langsung memotong persediaan outlet sebesar 18 gram espresso beans, 260 ml fresh milk, dan 1 pcs cup large dalam transaksi database yang sama.  
  * Modul Waste: Formulir pencatatan bahan baku tumpah, susu basi, atau *dial-in espresso wasted* untuk menjaga akurasi stok fisik.

## **4.4 Modul Konsinyasi Multi-Skema (Consignment Engine)**

Sistem menyediakan mesin kalkulasi komisi otomatis yang mendukung 6 skema operasional bagi hasil supplier:

```
[Transaksi Kasir Selesai]
         │
         ▼
[Cek Status Kepemilikan: CONSIGNMENT?] ──(Tidak)──► [Skip Konsinyasi]
         │
       (Ya)
         ▼
[Ambil Konfigurasi Skema: Produk Override ?? Supplier Default]
         │
 ┌───────┴────────────────────────────────────────────────────────┐
 │ 1. PERCENT_REVENUE      : Hak = Penjualan * %Supplier          │
 │ 2. PERCENT_PROFIT       : Hak = Modal + ((Jual - Modal) * %)   │
 │ 3. FIXED_FEE_PER_UNIT   : Hak = Penjualan - (FeeToko * Qty)    │
 │ 4. TIERED_VOLUME        : Hak = Penjualan * %Tier(VolumeBulan) │
 │ 5. MIN_GUARANTEE_SPLIT  : Hak = Max(MinGuarantee, Omzet * %)   │
 │ 6. MARKUP_SETTLEMENT    : Hak = HargaTitipNett * Qty           │
 └───────┬────────────────────────────────────────────────────────┘
         │
         ▼
[Tulis ke consignment_ledger via db.batch()]
```

### **Rincian 6 Formula Skema Konsinyasi**

1. `PERCENT_REVENUE` (Bagi Hasil Omzet Bruto):  
   \$\$\\text{Hak Supplier} \= \\text{Math.round}\\left(\\text{Harga Jual Bersih} \\times \\frac{\\text{persen\\\_supplier}}{100}\\right)\$\$  
   \$\$\\text{Komisi Toko} \= \\text{Harga Jual Bersih} \- \\text{Hak Supplier}\$\$  
2. `PERCENT_PROFIT` (Bagi Hasil Laba Kotor):  
   \$\$\\text{Laba Kotor} \= \\text{Harga Jual Bersih} \- \\text{Harga Modal Referensi}\$\$  
   \$\$\\text{Hak Supplier} \= \\text{Harga Modal Referensi} \+ \\text{Math.round}\\left( \\text{Laba Kotor} \\times \\frac{\\text{persen\\\_supplier}}{100} \\right)\$\$  
   \$\$\\text{Komisi Toko} \= \\text{Harga Jual Bersih} \- \\text{Hak Supplier}\$\$  
3. `FIXED_FEE_PER_UNIT` (Biaya Penanganan Tetap Toko):  
   \$\$\\text{Komisi Toko} \= \\text{Fee Tetap per Unit} \\times \\text{Kuantitas}\$\$  
   \$\$\\text{Hak Supplier} \= \\text{Harga Jual Bersih} \- \\text{Komisi Toko}\$\$  
4. `TIERED_VOLUME` (Skala Bertingkat Sesuai Volume Akumulasi Periode Berjalan): Mekanisme dua tahap digunakan. Saat checkout, entri ledger dicatat berstatus `PROVISIONAL` menggunakan tier dasar estimasi. Saat proses Settlement akhir periode, sistem merekapitulasi total volume terjual seluruh periode dan menghitung ulang hak bagi hasil final secara agregat.  
   * 1 – 50 Unit Terjual: 65% Hak Supplier / 35% Toko.  
   * 50 Unit Terjual: 75% Hak Supplier / 25% Toko.  
5. `MIN_GUARANTEE_PLUS_SPLIT` (Garansi Minimum Ditambah Bagi Hasil): Menggunakan mekanisme dua tahap. Saat checkout dicatat berstatus `PROVISIONAL` dengan bagi hasil omzet standar. Saat Settlement akhir periode, sistem membandingkan akumulasi bagi hasil dengan nilai garansi minimum kontrak dan menetapkan nilai terbesar sebagai pembayaran final.  
6. `MARKUP_SETTLEMENT` (Penetapan Harga Titip Bersih):  
   \$\$\\text{Hak Supplier} \= \\text{Harga Titip Nett} \\times \\text{Kuantitas}\$\$  
   \$\$\\text{Komisi Toko} \= (\\text{Harga Jual Kasir} \- \\text{Harga Titip Nett}) \\times \\text{Kuantitas}\$\$  
7. **Aturan Pembulatan Integer Deterministik & Distribusi Diskon Keranjang:**  
   1\. Integritas Nol Selisih (Zero-Rounding-Drift): Setiap kalkulasi hak supplier dibulatkan menggunakan `supplier_share_amount = Math.round(rawSupplierShare)`, dan komisi toko dihitung dari selisihnya `store_commission_amount = netItemPrice - supplier_share_amount` sehingga penjumlahannya selalu identik 100% dengan harga jual bersih item tanpa deviasi 1 Rupiah pun.  
   2\. Alokasi Diskon Keranjang (`cartDiscount`): Dikontrol via konfigurasi profil supplier `discount_allocation_mode` (`'STORE_ABSORBS'` \[default, diskon memotong komisi toko secara penuh\] atau `'PROPORTIONAL'` \[diskon dipotong proporsional sesuai rasio bagi hasil\]) untuk mencegah sengketa audit saat settlement.

### **Siklus Operasional Konsinyasi**

1. Penerimaan Konsinyasi (GRN): Pencatatan tanda terima barang titip per cabang, mencatat nomor dokumen fisik dan tanggal jatuh tempo retur.  
2. Ledger Otomatis: Kasir yang menjual buku konsinyasi tidak perlu memilih opsi manual; sistem secara atomik membuat entri pada `consignment_ledger` berstatus `PENDING` (atau `PROVISIONAL` untuk skema periode berulang) dengan mengunci parameter perhitungan saat transaksi terjadi.  
3. Settlement Generation: Owner/Admin memilih supplier dan rentang periode, memvalidasi rekapitulasi nilai terutang (termasuk rekonsiliasi entri `PROVISIONAL` menjadi nilai final), mengunggah bukti bayar transfer bank ke R2, dan menandai status menjadi `PAID`. Jika terdapat transaksi yang dibatalkan, status ledger diubah menjadi `REVERSED`.

## **4.5 Dashboard Konsolidasi Satu Pintu**

* Filter Real-Time: Kombinasi filter Cabang (Seluruh Cabang / Outlet Spesifik), Departemen (Buku / Kafe / Semua), dan Kalender Rentang Tanggal.  
* KPI Utama: Omzet Kotor, Diskon, Penjualan Bersih, Estimasi HPP, Laba Kotor, Margin Laba Kotor (%), dan Liabilitas Utang Konsinyasi Tertunda (*Unsettled Consignment Debt*).  
* Tabel Komparasi Cabang: Menyajikan matriks pendapatan silang antara performa ritel buku dan bar kopi untuk evaluasi produktivitas per meter persegi masing-masing outlet.

## **4.6 Pusat Panduan Interaktif & Chatbot Gemini AI**

* Panduan SOP Kontekstual (`/panduan`): Dokumentasi prosedur operasional standar berdasarkan peran aktif (misal: SOP Buka Kasir, SOP Kalibrasi Espresso, SOP Retur Konsinyasi).  
* Drawer Chatbot Asisten (`/asisten`): Panel bantuan interaktif yang siap dipanggil dari layar kasir atau admin menggunakan model `gemini-2.5-flash`.  
* Keamanan & Proxy API Worker:  
  * Request chat dari frontend dialirkan melalui route Worker `/api/ai/chat`.  
  * Worker membaca ciphertext API key dari D1, mendekripsi menggunakan Web Crypto AES-GCM dengan master secret lingkungan, lalu memanggil endpoint Gemini secara internal.  
  * Kunci API mentah tidak pernah bocor ke network log client browser.  
  * Fail-Safe Fallback: Jika kunci API belum dikonfigurasi, sistem menampilkan kartu bantuan statis dari basis data SOP lokal.

## **4.7 Progressive Web App (PWA) & Ketahanan Offline**

* Instalabilitas: `manifest.json` lengkap dengan konfigurasi multi-resolusi ikon, warna tema `#0F172A`, dan properti `display: standalone`.  
* Service Worker Caching: Menggunakan strategi *Stale-While-Revalidate* untuk bundle script/CSS dan *Cache-First* untuk aset statis gambar sampul yang sudah di-cache.  
* Mesin Antrean Offline IndexedDB:  
  * Saat jaringan internet terputus, kasir tetap dapat menyelesaikan transaksi.  
  * Transaksi ditandatangani dengan `idempotency_key` unik dan disimpan di tabel objek lokal IndexedDB `offline_transactions`.  
  * Indikator status visual (Hijau \= Online, Merah \= Offline, Kuning \= Menyinkronkan).  
  * Begitu event `window.addEventListener('online')` terpicu, background worker mengirimkan payload antrean secara berurutan ke backend `/api/pos/checkout`.

# **5\. Skema Database Cloudflare D1 (SQLite) Lengkap**

Skema DDL di bawah dirancang untuk dieksekusi secara deterministik menggunakan migrasi Drizzle / Wrangler D1.

```
PRAGMA foreign_keys = ON;

-- 1. TABEL OUTLETS (CABANG & SAKELAR MODUL)
CREATE TABLE outlets (
    id TEXT PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    address TEXT,
    phone TEXT,
    has_books INTEGER NOT NULL DEFAULT 1 CHECK (has_books IN (0, 1)),
    has_cafe INTEGER NOT NULL DEFAULT 1 CHECK (has_cafe IN (0, 1)),
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 2. TABEL PENGGUNA & RBAC
CREATE TABLE users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    salt TEXT NOT NULL,
    pin_hash TEXT,
    pin_salt TEXT,
    token_version INTEGER NOT NULL DEFAULT 1,
    full_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('ADMIN', 'OWNER', 'KASIR')),
    assigned_outlet_id TEXT,
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (assigned_outlet_id) REFERENCES outlets(id) ON DELETE SET NULL
);

-- 3. TABEL SUPPLIER (KONSINYASI & SUPLAI)
CREATE TABLE suppliers (
    id TEXT PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    contact_person TEXT,
    phone TEXT,
    email TEXT,
    bank_account_name TEXT,
    bank_account_number TEXT,
    bank_name TEXT,
    default_consignment_scheme TEXT NOT NULL DEFAULT 'PERCENT_REVENUE' 
        CHECK (default_consignment_scheme IN ('PERCENT_REVENUE', 'PERCENT_PROFIT', 'FIXED_FEE_PER_UNIT', 'TIERED_VOLUME', 'MIN_GUARANTEE_PLUS_SPLIT', 'MARKUP_SETTLEMENT')),
    scheme_config_json TEXT NOT NULL DEFAULT '{}',
    discount_allocation_mode TEXT NOT NULL DEFAULT 'STORE_ABSORBS' CHECK (discount_allocation_mode IN ('STORE_ABSORBS', 'PROPORTIONAL')),
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 4. TABEL MASTER PRODUK (BUKU & MENU KAFE)
CREATE TABLE products (
    id TEXT PRIMARY KEY,
    sku TEXT NOT NULL UNIQUE,
    isbn TEXT,
    name TEXT NOT NULL,
    department TEXT NOT NULL CHECK (department IN ('BOOK', 'CAFE')),
    ownership TEXT NOT NULL DEFAULT 'OWNED' CHECK (ownership IN ('OWNED', 'CONSIGNMENT')),
    supplier_id TEXT,
    base_price INTEGER NOT NULL DEFAULT 0,
    cost_price INTEGER NOT NULL DEFAULT 0,
    override_scheme TEXT CHECK (override_scheme IN ('PERCENT_REVENUE', 'PERCENT_PROFIT', 'FIXED_FEE_PER_UNIT', 'TIERED_VOLUME', 'MIN_GUARANTEE_PLUS_SPLIT', 'MARKUP_SETTLEMENT')),
    override_scheme_config_json TEXT,
    image_r2_key TEXT,
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE SET NULL
);

-- 5. TABEL STOK BUKU PER CABANG (TOLERAN OFFLINE & HARGA KHUSUS)
CREATE TABLE outlet_stock (
    id TEXT PRIMARY KEY,
    outlet_id TEXT NOT NULL,
    product_id TEXT NOT NULL,
    quantity INTEGER NOT NULL DEFAULT 0,
    price_override INTEGER,
    min_stock_alert INTEGER NOT NULL DEFAULT 2,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (outlet_id) REFERENCES outlets(id) ON DELETE CASCADE,
    FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
    UNIQUE(outlet_id, product_id)
);

-- 6. TABEL MASTER BAHAN BAKU KAFE
CREATE TABLE ingredients (
    id TEXT PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    unit TEXT NOT NULL,
    is_milk_base INTEGER NOT NULL DEFAULT 0 CHECK (is_milk_base IN (0, 1)),
    cost_per_unit INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 7. TABEL STOK BAHAN BAKU PER CABANG (TOLERAN OFFLINE)
CREATE TABLE outlet_ingredients (
    id TEXT PRIMARY KEY,
    outlet_id TEXT NOT NULL,
    ingredient_id TEXT NOT NULL,
    stock_amount INTEGER NOT NULL DEFAULT 0,
    min_alert_amount INTEGER NOT NULL DEFAULT 500,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (outlet_id) REFERENCES outlets(id) ON DELETE CASCADE,
    FOREIGN KEY (ingredient_id) REFERENCES ingredients(id) ON DELETE CASCADE,
    UNIQUE(outlet_id, ingredient_id)
);

-- 8. TABEL RESEP DASAR MENU KAFE
CREATE TABLE recipes (
    id TEXT PRIMARY KEY,
    product_id TEXT NOT NULL,
    ingredient_id TEXT NOT NULL,
    base_quantity INTEGER NOT NULL,
    FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
    FOREIGN KEY (ingredient_id) REFERENCES ingredients(id) ON DELETE CASCADE,
    UNIQUE(product_id, ingredient_id)
);

-- 9. TABEL SHIFT & LACI KAS KASIR
CREATE TABLE shifts (
    id TEXT PRIMARY KEY,
    outlet_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    start_time TEXT NOT NULL DEFAULT (datetime('now')),
    end_time TEXT,
    opening_cash INTEGER NOT NULL,
    expected_cash INTEGER,
    closing_cash_counted INTEGER,
    cash_variance INTEGER,
    notes TEXT,
    status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED')),
    FOREIGN KEY (outlet_id) REFERENCES outlets(id) ON DELETE RESTRICT,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT
);

-- 10. TABEL TRANSAKSI PENJUALAN
CREATE TABLE transactions (
    id TEXT PRIMARY KEY,
    idempotency_key TEXT NOT NULL UNIQUE,
    invoice_number TEXT NOT NULL UNIQUE,
    outlet_id TEXT NOT NULL,
    shift_id TEXT NOT NULL,
    cashier_user_id TEXT NOT NULL,
    total_gross_amount INTEGER NOT NULL,
    total_discount_amount INTEGER NOT NULL DEFAULT 0,
    total_net_amount INTEGER NOT NULL,
    payment_method TEXT NOT NULL CHECK (payment_method IN ('CASH', 'QRIS', 'TRANSFER', 'EDC')),
    cash_given INTEGER NOT NULL DEFAULT 0,
    cash_change INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'COMPLETED' CHECK (status IN ('COMPLETED', 'REFUNDED')),
    stock_conflict_flag INTEGER NOT NULL DEFAULT 0 CHECK (stock_conflict_flag IN (0, 1)),
    conflict_notes TEXT,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (outlet_id) REFERENCES outlets(id) ON DELETE RESTRICT,
    FOREIGN KEY (shift_id) REFERENCES shifts(id) ON DELETE RESTRICT,
    FOREIGN KEY (cashier_user_id) REFERENCES users(id) ON DELETE RESTRICT
);

-- 11. TABEL BARIS ITEM TRANSAKSI
CREATE TABLE transaction_items (
    id TEXT PRIMARY KEY,
    transaction_id TEXT NOT NULL,
    product_id TEXT NOT NULL,
    department TEXT NOT NULL CHECK (department IN ('BOOK', 'CAFE')),
    ownership TEXT NOT NULL CHECK (ownership IN ('OWNED', 'CONSIGNMENT')),
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    unit_price INTEGER NOT NULL,
    unit_cost INTEGER NOT NULL,
    discount_amount INTEGER NOT NULL DEFAULT 0,
    subtotal_price INTEGER NOT NULL,
    modifiers_json TEXT,
    FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE CASCADE,
    FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT
);

-- 12. TABEL SETTLEMENT & REKAP KONSINYASI (DIBUAT SEBELUM LEDGER)
CREATE TABLE consignment_settlements (
    id TEXT PRIMARY KEY,
    settlement_number TEXT NOT NULL UNIQUE,
    supplier_id TEXT NOT NULL,
    outlet_id TEXT,
    period_start TEXT NOT NULL,
    period_end TEXT NOT NULL,
    total_sales_amount INTEGER NOT NULL,
    total_supplier_share INTEGER NOT NULL,
    total_store_commission INTEGER NOT NULL,
    payment_proof_r2_key TEXT,
    pdf_invoice_r2_key TEXT,
    status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'APPROVED', 'PAID')),
    approved_by_user_id TEXT,
    paid_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE RESTRICT,
    FOREIGN KEY (outlet_id) REFERENCES outlets(id) ON DELETE RESTRICT,
    FOREIGN KEY (approved_by_user_id) REFERENCES users(id) ON DELETE SET NULL
);

-- 13. TABEL LEDGER KONSINYASI OTOMATIS
CREATE TABLE consignment_ledger (
    id TEXT PRIMARY KEY,
    transaction_item_id TEXT NOT NULL UNIQUE,
    supplier_id TEXT NOT NULL,
    outlet_id TEXT NOT NULL,
    product_id TEXT NOT NULL,
    sold_price INTEGER NOT NULL,
    supplier_share_amount INTEGER NOT NULL,
    store_commission_amount INTEGER NOT NULL,
    applied_scheme TEXT NOT NULL,
    scheme_snapshot_json TEXT NOT NULL,
    settlement_id TEXT,
    status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PROVISIONAL', 'PENDING', 'SETTLED', 'REVERSED')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (transaction_item_id) REFERENCES transaction_items(id) ON DELETE CASCADE,
    FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE RESTRICT,
    FOREIGN KEY (outlet_id) REFERENCES outlets(id) ON DELETE RESTRICT,
    FOREIGN KEY (settlement_id) REFERENCES consignment_settlements(id) ON DELETE SET NULL
);

-- 14. TABEL PENGATURAN ASISTEN AI (GEMINI)
CREATE TABLE ai_settings (
    id TEXT PRIMARY KEY,
    encrypted_api_key TEXT NOT NULL,
    key_iv TEXT NOT NULL,
    model_name TEXT NOT NULL DEFAULT 'gemini-2.5-flash',
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    system_instruction TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 15. TABEL AUDIT LOG KEAMANAN & OPERASI
CREATE TABLE audit_logs (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT,
    details_json TEXT,
    ip_address TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

-- INDEKS OPTIMASI QUERY (D1 HIGH PERFORMANCE)
CREATE INDEX idx_transactions_outlet_date ON transactions(outlet_id, created_at DESC);
CREATE INDEX idx_transactions_shift ON transactions(shift_id);
CREATE INDEX idx_trans_items_tx ON transaction_items(transaction_id);
CREATE INDEX idx_consignment_ledger_supplier_status ON consignment_ledger(supplier_id, status);
CREATE INDEX idx_consignment_ledger_settlement ON consignment_ledger(settlement_id);
CREATE INDEX idx_products_sku ON products(sku);
CREATE INDEX idx_products_isbn ON products(isbn);
CREATE INDEX idx_stock_outlet_prod ON outlet_stock(outlet_id, product_id);
CREATE INDEX idx_ingredients_outlet ON outlet_ingredients(outlet_id, ingredient_id);
```

# **6\. Konfigurasi Wrangler & Struktur Repositori**

## **6.1 Berkas `wrangler.jsonc`**

```
{
  "$schema": "node_modules/wrangler/config-schema.json",
  "name": "omnishelf-pos",
  "main": "src/worker/index.ts",
  "compatibility_date": "2025-02-15",
  "compatibility_flags": ["nodejs_compat"],
  "assets": {
    "directory": "./dist/client",
    "binding": "ASSETS",
    "html_handling": "single-page-application",
    "not_found_handling": "single-page-application"
  },
  "d1_databases": [
    {
      "binding": "DB",
      "database_name": "omnishelf-prod-d1",
      "database_id": "YOUR_CLOUDFLARE_D1_DATABASE_ID",
      "migrations_dir": "drizzle/migrations"
    }
  ],
  "r2_buckets": [
    {
      "binding": "STORAGE",
      "bucket_name": "omnishelf-prod-media"
    }
  ],
  "triggers": {
    "crons": ["0 3 * * *"]
  },
  "observability": {
    "enabled": true
  }
}
```

## **6.2 Struktur Repositori Monorepo (Zero-CORS Single Deploy)**

```
omnishelf-pos/
├── .github/
│   └── workflows/deploy.yml
├── drizzle/
│   ├── migrations/
│   │   └── 0000_initial_schema.sql
│   └── schema.ts
├── public/
│   ├── favicon.ico
│   ├── icon-192.png
│   ├── icon-512.png
│   └── manifest.json
├── src/
│   ├── client/                          # React 19 Frontend (SPA)
│   │   ├── components/
│   │   │   ├── cashier/                 # Cart, Numpad, BarcodeScanner, ModifierModal
│   │   │   ├── common/                  # Navbar, Sidebar, OfflineBadge, Button
│   │   │   └── ai/                      # ChatDrawer, SOPModal
│   │   ├── hooks/                       # useOfflineSync, useCart, useShift
│   │   ├── pages/
│   │   │   ├── PosPage.tsx
│   │   │   ├── DashboardPage.tsx
│   │   │   ├── ConsignmentPage.tsx
│   │   │   ├── InventoryPage.tsx
│   │   │   ├── SopGuidePage.tsx
│   │   │   └── AiSettingsPage.tsx
│   │   ├── services/                    # ApiClient, IndexedDbService (idb)
│   │   ├── store/                       # Zustand Stores: cartStore, authStore
│   │   ├── App.tsx
│   │   ├── main.tsx
│   │   └── sw.ts                        # Service Worker PWA
│   ├── shared/                          # Validasi Zod & Shared Types
│   │   ├── schemas.ts
│   │   └── types.ts
│   └── worker/                          # Hono Backend (Cloudflare Edge)
│       ├── middleware/                  # authGuard, rbacGuard, auditLogger
│       ├── routes/
│       │   ├── auth.ts
│       │   ├── outlets.ts
│       │   ├── pos.ts
│       │   ├── shifts.ts
│       │   ├── inventory.ts
│       │   ├── consignment.ts
│       │   ├── reports.ts
│       │   ├── ai.ts
│       │   └── backup.ts
│       ├── services/                    # consignmentCalculator, cryptoEngine, geminiProxy
│       └── index.ts                     # Worker Entry Point, Scheduled Handler & Routing
├── drizzle.config.ts
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
└── wrangler.jsonc
```

# **7\. Daftar API Endpoints & Validasi Zod**

Seluruh data transaksi dan kalkulasi keuangan divalidasi ketat menggunakan Zod schemas sebelum menyentuh database D1.

```
// src/shared/schemas.ts
import { z } from 'zod';

// Skema Item Pembelian POS (Server-Authoritative Price)
export const CheckoutItemSchema = z.object({
  productId: z.string().uuid(),
  quantity: z.number().int().positive(),
  unitPrice: z.number().int().nonnegative().optional(), // Diambil dari DB D1 kecuali transaksi offline
  discountAmount: z.number().int().nonnegative().default(0),
  department: z.enum(['BOOK', 'CAFE']),
  modifiers: z.object({
    size: z.enum(['REGULAR', 'LARGE']).default('REGULAR'),
    temperature: z.enum(['HOT', 'ICED']).default('ICED'),
    milkType: z.enum(['DAIRY', 'OAT', 'NONE']).default('DAIRY'),
    sugarLevel: z.enum(['100%', '50%', '0%']).default('100%'),
    notes: z.string().max(200).optional()
  }).optional()
});

// Skema Transaksi Checkout Lengkap
export const PosCheckoutPayloadSchema = z.object({
  idempotencyKey: z.string().uuid(),
  outletId: z.string().uuid(),
  shiftId: z.string().uuid(),
  paymentMethod: z.enum(['CASH', 'QRIS', 'TRANSFER', 'EDC']),
  cashGiven: z.number().int().nonnegative().default(0),
  items: z.array(CheckoutItemSchema).min(1),
  cartDiscount: z.number().int().nonnegative().default(0),
  notes: z.string().max(500).optional()
});

// Skema Refund Transaksi POS
export const RefundTransactionPayloadSchema = z.object({
  transactionId: z.string().uuid(),
  reason: z.string().min(3).max(500),
  supervisorPin: z.string().min(4).max(8).optional() // Wajib jika kasir memproses refund
});

// Skema Buka / Tutup Shift
export const OpenShiftPayloadSchema = z.object({
  outletId: z.string().uuid(),
  openingCash: z.number().int().nonnegative()
});

export const CloseShiftPayloadSchema = z.object({
  shiftId: z.string().uuid(),
  closingCashCounted: z.number().int().nonnegative(),
  notes: z.string().max(500).optional()
});

// Skema Pengaturan AI & Gemini Key
export const UpdateAiSettingsSchema = z.object({
  apiKey: z.string().min(10),
  modelName: z.enum(['gemini-2.5-flash', 'gemini-1.5-pro']).default('gemini-2.5-flash'),
  systemInstruction: z.string().max(2000).optional(),
  isActive: z.boolean().default(true)
});
```

## **7.1 Matriks Endpoint REST API**

| Method | Path Endpoint | Role Diizinkan | Fungsi & Tanggung Jawab Operasional |
| :---- | :---- | :---- | :---- |
| `POST` | `/api/auth/login` | Publik | Otentikasi username/password via PBKDF2; Terbitkan HTTP-only Cookie JWT. |
| `POST` | `/api/auth/logout` | Kasir, Owner, Admin | Hapus sesi otentikasi aktif. |
| `GET` | `/api/auth/me` | Kasir, Owner, Admin | Mendapatkan identitas sesi, role, dan cabang aktif. |
| `GET` | `/api/outlets` | Kasir, Owner, Admin | List data cabang beserta status sakelar `has_books` dan `has_cafe`. |
| `PUT` | `/api/outlets/:id/switches` | Owner, Admin | Mengubah status biner `has_books` / `has_cafe` per outlet. |
| `POST` | `/api/shifts/open` | Kasir, Owner, Admin | Memulai shift kasir dan mencatat kas modal pembukaan. |
| `POST` | `/api/shifts/close` | Kasir, Owner, Admin | Menutup shift, validasi fisik kas, kalkulasi selisih. |
| `POST` `POST` `/api/pos/refund` Kasir, Owner, Admin Refund transaksi (verifikasi PIN supervisor via PBKDF2), kembalikan stok buku, ubah status ledger menjadi REVERSED.  | `/api/pos/checkout` | Kasir, Owner, Admin | Eksekusi atomik keranjang belanja, batch mutasi stok, & consignment ledger. |
| `GET` | `/api/inventory/stock` | Kasir, Owner, Admin | Mengambil data stok produk buku dan bahan baku F\&B per outlet. |
| `POST` | `/api/inventory/waste` | Kasir, Owner, Admin | Mencatat bahan kafe rusak/tumpah (*waste tracking*). |
| `GET` | `/api/consignment/ledger` | Owner, Admin | Audit log akrual komisi konsinyasi per supplier/cabang. |
| `POST` | `/api/consignment/settle` | Owner, Admin | Generate tagihan bagi hasil, upload invoice PDF & bukti bayar R2. |
| `GET` | `/api/reports/consolidated` | Owner, Admin | Agregasi performa omzet, HPP, margin kotor multi-cabang. |
| `POST` | `/api/ai/chat` | Kasir, Owner, Admin | Proxy permintaan obrolan ke Gemini Flash via Web Crypto Decryption. |
| `POST` | `/api/ai/settings` | Owner, Admin | Simpan API Key terenkripsi AES-256-GCM ke database D1. |
| `POST` | `/api/backup/export` | Admin | Trigger paginated / incremental export D1 ke R2 (LIMIT 2000 per batch \+ watermark tanggal) untuk mencegah timeout. |

# **8\. Instruksi Eksekusi Bertahap untuk Claude Code**

Ikuti 6 fase eksekusi berikut secara berurutan. Setiap fase wajib lulus verifikasi sebelum melanjutkan.

```
┌─────────────────────────────────────────────────────────────┐
│ FASE 1: Project Scaffolding & Wrangler D1 Setup             │
└──────────────────────────────┬──────────────────────────────┘
                               │
┌──────────────────────────────▼──────────────────────────────┐
│ FASE 2: Database Schema & Consignment Engine Unit Tests     │
└──────────────────────────────┬──────────────────────────────┘
                               │
┌──────────────────────────────▼──────────────────────────────┐
│ FASE 3: Edge Security, Auth & RBAC Layer                    │
└──────────────────────────────┬──────────────────────────────┘
                               │
┌──────────────────────────────▼──────────────────────────────┐
│ FASE 4: Hono API Routing, Unified Checkout & Batch Mutation │
└──────────────────────────────┬──────────────────────────────┘
                               │
┌──────────────────────────────▼──────────────────────────────┐
│ FASE 5: React 19 Frontend, Dual POS UI & IndexedDB PWA      │
└──────────────────────────────┬──────────────────────────────┘
                               │
┌──────────────────────────────▼──────────────────────────────┐
│ FASE 6: Gemini AI Proxy, R2 Backup & Deployment Verif       │
└─────────────────────────────────────────────────────────────┘
```

## **Fase 1: Project Scaffolding & Configuration**

1. Inisialisasi struktur direktori proyek monorepo (konfigurasi TypeScript, Vite, Tailwind CSS, dan Hono).  
2. Buat konfigurasi `wrangler.jsonc` lengkap dengan binding: `DB` (D1), `STORAGE` (R2), `ASSETS` (Static site bundle), dan jadwal cron.  
3. Setup `package.json` dengan scripts: `dev`, `build`, `test`, `db:generate`, `db:migrate:local`, dan `deploy`.

## **Fase 2: Database Schema & Consignment Unit Testing**

1. Buat skema migrasi Drizzle di `drizzle/schema.ts` sesuai dengan DDL SQL pada Bagian 5 dokumen ini.  
2. Buat modul kalkulator murni TypeScript `src/worker/services/consignmentCalculator.ts` yang menangani 6 formula skema bagi hasil tanpa dependensi eksternal, memastikan pembulatan integer deterministik (`Math.round`) dengan nol deviasi sisa rupiah, status `PROVISIONAL` untuk skema periode, dan aturan alokasi diskon keranjang.  
3. Tulis unit test komprehensif menggunakan Vitest untuk menguji keenam skema konsinyasi, verifikasi nol pembulatan ganjil, dan perhitungan ulang periode settlement:  
   * Tes persentase omzet (`PERCENT_REVENUE`) pembagian 70/30.  
   * Tes persentase profit (`PERCENT_PROFIT`) dengan modal referensi.  
   * Tes potongan tetap (`FIXED_FEE_PER_UNIT`) Rp 15.000 per buku.  
   * Tes volume bertingkat (`TIERED_VOLUME`) pergeseran tier pada unit ke-51.  
   * Tes garansi minimum (`MIN_GUARANTEE_PLUS_SPLIT`).  
   * Tes markup bersih (`MARKUP_SETTLEMENT`).  
4. Eksekusi seeder awal untuk 3 cabang representatif: Cabang A (Books & Cafe), Cabang B (Bookstore Only), dan Cabang C (Cafe Only).

## **Fase 3: Edge Security, Auth & RBAC Layer**

1. Terapkan mesin hashing Web Crypto PBKDF2 di `src/worker/services/cryptoEngine.ts` untuk password dan supervisor PIN (`pin_hash` & `pin_salt`).  
2. Bangun endpoint `/api/auth/login` yang memvalidasi kredensial dan menerbitkan cookie sesi stateless HMAC-SHA256.  
3. Buat middleware `authGuard` dan `rbacGuard` di Hono dengan verifikasi `token_version` secara real-time untuk instan session revocation.

## **Fase 4: Hono API Routing, Checkout Engine & Atomic Batch**

1. Implementasikan endpoint manajemen shift (`/api/shifts/open` & `/api/shifts/close`) dengan kalkulasi varians otomatis.  
2. Bangun endpoint `/api/pos/checkout` dan `/api/pos/refund` menggunakan `c.env.DB.batch([...])`:  
   * Validasi keberadaan record melalui `idempotency_key`.  
   * Verifikasi sakelar modul outlet terkait (`has_books`, `has_cafe`).  
   * Validasi stok server-authoritative (dan penandaan `stock_conflict_flag` jika sinkronisasi offline melewati stok nol tanpa membatalkan batch commit).  
   * Penulisan transaksi master dengan harga resmi `COALESCE(outlet_stock.price_override, products.base_price)` dan rincian item.  
   * Pembuatan entri ledger konsinyasi instan jika item merupakan barang konsinyasi.

## **Fase 5: Frontend React 19, Dual POS Interface & PWA Offline Engine**

1. Bangun UI responsif menggunakan React 19, Tailwind CSS, dan Lucide Icons:  
   * Layar Kasir Dinamis: Switch otomatis antara Mode Ritel Buku, Mode Kafe Grid, atau Tampilan Dual-Tab sesuai outlet aktif.  
   * Modal Modifier F\&B: Pengali resep Large dan penyesuaian susu oat.  
   * Struk & Bar Ticket Generator: Format cetak ramah thermal printer 58mm/80mm.  
2. Implementasikan antrean transaksi offline IndexedDB menggunakan library `idb`:  
   * Auto-intercept saat fetch gagal karena status offline.  
   * Penyimpanan payload beserta timestamp dan `idempotency_key`.  
   * Background reconciler yang melakukan auto-flush transaksi ketika mendeteksi event koneksi pulih.  
3. Pasang PWA Service Worker caching (`public/sw.js`) dan `manifest.json`.

## **Fase 6: Gemini AI Proxy, R2 Backup & Verifikasi Deployment**

1. Bangun AES-256-GCM encryption/decryption helper di worker untuk mengamankan Google Gemini API Key.  
2. Implementasikan endpoint `/api/ai/chat` yang mem-proxy instruksi sistem dan riwayat chat ke endpoint `gemini-2.5-flash` Google API.  
3. Bangun drawer AI mengambang di UI frontend dan sertakan pusat panduan SOP lokal (`/panduan`).  
4. Buat scheduled event handler `cron` di worker untuk mengekspor data snapshot tabel utama secara inkremental/terpaginasi (`LIMIT 2000` per iterasi dengan penanda watermark waktu) ke Cloudflare R2 bucket harian tanpa risiko timeout.  
5. Jalankan verifikasi menyeluruh:  
   * `npm run build` (lulus tanpa error TypeScript).  
   * `npx wrangler dev` (verifikasi fungsi offline, batch transaction, dan switch modul).

# **9\. Template Dokumen Pendukung**

## **9.1 Berkas `README.md`**

````
# OmniShelf POS — Multi-Outlet Bookstore & Café POS System

Sistem Point of Sale (POS) dan manajemen inventaris modern multi-cabang untuk toko buku dan kafe F&B. Dibangun sepenuhnya di atas infrastruktur serverless native **Cloudflare Workers**, **Cloudflare D1**, dan **Cloudflare R2**.

## 🚀 Fitur Utama
- **Multi-Outlet dengan Sakelar Modul**: Kontrol independen fitur buku (`has_books`) dan kafe (`has_cafe`) per cabang.
- **Kasir Terpadu**: Transaksi 1 keranjang gabungan ritel buku dan minuman kafe dengan pencetakan terpisah struk pelanggan dan tiket bar peracikan.
- **Mesin Konsinyasi 6-Skema**: Otomatisasi ledger komisi supplier (Bagi omzet, bagi laba, fee tetap, volume bertingkat, garansi minimum, dan harga titip).
- **Edge Architecture Anti-Bug**: Berjalan di atas Hono v4 + Cloudflare D1 (SQLite) dengan mutasi atomik via `db.batch()` tanpa runtime polyfill berat.
- **Local-First PWA**: Siap offline menggunakan IndexedDB dan idempotency key validation.
- **Asisten AI Terintegrasi**: Chatbot panduan SOP berbasis Google Gemini API (model `gemini-2.5-flash`) dengan enkripsi kunci AES-256-GCM di edge.

---

## 🛠️ Panduan Instalasi & Pengembangan Lokal

### 1. Prasyarat Sistem
- Node.js versi 20.x atau lebih baru
- Cloudflare Wrangler CLI (`npm install -g wrangler`)
- Akun Cloudflare aktif

### 2. Kloning & Instalasi Dependensi
```bash
git clone https://github.com/your-org/omnishelf-pos.git
cd omnishelf-pos
npm install
````

## **3\. Konfigurasi Database D1 & Storage R2**

Buat database Cloudflare D1 dan bucket R2 melalui CLI:

```
# Buat D1 Database
wrangler d1 create omnishelf-prod-d1

# Buat R2 Bucket
wrangler r2 bucket create omnishelf-prod-media
```

Salin output `database_id` ke dalam file `wrangler.jsonc`.

## **4\. Setup Secrets Lingkungan**

Jalankan perintah berikut untuk mengonfigurasi master key enkripsi:h  
wrangler secret put ENCRYPTION\_MASTER\_KEY

# **Masukkan 32-karakter string acak heksadesimal untuk kunci AES-256-GCM**

````

### 5. Eksekusi Migrasi & Seeding Database
Terapkan skema DDL ke database D1 lokal:
```bash
# Migrasi lokal
npx wrangler d1 execute omnishelf-prod-d1 --local --file=./drizzle/migrations/0000_initial_schema.sql

# Seed data demonstrasi (3 Cabang + Akun Superadmin)
npx wrangler d1 execute omnishelf-prod-d1 --local --file=./drizzle/seed.sql
````

## **6\. Menjalankan Server Pengembangan**

Jalankan dev server monorepo (Frontend Vite \+ Backend Worker Proxy):

```
npm run dev
```

Akses aplikasi melalui browser di `http://localhost:5173` (atau port default Wrangler `http://localhost:8787`).

---

# **📦 Panduan Deployment Produksi**

Terapkan aplikasi secara instan ke edge network Cloudflare global:

```
# 1. Jalankan migrasi ke remote D1
npx wrangler d1 execute omnishelf-prod-d1 --remote --file=./drizzle/migrations/0000_initial_schema.sql

# 2. Build frontend SPA dan deploy Worker
npm run build
npm run deploy
```

---

# **👥 Akun Bawaan Demonstrasi (Default Seed)**

* **Super Admin**: username: `admin` \| password: `AdminPassword123!`  
* **Owner**: username: `owner` \| password: `OwnerPassword123!`  
* **Kasir Cabang A**: username: `kasir_a` \| password: `KasirPassword123!` (PIN: `1234`)

````

### 9.2 Berkas `CHANGELOG.md`

```markdown
# Changelog — OmniShelf POS

Semua perubahan penting pada proyek OmniShelf POS didokumentasikan di berkas ini. Format penulisan mengacu pada standar [Keep a Changelog](https://keepachangelog.com/id/1.0.0/).


## [1.0.1] - 2025-02-16
### Diperbaiki
- **Integritas DDL SQL & D1 Migration**:
  - Menambahkan `PRAGMA foreign_keys = ON;` pada baris pertama inisialisasi skema D1.
  - Memperbaiki urutan DDL pembuatan tabel: `consignment_settlements` dibuat sebelum `consignment_ledger` demi validitas relasi foreign key.
  - Menghapus pembatasan `CHECK >= 0` pada persediaan outlet dan menambahkan kolom `stock_conflict_flag` serta `conflict_notes` di tabel `transactions` untuk sinkronisasi offline yang tahan konflik.
  - Menambahkan kolom `price_override` di tabel `outlet_stock` untuk fleksibilitas harga ritel per cabang.
  - Mengganti `pin_code` menjadi `pin_hash` dan `pin_salt` (PBKDF2) serta menambahkan `token_version` untuk pencabutan sesi instan di tabel `users`.
  - Menyederhanakan skema `recipes` ke pasangan unik produk-bahan baku dan menambahkan flag `is_milk_base` di tabel `ingredients` untuk kalkulasi modifier kafe yang deterministik.
- **Kalkulasi & Ledger Konsinyasi**:
  - Menambahkan status `PROVISIONAL` dan `REVERSED` pada `consignment_ledger`.
  - Mekanisme dua tahap perhitungan settlement untuk skema `TIERED_VOLUME` dan `MIN_GUARANTEE_PLUS_SPLIT`.
  - Menjamin aturan pembulatan integer deterministik (`Math.round`) dengan zero rounding drift dan parameter alokasi diskon keranjang.
- **API & Keamanan**:
  - Mengamankan harga produk di API checkout menjadi server-authoritative.
  - Menambahkan endpoint `POST /api/pos/refund` dengan proteksi supervisor PIN.
  - Mengubah export cadangan R2 harian menjadi paginated/incremental export berbatas 2000 record per batch.

## [1.0.0] - 2025-02-15
### Ditambahkan
- **Arsitektur Edge Cloudflare**:
  - Konfigurasi Hono v4 dengan adapter native Cloudflare Workers V8 Isolate.
  - Skema database relasional SQLite di Cloudflare D1 menggunakan Drizzle ORM.
  - Bucket Cloudflare R2 untuk penyimpanan media gambar sampul buku dan berkas audit settlement.
  - Integrasi static assets hosting terpadu dalam 1 deployment Worker tanpa masalah CORS.
- **Sistem Modul Cabang & Multi-Tenant**:
  - Sakelar modul independen `has_books` dan `has_cafe` pada level cabang.
  - Tampilan UI kasir otomatis beradaptasi (Dual Tab, Hanya Buku, atau Hanya Kafe).
- **Kasir Terpadu & Dual Inventory**:
  - Dukungan pemindaian ISBN dan lookup judul buku.
  - Menu modifier kafe dengan pengali volume bahan baku otomatis (Large = 1.3x).
  - Substitusi otomatis inventaris bahan (Susu Sapi vs Susu Oat).
  - Cetak struk belanja ganda: Struk finansial pelanggan dan tiket bar barista.
- **Mesin Konsinyasi Fleksibel (6 Skema)**:
  - Dukungan skema: `PERCENT_REVENUE`, `PERCENT_PROFIT`, `FIXED_FEE_PER_UNIT`, `TIERED_VOLUME`, `MIN_GUARANTEE_PLUS_SPLIT`, dan `MARKUP_SETTLEMENT`.
  - Pembuatan ledger konsinyasi otomatis saat checkout via `db.batch()`.
  - Modul settlement tagihan supplier dengan lampiran bukti transfer R2.
- **Manajemen Shift & Keamanan Kas**:
  - Alur wajib buka/tutup shift dengan validasi kas teoretis vs hitungan laci fisik.
  - Deteksi dan pelaporan varians selisih kas.
- **PWA & Offline Capability**:
  - Service worker caching untuk performa buka instan.
  - Penyimpanan antrean transaksi offline di IndexedDB dengan auto-sync dan `idempotency_key`.
- **Pusat Panduan & Asisten AI**:
  - Integrasi drawer chatbot Google Gemini API (`gemini-2.5-flash`).
  - Enkripsi kunci API di database menggunakan Web Crypto AES-256-GCM.
  - Dokumentasi SOP interaktif berbasis peran pengguna.
- **Automasi Cadangan**:
  - Cron Trigger Workers harian untuk pembuatan snapshot cadangan database D1 ke bucket R2.
````

