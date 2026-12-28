// Isi panduan & training ReLa POS - Buku & Cafe (data saja, tanpa DOM).
// Dipakai halaman tutorial (browser) dan Worker (asisten AI) — jangan menaruh kode browser di sini.
(function (root) {
    const ROLES = { owner: 'Pemilik / Owner', manager: 'Manager outlet', cashier: 'Kasir', waiter: 'Waiter / Pelayan', kitchen: 'Dapur / Bar' };

    // Kotak info
    const tip = t => `<div class="my-3 p-3 rounded-xl bg-sky-50 text-sky-900 text-sm flex gap-2"><i class="fas fa-lightbulb mt-0.5 text-sky-500"></i><div>${t}</div></div>`;
    const warn = t => `<div class="my-3 p-3 rounded-xl bg-amber-50 text-amber-900 text-sm flex gap-2"><i class="fas fa-triangle-exclamation mt-0.5 text-amber-500"></i><div>${t}</div></div>`;
    const danger = t => `<div class="my-3 p-3 rounded-xl bg-red-50 text-red-800 text-sm flex gap-2"><i class="fas fa-ban mt-0.5 text-red-500"></i><div>${t}</div></div>`;
    const where = t => `<div class="my-3 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-stone-100 text-stone-700 text-xs font-semibold"><i class="fas fa-location-dot text-brand-500"></i>${t}</div>`;
    const sim = (id, title) => `<div class="my-4 card overflow-hidden border-brand-200"><div class="px-4 py-2.5 bg-brand-50 border-b border-brand-100 flex items-center gap-2 text-sm font-bold text-brand-700"><i class="fas fa-gamepad"></i>Latihan: ${title}<span class="ml-auto text-[11px] font-normal text-brand-600">simulasi — tidak menyimpan data asli</span></div><div class="p-4" data-sim="${id}"></div></div>`;
    const table = (head, rows) => `<div class="overflow-x-auto my-3"><table class="tbl border border-stone-200 rounded-xl"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td class="!align-top">${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;

    // =====================================================================================
    // MODUL
    // =====================================================================================
    const MODULES = [
        {
            id: 'intro', icon: 'fa-flag-checkered', title: 'Mulai di sini', roles: ['owner', 'manager', 'cashier', 'waiter', 'kitchen'], minutes: 8,
            desc: 'Kenali ReLa POS, istilah penting, peran, dan perangkat yang dibutuhkan.',
            lessons: [
                {
                    title: 'Apa itu ReLa POS?', html: `
                    <p><b>ReLa POS</b> (ReLa = <b>Rekap Lancar</b>) adalah aplikasi kasir (Point of Sale) untuk <b>toko buku dan kafe</b> yang bisa dipakai di <b>banyak outlet sekaligus</b>. Buku dan menu kafe boleh dalam satu bill, sedangkan laporan dan keuangannya terpisah. Semua transaksi dari setiap outlet langsung terlihat oleh pemilik di <b>dashboard pusat</b> secara realtime.</p>
                    <p>ReLa POS terdiri dari 4 aplikasi yang saling terhubung:</p>
                    ${table(['Aplikasi', 'Dipakai oleh', 'Dibuka di', 'Fungsi'], [
                        ['<i class="fas fa-chart-line text-brand-500 mr-1"></i><b>Back Office</b>', 'Pemilik, manager', 'Laptop / HP', 'Atur katalog buku, stok, menu, harga, outlet, staff; lihat laporan & keuangan semua outlet'],
                        ['<i class="fas fa-cash-register text-brand-500 mr-1"></i><b>Kasir (POS)</b>', 'Kasir, waiter, manager', 'Tablet di outlet', 'Terima pesanan, meja, pembayaran, struk, shift'],
                        ['<i class="fas fa-fire-burner text-brand-500 mr-1"></i><b>Layar Dapur (KDS)</b>', 'Koki, barista', 'Tablet/TV di dapur', 'Melihat & menyelesaikan pesanan per stasiun'],
                        ['<i class="fas fa-book text-brand-500 mr-1"></i><b>Panduan</b>', 'Semua', 'Di mana saja', 'Halaman yang sedang Anda baca']
                    ])}
                    ${tip('Semua aplikasi dibuka dari alamat yang sama di <b>Google Chrome</b>. Tablet kasir & dapur cukup dipasangkan sekali dengan kode 6 digit, setelah itu langsung terbuka ke aplikasinya masing-masing.')}`
                },
                {
                    title: 'Istilah penting', html: `
                    ${table(['Istilah', 'Arti'], [
                        ['<b>Outlet</b>', 'Satu cabang/lokasi usaha. Setiap outlet punya pajak, service, meja, staff, dan perangkat sendiri.'],
                        ['<b>Perangkat</b>', 'Tablet kasir atau layar dapur yang sudah dipasangkan ke satu outlet.'],
                        ['<b>Staff & PIN</b>', 'Kasir, waiter, manager, dapur login di tablet dengan memilih nama + PIN (4–6 digit). Manager wajib PIN 6 digit.'],
                        ['<b>Shift</b>', 'Periode kerja kasir dari buka laci (modal awal) sampai tutup laci (hitung uang). Bawaan: pembayaran hanya bisa saat shift terbuka (bisa dimatikan per outlet).'],
                        ['<b>Channel</b>', 'Sumber pesanan: Dine-in, Take Away, GoFood, GrabFood, dll. Channel menentukan harga & komisi.'],
                        ['<b>Open bill</b>', 'Order yang masih terbuka (belum dibayar). Bisa ditambah pesanan berkali-kali, umumnya untuk meja dine-in.'],
                        ['<b>Kirim dapur</b>', 'Mengirim item baru ke dapur/bar. Setelah dikirim, item hanya bisa dibatalkan lewat <b>void</b>.'],
                        ['<b>Stasiun</b>', 'Bagian produksi: Dapur, Bar, Pastry. Tiket dipecah otomatis per stasiun.'],
                        ['<b>Void</b>', 'Membatalkan item yang sudah dikirim ke dapur. Butuh alasan & persetujuan manager.'],
                        ['<b>PBJT</b>', 'Pajak Barang & Jasa Tertentu (dulu PB1) — pajak restoran daerah, umumnya 10%.'],
                        ['<b>Service charge</b>', 'Biaya layanan (mis. 5%), hanya untuk dine-in.'],
                        ['<b>Tutup hari (Z-report)</b>', 'Penutupan hari bisnis outlet setelah semua order dibayar & semua shift ditutup.'],
                        ['<b>Hari bisnis</b>', 'Tanggal operasional. Resto yang buka lewat tengah malam tetap dihitung hari sebelumnya sampai "jam pergantian hari" (default 04:00).'],
                        ['<b>Mode offline / tertunda</b>', 'Saat internet putus, transaksi disimpan di tablet & dikirim otomatis nanti. Jumlah yang belum terkirim tampil sebagai "tertunda".']
                    ])}`
                },
                {
                    title: 'Peran & hak akses', html: `
                    <p>Setiap orang hanya bisa melakukan tindakan sesuai perannya. Pemilik bisa menyesuaikan hak akses per staff di Back Office → <b>Staff & Akses</b>.</p>
                    ${table(['Tindakan', 'Waiter', 'Kasir', 'Manager', 'Dapur'], [
                        ['Input pesanan & kirim dapur', '✅', '✅', '✅', '—'],
                        ['Pindah / gabung / split meja', '✅', '✅', '✅', '—'],
                        ['Terima pembayaran', '—', '✅', '✅', '—'],
                        ['Buka/tutup shift, kas masuk/keluar', '—', '✅', '✅', '—'],
                        ['Tandai menu habis', '—', '✅', '✅', '—'],
                        ['Void item yang sudah dikirim', 'PIN manager', 'PIN manager', '✅', '—'],
                        ['Diskon di atas batas', 'PIN manager', 'PIN manager', '✅', '—'],
                        ['Refund', '—', 'PIN manager', '✅', '—'],
                        ['Tutup hari', '—', '—', '✅', '—'],
                        ['Layar dapur (KDS)', '—', '—', '✅', '✅']
                    ])}
                    <p>Selain staff di tablet, ada dua jenis akun yang login dengan <b>email</b> ke Back Office:</p>
                    <ul><li><b>Pemilik</b> — akses penuh semua outlet, satu-satunya yang bisa mengubah menu master & pengaturan outlet.</li>
                    <li><b>Manager (akun email)</b> — dibuat pemilik, hanya melihat & mengatur outlet yang ditugaskan.</li>
                    <li><b>Admin</b> — akun email yang ditetapkan sebagai admin. Hanya admin yang <b>menambah usaha baru</b> (Superadmin → Usaha baru; tidak ada pendaftaran di halaman awal), <b>mengubah data usaha</b> (nama, pemilik, email login, aktif/nonaktif), <b>membuat outlet baru</b>, <b>mengaktifkan/menonaktifkan outlet</b>, dan <b>menyalakan/mematikan fitur</b> (mis. Konsinyasi, Bahan Baku Kafe, Layar Dapur) lewat menu <b>Superadmin</b> → buka usaha → bagian Outlet & Fitur. Akun admin boleh sekaligus akun pemilik.</li></ul>`
                },
                {
                    title: 'Perangkat yang dibutuhkan', html: `
                    <ul>
                        <li><b>Tablet Android</b> (disarankan layar 10", RAM ≥ 3 GB) dengan <b>Google Chrome versi 138 atau lebih baru</b>.</li>
                        <li><b>Printer thermal Bluetooth</b> 58 mm atau 80 mm (opsional, untuk struk & tiket dapur). Laci kas bisa disambungkan ke printer.</li>
                        <li><b>Tablet/TV untuk dapur</b> (opsional) jika memakai layar dapur. Tanpa layar dapur, tiket bisa dicetak.</li>
                        <li><b>Internet</b> — disarankan stabil, tetapi kasir tetap berjalan saat internet putus.</li>
                    </ul>
                    ${warn('Gunakan <b>Google Chrome</b>, bukan browser bawaan (Samsung Internet, Mi Browser, dll.). Printer Bluetooth & mode offline hanya teruji di Chrome.')}
                    ${tip('Pasang aplikasi ke layar utama: di Chrome ketuk menu ⋮ → <b>Tambahkan ke layar utama / Instal aplikasi</b>. Aplikasi akan terbuka layar penuh seperti aplikasi biasa.')}`
                }
            ],
            quiz: [
                { q: 'Item yang sudah dikirim ke dapur ternyata salah. Apa yang harus dilakukan?', o: ['Hapus item seperti biasa', 'Void item dengan alasan & persetujuan manager', 'Biarkan saja, nanti diskon'], a: 1, e: 'Item yang sudah dikirim hanya bisa dibatalkan melalui void, dengan alasan dan PIN manager (jika Anda bukan manager).' },
                { q: 'Kapan pembayaran bisa diterima di tablet kasir?', o: ['Kapan saja', 'Hanya saat shift kasir terbuka', 'Hanya setelah tutup hari'], a: 1, e: 'Pembayaran membutuhkan shift terbuka agar uang di laci bisa dicocokkan.' },
                { q: 'Browser yang disarankan untuk tablet kasir adalah…', o: ['Browser bawaan HP', 'Google Chrome versi terbaru', 'Browser apa saja'], a: 1, e: 'Chrome ≥ 138 dibutuhkan agar printer Bluetooth dan mode offline berfungsi.' }
            ]
        },

        // ---------------------------------------------------------------------------------
        {
            id: 'setup', icon: 'fa-screwdriver-wrench', title: 'Setup awal usaha', roles: ['owner'], minutes: 20,
            desc: 'Langkah pertama pemilik: akun, outlet, pajak, meja, menu, staff, dan perangkat.',
            lessons: [
                {
                    title: 'Urutan setup yang disarankan', html: `
                    <p>Ikuti urutan ini agar tablet kasir siap dipakai di hari pertama:</p>
                    <ol>
                        <li><b>Login</b> dengan akun dari admin, lalu ganti password sementaranya.</li>
                        <li><b>Atur outlet</b>: alamat, pajak, service charge, pembulatan, struk.</li>
                        <li><b>Isi katalog buku</b> (impor Excel) & stok awal, untuk outlet yang menjual buku.</li>
                        <li><b>Buat area & meja</b> (jika ada dine-in).</li>
                        <li><b>Buat kategori</b> beserta stasiun produksinya (Dapur/Bar).</li>
                        <li><b>Buat grup modifier/varian</b> (Ukuran, Level Pedas, Topping…).</li>
                        <li><b>Buat menu</b> + pasang modifier + (opsional) foto & resep.</li>
                        <li><b>Tambahkan staff</b> dengan PIN.</li>
                        <li><b>Pasangkan tablet</b> kasir (& layar dapur) dengan kode 6 digit.</li>
                        <li><b>Hubungkan printer</b> di tablet & lakukan tes cetak.</li>
                        <li>Lakukan <b>transaksi uji</b>, lalu cek di Dashboard.</li>
                    </ol>
                    ${tip('Setiap langkah di bawah ini punya tanda centang. Tandai selesai agar progres Anda tercatat.')}`
                },
                {
                    title: 'Akun pemilik & login pertama', html: `
                    ${where('Halaman depan → Login')}
                    <ol><li>Admin membuat usaha di <b>Superadmin → Usaha baru</b>, beserta outlet pertama dan departemennya. Tidak ada pendaftaran di halaman depan.</li>
                    <li>Pemilik menerima email login dan <b>password sementara</b> dari admin.</li>
                    <li>Login, lalu ganti password di <b>Back Office → Pengaturan → Akun Saya</b>.</li></ol>
                    <h3>Outlet & fitur</h3>
                    <ul><li>Aplikasi ini <b>tanpa masa trial dan tanpa langganan</b>. Jumlah outlet tidak dibatasi.</li>
                    <li>Outlet baru dibuat admin (<b>Superadmin → usaha → Outlet</b>). Setelah itu pemilik melengkapi alamat, pajak, struk, dan mejanya.</li>
                    <li>Fitur seperti Konsinyasi, Pre-order, Voucher, Bahan Baku Kafe, Layar Dapur, dan Toko online dinyalakan atau dimatikan admin di <b>Superadmin → usaha → Fitur</b>.</li></ul>`
                },
                {
                    title: 'Pengaturan outlet, pajak & service', html: `
                    ${where('Back Office → Outlet & Meja → tombol "Pengaturan" pada kartu outlet')}
                    ${table(['Pengaturan', 'Penjelasan', 'Contoh'], [
                        ['Kode outlet', 'Singkatan unik untuk laporan', 'JKT-SDM'],
                        ['Zona waktu', 'WIB / WITA / WIT sesuai lokasi outlet', 'WIB'],
                        ['Jam pergantian hari bisnis', 'Transaksi sebelum jam ini masuk ke hari sebelumnya', '04:00'],
                        ['Nama & tarif pajak', 'PBJT/PB1 sesuai Perda setempat', 'PBJT 10%'],
                        ['Service charge', 'Hanya untuk order dine-in', '5%'],
                        ['Pajak termasuk service', 'Jika dicentang, pajak dihitung dari (penjualan + service)', 'Ya'],
                        ['Harga sudah termasuk pajak', 'Centang jika harga di menu sudah termasuk pajak', 'Tidak'],
                        ['Pembulatan tunai', 'Sakelar on/off (default mati). Bila dinyalakan, pilih kelipatan Rp 100/500/1.000; hanya untuk pembayaran tunai', 'Mati'],
                        ['Header/footer struk', 'Nama usaha, Wi-Fi, Instagram, ucapan', 'WiFi: kopi123']
                    ])}
                    ${sim('tax', 'Kalkulator pajak & service')}
                    ${tip('Pembulatan hanya berlaku untuk uang tunai. QRIS/kartu selalu ditagih persis sampai rupiah terakhir.')}`
                },
                {
                    title: 'Area & meja', html: `
                    ${where('Back Office → Outlet & Meja → bagian "Area & Meja"')}
                    <ol><li>Klik <b>+ Area</b> untuk membuat area (Indoor, Outdoor, Lantai 2, VIP).</li>
                    <li>Klik <b>+ Meja</b> untuk menambah satu meja, atau <b>Tambah banyak meja</b> (mis. awalan "A", mulai 1, jumlah 10 → A1–A10).</li>
                    <li>Klik meja untuk mengubah nama, kapasitas, area, atau menghapusnya.</li></ol>
                    ${tip('Meja dengan kapasitas ≥ 6 ditampilkan lebih lebar di denah kasir agar mudah dikenali.')}`
                },
                {
                    title: 'Kategori & stasiun produksi', html: `
                    ${where('Back Office → Menu & Harga → tab "Kategori"')}
                    <p>Setiap kategori punya <b>stasiun produksi default</b>. Saat pesanan dikirim, item otomatis masuk ke tiket stasiun yang sesuai: Makanan → <b>Dapur</b>, Minuman → <b>Bar</b>.</p>
                    <ul><li>Daftar stasiun bisa diubah di <b>Pengaturan → Aturan Kasir → Stasiun produksi</b> (mis. Dapur, Bar, Pastry).</li>
                    <li>Menu tertentu bisa memakai stasiun berbeda dari kategorinya (mis. Croissant → Pastry).</li>
                    <li>Atur <b>urutan</b> dan <b>warna</b> kategori agar mudah dicari kasir.</li></ul>`
                },
                {
                    title: 'Grup modifier & varian', html: `
                    ${where('Back Office → Menu & Harga → tab "Grup Modifier / Varian"')}
                    <p>Satu grup bisa dipakai banyak menu. Aturannya diatur dengan <b>minimal</b> dan <b>maksimal pilih</b>:</p>
                    ${table(['Jenis', 'Min', 'Maks', 'Contoh'], [
                        ['Varian wajib (pilih satu)', '1', '1', 'Ukuran: Regular / Large (+6.000); Suhu: Hot / Ice'],
                        ['Pilihan wajib', '1', '1', 'Level Pedas: Tidak / Sedang / Pedas / Extra (+2.000)'],
                        ['Opsional satu', '0', '1', 'Gula: Normal / Less / No Sugar'],
                        ['Tambahan (banyak)', '0', '3', 'Topping: Telur +5.000, Keju +6.000, Kerupuk +3.000']
                    ])}
                    <p>Setiap pilihan bisa diberi <b>harga tambahan</b> dan <b>pemakaian bahan</b> (mis. Extra Shot memakai 18 gr kopi) agar stok ikut terpotong.</p>`
                },
                {
                    title: 'Membuat menu', html: `
                    ${where('Back Office → Menu & Harga → tab "Menu" → "Menu baru"')}
                    <ol>
                        <li>Isi <b>nama</b>, <b>kategori</b>, <b>harga dasar</b>, SKU (opsional).</li>
                        <li>Pilih <b>stasiun produksi</b> (atau ikuti kategori).</li>
                        <li>Centang <b>grup modifier/varian</b> yang berlaku.</li>
                        <li>Unggah <b>foto</b> (otomatis dikompres ke WebP agar ringan).</li>
                        <li>Isi <b>resep</b> (bahan & takaran per porsi) jika memakai inventori.</li>
                        <li>Centang <b>Kena pajak</b> (matikan untuk barang titipan yang tidak kena pajak) dan <b>Aktif dijual</b>.</li>
                    </ol>
                    ${tip('Menonaktifkan menu tidak menghapus riwayat penjualan. Gunakan "Nonaktifkan" daripada membuat ulang menu.')}`
                },
                {
                    title: 'Impor banyak menu & varian dari Excel', html: `
                    ${where('Back Office → Menu & Harga → tab "Menu" → "Impor Excel"')}
                    <ol>
                        <li>Klik <b>Unduh template Excel</b>. Berkas berisi sheet <b>Menu</b> (diisi) dan <b>Petunjuk</b>.</li>
                        <li>Isi satu baris per menu: <b>Nama</b> & <b>Harga</b> wajib (angka saja, contoh 25000). <b>Kategori</b>, <b>Stasiun</b>, dan <b>Pajak</b> (ya/tidak) bisa dipilih dari daftar di sel; kategori baru boleh diketik.</li>
                        <li><b>Varian (opsional)</b> di sheet <b>Varian</b>: satu baris = satu pilihan, nama <b>Grup</b> ditulis di setiap barisnya. Contoh grup <i>Level Pedas</i>: Tidak pedas / Sedang / Pedas; grup <i>Topping</i>: Keju 4000, Telur 5000.
                            <br><b>Harga tambahan</b> = tambahan harga pilihan (0 bila gratis). <b>Min pilih</b> 1 = wajib dipilih, 0 = boleh dilewati. <b>Maks pilih</b> 1 = hanya satu (level, ukuran), lebih dari 1 = boleh beberapa (topping). Min/Maks cukup di baris pertama grup.</li>
                        <li>Hubungkan varian ke menu: di sheet Menu kolom <b>Varian</b>, tulis nama grup dipisah koma, mis. <code>Level Pedas, Topping</code>.</li>
                        <li>Simpan (tetap .xlsx), lalu klik <b>Pilih berkas Excel/CSV</b>.</li>
                        <li>Periksa <b>pratinjau</b>: menu & grup varian baru/diperbarui, kategori baru, dan baris bermasalah (lengkap dengan nama sheet & nomor barisnya di Excel). Perbaiki bila ada, lalu klik <b>Simpan</b>.</li>
                    </ol>
                    ${table(['Aturan', 'Keterangan'], [
                        ['Menu sudah ada', 'SKU sama (atau nama sama bila SKU kosong) → <b>diperbarui</b>, tidak dobel'],
                        ['Grup varian sudah ada', 'Nama grup sama → pilihannya diganti persis seperti isi sheet Varian (pilihan yang tidak ditulis dihapus). Pilihan bernama sama tetap dikenali kasir & resepnya tetap'],
                        ['Kolom kosong', 'Tidak menghapus data lama (mis. deskripsi atau varian menu lama tetap)'],
                        ['Batas', 'Maks. 1000 menu & 200 grup varian (40 pilihan per grup) per impor; berkas maks. 5 MB'],
                        ['Setelah impor', 'Atur resep, foto, dan harga per outlet/channel di Back Office']
                    ])}
                    ${tip('Ingin mengubah harga banyak menu sekaligus? Klik <b>Unduh menu saat ini</b>, ubah harganya di Excel, lalu impor kembali. Berkas CSV juga masih diterima.')}`
                },
                {
                    title: 'Harga per outlet & per channel', html: `
                    ${where('Back Office → Menu & Harga → tab "Harga per Outlet"')}
                    <p>Pilih outlet, lalu isi harga khusus outlet tersebut (kosongkan = pakai harga dasar). Matikan <b>Dijual</b> jika menu tidak tersedia di outlet itu.</p>
                    ${where('Back Office → Menu & Harga → tab "Harga per Channel"')}
                    <p>Untuk GoFood/GrabFood/ShopeeFood: harga otomatis dinaikkan sesuai <b>markup %</b> channel (diatur di Pengaturan → Channel). Isi <b>harga khusus</b> jika ingin harga tertentu.</p>
                    <p>Urutan penentuan harga di kasir: <b>harga channel khusus</b> → <b>markup channel</b> dari harga outlet → <b>harga outlet</b> → <b>harga dasar</b>.</p>
                    ${tip('Komisi channel (mis. GoFood 20%) dicatat terpisah, sehingga laporan menunjukkan penjualan neto yang benar-benar Anda terima.')}`
                },
                {
                    title: 'Staff, PIN & akun manager', html: `
                    ${where('Back Office → Staff & Akses → tab "Staff Outlet (PIN)"')}
                    <ol><li>Klik <b>+ Staff</b>, isi nama dan pilih peran (Kasir, Waiter, Manager, Dapur).</li>
                    <li>Buat PIN 4–6 digit (<b>manager wajib 6 digit</b>) dan pilih outlet tempat staff bisa login.</li>
                    <li>Opsional: centang <b>Atur hak akses manual</b> untuk menambah/mengurangi izin tertentu.</li></ol>
                    ${danger('Jangan pernah membagikan PIN manager ke kasir. PIN manager dipakai untuk menyetujui void, diskon besar, dan refund — semuanya tercatat di Audit atas nama manager.')}
                    <p>PIN yang salah 5 kali akan <b>terkunci 15 menit</b>. Staff yang keluar kerja cukup dinonaktifkan (jangan dihapus) agar riwayatnya tetap ada.</p>
                    ${where('Back Office → Staff & Akses → tab "Akun Manajer (email)"')}
                    <p>Buat akun email untuk manager area/outlet yang perlu melihat laporan dari luar outlet. Pilih outlet yang boleh diakses. Sistem memberi <b>password sementara</b> yang harus diganti saat login pertama.</p>`
                },
                {
                    title: 'Memasangkan tablet (pairing)', html: `
                    ${where('Back Office → Perangkat → "Pasangkan perangkat"')}
                    <ol><li>Pilih outlet, jenis (<b>Kasir</b> atau <b>Layar dapur</b>), beri nama (mis. Kasir-01).</li>
                    <li>Muncul <b>kode 6 digit</b> yang berlaku <b>15 menit</b> dan hanya bisa dipakai sekali.</li>
                    <li>Di tablet, buka alamat aplikasi di Chrome → tab <b>Perangkat Outlet</b> → masukkan kode → <b>Pasangkan</b>.</li></ol>
                    ${sim('pairing', 'Pairing perangkat')}
                    ${warn('Tablet hilang/rusak? Segera klik <b>Cabut</b> di daftar perangkat. Tablet tersebut langsung keluar dan tidak bisa mengakses data lagi.')}`
                },
                {
                    title: 'Channel, metode bayar & aturan kasir', html: `
                    ${where('Back Office → Pengaturan')}
                    <ul><li><b>Channel penjualan</b>: aktifkan/nonaktifkan, ubah nama, markup harga, dan komisi. Bisa menambah channel baru (mis. Maxim Food).</li>
                    <li><b>Metode pembayaran</b>: Tunai, QRIS, Debit, Kredit, Transfer, e-wallet, Kompliment, Piutang (bawaan nonaktif). <b>Kompliment</b> = diberikan gratis: tidak dihitung pendapatan dan tidak bisa diretur menjadi uang. Tambahkan metode baru (mis. DANA, EDC Mandiri) dan tandai Tunai/Non-tunai.</li>
                    <li><b>Batas diskon tanpa persetujuan</b>: diskon manual di atas persen ini butuh PIN manager (default 10%). Diskon nominal (Rp) dihitung setara persen dari subtotal. Outlet tanpa manager: naikkan batasnya, atau beri kasir senior hak <b>Diskon</b> di Staff & Akses.</li>
                    <li><b>Poin pelanggan</b>: aktifkan dan atur 1 poin setiap belanja Rp berapa.</li>
                    <li><b>Backup</b>: unduh seluruh data usaha (JSON) secara berkala.</li></ul>`
                }
            ],
            quiz: [
                { q: 'Siapa yang membuat outlet baru?', o: ['Admin', 'Pemilik', 'Manager'], a: 0, e: 'Outlet baru dibuat admin di Superadmin → usaha → Outlet; pemilik melengkapi pengaturannya.' },
                { q: 'Grup "Ukuran: Regular/Large" sebaiknya diatur dengan…', o: ['Min 0, Maks 3', 'Min 1, Maks 1', 'Min 0, Maks 1'], a: 1, e: 'Varian wajib pilih satu = minimal 1, maksimal 1.' },
                { q: 'Kode pairing perangkat berlaku…', o: ['Selamanya', '15 menit dan sekali pakai', '1 hari'], a: 1, e: 'Kode pairing berlaku 15 menit dan hanya untuk satu perangkat.' },
                { q: 'Harga menu Rp 40.000, service 5%, PBJT 10% termasuk service, order dine-in. Total yang ditagih?', o: ['Rp 44.000', 'Rp 46.200', 'Rp 46.000'], a: 1, e: '40.000 + service 2.000 = 42.000; pajak 10% × 42.000 = 4.200; total 46.200.' }
            ]
        },

        // ---------------------------------------------------------------------------------
        {
            id: 'reports', icon: 'fa-chart-line', title: 'Dashboard & laporan', roles: ['owner', 'manager'], minutes: 12,
            desc: 'Memantau semua outlet secara realtime, membaca laporan, dan mencegah kecurangan.',
            lessons: [
                {
                    title: 'Dashboard pusat (semua outlet)', html: `
                    ${where('Back Office → Dashboard')}
                    <ul><li><b>Pilih outlet</b> di kiri atas: "Semua Outlet" atau centang outlet tertentu.</li>
                    <li><b>Pilih periode</b>: Hari ini, Kemarin, 7 hari, 30 hari, Bulan ini, Bulan lalu, atau tanggal sendiri.</li>
                    <li><b>KPI</b>: Penjualan, Transaksi, Rata-rata per transaksi, Tamu, Order terbuka — lengkap dengan perbandingan periode sebelumnya (persentase naik/turun). Tombol <b><i class="fas fa-percent"></i> Bandingkan</b> di samping pilihan tanggal menampilkan/menyembunyikan persentase itu; bawaannya mati (persentase disembunyikan) dan pilihan diingat di perangkat/browser masing-masing.</li>
                    <li><b>Chart Penjualan per Jam/Hari</b>: pilih tampilan <b>Batang</b> (bertumpuk per outlet — tinggi batang = total semua outlet), <b>Garis</b> (tren tiap outlet) atau <b>Area</b> (tiap outlet diukur dari nol, tidak ditumpuk — outlet dengan penjualan lebih besar selalu lebih tinggi) lewat tombol di pojok kanan chart; pilihan diingat per perangkat. Arahkan kursor ke chart untuk melihat nilai tiap outlet beserta <b>Total</b>-nya.</li>
                    <li><b>Chart di laporan</b> (Laporan Penjualan → Harian, Bulanan, Perbandingan; Keuangan Departemen → Penjualan per Departemen) juga punya tombol <b>Batang / Garis / Area</b> yang sama, masing-masing diingat per perangkat. Chart donat (Channel Penjualan, Kategori) tetap donat.</li>
                    <li><b>Buka/minimalkan chart</b>: klik judul chart. Chart di laporan dan Keuangan Departemen awalnya tertutup agar tabel langsung terlihat; chart Dashboard awalnya terbuka. Pilihan diingat per perangkat.</li>
                    <li><b>Grafik</b> per jam (1 hari) atau per hari (beberapa hari), ditumpuk per outlet; grafik channel penjualan.</li>
                    <li><b>Performa & status outlet</b>: penjualan, kontribusi, perangkat online, shift buka, kasir aktif, transaksi terakhir. Klik baris untuk fokus ke outlet itu.</li>
                    <li><b>Transaksi terbaru</b> masuk otomatis (badge <b>Live</b>), baris hijau = baru saja.</li>
                    <li><b>Perlu perhatian</b> (kotak kuning di atas, hanya muncul bila ada): <b>shift yang lupa ditutup</b> dari hari lalu (tombol Tutup shift — isi uang fisik di laci), <b>order terbuka dari hari lalu</b> (klik nomornya → bayar di kasir atau Batalkan order), dan <b>hari yang belum ditutup</b> (tombol Tutup hari / <b>Tutup semua berurutan</b> dari yang terlama, lalu cetak Z-report). Selesaikan shift & order lama dulu, baru tutup hari.</li></ul>
                    ${tip('Ikon <i class="fas fa-wifi"></i> di samping nomor order artinya transaksi dibuat saat tablet offline dan disinkronkan belakangan.')}`
                },
                {
                    title: 'Transaksi, detail & refund', html: `
                    ${where('Back Office → Transaksi')}
                    <ul><li>Cari berdasarkan nomor order, meja, atau nama pelanggan; filter <b>status</b>, <b>channel</b>, dan <b>metode pembayaran</b> (mis. hanya QRIS untuk dicocokkan dengan mutasi bank).</li>
                    <li>Kolom: waktu, no. order, outlet, channel, meja/pelanggan, kasir, pembayaran, promo/catatan, status, diskon, total, <b>dibayar</b>, <b>kembalian</b>. Daftar dibagi per halaman (◀ ▶ di bawah tabel).</li>
                    <li>Klik baris untuk melihat <b>detail</b>: item, modifier, void (dicoret + alasan), diskon, pajak, pembayaran, kembalian.</li>
                    <li><b>Cetak</b> salinan struk atau <b>Refund</b> (wajib alasan). Refund tercatat di laporan & audit. Bahan makanan yang sudah terpakai tetap menjadi beban Laba-Rugi Kafe.</li>
                    <li><b>Export Excel</b> mengunduh <u>semua</u> transaksi sesuai filter (bukan hanya halaman yang tampil), lengkap dengan subtotal, service, pajak, dan baris TOTAL.</li></ul>
                    ${tip('Tombol <b>◀ ▶</b> di samping pilihan periode menggeser periode: Hari ini → kemarin, Bulan ini → bulan lalu, 7 hari → 7 hari sebelumnya.')}`
                },
                {
                    title: 'Membaca laporan', html: `
                    ${where('Back Office → Laporan')}
                    <p>Laporan dikelompokkan menjadi 4 grup: <b>Penjualan</b>, <b>Produk</b>, <b>Kasir & Kas</b>, dan <b>Kontrol</b>. Pilih grup, lalu pilih tab di bawahnya.</p>
                    <p>Di grup <b>Produk</b> ada tombol <b>Semua / Kafe / Buku &amp; ATK</b>. Saat Buku &amp; ATK dipilih, tab yang hanya untuk kafe (Modifier & Varian, Menu Tidak Terjual, HPP & Margin) disembunyikan. Detail per penerbit, pengarang, supplier, dan stok lambat ada di menu <b>Laporan Buku</b>.</p>
                    ${table(['Grup → Tab', 'Isi', 'Dipakai untuk'], [
                        ['Penjualan → Harian', 'Transaksi, tamu, kotor, diskon, bersih, service, pajak, pembulatan, total, komisi, HPP, refund per tanggal + grafik', 'Rekap harian'],
                        ['Penjualan → Bulanan', 'Ringkasan 12 bulan dalam setahun (termasuk pajak per bulan), rata-rata per transaksi, dibandingkan tahun lalu (% pertumbuhan), plus rincian per outlet', 'Rekap bulanan & tahunan'],
                        ['Penjualan → Perbandingan', 'Bulan × outlet berdampingan + tahun lalu, grafik garis; ukuran bisa total, bersih, transaksi, tamu, atau rata-rata/trx', 'Membandingkan cabang'],
                        ['Penjualan → Pembayaran & Channel', 'Nominal & porsi per metode bayar; channel + komisi + neto', 'Rekonsiliasi QRIS/EDC & ojol'],
                        ['Penjualan → Pajak & Service', 'DPP, service, PBJT per hari atau per bulan', 'Lapor pajak daerah'],
                        ['Produk → Rekap Produk', 'Qty terjual, penjualan, HPP, margin per menu dan judul buku. <b>Klik judul kolom</b> untuk mengurutkan; pilih <b>Kategori</b> untuk menampilkan satu kategori saja. Total dan Excel mengikuti saringan', 'Menu & buku terlaris'],
                        ['Produk → Kategori', 'Jumlah produk, produk terjual (%), penjualan (%), HPP, margin per kategori + grafik. Bisa diurutkan dan disaring; persentase dihitung dari kategori yang tampil', 'Kontribusi kategori'],
                        ['Produk → Item Terjual', 'Setiap item per order: waktu pesan, selesai dapur, <b>durasi</b>, terlambat/tidak, channel, varian, catatan, harga, qty, diretur, diskon. Total sudah dikurangi retur', 'Detail penjualan & kecepatan dapur'],
                        ['Produk → Item Dibatalkan', 'Item void & order batal: alasan, siapa, sudah ke dapur atau belum', 'Anti-fraud & bahan terbuang'],
                        ['Produk → Modifier & Varian', 'Topping/level/ukuran yang dipilih + pendapatan tambahan', 'Upselling & stok topping'],
                        ['Produk → Menu Tidak Terjual', 'Menu aktif yang tidak laku + kapan terakhir terjual', 'Merampingkan menu'],
                        ['Produk → HPP & Margin', 'Biaya resep vs harga jual', 'Menetapkan harga'],
                        ['Kasir & Kas → Kasir', 'Transaksi, total, diskon, void, batal, refund per staff', 'Evaluasi & anti-fraud'],
                        ['Kasir & Kas → Shift', 'Modal, penjualan, kas seharusnya vs aktual, selisih', 'Kontrol uang tunai'],
                        ['Kasir & Kas → Tutup Hari', 'Z-report per outlet per hari', 'Arsip penutupan'],
                        ['Kontrol → Audit', 'Void, refund, diskon, buka laci, selisih kas, harga offline', 'Investigasi']
                    ])}
                    <p>Semua tab memakai filter outlet & tanggal di header (kecuali Bulanan & Perbandingan yang memakai pilihan <b>Tahun</b>) dan punya tombol <b>Export Excel</b>.</p>`
                },
                {
                    title: 'Item terjual & waktu dapur (terlambat)', html: `
                    ${where('Back Office → Laporan → Produk → Item Terjual')}
                    <ul><li>Satu baris = satu item dalam satu order. Kolom <b>Durasi</b> = sejak pesanan masuk dapur sampai ditandai selesai di Layar Dapur (KDS).</li>
                    <li>Baris <b>kuning / merah "terlambat"</b> = durasi melewati target stasiun dapur. Ringkasan di atas: rata-rata waktu dapur & berapa persen terlambat.</li>
                    <li>Filter: cari produk/no. order, <b>bagian</b> (Kafe atau Buku &amp; ATK), <b>kategori</b>, <b>menu</b>, <b>channel/harga</b>, dan status (hanya terjual atau semua termasuk batal & belum bayar).</li>
                    <li>Rentang maksimal <b>31 hari</b> per tampilan (detailnya sangat banyak). Untuk rekap lebih panjang gunakan Rekap Produk atau Bulanan.</li>
                    <li><b>Diretur</b> & <b>Nilai retur</b>: jumlah buku yang dikembalikan pelanggan dari baris itu. Qty dan Total di ringkasan sudah dikurangi retur.</li>
                    <li>Durasi hanya terisi bila outlet memakai Layar Dapur (KDS); tanpa KDS kolom durasi berisi "-".</li></ul>
                    ${where('Atur target: Back Office → Pengaturan → Target waktu dapur per stasiun (menit)')}
                    ${tip('Contoh: target Minuman 5 menit, Dapur 15 menit. Cek tab ini setelah jam ramai untuk melihat stasiun mana yang sering terlambat.')}`
                },
                {
                    title: 'Laporan bulanan & perbandingan outlet', html: `
                    ${where('Back Office → Laporan → Penjualan → Bulanan / Perbandingan')}
                    <ul><li><b>Bulanan</b>: 12 baris (Januari–Desember) berisi transaksi, tamu, kotor, diskon, bersih, service, pajak, total, komisi, HPP, refund, rata-rata per transaksi, total tahun lalu, dan <b>pertumbuhan %</b>. Di bawahnya rincian per outlet per bulan.</li>
                    <li><b>Perbandingan</b>: kolom per outlet berdampingan untuk setiap bulan + "Semua outlet" + tahun lalu. Ganti <b>Ukuran</b> untuk membandingkan jumlah transaksi, tamu, atau rata-rata per transaksi.</li>
                    <li>Pilih <b>Tahun</b> di atas tabel. Filter outlet di header tetap berlaku.</li>
                    <li>Pajak per bulan juga tersedia di Pajak & Service → "Per bulan".</li></ul>`
                },
                {
                    title: 'Export ke Excel', html: `
                    <p>Setiap laporan dan daftar transaksi punya tombol <b><i class="fas fa-file-excel"></i> Export Excel</b> yang menghasilkan berkas <b>.xlsx</b> rapi, siap dicetak:</p>
                    <ul><li>Judul, nama usaha, outlet, periode/tahun, filter yang dipakai, dan waktu dibuat di bagian atas.</li>
                    <li>Header berwarna, baris belang, kolom & header <b>dibekukan</b> saat menggulir, dan <b>filter</b> otomatis di setiap kolom.</li>
                    <li>Angka tersimpan sebagai angka (format Rupiah <code>#.##0</code>, persen, tanggal) sehingga bisa langsung dijumlah/dipivot.</li>
                    <li>Baris <b>TOTAL</b> memakai rumus SUBTOTAL — ikut berubah saat Anda memfilter kolom di Excel.</li>
                    <li>Laporan dengan dua tabel (mis. Pembayaran & Channel, Bulanan + Per Outlet) menjadi beberapa <b>sheet</b> dalam satu berkas.</li>
                    <li>Daftar Transaksi & Item Terjual mengekspor semua baris sesuai filter, bukan hanya halaman yang tampil.</li></ul>
                    ${tip('Berkas bisa dibuka di Microsoft Excel, Google Sheets (File → Impor), maupun WPS/LibreOffice.')}`
                },
                {
                    title: 'Tanda bahaya (anti-fraud)', html: `
                    <p>Periksa rutin hal-hal berikut di <b>Laporan → Kasir</b> dan <b>Laporan → Audit</b>:</p>
                    <ul><li>Satu kasir dengan <b>void</b> atau <b>batal order</b> jauh lebih banyak dari yang lain.</li>
                    <li><b>Buka laci</b> (no-sale) berulang tanpa alasan jelas.</li>
                    <li><b>Selisih kas</b> negatif berulang pada staff yang sama.</li>
                    <li><b>Diskon manual</b> besar di luar promo.</li>
                    <li><b>Selisih harga (offline)</b>: harga di tablet berbeda dari harga server saat offline — biasanya karena harga baru diubah; pastikan tablet tersinkron.</li>
                    <li><b>Cetak ulang bill</b> berkali-kali untuk meja yang sama.</li></ul>
                    <p class="text-sm text-stone-500">Kejadian dari tablet yang sempat offline tercatat pada <b>jam kejadian</b> (bukan saat sinkron); keterangan <i>disinkron …</i> menunjukkan kapan datanya masuk.</p>
                    ${tip('Void & diskon besar selalu mencatat siapa yang menyetujui. Pastikan PIN manager tidak diketahui kasir.')}`
                }
            ],
            quiz: [
                { q: 'Di mana melihat selisih uang laci per kasir?', o: ['Laporan → Shift', 'Menu & Harga', 'Perangkat'], a: 0, e: 'Laporan Shift menampilkan kas seharusnya, kas aktual, dan selisih.' },
                { q: 'Ikon wifi kecil di samping nomor order berarti…', o: ['Order dibayar via QRIS', 'Order dibuat saat tablet offline', 'Order dari GoFood'], a: 1, e: 'Transaksi offline disinkronkan belakangan dan ditandai ikon tersebut.' },
                { q: 'Laporan untuk pelaporan pajak daerah adalah…', o: ['Pajak & Service', 'Rekap Produk', 'Audit'], a: 0, e: 'Tab Pajak & Service berisi DPP, service, dan PBJT per hari atau per bulan.' },
                { q: 'Di mana melihat item yang terlambat keluar dari dapur?', o: ['Laporan → Produk → Item Terjual', 'Laporan → Shift', 'Pengaturan → Printer'], a: 0, e: 'Item Terjual menampilkan durasi dapur dan menandai item yang melewati target stasiun.' },
                { q: 'Untuk membandingkan penjualan antar cabang per bulan, gunakan…', o: ['Penjualan → Perbandingan', 'Produk → Kategori', 'Kontrol → Audit'], a: 0, e: 'Perbandingan menampilkan bulan × outlet berdampingan plus tahun lalu.' }
            ]
        },

        // ---------------------------------------------------------------------------------
        {
            id: 'pos-start', icon: 'fa-right-to-bracket', title: 'Kasir: memulai hari', roles: ['cashier', 'manager', 'waiter'], minutes: 8,
            desc: 'Login PIN, buka shift, dan memahami indikator di layar kasir.',
            lessons: [
                {
                    title: 'Login dengan PIN', html: `
                    <ol><li>Buka aplikasi ReLa POS di tablet kasir. Layar gelap <b>"Siapa yang bertugas?"</b> akan muncul.</li>
                    <li>Ketuk <b>nama Anda</b>, lalu masukkan PIN. PIN 6 digit otomatis masuk; PIN 4–5 digit tekan <kbd>✓</kbd>.</li>
                    <li>Jika PIN salah 5 kali, PIN terkunci 15 menit — minta bantuan manager.</li></ol>
                    ${sim('pin', 'Login PIN (nama: Rina, PIN: 1234)')}
                    ${tip('Saat internet putus, login PIN tetap bisa (diverifikasi di tablet). Setelah internet kembali, muncul banner kuning — ketuk dan masukkan PIN sekali lagi agar transaksi tersinkron.')}`
                },
                {
                    title: 'Membuka shift', html: `
                    <p>Setelah login, kasir diminta <b>membuka shift</b>. Hitung uang tunai di laci, lalu masukkan sebagai <b>modal awal</b>.</p>
                    <ul><li>Gunakan tombol cepat (Rp 200.000 / 300.000 / 500.000) atau ketik nominal.</li>
                    <li>Tombol <b>Nanti</b> boleh dipakai, tetapi pembayaran tidak bisa diterima sebelum shift dibuka.</li>
                    <li>Outlet tanpa hitung laci per kasir? Owner bisa mematikan <b>Wajib buka shift</b> di Back Office → Outlet → ubah outlet → bagian <b>Kasir</b>. Kasir lalu bisa langsung transaksi; penjualan tetap masuk laporan, tetapi transaksi tanpa shift tidak ikut rekap kas & selisih per kasir.</li>
                    <li>Satu tablet = satu shift terbuka. Ganti kasir di tengah hari? Tutup shift lama dulu, lalu kasir baru membuka shift sendiri.</li></ul>
                    ${sim('shiftopen', 'Buka shift dengan modal Rp 500.000')}`
                },
                {
                    title: 'Mengenal layar kasir', html: `
                    <p>Layar kasir punya 3 tab di atas:</p>
                    <ul><li><b><i class="fas fa-cash-register"></i> Kasir</b> — kategori (kiri), grid menu (tengah), keranjang (kanan).</li>
                    <li><b><i class="fas fa-chair"></i> Meja</b> — denah meja & status.</li>
                    <li><b><i class="fas fa-receipt"></i> Order</b> — order terbuka & riwayat transaksi hari ini (angka oranye = jumlah order terbuka).</li></ul>
                    <h3>Indikator di kanan atas</h3>
                    ${table(['Tampilan', 'Arti', 'Yang perlu dilakukan'], [
                        ['<span class="badge bg-emerald-50 text-emerald-700">● Online</span>', 'Terhubung & semua data terkirim', 'Tidak ada'],
                        ['<span class="badge bg-amber-50 text-amber-700">● Sinkron 3</span>', 'Sedang mengirim 3 data', 'Tunggu sebentar'],
                        ['<span class="badge bg-red-50 text-red-600">Offline · 5 tertunda</span>', 'Internet putus, 5 data tersimpan di tablet', 'Tetap layani pelanggan; jangan hapus data browser'],
                        ['<span class="badge bg-red-50 text-red-600">Printer error</span>', 'Gagal mencetak', 'Cek printer, ketuk badge untuk pengaturan'],
                        ['<span class="badge bg-stone-100">Shift 08.00</span>', 'Shift dibuka jam 08.00', 'Ketuk untuk kas masuk/keluar & tutup shift']
                    ])}
                    <h3>Menu nama Anda (kanan atas)</h3>
                    <p>Shift & kas · Riwayat transaksi · Menu habis hari ini · Tutup hari (manager) · Sinkronisasi · Pengaturan perangkat · <b>Kunci / ganti staff</b>.</p>
                    ${warn('Selalu <b>Kunci</b> layar saat meninggalkan kasir, agar orang lain tidak bertransaksi atas nama Anda.')}`
                }
            ],
            quiz: [
                { q: 'Badge "Offline · 5 tertunda" muncul. Apa yang Anda lakukan?', o: ['Berhenti melayani sampai internet kembali', 'Tetap melayani; data tersimpan dan terkirim otomatis', 'Hapus data browser lalu login ulang'], a: 1, e: 'Kasir tetap berjalan offline. Jangan pernah menghapus data browser selama ada data tertunda.' },
                { q: 'Kenapa harus membuka shift?', o: ['Agar menu muncul', 'Agar pembayaran bisa diterima dan uang laci bisa dicocokkan', 'Agar printer menyala'], a: 1, e: 'Shift mencatat modal dan semua uang tunai sehingga selisih kas bisa dihitung.' }
            ]
        },

        // ---------------------------------------------------------------------------------
        {
            id: 'pos-order', icon: 'fa-utensils', title: 'Kasir: membuat pesanan', roles: ['cashier', 'waiter', 'manager'], minutes: 15,
            desc: 'Channel, meja, menu, varian, catatan, kirim ke dapur, dan open bill.',
            lessons: [
                {
                    title: 'Pilih channel & meja', html: `
                    <ol><li>Di keranjang, pilih <b>channel</b>: Dine-in, Take Away, GoFood, GrabFood, dll.</li>
                    <li><b>Dine-in</b>: ketuk <b>Pilih meja</b> dan atur jumlah tamu dengan tombol − / +. Service charge otomatis berlaku.</li>
                    <li><b>Take away / online</b>: isi <b>nama pemesan atau nomor antrean</b> (mis. "GF-123 Andi").</li></ol>
                    ${tip('Channel hanya bisa diganti selama keranjang masih kosong, karena harga tiap channel bisa berbeda. Jika salah, batalkan order lalu buat baru.')}`
                },
                {
                    title: 'Menambah menu, varian & catatan', html: `
                    <ul><li>Ketuk kategori di kiri atau cari nama menu.</li>
                    <li>Menu tanpa pilihan langsung masuk keranjang. Ketuk lagi untuk menambah jumlah.</li>
                    <li>Menu dengan ikon <i class="fas fa-sliders text-stone-400"></i> membuka jendela pilihan: varian <span class="badge bg-red-50 text-red-600">Wajib</span> harus dipilih, tambahan <span class="badge bg-stone-100">Opsional</span> boleh dilewati.</li>
                    <li>Tulis <b>catatan item</b> (mis. "tanpa bawang", "es dipisah") — catatan tercetak tebal di tiket dapur.</li>
                    <li><b>Paket Promo</b> (label <span class="badge bg-brand-500 text-white">PAKET</span>, kategori Paket Promo): pilih isi yang ditanyakan, lalu Tambah. Isinya tampil di keranjang & struk, dan dikirim ke dapur/bar masing-masing. Paket hanya muncul pada jadwal & channel berlakunya.</li>
                    <li>Menu berlabel <span class="badge bg-red-500 text-white">HABIS</span> tidak bisa dipesan. Kasir/manager bisa menandai menu habis lewat menu nama → <b>Menu habis hari ini</b> (otomatis tersedia lagi besok).</li>
                    <li>Butuh item di luar menu? Tombol <b>Custom</b> untuk item dengan nama & harga bebas (tercatat di audit).</li></ul>
                    ${sim('order', 'Membuat pesanan dine-in')}`
                },
                {
                    title: 'Kirim ke dapur', html: `
                    <p>Item di keranjang berwarna <b class="text-brand-600">oranye "Baru"</b> belum diketahui dapur. Tekan <b>Kirim</b> untuk mengirimnya.</p>
                    <ul><li>Tiket otomatis dipecah per stasiun: makanan ke <b>Dapur</b>, minuman ke <b>Bar</b>.</li>
                    <li>Item berubah menjadi <b class="text-emerald-600">✓✓ Terkirim</b>.</li>
                    <li>Pesanan susulan untuk meja yang sama → tambah item → Kirim lagi. Tiket kedua ditandai <b>(tambahan)</b> di dapur.</li>
                    <li><b>Tahan item</b>: ketuk item baru → <b>Tahan (kirim nanti)</b>, mis. main course ditahan sampai appetizer habis. Lepas tahan lalu Kirim saat siap.</li>
                    <li>Jika langsung dibayar tanpa Kirim, item tetap dikirim ke dapur saat pembayaran.</li></ul>
                    ${warn('Sebelum dikirim, item bisa diubah/dihapus bebas. Setelah dikirim, perubahan harus lewat <b>void</b> (lihat modul Koreksi pesanan).')}`
                },
                {
                    title: 'Open bill & order terbuka', html: `
                    <ul><li>Order dine-in biasanya tetap <b>terbuka</b> sampai tamu minta bill.</li>
                    <li>Tombol <b>+ Baru</b> di keranjang memulai order lain; order sebelumnya tetap tersimpan.</li>
                    <li>Lihat semua order terbuka di tab <b>Order</b> atau di denah <b>Meja</b>. Ketuk untuk melanjutkan.</li>
                    <li>Order terbuka terlihat di <b>semua tablet</b> outlet yang sama (realtime), sehingga waiter & kasir bisa bekerja bersama.</li>
                    <li><b>Waiter</b> tidak punya tombol Bayar; tombolnya <b>Selesai</b> (mengirim item baru lalu kembali ke denah meja).</li></ul>`
                },
                {
                    title: 'Pelanggan & member', html: `
                    <ul><li>Ketuk kolom <b>Pelanggan</b> di keranjang.</li>
                    <li>Saat online: cari nama/no. HP member, atau <b>Daftarkan pelanggan baru</b> agar mendapat poin.</li>
                    <li>Saat offline: cukup ketik nama pemesan (pencarian member butuh internet).</li>
                    <li>Poin ditambahkan otomatis setelah pembayaran dan tertera di struk.</li></ul>`
                }
            ],
            quiz: [
                { q: 'Item berlabel "Baru" artinya…', o: ['Item belum dikirim ke dapur', 'Menu baru minggu ini', 'Item sudah dibayar'], a: 0, e: 'Item baru belum diterima dapur sampai Anda menekan Kirim.' },
                { q: 'Kopi dan nasi goreng dikirim bersamaan. Berapa tiket yang muncul di dapur?', o: ['1 tiket gabungan', '2 tiket (Bar & Dapur)', 'Tidak ada tiket'], a: 1, e: 'Tiket dipecah otomatis per stasiun produksi.' },
                { q: 'Pelanggan GoFood memesan, tetapi kasir memilih channel Dine-in dan sudah menambah item. Apa yang dilakukan?', o: ['Ganti channel di keranjang', 'Batalkan order lalu buat order baru dengan channel GoFood', 'Biarkan saja'], a: 1, e: 'Channel terkunci setelah ada item karena harganya berbeda; buat order baru.' }
            ]
        },

        // ---------------------------------------------------------------------------------
        {
            id: 'pos-pay', icon: 'fa-wallet', title: 'Kasir: pembayaran', roles: ['cashier', 'manager'], minutes: 12,
            desc: 'Tunai, QRIS, split payment, pembulatan, kembalian, struk, dan pre-bill.',
            lessons: [
                {
                    title: 'Alur pembayaran', html: `
                    <ol><li>Tekan <b>Bayar</b> di keranjang (atau di detail meja).</li>
                    <li><b>Promo otomatis</b> (mis. Happy Hour) langsung diterapkan jika syaratnya terpenuhi.</li>
                    <li>Pilih <b>metode</b>: Tunai, QRIS, Debit, dll.</li>
                    <li>Masukkan nominal dengan numpad, atau tombol cepat: <b>Uang pas</b>, 50.000, 100.000, …</li>
                    <li>Tekan <b>Selesaikan</b>. Layar menampilkan <b>kembalian</b> besar dan pratinjau struk.</li></ol>
                    ${tip('Untuk metode non-tunai, nominal otomatis terisi sisa tagihan. Ketikan pertama Anda <b>mengganti</b> nominal tersebut.')}`
                },
                {
                    title: 'Pembulatan tunai', html: `
                    <p>Pembulatan <b>mati secara default</b>. Nyalakan di Back Office → Outlet → Pengaturan → <b>Pembulatan tunai</b>, lalu pilih kelipatannya (Rp 100/500/1.000). Bila menyala, pembulatan (mis. ke Rp 100) <b>hanya</b> diterapkan untuk bagian yang dibayar tunai:</p>
                    <ul><li>Total Rp 103.950 bayar tunai → ditagih <b>Rp 104.000</b> (pembulatan +50).</li>
                    <li>Total Rp 103.950 bayar QRIS → ditagih <b>Rp 103.950</b> persis.</li>
                    <li>Split: QRIS 50.000 + sisa tunai → sisa Rp 53.950 dibulatkan menjadi Rp 54.000.</li></ul>
                    <p>Pembulatan tercetak di struk dan tercatat di laporan.</p>`
                },
                {
                    title: 'Split payment', html: `
                    <ol><li>Pilih metode pertama (mis. QRIS), ketik nominal, tekan <b>Split payment</b>.</li>
                    <li>Baris pembayaran muncul di kiri. Pilih metode berikutnya (mis. Tunai) untuk sisanya.</li>
                    <li>Tekan <b>Selesaikan</b> saat sisa = 0.</li></ol>
                    ${danger('Tunai tidak bisa ditambahkan jika pembayaran non-tunai sudah melunasi seluruh tagihan. Hapus baris yang salah dengan tanda ✕.')}
                    ${sim('pay', 'Pembayaran split')}`
                },
                {
                    title: 'Struk, WhatsApp & pre-bill', html: `
                    <ul><li>Dengan printer thermal tersambung, struk <b>tercetak otomatis</b> dan laci kas terbuka (jika ada pembayaran tunai).</li>
                    <li>Tombol <b>Cetak</b> untuk salinan, <b>WhatsApp</b> untuk mengirim struk teks ke pelanggan.</li>
                    <li><b>Pre-bill</b> (bill sementara untuk tamu dine-in): tab Meja → pilih meja → <b>Pre-bill</b>, atau keranjang → Lainnya → Cetak pre-bill. Meja berubah status menjadi <span class="badge bg-red-50 text-red-600">Minta bill</span>.</li>
                    <li>Lihat transaksi lama: menu nama → <b>Riwayat transaksi</b>, lalu <b>klik barisnya</b> untuk melihat isi, potongan, cara bayar, dan kasirnya. Dari situ bisa <b>Cetak ulang</b>, Retur, atau Refund. Tersedia 7 hari terakhir; struk yang lebih lama dicari dengan nomornya.</li></ul>`
                }
            ],
            quiz: [
                { q: 'Total Rp 103.950, pelanggan bayar QRIS. Berapa yang ditagih?', o: ['Rp 104.000', 'Rp 103.950', 'Rp 103.900'], a: 1, e: 'Pembulatan hanya untuk tunai; non-tunai ditagih persis.' },
                { q: 'Total Rp 48.400. QRIS Rp 20.000, sisanya tunai uang pas (pembulatan Rp 100). Berapa tunainya?', o: ['Rp 28.400', 'Rp 28.500', 'Rp 30.000'], a: 0, e: 'Sisa Rp 28.400 sudah kelipatan 100, jadi tidak ada pembulatan.' }
            ]
        },

        // ---------------------------------------------------------------------------------
        {
            id: 'pos-fix', icon: 'fa-pen-to-square', title: 'Koreksi pesanan', roles: ['cashier', 'waiter', 'manager'], minutes: 10,
            desc: 'Hapus vs void, persetujuan manager, diskon, batal order, refund.',
            lessons: [
                {
                    title: 'Hapus atau void?', html: `
                    ${table(['Status item', 'Cara koreksi', 'Butuh persetujuan?'], [
                        ['<span class="text-brand-600 font-semibold">Baru</span> (belum dikirim)', 'Tombol − / tempat sampah, atau ketuk item → Hapus / ubah catatan', 'Tidak'],
                        ['<span class="text-emerald-600 font-semibold">Terkirim</span> (sudah di dapur)', 'Ketuk item → <b>Void item</b> → jumlah & alasan', 'Ya — PIN manager (kecuali Anda manager)']
                    ])}
                    <p>Void sebagian: item 3× bisa di-void 1× saja. Item yang di-void tetap terlihat dicoret, dan tiket di dapur ditandai dibatalkan.</p>
                    ${sim('void', 'Void item yang sudah dikirim (PIN manager: 111111)')}`
                },
                {
                    title: 'Diskon', html: `
                    <ul><li>Ketuk <b>Diskon</b> di keranjang: pilih promo manual, diskon cepat (5/10/15/20%), atau isi persen/nominal sendiri.</li>
                    <li>Diskon di atas batas (default 10%) butuh <b>PIN manager</b>. Diskon nominal dihitung setara persen dari subtotal, mis. Rp 8.000 dari subtotal Rp 80.000 = 10% → tanpa PIN.</li>
                    <li>Jika item dikurangi setelah diskon nominal dipasang sehingga diskonnya melewati batas, pembayaran ditahan: atur ulang diskon atau minta persetujuan manager.</li>
                    <li>Diskon per item: ketuk item baru → <b>Diskon item</b>.</li>
                    <li>Hapus diskon dengan tombol <b>Hapus diskon</b>.</li></ul>`
                },
                {
                    title: 'Batalkan order', html: `
                    <ol><li>Keranjang → <b>Lainnya</b> → <b>Batalkan order</b>.</li>
                    <li>Isi alasan (wajib).</li>
                    <li>Jika sudah ada item terkirim, butuh PIN manager.</li></ol>
                    <p>Order batal tercatat di laporan Kasir dan Audit.</p>`
                },
                {
                    title: 'Refund', html: `
                    <ol><li>Menu nama → <b>Riwayat transaksi</b> → klik transaksinya → tombol <b>Refund</b> (hanya transaksi lunas; bisa juga dari Back Office → Transaksi).</li>
                    <li>Isi alasan, lalu persetujuan manager.</li>
                    <li>Kembalikan uang ke pelanggan. Jika dibayar tunai, refund mengurangi kas seharusnya di shift berjalan. Bagian yang dibayar voucher kembali ke saldo voucher; bagian <b>Kompliment</b> tidak ada uang yang dikembalikan.</li></ol>
                    ${warn('Refund hanya bisa dilakukan saat <b>online</b>.')}`
                }
            ],
            quiz: [
                { q: 'Item belum dikirim ke dapur dan pelanggan membatalkannya. Apa yang dilakukan?', o: ['Void dengan PIN manager', 'Hapus langsung dari keranjang', 'Refund'], a: 1, e: 'Item yang belum dikirim bisa dihapus tanpa persetujuan.' },
                { q: 'Kasir memberi diskon 20% (batas 10%). Apa yang terjadi?', o: ['Langsung diterapkan', 'Butuh PIN manager', 'Tidak bisa sama sekali'], a: 1, e: 'Diskon di atas batas butuh persetujuan manager dan tercatat di audit.' }
            ]
        },

        // ---------------------------------------------------------------------------------
        {
            id: 'tables', icon: 'fa-chair', title: 'Manajemen meja', roles: ['cashier', 'waiter', 'manager'], minutes: 8,
            desc: 'Status meja, buka meja, pindah, gabung, split bill, bersihkan meja.',
            lessons: [
                {
                    title: 'Arti warna meja', html: `
                    ${sim('tables', 'Kenali status meja')}`
                },
                {
                    title: 'Buka meja & tambah pesanan', html: `
                    <ol><li>Tab <b>Meja</b> → ketuk meja kosong → pilih <b>jumlah tamu</b>.</li>
                    <li>Layar kasir terbuka dengan meja & tamu terisi. Tambah menu → Kirim.</li>
                    <li>Pesanan susulan: ketuk meja → <b>Tambah</b>.</li></ol>
                    ${tip('Timer di kartu meja menunjukkan lama tamu duduk. Lebih dari 60 menit ditandai merah.')}`
                },
                {
                    title: 'Pindah, gabung, split bill', html: `
                    ${table(['Aksi', 'Kapan dipakai', 'Caranya'], [
                        ['<b>Pindah</b>', 'Tamu pindah ke meja lain', 'Meja → Pindah → pilih meja kosong'],
                        ['<b>Gabung</b>', 'Dua meja jadi satu tagihan', 'Meja tujuan → Gabung → pilih bill yang digabung'],
                        ['<b>Split</b>', 'Tamu bayar sendiri-sendiri', 'Meja → Split → pilih item & jumlah → bill baru langsung bisa dibayar']
                    ])}
                    ${warn('Pindah, gabung, dan split hanya bisa saat <b>online</b>, agar semua tablet melihat data yang sama.')}`
                },
                {
                    title: 'Setelah tamu pulang', html: `
                    <p>Setelah dibayar, meja berstatus <b>Perlu dibersihkan</b>. Setelah dibersihkan, ketuk meja → <b>Tandai sudah bersih</b>. Membuka order baru di meja tersebut juga otomatis menandainya bersih.</p>`
                }
            ],
            quiz: [
                { q: 'Meja berkedip merah artinya…', o: ['Tamu minta bill (pre-bill dicetak)', 'Meja rusak', 'Meja kosong'], a: 0, e: 'Status "Minta bill" muncul setelah pre-bill dicetak.' },
                { q: 'Dua keluarga di meja A3 ingin membayar sendiri-sendiri. Fitur yang dipakai?', o: ['Pindah meja', 'Gabung', 'Split bill'], a: 2, e: 'Split bill memindahkan item tertentu ke bill baru.' }
            ]
        },

        // ---------------------------------------------------------------------------------
        {
            id: 'shift', icon: 'fa-cash-register', title: 'Shift, kas & tutup hari', roles: ['cashier', 'manager'], minutes: 10,
            desc: 'Kas masuk/keluar, buka laci, X-report, tutup shift, Z-report.',
            lessons: [
                {
                    title: 'Kas masuk, kas keluar, buka laci', html: `
                    ${where('Badge Shift di kanan atas, atau menu nama → Shift & kas')}
                    <ul><li><b>Kas masuk</b>: menambah uang ke laci di luar penjualan (mis. tambahan uang kecil dari manager).</li>
                    <li><b>Kas keluar</b>: mengambil uang untuk keperluan operasional (mis. beli es batu) — wajib keterangan.</li>
                    <li><b>Buka laci</b> tanpa transaksi (mis. tukar uang): wajib alasan, tercatat di audit.</li>
                    <li><b>Cetak X-report</b>: ringkasan shift berjalan tanpa menutup shift.</li></ul>`
                },
                {
                    title: 'Tutup shift', html: `
                    <ol><li>Buka <b>Shift & kas</b> → <b>Tutup shift</b> (butuh online).</li>
                    <li>Hitung uang fisik di laci, ketik di <b>Kas aktual</b>.</li>
                    <li>Sistem membandingkan dengan <b>kas seharusnya</b> dan menampilkan <b>selisih</b>.</li>
                    <li>Cetak laporan shift; layar terkunci untuk kasir berikutnya.</li></ol>
                    <p><b>Kas seharusnya</b> = modal awal + penjualan tunai (setelah kembalian) + kas masuk − kas keluar − refund & retur tunai + DP/voucher yang diterima tunai − DP/voucher yang dikembalikan tunai.</p>
                    ${sim('shiftclose', 'Hitung kas seharusnya & selisih')}
                    ${tip('Order terbuka tidak harus dibayar sebelum tutup shift; order tersebut bisa dibayar di shift berikutnya.')}`
                },
                {
                    title: 'Tutup hari (Z-report)', html: `
                    ${where('Menu nama → Tutup hari (khusus manager)')}
                    <p>Syarat tutup hari:</p>
                    <ul><li>Tidak ada <b>order terbuka</b> untuk hari bisnis tersebut (atau hari sebelumnya).</li>
                    <li>Semua <b>shift pada hari itu (atau sebelumnya) sudah ditutup</b>. Shift hari berikutnya yang sudah dibuka tidak menghalangi — manager tetap bisa menutup hari kemarin yang terlambat.</li>
                    <li>Tablet <b>online</b>.</li></ul>
                    <p><b>Lupa tutup hari kemarin?</b> Di tablet: menu nama → <b>Tutup hari</b> → pilih hari yang terlewat (ditawarkan lebih dulu, urut dari yang terlama). Tablet juga menampilkan <b>banner kuning</b> bila ada shift/order lama atau hari yang belum ditutup. Dari Back Office: Dashboard → kotak <b>Perlu perhatian</b>.</p>
                    <p><b>Order / shift lama tertinggal</b> (mis. tablet rusak atau lupa ditutup berhari-hari): pesan tutup hari menyebut nomor order / nama kasirnya. Pemilik menyelesaikannya dari Back Office — <b>Transaksi</b> → status Terbuka → <b>Batalkan order</b>, dan <b>Laporan → Shift</b> → tutup shift dengan kas aktual. Setelah itu tutup hari bisa dilakukan berurutan untuk hari-hari yang tertunda.</p>
                    <p>Z-report berisi total transaksi, penjualan kotor/bersih, diskon, service, pajak, pembayaran per metode, menu terlaris, dan rekap shift. Tiket dapur yang tersisa otomatis dituntaskan.</p>`
                }
            ],
            quiz: [
                { q: 'Modal 500.000, penjualan tunai 300.000, kas keluar 20.000. Kas seharusnya?', o: ['Rp 780.000', 'Rp 800.000', 'Rp 820.000'], a: 0, e: '500.000 + 300.000 − 20.000 = 780.000.' },
                { q: 'Tutup hari gagal dengan pesan "Masih ada shift terbuka". Apa yang dilakukan?', o: ['Tutup semua shift dulu', 'Coba lagi besok', 'Cabut perangkat'], a: 0, e: 'Semua shift pada hari itu harus ditutup sebelum tutup hari (shift lama tertinggal bisa ditutup pemilik dari Laporan → Shift).' }
            ]
        },

        // ---------------------------------------------------------------------------------
        {
            id: 'kds', icon: 'fa-fire-burner', title: 'Layar dapur (KDS)', roles: ['kitchen', 'manager'], minutes: 8,
            desc: 'Membaca tiket, timer, Mulai/Siap, pesanan tambahan, riwayat.',
            lessons: [
                {
                    title: 'Memulai layar dapur', html: `
                    <ol><li>Pasangkan tablet sebagai <b>Layar dapur</b> (kode dari Back Office → Perangkat).</li>
                    <li>Setiap kali dibuka, ketuk layar <b>"Ketuk untuk mulai"</b> agar suara notifikasi aktif dan layar tetap menyala.</li>
                    <li>Pilih stasiun di atas: <b>Semua</b>, Dapur, Bar, atau Pastry. Pilihan diingat tablet.</li>
                    <li>Gunakan tombol <i class="fas fa-expand"></i> untuk layar penuh.</li></ol>
                    ${tip('Badge <b>Live</b> hijau berarti tiket baru akan muncul otomatis. Jika Offline, layar memuat ulang tiket setiap 30 detik setelah internet kembali.')}`
                },
                {
                    title: 'Membaca & menyelesaikan tiket', html: `
                    <ul><li>Judul tiket: <b>Meja A3</b> atau nomor order + nama pemesan (take away/online).</li>
                    <li>Warna header: <span class="badge bg-emerald-600 text-white">hijau</span> &lt; 10 menit, <span class="badge bg-amber-500 text-white">kuning</span> 10–20 menit, <span class="badge bg-red-600 text-white">merah berkedip</span> &gt; 20 menit.</li>
                    <li>Catatan pelanggan tampil <b class="text-amber-600">kuning</b> — baca sebelum memasak!</li>
                    <li>Ketuk item untuk mencentang yang sudah jadi.</li>
                    <li><b>Mulai</b> → tiket berstatus diproses; <b>Siap</b> → tiket hilang dari layar & kasir/waiter mendapat notifikasi "siap diantar".</li>
                    <li>Label <b>PESANAN TAMBAHAN</b> = pesanan susulan untuk meja yang sama.</li>
                    <li>Item yang di-void muncul di bawah tiket sebagai <b class="text-red-500">Dibatalkan</b> — jangan dibuat.</li>
                    <li><b>Riwayat</b>: tiket selesai 3 jam terakhir; <b>Panggil ulang</b> jika ditandai siap tidak sengaja.</li></ul>
                    ${sim('kds', 'Mengelola tiket dapur')}`
                },
                {
                    title: 'Printer dapur', html: `
                    <p>Jika dapur memakai printer (tanpa atau bersama layar):</p>
                    <ul><li><b>Di layar dapur</b>: ⚙️ → centang <b>Cetak otomatis setiap tiket baru</b> → sambungkan printer.</li>
                    <li><b>Di tablet kasir</b>: Pengaturan perangkat → Tiket dapur: <b>Cetak saat kirim dari perangkat ini</b> (berfungsi juga saat offline) atau <b>Cetak semua tiket outlet</b>.</li></ul>`
                }
            ],
            quiz: [
                { q: 'Tiket berwarna merah berkedip artinya…', o: ['Pesanan dibatalkan', 'Pesanan menunggu lebih dari 20 menit', 'Pesanan VIP'], a: 1, e: 'Merah berkedip menandakan tiket sudah lebih dari 20 menit.' },
                { q: 'Setelah membuka layar dapur, apa yang harus dilakukan agar suara notifikasi berbunyi?', o: ['Tidak perlu apa-apa', 'Ketuk layar "Ketuk untuk mulai"', 'Restart tablet'], a: 1, e: 'Browser mewajibkan satu ketukan sebelum suara boleh diputar.' }
            ]
        },

        // ---------------------------------------------------------------------------------
        {
            id: 'offline', icon: 'fa-wifi', title: 'Mode offline', roles: ['owner', 'manager', 'cashier', 'waiter'], minutes: 7,
            desc: 'Apa yang tetap berjalan saat internet putus dan apa yang harus dihindari.',
            lessons: [
                {
                    title: 'Yang tetap bisa & tidak bisa', html: `
                    ${table(['Tetap bisa saat offline', 'Butuh online'], [
                        ['Login PIN staff', 'Pindah / gabung / split meja'],
                        ['Buka shift, kas masuk/keluar', 'Tutup shift & tutup hari'],
                        ['Membuat order, varian, catatan, diskon', 'Refund'],
                        ['Kirim dapur (tiket dicetak jika printer diatur "cetak saat kirim")', 'Cari/daftar member pelanggan'],
                        ['Pembayaran semua metode & cetak struk', 'Tiket muncul di layar dapur perangkat lain'],
                        ['Void (PIN manager dicek di tablet)', 'Perubahan menu dari Back Office']
                    ])}
                    ${sim('offline', 'Offline lalu online kembali')}`
                },
                {
                    title: 'Aturan emas saat offline', html: `
                    ${danger('<b>JANGAN</b> menghapus data browser/Chrome, uninstall aplikasi, atau "Lepas pasangan perangkat" selama ada data <b>tertunda</b>. Data yang belum terkirim akan hilang.')}
                    <ul><li>Tablet yang offline tetap memakai menu & harga terakhir yang tersimpan. Jika harga diubah saat itu, selisihnya dicatat di Audit.</li>
                    <li>Saat internet kembali, data terkirim otomatis (lihat badge "Sinkron …"). Bisa dipaksa lewat menu nama → <b>Sinkronisasi</b> → <b>Sinkron sekarang</b>.</li>
                    <li>Jika login dilakukan saat offline, setelah online muncul <b>banner kuning</b> — ketuk & masukkan PIN lagi.</li>
                    <li>Transaksi offline ditandai ikon wifi di Back Office.</li></ul>`
                }
            ],
            quiz: [
                { q: 'Ada 7 data tertunda dan tablet lambat. Bolehkah menghapus data browser?', o: ['Boleh', 'Tidak boleh — 7 transaksi akan hilang', 'Boleh jika sudah tutup shift'], a: 1, e: 'Data tertunda hanya ada di tablet itu sampai terkirim.' },
                { q: 'Saat offline, fitur mana yang TIDAK bisa dipakai?', o: ['Pembayaran tunai', 'Split bill', 'Kirim dapur'], a: 1, e: 'Pindah, gabung, dan split meja butuh online.' }
            ]
        },

        // ---------------------------------------------------------------------------------
        {
            id: 'printer', icon: 'fa-print', title: 'Printer & tablet', roles: ['owner', 'manager', 'cashier'], minutes: 10,
            desc: 'Menyambungkan printer Bluetooth, laci kas, dan mengatasi masalah cetak.',
            lessons: [
                {
                    title: 'Menyambungkan printer Bluetooth', html: `
                    <ol><li>Nyalakan printer. Di <b>Pengaturan Android → Bluetooth</b>, pasangkan printer (PIN biasanya <kbd>0000</kbd> atau <kbd>1234</kbd>).</li>
                    <li>Di kasir: menu nama → <b>Pengaturan perangkat</b>.</li>
                    <li>Pilih cara cetak <b>Bluetooth / USB (Web Serial)</b> → tekan <b>Pilih printer (Serial)</b> → pilih nama printer → izinkan.</li>
                    <li>Atur <b>lebar kertas</b> (58 / 80 mm), centang <b>Cetak struk otomatis</b> dan <b>Buka laci kas</b>.</li>
                    <li>Tekan <b>Tes cetak</b>.</li></ol>
                    ${table(['Cara cetak', 'Kapan dipakai'], [
                        ['<b>Web Serial</b> (disarankan)', 'Printer thermal Bluetooth biasa di Chrome Android ≥ 138'],
                        ['<b>Bluetooth BLE</b>', 'Printer khusus BLE (tertulis "BLE" di spesifikasi)'],
                        ['<b>RawBT</b>', 'Chrome lama / printer bermasalah; pasang aplikasi RawBT dari Play Store'],
                        ['<b>Print browser</b>', 'Laptop/PC dengan printer terinstal; muncul dialog print setiap kali']
                    ])}`
                },
                {
                    title: 'Masalah cetak & solusinya', html: `
                    ${table(['Masalah', 'Solusi'], [
                        ['Badge "Printer error"', 'Cek printer menyala & kertas ada, lalu Pengaturan perangkat → Cetak ulang (job yang gagal tidak hilang)'],
                        ['Tombol Pilih printer tidak bisa ditekan', 'Browser tidak mendukung Web Serial: perbarui Chrome atau pakai RawBT'],
                        ['Printer tidak muncul di daftar', 'Pastikan sudah dipasangkan di Bluetooth Android & tidak sedang tersambung ke HP/aplikasi lain'],
                        ['Huruf kacau / terpotong', 'Sesuaikan lebar kertas 58/80 mm'],
                        ['Struk keluar tapi laci tidak terbuka', 'Centang "Buka laci kas"; pastikan kabel laci ke printer (RJ11)'],
                        ['Satu printer dipakai 2 tablet', 'Tidak bisa; satu printer Bluetooth hanya untuk satu tablet']
                    ])}
                    ${tip('Tablet kasir sebaiknya selalu dicas dan layar tidak mati otomatis. Aplikasi menjaga layar tetap menyala selama terbuka.')}`
                }
            ],
            quiz: [
                { q: 'Cara cetak yang disarankan untuk printer thermal Bluetooth biasa di Chrome Android terbaru?', o: ['Print browser', 'Web Serial', 'Email'], a: 1, e: 'Web Serial mendukung Bluetooth Classic yang dipakai mayoritas printer thermal.' }
            ]
        },

        // ---------------------------------------------------------------------------------
        {
            id: 'books', icon: 'fa-book', title: 'Toko Buku: katalog & stok', roles: ['owner', 'manager'], minutes: 15,
            desc: 'Katalog 10.000+ judul, impor Excel, ISBN, label barcode, PO & penerimaan, transfer, opname, konsinyasi.',
            lessons: [
                {
                    title: 'Departemen per outlet', html: `
                    ${where('Back Office → Outlet → Pengaturan → Departemen yang dijual')}
                    <ul><li><b>Toko buku & ritel</b>: buku dan ATK/merchandise (stok per eksemplar, barcode).</li>
                    <li><b>Kafe</b>: menu makanan/minuman, dapur/bar, meja.</li>
                    <li>Outlet gabungan bisa menjual keduanya dalam <b>satu bill</b>; laporan & laba-rugi tetap terpisah per departemen. Cabang khusus buku cukup mencentang Toko buku saja.</li></ul>
                    ${tip('Buku umumnya bebas pajak. Isi pajak ritel (mis. PPN 11%) hanya untuk ATK/merchandise yang ditandai "kena pajak". Pajak & service kafe tidak pernah dikenakan ke buku.')}`
                },
                {
                    title: 'Katalog, ISBN & impor Excel', html: `
                    ${where('Back Office → Katalog Buku')}
                    <ul><li><b>Judul baru</b>: ketik/scan ISBN lalu <b>Isi dari ISBN</b> — judul, pengarang, penerbit diambil otomatis dari Open Library, Perpusnas ISBN, dan OneSearch Indonesia (Google Books bila kunci API diisi). Periksa kembali hasilnya sebelum menyimpan — data katalog sesekali keliru.</li>
                    <li>Barang tanpa barcode (ATK, merchandise) mendapat <b>kode internal otomatis</b> (awalan 20) — cetak labelnya.</li>
                    <li><b>Impor Excel</b>: unduh template, isi ribuan baris, pilih outlet untuk stok awal. Sistem memeriksa dulu semua baris; tidak ada yang tersimpan bila masih ada kesalahan. Baris dicocokkan lewat barcode/ISBN/SKU; barang tanpa kode dicocokkan dengan nama yang sama persis, sehingga impor stok untuk cabang lain tidak membuat produk ganda.</li>
                    <li><b>Harga coret</b>: isi harga coret di judul, atau buat <b>Promo Harga</b> per penerbit/kategori/pengarang/supplier (mis. diskon 20% Penerbit X selama pameran).</li>
                    <li><b>Cetak label</b>: centang judul → label barcode A4 (3×8) atau roll thermal 50×30 mm.</li></ul>`
                },
                {
                    title: 'Pembelian, transfer & opname', html: `
                    ${where('Back Office → Stok & Pembelian')}
                    <p>Tab Supplier di sini berisi pemasok <b>toko buku</b>. Pemasok bahan kafe ada di <b>Bahan Baku Kafe → Supplier</b>. Yang memasok keduanya: pilih <b>Dipakai untuk → Toko buku &amp; bahan kafe</b>.</p>
                    <p>Tentukan dulu <b>jenis supplier</b> di tab <b>Supplier</b> → Tambah/Ubah → <b>Jenis supplier</b>:</p>
                    ${table(['Jenis', 'Dipakai untuk'], [
                        ['<b>Beli putus</b>', 'Barang dibeli toko: masuk hutang & HPP. Hanya muncul di PO/penerimaan beli putus.'],
                        ['<b>Konsinyasi (penitip)</b>', 'Barang titipan: tanpa hutang, dibayar setelah laku lewat settlement. Isi skema bagi hasilnya di form yang sama.'],
                        ['<b>Keduanya</b>', 'Supplier yang menjual putus sekaligus menitipkan judul lain.']
                    ])}
                    <p>Pilihan supplier di PO, penerimaan, dan form judul otomatis menyesuaikan jenis barang — supplier beli putus tidak bisa dipakai untuk titipan, dan sebaliknya.</p>
                    ${table(['Tab', 'Fungsi'], [
                        ['<b>Pembelian (PO)</b>', 'Pesanan ke supplier. Tombol "Isi dari saran pemesanan ulang" mengisi judul yang perlu dipesan.'],
                        ['<b>Penerimaan</b>', 'Terima dari PO (boleh sebagian) atau langsung. Beli putus → HPP rata-rata & hutang dengan jatuh tempo. Titipan → stok masuk tanpa hutang.'],
                        ['<b>Judul belum terdaftar</b>', 'Tidak perlu keluar dari PO/penerimaan. Scan kodenya, form <b>Judul baru</b> langsung terbuka; isi harga jual dan harga beli (atau diskon supplier), lalu <b>Daftarkan &amp; tambah ke baris</b>. ISBN yang salah cetak tetap bisa dipakai sebagai barcode.'],
                        ['<b>Faktur banyak judul</b>', 'Klik <b>Tempel / impor faktur Excel</b>, tempel tabel beserta judul kolomnya (Judul/ISBN, Jumlah, Harga jual, Harga beli atau Diskon %), lalu <b>Periksa</b>. Judul baru didaftarkan sekaligus; data judul lama tidak ditimpa.'],
                        ['<b>Transfer</b>', 'Kirim ke cabang lain: stok asal berkurang (Dikirim); cabang tujuan menekan Terima dan mengisi jumlah yang datang.'],
                        ['<b>Opname</b>', 'Per rak/kategori: scan setiap eksemplar, lalu Posting. Selisih tercatat di kartu stok & Laba-Rugi Buku.'],
                        ['<b>Penyesuaian</b>', 'Rusak, hilang, sampel, koreksi (jumlah negatif untuk mengurangi).'],
                        ['<b>Retur Supplier</b>', 'Barang beli putus → nota kredit (mengurangi hutang); titipan dikembalikan tanpa nilai.'],
                        ['<b>Hutang</b>', 'Saldo per supplier & jatuh tempo; tandai lunas per dokumen.']
                    ])}
                    ${warn('Penjualan saat tablet offline tetap diterima walau stok ternyata habis. Cek Laporan Buku → Konflik Stok, lalu koreksi dengan opname.')}`
                },
                {
                    title: 'Konsinyasi (buku titipan)', html: `
                    ${where('Back Office → Konsinyasi')}
                    <p><b>Konsinyasi = buku titipan.</b> Buku tetap milik penitip (penulis, penerbit kecil, komunitas). Toko tidak membayar di depan dan <b>tidak ada hutang</b> saat buku datang; toko membayar penitip <b>setelah buku laku</b>, sesuai kesepakatan bagi hasil.</p>
                    <h4 class="font-bold mt-4 mb-1">Alur</h4>
                    <ol class="list-decimal pl-5 space-y-1">
                        <li><b>Buku datang</b> — Stok & Pembelian → <i>Penerimaan</i>, kepemilikan <b>Konsinyasi</b>, pilih penitip. Stok bertambah, tanpa tagihan.</li>
                        <li><b>Terjual di kasir</b> — setiap penjualan otomatis dibagi: <b>hak penitip</b> dan <b>komisi toko</b> (komisi = pendapatan departemen Buku).</li>
                        <li><b>Rekap</b> — Back Office → <i>Konsinyasi</i>: per penitip, eksemplar terjual & hak yang belum dibayar.</li>
                        <li><b>Bayar penitip (settlement)</b> — mis. sebulan sekali: <b>Settle</b> → pilih "sampai tanggal" → cetak laporan → transfer → <b>Tandai dibayar</b>.</li>
                        <li><b>Tidak laku</b> — kembalikan lewat <b>Stok titipan → Tarik</b> (lihat di bawah).</li>
                    </ol>
                    <p class="mt-3">Penitip harus berjenis <b>Konsinyasi</b> atau <b>Keduanya</b> (Stok & Pembelian → Supplier). Skema diisi di data <b>penitip</b> (berlaku untuk semua bukunya) dan boleh <b>ditimpa per judul</b> bila satu judul punya kesepakatan berbeda.</p>
                    <h4 class="font-bold mt-4 mb-1">Tiga skema bagi hasil</h4>
                    <p>Contoh: buku dijual <b>Rp100.000</b>, terjual 1 eksemplar, tanpa diskon.</p>
                    ${table(['Skema', 'Kesepakatan', 'Rumus hak penitip', 'Hak penitip', 'Komisi toko'], [
                        ['<b>Bagi hasil % omzet</b>', '"Penitip dapat 70% dari harga jual"', 'persen × harga × jumlah', '70% × 100.000 = <b>Rp70.000</b>', '<b>Rp30.000</b>'],
                        ['<b>Fee tetap toko per unit</b>', '"Toko ambil Rp25.000 per buku laku"', '(harga − fee toko) × jumlah', '100.000 − 25.000 = <b>Rp75.000</b>', '<b>Rp25.000</b>'],
                        ['<b>Harga titip nett</b>', '"Penitip minta Rp60.000 per buku, toko bebas pasang harga"', 'harga nett × jumlah', '<b>Rp60.000</b> (tetap)', '<b>Rp40.000</b>']
                    ])}
                    ${tip('Memilih skema: <b>% omzet</b> paling umum untuk penulis indie & penerbit kecil · <b>fee tetap</b> bila harga bervariasi tetapi toko ingin untung pasti per buku · <b>harga nett</b> bila penitip hanya peduli menerima jumlah tetap — selisih harga jual menjadi milik toko.')}
                    <h4 class="font-bold mt-4 mb-1">Kalau ada diskon — siapa yang menanggung?</h4>
                    <p>Diatur di data penitip, kolom <i>Diskon kasir pada buku titipan</i>. Contoh: buku Rp100.000 diskon 10% → pembeli bayar <b>Rp90.000</b>, skema 70% omzet.</p>
                    ${table(['Pilihan', 'Artinya', 'Hak penitip', 'Komisi toko'], [
                        ['<b>Diskon ditanggung toko</b> (bawaan)', 'Penitip tetap dihitung dari harga normal', '70% × 100.000 = <b>Rp70.000</b>', '90.000 − 70.000 = <b>Rp20.000</b>'],
                        ['<b>Diskon dibagi proporsional</b>', 'Penitip ikut menanggung diskon', '70% × 90.000 = <b>Rp63.000</b>', '<b>Rp27.000</b>']
                    ])}
                    <p>Pada <b>fee tetap</b>, pilihan yang sama berlaku: hak penitip dihitung dari harga normal (ditanggung toko) atau dari harga setelah diskon (proporsional). Pada <b>harga nett</b>, hak penitip <b>selalu tetap</b> berapa pun diskonnya — seluruh diskon ditanggung toko.</p>
                    ${warn('Diskon besar pada buku berskema harga nett bisa membuat komisi toko nol atau minus. Contoh: buku Rp100.000 harga nett Rp60.000 didiskon 40% → pembeli bayar Rp60.000 → komisi toko Rp0. Periksa skema titipan sebelum membuat Promo harga per penerbit/kategori.')}
                    <h4 class="font-bold mt-4 mb-1">Yang terjadi otomatis</h4>
                    <ul class="list-disc pl-5 space-y-1">
                        <li><b>Hak dicatat saat buku terjual</b> dengan skema yang berlaku saat itu. Mengubah kesepakatan (mis. 70% → 65%) <b>tidak</b> mengubah penjualan yang sudah terjadi.</li>
                        <li><b>Retur/refund pelanggan</b> otomatis <b>mengurangi</b> hak penitip sebesar buku yang dikembalikan.</li>
                        <li><b>Laba-Rugi Buku</b>: hak penitip tercatat sebagai biaya, komisi toko sebagai keuntungan. Buku titipan <b>bukan aset</b> toko (tidak masuk nilai persediaan milik sendiri).</li>
                        <li><b>Settlement</b> menggabungkan penjualan <b>semua cabang</b> — hanya pemilik / akun dengan akses semua outlet. Semua rupiah dibulatkan; hak penitip + komisi toko selalu persis sama dengan penjualan neto.</li>
                    </ul>
                    <h4 class="font-bold mt-4 mb-1">Contoh satu bulan</h4>
                    <p>Penitip <i>Kolektif Zine</i>, zine Rp30.000, skema 70% omzet, diskon ditanggung toko (hak penitip Rp21.000 per eksemplar):</p>
                    ${table(['Kejadian', 'Hak penitip', 'Komisi toko'], [
                        ['5 zine terjual harga normal', '5 × 21.000 = Rp105.000', '5 × 9.000 = Rp45.000'],
                        ['1 zine diretur pelanggan', '−Rp21.000', '−Rp9.000'],
                        ['2 zine terjual diskon 10% (pembeli bayar Rp27.000)', '2 × 21.000 = Rp42.000', '2 × 6.000 = Rp12.000'],
                        ['<b>Total saat settlement</b>', '<b>Rp126.000</b>', '<b>Rp48.000</b>']
                    ])}
                    <p>Sisa zine yang tidak laku dikembalikan lewat Stok titipan → Tarik — tidak mengubah jumlah yang dibayar, karena yang dibayar hanya buku yang terjual.</p>
                    <p><b>Tarik titipan yang tidak laku</b>: di baris penitip klik <b>Stok titipan</b> → pilih cabang. Tabel menampilkan per judul: Masuk, Terjual, Ditarik, Lain (transfer/opname), dan Sisa. Isi kolom <b>Tarik</b> (atau <i>Isi semua sisa</i>), lalu <b>Tarik & cetak tanda terima</b> — minta penitip menandatangani tanda terimanya. Centang <b>Akhiri titipan</b> bila kerja sama selesai: judul yang stoknya habis di semua cabang dinonaktifkan (riwayat & laporan tetap ada).</p>
                    <p>Menarik titipan <b>tidak</b> menghapus hak penitip atas buku yang sudah terjual — tetap buat settlement-nya. Penitip yang bukunya belum ada yang terjual tetap muncul di daftar selama stok titipannya masih ada di toko.</p>`
                }
            ],
            quiz: [
                { q: 'Cabang menerima 18 dari 20 buku yang dikirim. Yang dilakukan cabang tujuan…', o: ['Terima dengan jumlah 18', 'Buat pembelian 18', 'Batalkan transfer'], a: 0, e: 'Isi jumlah yang benar-benar datang; selisih 2 tercatat sebagai kekurangan kiriman.' },
                { q: 'Buku titipan terjual Rp 100.000 dengan skema bagi hasil 70%. Hak supplier…', o: ['Rp 30.000', 'Rp 70.000', 'Rp 100.000'], a: 1, e: '70% × Rp 100.000 = Rp 70.000; komisi toko Rp 30.000.' },
                { q: 'Skema fee tetap toko Rp25.000 per unit. Buku Rp100.000 terjual 2 eksemplar tanpa diskon. Hak penitip…', o: ['Rp 50.000', 'Rp 150.000', 'Rp 175.000'], a: 1, e: '(100.000 − 25.000) × 2 = Rp 150.000; komisi toko Rp 50.000.' },
                { q: 'Skema 70% omzet, diskon ditanggung toko. Buku Rp100.000 didiskon 10%. Komisi toko…', o: ['Rp 20.000', 'Rp 27.000', 'Rp 30.000'], a: 0, e: 'Hak penitip tetap 70% × 100.000 = Rp 70.000; pembeli bayar Rp 90.000 → komisi toko Rp 20.000.' },
                { q: 'Kesepakatan diubah dari 70% menjadi 65% hari ini. Penjualan minggu lalu yang belum di-settle dihitung…', o: ['70% (skema saat terjual)', '65% (skema baru)', 'Rata-rata keduanya'], a: 0, e: 'Hak dicatat saat buku terjual dengan skema yang berlaku saat itu.' }
            ]
        },

        // ---------------------------------------------------------------------------------
        {
            id: 'pos-books', icon: 'fa-barcode', title: 'Kasir: buku, bill gabungan & retur', roles: ['cashier', 'manager'], minutes: 10,
            desc: 'Scan barcode, cek stok cabang lain, satu bill buku + kafe, retur & tukar barang.',
            lessons: [
                {
                    title: 'Scan & bill gabungan', html: `
                    ${where('Kasir → tombol Buku / Kafe di kiri')}
                    <ul><li>Scan barcode/ISBN kapan saja (pemindai USB/Bluetooth) — buku langsung masuk order, bahkan saat sedang di mode Kafe.</li>
                    <li>Ketik judul/pengarang di kolom cari untuk mencari manual. Katalog tersimpan di tablet sehingga tetap bisa dicari saat offline.</li>
                    <li>Stok habis? Kasir menampilkan <b>stok di cabang lain</b> (saat online).</li>
                    <li>Satu order boleh berisi buku dan menu kafe. Hanya menu kafe yang dikirim ke dapur/bar; buku tidak dikenai service & pajak kafe.</li></ul>
                    ${tip('Struk menampilkan harga normal yang dicoret, hemat, dan rincian Buku/Kafe.')}`
                },
                {
                    title: 'Retur & tukar barang', html: `
                    ${where('Kasir → Order → Retur / Tukar (atau Riwayat → klik transaksinya → Retur)')}
                    <ol><li>Masukkan nomor order di struk.</li><li>Pilih buku & jumlah, alasan, dan cara pengembalian.</li><li>Kasir tanpa izin refund meminta PIN manager.</li></ol>
                    ${table(['Pengembalian', 'Hasil'], [
                        ['<b>Kredit tukar barang</b>', 'Kode RET… dicetak; pakai metode bayar <b>Tukar barang</b> dan isi kodenya di No. ref'],
                        ['Uang tunai', 'Keluar dari laci (mengurangi kas shift)'],
                        ['Non-tunai', 'Dicatat; transfer balik dilakukan manual']
                    ])}
                    <p>Bagian yang dibayar <b>voucher, kredit tukar, atau Kompliment</b> tidak bisa dikembalikan sebagai uang, karena toko tidak menerima uang untuk bagian itu. Pilih <b>Kredit tukar barang</b>. Contoh: belanja Rp120.000 dibayar Kompliment Rp60.000 dan tunai Rp60.000 → uang yang bisa kembali paling banyak Rp60.000.</p>
                    ${warn('Retur butuh koneksi internet. Menu kafe tidak bisa diretur — gunakan Refund untuk membatalkan seluruh transaksi.')}`
                }
            ],
            quiz: [
                { q: 'Pelanggan ingin menukar buku cacat dengan judul lain. Pilihan pengembalian yang tepat…', o: ['Uang tunai', 'Kredit tukar barang', 'Refund seluruh order'], a: 1, e: 'Kredit tukar menghasilkan kode RET… yang dipakai membayar buku pengganti.' },
                { q: 'Buku yang diberikan sebagai Kompliment ingin dikembalikan pelanggan. Pengembaliannya…', o: ['Uang tunai dari laci', 'Kredit tukar barang', 'Transfer'], a: 1, e: 'Pelanggan tidak pernah membayar, jadi tidak ada uang yang dikembalikan. Yang tersedia hanya kredit tukar barang.' }
            ]
        },

        // ---------------------------------------------------------------------------------
        {
            id: 'deposits', icon: 'fa-ticket', title: 'Pre-order (DP) & voucher', roles: ['owner', 'manager', 'cashier'], minutes: 8,
            desc: 'Pesan buku yang belum ada dengan DP, kabari saat datang, potong DP saat diambil; jual & pakai voucher/gift card.',
            lessons: [
                {
                    title: 'Pre-order buku dengan DP', html: `
                    ${where('Kasir → Order → Pre-order & Voucher → tab Pre-order')}
                    <ol><li><b>Pre-order baru</b>: nama, no. HP/WA, judul (boleh belum ada di katalog), perkiraan harga & tanggal datang, DP + cara bayar. Bukti pre-order (PRE-…) tercetak.</li>
                    <li>Pelanggan bisa <b>Tambah DP</b> kapan saja.</li>
                    <li>Buku datang → <b>Barang datang</b> → kirim kabar lewat WhatsApp.</li>
                    <li>Diambil → <b>Diambil &amp; bayar</b>: scan bukunya, Bayar → metode <b>DP Pre-order</b>, lalu ketuk pesanannya di daftar. Bisa dicari dengan nama, no. HP, judul, atau potongan nomor; salah ketik sedikit tetap ketemu. DP dipotong otomatis, kekurangannya dibayar biasa.</li>
                    <li>Harga buku <b>lebih murah dari DP</b>? Setelah pembayaran muncul <b>Kembalikan sisa DP</b>. Pilih Tunai, uangnya keluar dari laci shift dan bukti bertanda tangan tercetak. Contoh: DP Rp100.000, buku Rp75.000 → kembali Rp25.000. Bisa juga dilakukan nanti dari daftar pre-order.</li></ol>
                    ${table(['Batal', 'Hasil'], [
                        ['DP dikembalikan', 'Semua atau sebagian (selisihnya hangus). Tunai keluar dari laci shift, atau non-tunai dicatat. Bukti pengembalian tercetak'],
                        ['DP hangus', 'Sesuai kesepakatan; tercatat sebagai pendapatan lain-lain']
                    ])}
                    ${warn('DP bukan penjualan — baru menjadi penjualan saat buku diambil. DP hanya bisa dipotong di outlet tempat memesan. Kasir tanpa izin refund butuh PIN manager untuk membatalkan atau mengembalikan sisa DP.')}`
                },
                {
                    title: 'Voucher & gift card', html: `
                    ${where('Kasir → Order → Pre-order & Voucher → tab Voucher · Back Office → Pre-order & Voucher')}
                    ${table(['Jenis', 'Cara'], [
                        ['<b>Gift card</b> (dibeli pelanggan)', 'Kasir → Jual voucher: nilai, untuk siapa, masa berlaku, cara bayar. Kode 12 karakter tercetak.'],
                        ['<b>Voucher promo</b> (gratis dari toko)', 'Back Office → Pre-order & Voucher → Voucher promo; bisa banyak sekaligus untuk event.']
                    ])}
                    <ul><li>Bayar dengan metode <b>Voucher</b> → scan/ketik kode → saldo dicek dan dipotong. Sisa saldo bisa dipakai lagi kemudian, di outlet mana pun.</li>
                    <li>Refund order yang dibayar voucher mengembalikan saldonya.</li>
                    <li>Voucher kedaluwarsa atau dibatalkan otomatis ditolak.</li></ul>
                    ${tip('Ringkasan di Back Office menampilkan total titipan pelanggan (DP + saldo voucher) — uang yang masih "milik" pelanggan.')}`
                }
            ],
            quiz: [
                { q: 'Pelanggan membayar DP Rp100.000 untuk buku pesanan. Kapan masuk penjualan?', o: ['Saat DP dibayar', 'Saat buku diambil & dibayar', 'Saat buku datang'], a: 1, e: 'DP adalah titipan pelanggan; penjualan diakui saat buku diambil dan DP dipotong lewat metode DP Pre-order.' }
            ]
        },

        // ---------------------------------------------------------------------------------
        {
            id: 'webshop', icon: 'fa-globe', title: 'Toko online (website)', roles: ['owner', 'manager', 'cashier'], minutes: 12,
            desc: 'Buka toko online, cek bukti transfer, siapkan & kirim pesanan, ongkir, pembatalan, dan payment gateway.',
            lessons: [
                {
                    title: 'Membuka toko online', roles: ['owner'], html: `
                    ${where('Back Office → Toko Online → Pengaturan toko')}
                    <p>Menu ini muncul setelah admin menyalakan fitur <b>Toko online (website)</b> di Superadmin.</p>
                    <ol><li><b>Identitas</b>: nama toko, WhatsApp, alamat, jam buka.</li>
                    <li><b>Pembayaran</b>: isi rekening bank untuk transfer.</li>
                    <li><b>Stok</b>: pilih outlet sumber stok (Toko Utama). Hanya stok outlet itu yang dijual di website.</li>
                    <li><b>Pengiriman</b>: ambil di toko dan/atau kirim. Isi tarif per kg tiap zona dari kurirmu; zona yang tarifnya kosong tidak dilayani.</li>
                    <li>Nyalakan <b>Website menerima pesanan</b> → <b>Simpan</b>.</li></ol>
                    ${table(['Yang diubah di POS', 'Tampil di website'], [
                        ['Harga, promo, stok, judul baru, sampul, sinopsis', 'Otomatis, paling lama ±5 menit'],
                        ['Harga & stok di keranjang dan checkout', 'Selalu dicek langsung ke POS saat itu juga'],
                        ['Buku dinonaktifkan, atau <b>Tampil di website</b> dimatikan (Katalog Buku → Ubah)', 'Hilang dari website']
                    ])}
                    ${tip('Hanya produk berjenis Buku yang tampil; ATK/merch dan menu kafe tidak. Isi berat buku (gram) di Katalog Buku atau lewat impor Excel agar ongkir tepat.')}`
                },
                {
                    title: 'Mengubah tampilan website', roles: ['owner'], html: `
                    ${where('Back Office → Toko Online → Tampilan website')}
                    ${table(['Bagian', 'Yang bisa diubah'], [
                        ['<b>Tema warna</b>', 'Lima pilihan: Kertas lipat, Senja, Taman, Lavender, Kertas kraft'],
                        ['<b>Logo</b>', 'PNG latar transparan paling baik. Nama toko di samping logo bisa disembunyikan'],
                        ['<b>Teks beranda</b>', 'Judul besar, kalimat di bawahnya, dan pengumuman di atas semua halaman'],
                        ['<b>Banner promo</b>', 'Paling banyak 6. Gambar, judul, keterangan, tombol, tujuan klik, dan tanggal tampil'],
                        ['<b>Rak buku pilihan</b>', 'Paling banyak 12 buku, urutannya bisa diatur. Buku yang stoknya habis otomatis tidak tampil'],
                        ['<b>Halaman info</b>', 'Cara belanja, Retur, dan Privasi']
                    ])}
                    <ol><li>Ubah yang perlu, lalu klik <b>Simpan tampilan</b>.</li><li>Klik <b>Lihat website</b> untuk langsung melihat hasilnya. Pengunjung lain melihatnya paling lama ±5 menit kemudian.</li></ol>
                    ${tip('Ukuran gambar banner yang pas: 1600 × 1000 piksel (melebar). Kalau teks sudah ada di gambar, centang “Tampilkan gambarnya saja”.')}
                    ${tip('Di halaman info, “## ” membuat subjudul, “- ” poin, “1. ” langkah, dan **teks** menjadi tebal; tombolnya tersedia di atas kotak isian. Tautan WhatsApp, alamat, dan jam buka bisa disisipkan dan ikut berubah bila datanya diganti di Pengaturan toko.')}`
                },
                {
                    title: 'Pesanan masuk: cek transfer sampai selesai', html: `
                    ${where('Back Office → Toko Online → Pesanan · Kasir → Order → Pesanan website')}
                    ${table(['Status', 'Artinya', 'Yang dilakukan'], [
                        ['Belum dibayar', 'Stok sudah ditahan untuk pembeli', 'Tunggu. Lewat batas waktu → stok dilepas otomatis'],
                        ['Cek bukti transfer', 'Pembeli mengirim foto bukti', 'Cocokkan dengan <b>mutasi rekening</b>, lalu <b>Uang sudah masuk</b> atau <b>Tolak bukti</b>'],
                        ['Perlu disiapkan', 'Lunas; penjualan tercatat & stok dipotong', '<b>Mulai siapkan</b> → ambil buku dari rak'],
                        ['Siap diambil / Dikirim', 'Menunggu pembeli', '<b>Kabari</b> lewat WhatsApp; isi kurir & nomor resi bila dikirim'],
                        ['Selesai', 'Sudah diambil / diterima', '—']
                    ])}
                    ${warn('Foto bukti transfer bisa dipalsukan. Konfirmasi hanya setelah uangnya terlihat di mutasi rekening. Konfirmasi & pembatalan hanya untuk manajer atau pemilik; kasir menyiapkan dan menyerahkan buku.')}
                    ${tip('Buku yang ditahan pesanan website tidak bisa dijual kasir, ditransfer, atau diretur ke supplier. Pesan stoknya: “… ditahan pesanan website”.')}`
                },
                {
                    title: 'Pembatalan, refund & laporan', roles: ['owner', 'manager'], html: `
                    <ul><li><b>Belum dibayar</b> → Batalkan: stok dilepas, tidak ada catatan penjualan.</li>
                    <li><b>Sudah dibayar</b> → <b>Batal &amp; refund</b>: penjualan dibatalkan di laporan, buku kembali ke stok, hak penitip dikurangi. <b>Uangnya ditransfer balik sendiri</b> oleh toko.</li>
                    <li>Pembeli transfer setelah batas waktu lewat → pesanan masih bisa dikonfirmasi selama stoknya ada.</li></ul>
                    ${table(['Di laporan', 'Catatan'], [
                        ['Channel', '<b>Website</b>, terpisah dari penjualan di toko'],
                        ['Departemen', 'Semua masuk <b>Buku</b>; Kafe tidak terpengaruh'],
                        ['Ongkir', 'Masuk omzet dan HPP dengan nilai sama, jadi laba tidak berubah'],
                        ['Laci kasir', 'Tidak terpengaruh; uangnya di rekening, bukan tunai']
                    ])}`
                },
                {
                    title: 'Payment gateway (Midtrans)', roles: ['owner'], html: `
                    <p>Pembeli bisa membayar dengan QRIS, e-wallet, virtual account, atau kartu, dan pesanan lunas otomatis tanpa cek mutasi. Selama belum aktif, website memakai transfer bank.</p>
                    <ol><li>Daftar di Midtrans dan selesaikan verifikasi usaha.</li>
                    <li>Admin memasang <b>Server Key</b> sebagai secret di Worker website (langkahnya di README bagian <i>Toko online</i>).</li>
                    <li>Di dashboard Midtrans, isi alamat notifikasi: <b>https://bukuguntingkertas.com/api/midtrans</b>.</li>
                    <li>Back Office → Toko Online → Pengaturan toko → nyalakan <b>Payment gateway</b> → Simpan.</li></ol>
                    ${tip('Pembayaran online diberi batas paling lama 2 jam agar stok tidak lama tertahan. Refund uangnya dilakukan dari dashboard Midtrans.')}`
                }
            ],
            quiz: [
                { q: 'Pembeli mengirim foto bukti transfer. Apa yang dilakukan sebelum menekan "Uang sudah masuk"?', o: ['Melihat fotonya saja', 'Mengecek mutasi rekening', 'Menyiapkan bukunya'], a: 1, e: 'Foto bisa dipalsukan; yang menentukan adalah uang di rekening.' },
                { q: 'Pesanan website belum dibayar sampai batas waktu. Apa yang terjadi?', o: ['Stok tetap ditahan', 'Stok dilepas otomatis dan pesanan berstatus tidak dibayar', 'Otomatis dianggap lunas'], a: 1, e: 'Stok langsung bisa dijual lagi.' }
            ]
        },
        {
            id: 'finance', icon: 'fa-scale-balanced', title: 'Keuangan per departemen', roles: ['owner', 'manager'], minutes: 8,
            desc: 'Laba-rugi Buku vs Kafe, biaya operasional, laporan terlaris, nilai persediaan, stok lambat.',
            lessons: [
                {
                    title: 'Laba-rugi terpisah', html: `
                    ${where('Back Office → Keuangan Departemen')}
                    <ul><li>Setiap bill dipecah per item ke departemen Buku atau Kafe; diskon bill & pembulatan dibagi proporsional.</li>
                    <li>HPP Buku = HPP rata-rata (beli putus) + hak supplier (titipan). HPP Kafe = resep.</li>
                    <li><b>Biaya Operasional</b>: catat per departemen, atau <b>Bersama</b> (sewa, listrik) — dibagi otomatis menurut porsi pendapatan.</li>
                    <li>Pajak yang dipungut ditampilkan terpisah dan tidak dihitung sebagai pendapatan. Bila harga sudah termasuk pajak, pajaknya dikeluarkan di baris <b>Pajak di dalam harga</b>.</li>
                    <li><b>Pendapatan lain-lain</b>: DP pre-order yang hangus dan voucher berbayar yang dibatalkan tanpa pengembalian uang.</li>
                    <li>Retur mengurangi laporan di <b>hari retur</b>. Di Item Terjual, retur tampil di baris penjualan asalnya, jadi angkanya bisa berbeda dari Rekap Produk bila penjualan dan retur jatuh di periode yang berbeda.</li></ul>`
                },
                {
                    title: 'Beban yang dicatat otomatis', html: `
                    ${where('Back Office → Keuangan Departemen → Laba-Rugi')}
                    ${table(['Baris', 'Asalnya'], [
                        ['Potongan voucher promo', 'Voucher promo gratis yang dipakai bayar mengurangi pendapatan. Voucher yang dibeli pelanggan tetap penjualan penuh'],
                        ['Kompliment & Beban promosi', 'Bagian yang dibayar Kompliment keluar dari pendapatan. HPP dan pajaknya pindah ke beban promosi; hak penitip tetap terhutang'],
                        ['Bahan terbuang', 'Mutasi Waste di Bahan Baku Kafe'],
                        ['Selisih stok', 'Hasil opname dan penyesuaian, buku maupun bahan kafe'],
                        ['Bahan terpakai pada refund', 'Makanan yang direfund: uang kembali, tetapi bahannya sudah terpakai. Jangan dicatat lagi sebagai Waste'],
                        ['Buku titipan hilang/rusak', 'Sebesar hak penitip. Bila sudah tampil di sini, pembayaran ganti rugi ke penitip jangan dicatat lagi di Biaya Operasional'],
                        ['Komisi channel', 'Beban penjualan, dihitung setelah laba kotor']
                    ])}
                    <p><b>Opname pertama</b> suatu bahan kafe, dan yang pertama setelah fitur Bahan Baku Kafe dinyalakan lagi, hanya menetapkan stok awal dan tidak mengubah laba.</p>
                    <p><b>Saat fitur itu mati</b>, HPP menu yang punya resep tetap dihitung. Jangan mencatat belanja bahan yang sama di Biaya Operasional, karena akan terhitung dua kali.</p>
                    <p>Pencatatan ini berlaku untuk transaksi sejak v1.6.0. Angka periode sebelumnya tidak diubah.</p>`
                },
                {
                    title: 'Laporan Buku', html: `
                    ${where('Back Office → Laporan Buku')}
                    ${table(['Laporan', 'Kegunaan'], [
                        ['Terlaris', 'Per judul, penerbit, pengarang, kategori, atau supplier — dengan margin'],
                        ['Nilai Persediaan', 'Modal di stok (beli putus) & titipan per kategori/outlet'],
                        ['Stok Lambat', 'Ada stok tetapi tidak terjual 30–365 hari → diskon atau retur ke supplier'],
                        ['Pemesanan Ulang', 'Saran jumlah pesan dari laju jual'],
                        ['Konflik Stok', 'Penjualan offline yang membuat stok minus']
                    ])}`
                }
            ],
            quiz: [
                { q: 'Sewa gedung outlet gabungan dicatat sebagai departemen…', o: ['Buku', 'Kafe', 'Bersama'], a: 2, e: 'Biaya Bersama dibagi otomatis ke Buku & Kafe menurut porsi pendapatan.' }
            ]
        },

        // ---------------------------------------------------------------------------------
        {
            id: 'inventory', icon: 'fa-boxes-stacked', title: 'Bahan baku kafe & resep', roles: ['owner', 'manager'], minutes: 10,
            desc: 'Bahan baku, resep, pembelian, waste, opname, transfer, HPP.',
            lessons: [
                {
                    title: 'Bahan baku & resep', html: `
                    ${where('Back Office → Bahan Baku Kafe → Bahan Baku')}
                    <ul><li>Tambah bahan dengan <b>satuan pakai</b> (gr, ml, pcs…) dan <b>stok minimum</b>.</li>
                    <li>Atur resep di <b>Menu & Harga → Menu</b> (takaran per porsi) dan di opsi modifier (mis. Extra Shot).</li>
                    <li>Setiap transaksi lunas otomatis <b>memotong stok outlet</b> sesuai resep.</li></ul>
                    ${tip('Stok boleh minus agar penjualan tidak terhambat. Stok minus adalah tanda resep perlu dicek atau perlu stok opname.')}`
                },
                {
                    title: 'Mutasi stok', html: `
                    ${where('Back Office → Bahan Baku Kafe → Stok (pilih outlet di header)')}
                    ${table(['Tombol', 'Fungsi'], [
                        ['<b>Pembelian</b>', 'Stok masuk dari supplier; isi harga per satuan → harga rata-rata bahan diperbarui otomatis'],
                        ['<b>Opname</b>', 'Isi stok hasil hitung fisik; selisih masuk Laba-Rugi Kafe (opname pertama hanya stok awal). Bahan yang sudah dipilih tidak muncul lagi di baris lain'],
                        ['<b>Waste</b>', 'Bahan rusak/terbuang; menjadi beban di Laba-Rugi Kafe'],
                        ['<b>Transfer</b>', 'Kirim bahan ke outlet lain (stok berkurang di asal, bertambah di tujuan)']
                    ])}
                    <p>Semua mutasi tercatat di tab <b>Riwayat Mutasi</b> (90 hari) dan bisa diekspor ke Excel.</p>
                    <p>Tab <b>Supplier</b> di sini khusus pemasok bahan kafe, terpisah dari penerbit dan pemasok alat tulis.</p>`
                },
                {
                    title: 'HPP & margin', html: `
                    ${where('Back Office → Laporan → Produk → HPP & Margin')}
                    <p>HPP per menu = jumlah (takaran bahan × harga rata-rata bahan). Margin di bawah 50% ditandai merah sebagai sinyal untuk meninjau harga atau resep.</p>`
                }
            ],
            quiz: [
                { q: 'Hasil hitung fisik beras 4.200 gr, di sistem 4.600 gr. Gunakan…', o: ['Pembelian', 'Stok opname', 'Transfer'], a: 1, e: 'Stok opname menyesuaikan stok ke hasil hitung fisik dan mencatat selisihnya.' }
            ]
        },

        // ---------------------------------------------------------------------------------
        {
            id: 'promo', icon: 'fa-tags', title: 'Promo & pelanggan', roles: ['owner', 'manager', 'cashier'], minutes: 6,
            desc: 'Promo otomatis/manual, Paket Promo (bundle menu), jadwal, dan poin pelanggan.',
            lessons: [
                {
                    title: 'Membuat promo', html: `
                    ${where('Back Office → Promo & Pelanggan → Promo')}
                    <ul><li><b>Jenis</b>: persen atau nominal; <b>minimal belanja</b>.</li>
                    <li><b>Jadwal</b>: hari (Sen–Min), jam (mis. 14:00–17:00), tanggal mulai/selesai.</li>
                    <li><b>Berlaku di</b>: outlet & channel tertentu (kosong = semua).</li>
                    <li><b>Otomatis</b>: diterapkan sendiri saat kasir membuka pembayaran (diskon terbesar dipilih). <b>Manual</b>: kasir memilih dari tombol Diskon.</li></ul>
                    ${tip('Promo dari daftar tidak butuh persetujuan manager, karena sudah disetujui pemilik saat dibuat.')}`
                },
                {
                    title: 'Paket Promo (bundle menu)', html: `
                    ${where('Back Office → Promo & Pelanggan → Paket Promo → + Paket Promo')}
                    <p>Beberapa menu dijual dengan satu harga, mis. <b>Paket Hemat A</b> = Burger + Kentang + pilih minuman, Rp 35.000.</p>
                    <ul><li><b>Isi tetap</b>: menu yang selalu ada di paket beserta jumlahnya (mis. 1× Burger, 2× Kentang).</li>
                    <li><b>Pilihan</b> (opsional): grup yang dipilih kasir/tamu, mis. "Pilih minuman": Es Teh / Es Jeruk / Cola (+Rp 3.000). <b>Min 1</b> = wajib dipilih, <b>Maks</b> = boleh pilih berapa.</li>
                    <li>Form menampilkan <b>harga normal isi</b> dan berapa pelanggan <b>hemat</b>.</li>
                    <li><b>Jadwal berlaku</b> sama seperti promo: hari, jam (mis. paket makan siang 11:00–14:00), tanggal, outlet, dan channel. Di luar jadwal paket tidak tampil di kasir & pesan QR.</li>
                    <li><b>Harga per channel</b> (opsional), mis. GoFood lebih mahal. Kosong = harga paket (+ markup channel bila ada).</li></ul>
                    <p>Yang terjadi otomatis:</p>
                    <ul><li>Kasir & halaman pesan QR menampilkan paket di kategori <b>Paket Promo</b> (paling atas, label PAKET).</li>
                    <li>Tiket dapur memecah isi paket ke <b>stasiun masing-masing</b> (burger ke Dapur, minuman ke Bar) dengan keterangan "Paket: …".</li>
                    <li>Struk menampilkan paket satu baris dengan isinya di bawah.</li>
                    <li>Paket otomatis <b>HABIS</b> bila salah satu isi tetap habis; pilihan yang habis disembunyikan. Isi yang dinonaktifkan membuat paket tidak tampil (ada peringatan merah di kartu paket).</li>
                    <li>Stok berkurang sesuai <b>resep tiap isi</b> (bila Inventori aktif). Inventori nonaktif: paket tetap bisa dijual seperti biasa.</li>
                    <li>Laporan → Rekap Produk: paket tercatat di kategori <b>Paket Promo</b>; menu isinya punya kolom <b>Lewat Paket Promo</b> (porsi yang terjual sebagai isi paket). HPP paket = HPP isi tetap + pilihan termurah.</li></ul>
                    ${tip('Varian menu isi (mis. level pedas) tidak ditanyakan di paket. Gunakan catatan item, atau jadikan pilihan paket (mis. "Burger Pedas" dan "Burger Original" sebagai menu terpisah).')}
                    ${warn('Diskon/promo order tetap bisa dipakai bersama paket. Hindari promo otomatis yang membuat harga paket terlalu murah.')}`
                },
                {
                    title: 'Poin pelanggan', html: `
                    <ul><li>Aktifkan di <b>Pengaturan → Aturan Kasir → Poin pelanggan</b>, atur 1 poin setiap Rp berapa.</li>
                    <li>Pilih pelanggan di keranjang sebelum bayar; poin bertambah otomatis dan tercetak di struk.</li>
                    <li>Daftar pelanggan, kunjungan, total belanja, dan poin ada di <b>Promo & Pelanggan → Pelanggan</b>.</li></ul>`
                }
            ],
            quiz: [
                { q: 'Promo "Happy Hour 15%" diset otomatis jam 14:00–17:00. Pukul 15:00 kasir membuka pembayaran. Apa yang terjadi?', o: ['Kasir harus memilih promo', 'Promo langsung diterapkan jika syarat terpenuhi', 'Butuh PIN manager'], a: 1, e: 'Promo otomatis diterapkan saat pembayaran dibuka.' },
                { q: 'Paket Hemat (Burger + pilih minuman: Es Teh/Cola) dikirim ke dapur. Tiket apa yang keluar?', o: ['Satu tiket "Paket Hemat" di Dapur', 'Burger di tiket Dapur, minuman di tiket Bar', 'Tidak ada tiket'], a: 1, e: 'Isi paket dipecah ke stasiun masing-masing, dengan keterangan nama paket.' }
            ]
        },

        // ---------------------------------------------------------------------------------
        {
            id: 'selforder', icon: 'fa-qrcode', title: 'Pesan mandiri (QR meja)', roles: ['owner', 'manager', 'cashier', 'waiter'], minutes: 8,
            desc: 'Tamu memindai QR di meja, memesan sendiri; kasir menerima pop-up lalu Terima/Tolak. Pembayaran tetap di kasir.',
            lessons: [
                {
                    title: 'Cara kerja pesan mandiri', html: `
                    <ol><li><b>Tamu</b> memindai QR yang ditempel di meja dengan kamera HP → halaman menu outlet terbuka (tanpa aplikasi, tanpa login).</li>
                        <li>Tamu memilih menu, varian (level pedas, ukuran, topping) dan catatan, mengisi nama panggilan, lalu <b>Kirim pesanan</b>.</li>
                        <li>Tablet kasir berbunyi dan menampilkan <b>pop-up Pesanan QR</b> (meja, nama, item, perkiraan total). Ada juga lencana oranye <b>Pesanan QR</b> di bagian atas.</li>
                        <li>Kasir menekan <b>Terima & kirim ke dapur</b> → order meja dibuat (atau ditambahkan ke order meja yang sedang terbuka) dan tiket masuk dapur/printer seperti input kasir biasa.</li>
                        <li>Di HP tamu muncul <b>"Pesanan diterima — silakan lakukan pembayaran di kasir"</b> beserta nomor pesanannya. Tamu membayar di kasir seperti biasa.</li></ol>
                    ${table(['Siapa', 'Yang dilihat'], [
                        ['Tamu', 'Menu outlet & harga dine-in, status pesanan (menunggu / diterima / ditolak + alasan)'],
                        ['Kasir', 'Pop-up pesanan baru, tombol Terima / Tolak, order meja seperti biasa'],
                        ['Pemilik', 'Transaksinya masuk laporan seperti pesanan kasir; QR meja di Outlet & Meja']
                    ])}
                    ${tip('Harga dihitung ulang oleh server saat diterima, jadi tamu tidak bisa mengubah harga. Menu yang ditandai <b>Habis</b> otomatis tidak bisa dipesan.')}`
                },
                {
                    title: 'Menyiapkan & mencetak QR meja (pemilik/manager)', html: `
                    ${where('Back Office → Outlet & Meja → tombol QR pada kartu outlet')}
                    <ol><li>Pastikan meja sudah dibuat di <b>Area & Meja</b>.</li>
                        <li>Klik <b>QR</b> → muncul QR setiap meja. Klik <b>Uji</b> untuk mencoba seperti tamu.</li>
                        <li>Klik <b>Cetak semua QR</b> → kartu A4 (2 per baris) berisi nama usaha, outlet, nomor meja & QR. Bisa juga <b>Simpan sebagai PDF</b> dari dialog cetak.</li>
                        <li>Tempel QR di meja yang sesuai (laminasi/akrilik agar awet).</li></ol>
                    ${table(['Pengaturan', 'Di mana', 'Gunanya'], [
                        ['Terima pesanan dari QR meja', 'Outlet & Meja → Pengaturan outlet', 'Matikan sementara bila dapur penuh/tutup; tamu melihat pesan "silakan pesan ke kasir"'],
                        ['Ganti kode', 'Dialog QR → Ganti kode pada meja', 'Bila QR difoto & disalahgunakan: QR lama langsung tidak berlaku, cetak ulang meja itu'],
                        ['Fitur Pesan mandiri', 'Superadmin → usaha → Fitur (admin)', 'Menyalakan/mematikan fitur ini; butuh fitur Meja']
                    ])}
                    ${warn('Setiap QR berisi kode rahasia mejanya — pesanan otomatis tercatat di meja itu. Jangan menukar QR antar meja.')}`
                },
                {
                    title: 'Menerima & menolak pesanan QR (kasir)', html: `
                    <ul><li>Pesanan baru: tablet berbunyi + pop-up. Bila sedang membuka dialog lain, ketuk lencana oranye <b>Pesanan QR</b> di bagian atas.</li>
                        <li><b>Terima & kirim ke dapur</b>: order meja dibuat dengan nama tamu, item langsung dikirim ke dapur. Bila meja sudah punya order terbuka, item <b>ditambahkan</b> ke order itu.</li>
                        <li><b>Tolak</b>: pilih alasan (menu habis, meja tidak sesuai, pesanan ganda, dapur tutup). Alasan tampil di HP tamu.</li>
                        <li>Bila dua tablet menerima pop-up yang sama, hanya satu yang bisa menerima; tablet lain otomatis menutup pop-up.</li>
                        <li>Menerima pesanan butuh internet. Pembayaran dilakukan di kasir seperti biasa (cari meja / order).</li>
                        <li><b>Tutup hari</b> tidak bisa dilakukan bila masih ada pesanan QR yang menunggu — terima atau tolak dulu.</li></ul>
                    ${tip('Bila muncul pesan "menu sedang habis" saat menerima, tolak pesanan dengan alasan <b>Menu sedang habis</b> agar tamu bisa memesan menu lain.')}`
                }
            ],
            quiz: [
                { q: 'Tamu sudah mengirim pesanan lewat QR. Kapan pesanan masuk ke dapur?', o: ['Langsung saat tamu menekan Kirim', 'Setelah kasir menekan Terima', 'Setelah tamu membayar'], a: 1, e: 'Pesanan QR menunggu konfirmasi kasir. Setelah Terima, item langsung dikirim ke dapur.' },
                { q: 'QR meja difoto orang lalu dipakai memesan dari luar. Apa yang dilakukan?', o: ['Hapus mejanya', 'Ganti kode QR meja itu lalu cetak ulang', 'Matikan semua QR selamanya'], a: 1, e: 'Ganti kode membuat QR lama tidak berlaku tanpa mengganggu meja lain.' },
                { q: 'Di mana tamu membayar pesanan QR?', o: ['Di HP lewat QRIS', 'Di kasir', 'Ke pelayan dapur'], a: 1, e: 'Pembayaran tetap di kasir; tamu diberi tahu setelah pesanan diterima.' }
            ]
        },

        // ---------------------------------------------------------------------------------
        {
            id: 'faq', icon: 'fa-circle-question', title: 'FAQ & pemecahan masalah', roles: ['owner', 'manager', 'cashier', 'waiter', 'kitchen'], minutes: 6,
            desc: 'Pertanyaan yang sering muncul di lapangan.', noQuiz: true,
            lessons: [{ title: 'Pertanyaan umum', html: '<div data-faq></div>' }]
        }
    ];

    const FAQ = [
        ['Lupa PIN', 'Minta manager/pemilik mengganti PIN di Back Office → Staff & Akses → edit staff → isi PIN baru.'],
        ['"PIN terkunci sementara"', 'PIN salah 5 kali. Tunggu 15 menit, atau minta pemilik mengatur ulang PIN.'],
        ['Lupa password Back Office', 'Halaman login → Lupa password. Jika email tidak masuk, minta pemilik (untuk akun manager) atau admin mereset password.'],
        ['Password ditolak saat login', 'Ketuk ikon mata di kolom password untuk melihat apa yang terketik (cek huruf besar/kecil & spasi). Setelah muncul pesan salah, kursor otomatis kembali ke kolom password — langsung ketik ulang. Masih gagal? Pakai Lupa password.'],
        ['Menu baru tidak muncul di kasir', 'Tablet memuat ulang data setiap 10 menit. Paksa: menu nama → Sinkronisasi → Muat ulang data. Pastikan menu aktif dan "Dijual" di outlet tersebut.'],
        ['Tablet menampilkan "Perangkat tidak terdaftar"', 'Perangkat dicabut aksesnya. Minta kode pairing baru dari Back Office → Perangkat.'],
        ['Order tidak muncul di tablet lain', 'Pastikan kedua tablet online. Order realtime hanya terlihat di outlet yang sama.'],
        ['"Tidak tersinkron" muncul setelah online', 'Operasi ditolak server (mis. order sudah dibayar di tablet lain). Baca pesannya; data di layar otomatis disesuaikan dengan server.'],
        ['Tidak ada tombol Daftar di halaman awal', 'Disengaja: usaha baru dibuat admin di Superadmin → Usaha baru. Pemilik menerima email login & password sementara dari admin, lalu menggantinya di Pengaturan → Akun Saya.'],
        ['Tidak bisa membuat outlet baru', 'Outlet baru hanya dibuat oleh admin (menu Superadmin → usaha → Outlet). Pemilik melengkapi alamat, pajak & struknya setelah outlet dibuat.'],
        ['Menu Konsinyasi / Bahan Baku Kafe tidak ada', 'Fiturnya dimatikan admin. Minta admin menyalakannya di Superadmin → usaha → Fitur.'],
        ['Jenis supplier tidak bisa diubah', 'Masih ada judul, PO terbuka, atau penjualan titipan belum di-settle yang memakai jenis lama. Pilih "Beli putus & konsinyasi" (Keduanya), atau selesaikan/pindahkan dulu.'],
        ['Voucher/DP ditolak saat bayar', 'Kode salah, saldo kurang, voucher kedaluwarsa/dibatalkan, atau DP milik outlet lain. Fitur ini butuh koneksi internet.'],
        ['Fitur pre-order/voucher/konsinyasi dimatikan admin, tetapi menunya masih ada', 'Disengaja: masih ada DP, saldo voucher, atau hak supplier yang belum selesai. Menu tetap terbuka hanya untuk menyelesaikannya (diambil, dipakai bayar, dibatalkan, di-settle); membuat yang baru tidak bisa. Menu hilang sendiri setelah saldonya habis.'],
        ['Retur ditolak: "dibayar dengan voucher/kredit tukar/Kompliment"', 'Bagian yang dibayar voucher, kredit tukar, atau Kompliment tidak bisa dikembalikan sebagai uang. Pilih Pengembalian: Kredit tukar barang (kode RET), atau kembalikan uang hanya sebesar yang dibayar tunai/non-tunai.'],
        ['Penyesuaian stok ditolak karena melebihi stok', 'Jumlah pengurangan lebih besar dari stok di sistem. Periksa jumlahnya, atau lakukan stok opname untuk menyamakan stok.'],
        ['Tidak bisa mengganti penitip sebuah judul', 'Masih ada buku titipan penitip lama di toko. Tarik dulu lewat Konsinyasi → Stok titipan, baru ganti penitipnya.'],
        ['Penitip minta bukunya dikembalikan', 'Back Office → Konsinyasi → baris penitip → Stok titipan → isi jumlah → Tarik & cetak tanda terima. Settle dulu penjualan yang sudah terjadi.'],
        ['Supplier tidak muncul di pilihan PO/penerimaan', 'Jenis supplier tidak cocok dengan jenis barang. Ubah Jenis supplier menjadi Konsinyasi atau Keduanya di tab Supplier.'],
        ['Banner merah "Langganan ditangguhkan"', 'Usaha dinonaktifkan admin. Laporan tetap bisa dibuka, transaksi baru tidak bisa dibuat. Minta admin mengaktifkannya lagi di Superadmin → usaha → Ubah.'],
        ['Struk tidak tercetak otomatis', 'Cetak otomatis hanya untuk printer thermal (Web Serial/BLE/RawBT). Dengan Print browser, tekan tombol Cetak.'],
        ['Lupa tutup shift / lupa tutup hari', 'Manager atau pemilik: Back Office → Dashboard → kotak kuning "Perlu perhatian" → Tutup shift (isi uang fisik di laci), batalkan/bayar order lama, lalu Tutup hari atau "Tutup semua berurutan". Di tablet, manager: menu nama → Tutup hari → pilih hari yang terlewat. Laporan → Shift selalu menampilkan shift yang masih buka.'],
        ['Banner kuning "Perlu perhatian" di tablet', 'Ada shift yang lupa ditutup, order terbuka dari hari lalu, atau hari yang belum ditutup di outlet ini. Manager: ketuk banner → Tutup hari. Kasir: panggil manager / pemilik.'],
        ['Selisih kas setelah tutup shift', 'Cek Laporan → Audit (kas keluar, buka laci, refund) dan Laporan → Shift. Pastikan semua kas keluar dicatat dengan keterangan.'],
        ['Tanggal laporan terasa "mundur"', 'Transaksi sebelum jam pergantian hari bisnis (default 04:00) masuk ke hari sebelumnya. Ubah di Pengaturan outlet.'],
        ['Staff tidak bisa login saat offline ("belum bisa login offline")', 'Demi keamanan, setiap staff perlu login sekali saat online (setelah PIN dibuat/diganti atau setelah pembaruan aplikasi). Setelah itu login & persetujuan manager tetap bisa dilakukan saat offline.'],
        ['Memasukkan / upload banyak menu sekaligus (impor Excel)', 'Back Office → Menu & Harga → Impor Excel → Unduh template Excel. Isi Nama & Harga (wajib), kategori/stasiun/pajak bisa dipilih dari daftar, lalu Pilih berkas (unggah/upload file Excel) → periksa pratinjau → Simpan. Menu dengan SKU/nama sama akan diperbarui. Varian (level pedas, ukuran, topping) diisi di sheet Varian lalu nama grupnya ditulis di kolom Varian pada sheet Menu. Untuk ubah harga massal: Unduh menu saat ini (termasuk varian) → ubah di Excel → impor lagi.'],
        ['Menu Meja, Layar Dapur, Inventori, atau Promo tidak muncul', 'Fitur itu dimatikan admin. Minta admin menyalakannya di Superadmin → usaha → Fitur. Tablet menyesuaikan setelah memuat ulang data.'],
        ['Export laporan ke Excel', 'Buka laporan atau Transaksi → atur outlet, periode, dan filter → klik Export Excel. Berkas .xlsx berisi judul, periode, header berwarna, angka berformat Rupiah, dan baris TOTAL otomatis. Semua baris sesuai filter ikut terunduh.'],
        ['Mencari transaksi QRIS/EDC saja', 'Back Office → Transaksi → pilih "Semua pembayaran" → QRIS (atau metode lain). Cocok untuk mencocokkan dengan mutasi bank. Export Excel ikut terfilter.'],
        ['Melihat penjualan per bulan / setahun', 'Laporan → Penjualan → Bulanan, pilih Tahun. Ada perbandingan dengan tahun lalu dan rincian per outlet. Untuk membandingkan cabang: tab Perbandingan.'],
        ['Penjualan per kategori (persentase)', 'Laporan → Produk → Kategori: jumlah produk, produk terjual (%), penjualan (%), HPP, dan margin per kategori.'],
        ['Mengetahui pesanan dapur yang lambat', 'Laporan → Produk → Item Terjual: kolom Durasi & tanda Terlambat (butuh Layar Dapur/KDS). Atur target di Pengaturan → Target waktu dapur per stasiun.'],
        ['Laporan item yang dibatalkan/void', 'Laporan → Produk → Item Dibatalkan: menu, qty, nilai, alasan, siapa yang menyetujui, dan apakah sudah dikirim ke dapur.'],
        ['Menu yang tidak laku', 'Laporan → Produk → Menu Tidak Terjual: daftar menu aktif yang tidak terjual pada periode & outlet terpilih beserta tanggal terakhir terjual.'],
        ['Topping / varian paling laris', 'Laporan → Produk → Modifier & Varian: berapa kali tiap pilihan dipilih dan pendapatan tambahannya.'],
        ['Laporan Item Terjual "maksimal 31 hari"', 'Detail per item sangat banyak, jadi dibatasi 31 hari per tampilan/ekspor. Persempit periode (tombol ◀ ▶ menggeser per bulan) atau gunakan Rekap Produk/Bulanan untuk periode panjang.'],
        ['Pesan "Terlalu banyak permintaan"', 'Perlindungan server terhadap lonjakan permintaan dari satu jaringan. Tunggu ±10 detik lalu coba lagi.'],
        ['Semua halaman tiba-tiba error / "Coba lagi" terus (Back Office & tablet)', 'Kemungkinan kuota harian Cloudflare paket gratis habis (Superadmin → Sistem menampilkan error "Exceeded allowed rows read"). Data tetap aman; aplikasi pulih sendiri pukul 07.00 WIB saat kuota reset. Tablet tetap bisa berjualan offline dan menyinkronkan transaksi setelah pulih. Untuk pemakaian harian dengan katalog besar, gunakan Cloudflare Workers Paid (US$5/bulan).'],
        ['Pesan mandiri / QR meja tidak bisa dibuka tamu', 'Cek: fitur Pesan mandiri aktif (Superadmin → usaha → Fitur), fitur Meja aktif, outlet mengaktifkan "Terima pesanan dari QR meja" (Pengaturan outlet), dan QR belum diganti kodenya. QR lama setelah Ganti kode memang tidak berlaku — cetak ulang.'],
        ['Pesanan QR tidak muncul di kasir', 'Pastikan tablet online (indikator hijau) dan staff yang login punya hak membuat pesanan. Ketuk lencana oranye Pesanan QR di atas, atau buka menu → Sinkronisasi → Muat ulang data.'],
        ['Tidak bisa tutup hari: masih ada pesanan QR menunggu', 'Terima atau tolak pesanan dari tablet kasir (lencana Pesanan QR), lalu tutup hari lagi.'],
        ['Membuat paket / bundle menu (mis. burger + kentang + minum)', 'Back Office → Promo & Pelanggan → Paket Promo → + Paket Promo. Isi tetap (menu & jumlah), pilihan (mis. Pilih minuman), harga paket, dan jadwal berlaku. Paket tampil di kasir & pesan QR pada kategori Paket Promo; isi dikirim ke dapur/bar masing-masing.'],
        ['Paket Promo tidak muncul di kasir', 'Cek: paket aktif, di dalam jadwal (hari/jam/tanggal), outlet & channel sesuai, semua isi tetap aktif dan dijual di outlet itu, fitur Promo aktif. Lalu muat ulang data tablet (menu nama → Sinkronisasi).'],
        ['Paket Promo berlabel HABIS', 'Salah satu isi tetapnya ditandai habis hari ini, atau semua pilihan wajibnya habis. Tandai isi tersebut tersedia lagi, atau ganti isinya.'],
        ['Mengganti tablet kasir', 'Pastikan tidak ada data tertunda di tablet lama, Cabut perangkat lama, lalu pasangkan tablet baru dengan kode baru.']
    ];

    root.RelaTutorial = { ROLES, MODULES, FAQ };
})(typeof globalThis !== 'undefined' ? globalThis : window);
