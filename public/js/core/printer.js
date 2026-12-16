// Printer thermal: Web Serial (Bluetooth Classic/USB), Web Bluetooth (BLE), RawBT, atau print browser.
// Antrean cetak dengan retry: job tidak hilang jika printer mati/kertas habis.
// Layanan BLE yang umum dipakai printer thermal (chip 18F0, ISSC, FF00/FFE0, AE30, FEE7, dll.)
const BLE_SERVICES = [
    '000018f0-0000-1000-8000-00805f9b34fb', 'e7810a71-73ae-499d-8c15-faa9aef0c3f2', '49535343-fe7d-4ae5-8fa9-9fafd205e455',
    '0000ff00-0000-1000-8000-00805f9b34fb', '0000ffe0-0000-1000-8000-00805f9b34fb', '0000ae30-0000-1000-8000-00805f9b34fb',
    '0000fee7-0000-1000-8000-00805f9b34fb', '0000ff80-0000-1000-8000-00805f9b34fb', '0000ffb0-0000-1000-8000-00805f9b34fb'
];
// Ukuran paket aman untuk semua HP: banyak HP Android tidak menaikkan MTU BLE (payload 20 byte)
const BLE_CHUNK = 20;

const Printer = {
    settings: Object.assign({ driver: 'browser', width: 58, drawer: true, kitchen: 'none', copies: 1 }, Store.get('rp_printer') || {}),
    port: null,
    ble: null,
    queue: [],
    busy: false,
    status: 'idle', // idle | printing | error
    listeners: [],

    save(patch) { Object.assign(this.settings, patch); Store.set('rp_printer', this.settings); this.emit(); },
    onChange(fn) { this.listeners.push(fn); },
    emit() { this.listeners.forEach(f => f(this)); },

    support() {
        const ua = navigator.userAgent;
        const ios = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
        return { serial: 'serial' in navigator, bluetooth: 'bluetooth' in navigator, android: /Android/i.test(ua), ios, chrome: /Chrome\//.test(ua) && !/EdgA|SamsungBrowser|OPR|FBAN|FBAV|Instagram|Line\//.test(ua) };
    },

    /** Penjelasan bila Bluetooth BLE tidak tersedia / gagal, untuk ditampilkan di pengaturan */
    bleHelp() {
        const s = this.support();
        if (s.ios) return 'iPhone/iPad belum mendukung printer Bluetooth dari browser (Safari maupun Chrome iOS). Gunakan HP/tablet Android dengan Google Chrome, atau Print browser.';
        if (!s.bluetooth) return 'Browser ini tidak mendukung Bluetooth. Buka aplikasi di Google Chrome (bukan dari WhatsApp/Instagram/browser bawaan).';
        return 'Jika printer tidak muncul: (1) pastikan printer tidak sedang tersambung ke tablet/HP lain — printer BLE hanya menerima satu sambungan, matikan-nyalakan printer; (2) Bluetooth & Lokasi HP aktif; (3) izinkan Chrome mengakses "Perangkat sekitar" & Lokasi (Setelan → Aplikasi → Chrome → Izin); (4) jangan pasangkan printer di menu Bluetooth Android untuk mode BLE.';
    },

    driverName() {
        return { browser: 'Print browser', serial: 'Bluetooth/USB (Web Serial)', bluetooth: 'Bluetooth BLE', rawbt: 'Aplikasi RawBT' }[this.settings.driver] || this.settings.driver;
    },

    // ---------- koneksi ----------
    async connectSerial() {
        const port = await navigator.serial.requestPort();
        await this.openSerial(port);
        this.save({ driver: 'serial' });
    },
    async openSerial(port) {
        if (this.port && this.port !== port) { try { await this.port.close(); } catch { } }
        if (!port.readable && !port.writable) await port.open({ baudRate: 9600 });
        this.port = port;
    },
    async reconnectSerial() {
        if (this.port && this.port.writable) return true;
        if (!('serial' in navigator)) return false;
        const ports = await navigator.serial.getPorts();
        if (!ports.length) return false;
        try { await this.openSerial(ports[0]); return true; } catch { return false; }
    },
    async connectBluetooth() {
        if (!('bluetooth' in navigator)) throw new Error(this.bleHelp());
        if (navigator.bluetooth.getAvailability && !(await navigator.bluetooth.getAvailability())) throw new Error('Bluetooth perangkat ini mati atau tidak tersedia. Nyalakan Bluetooth lalu coba lagi.');
        let device;
        try {
            device = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: BLE_SERVICES });
        } catch (e) {
            if (e.name === 'NotFoundError') throw new Error('Tidak ada printer dipilih. ' + this.bleHelp());
            if (e.name === 'SecurityError' || e.name === 'NotAllowedError') throw new Error('Akses Bluetooth ditolak browser. ' + this.bleHelp());
            throw e;
        }
        try { await this.openBle(device); }
        catch (e) { throw new Error(`Gagal tersambung ke ${device.name || 'printer'}: ${e.message}. Pastikan printer menyala, dekat, dan tidak tersambung ke perangkat lain.`); }
        this.save({ driver: 'bluetooth', bleId: device.id, bleName: device.name || '' });
    },
    async openBle(device) {
        const server = await device.gatt.connect();
        let services;
        try { services = await server.getPrimaryServices(); } catch { services = []; }
        const list = [];
        for (const svc of services) {
            let chars = [];
            try { chars = await svc.getCharacteristics(); } catch { /* layanan terlindungi */ }
            for (const c of chars) if (c.properties.write || c.properties.writeWithoutResponse) list.push(c);
        }
        // Utamakan karakteristik "tanpa respons" (lebih cepat & didukung hampir semua printer)
        const char = list.find(c => c.properties.writeWithoutResponse) || list[0];
        if (!char) { try { device.gatt.disconnect(); } catch { } throw new Error('layanan cetak printer tidak dikenali (coba mode Web Serial atau RawBT)'); }
        if (!device._rpWatch) { device._rpWatch = true; device.addEventListener('gattserverdisconnected', () => { if (this.ble && this.ble.device === device) this.emit(); }); }
        this.ble = { device, char };
    },
    /** Sambung ulang printer BLE yang pernah dipilih (setelah halaman dimuat ulang), tanpa memilih lagi bila browser mengizinkan. */
    async reconnectBle() {
        if (this.ble) { if (!this.ble.device.gatt.connected) await this.openBle(this.ble.device); return true; }
        if (!navigator.bluetooth || !navigator.bluetooth.getDevices || !this.settings.bleId) return false;
        const dev = (await navigator.bluetooth.getDevices()).find(d => d.id === this.settings.bleId);
        if (!dev) return false;
        await this.openBle(dev);
        return true;
    },

    // ---------- kirim byte ----------
    async writeBytes(bytes) {
        const d = this.settings.driver;
        if (d === 'serial') {
            if (!(await this.reconnectSerial())) throw new Error('Printer belum tersambung. Buka Pengaturan → Printer.');
            const w = this.port.writable.getWriter();
            try { await w.write(bytes); } finally { w.releaseLock(); }
            return;
        }
        if (d === 'bluetooth') {
            if (!(await this.reconnectBle().catch(() => false))) throw new Error('Printer BLE belum tersambung. Buka Pengaturan → Printer → Pilih printer (BLE).');
            const c = this.ble.char;
            for (let i = 0; i < bytes.length; i += BLE_CHUNK) {
                const chunk = bytes.slice(i, i + BLE_CHUNK);
                if (c.properties.writeWithoutResponse) await c.writeValueWithoutResponse(chunk);
                else await c.writeValueWithResponse(chunk);
                // beri jeda singkat agar buffer printer murah tidak meluap
                if (c.properties.writeWithoutResponse && (i / BLE_CHUNK) % 20 === 19) await new Promise(r => setTimeout(r, 20));
            }
            return;
        }
        if (d === 'rawbt') {
            let s = '';
            for (const b of bytes) s += String.fromCharCode(b);
            location.href = `intent:base64,${btoa(s)}#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;end;`;
            return;
        }
        throw new Error('Driver tidak dikenal');
    },

    printHtml(lines) {
        let area = document.getElementById('print-area');
        if (!area) { area = document.createElement('div'); area.id = 'print-area'; document.body.appendChild(area); }
        area.className = this.settings.width === 58 ? 'w58' : '';
        area.innerHTML = Receipt.toHtml(lines);
        window.print();
    },

    // ---------- antrean ----------
    /** job: {label, lines, drawer} */
    print(job) {
        if (this.settings.driver === 'browser') { this.printHtml(job.lines); return Promise.resolve(); }
        return new Promise((resolve, reject) => {
            this.queue.push({ ...job, tries: 0, resolve, reject });
            this.run();
        });
    },
    async run() {
        if (this.busy) return;
        this.busy = true;
        while (this.queue.length) {
            const job = this.queue[0];
            this.status = 'printing'; this.emit();
            try {
                const bytes = job.lines.length ? Receipt.toEscPos(job.lines, this.settings.width, { drawer: job.drawer && this.settings.drawer }) : new EscPos().drawer().bytes();
                for (let i = 0; i < (job.copies || 1); i++) await this.writeBytes(bytes);
                this.queue.shift();
                job.resolve();
            } catch (e) {
                job.tries++;
                job.error = e.message;
                this.status = 'error'; this.lastError = e.message; this.emit();
                if (job.tries >= 3) { this.queue.shift(); job.reject(e); this.failed = [...(this.failed || []), job].slice(-20); continue; }
                await new Promise(r => setTimeout(r, 2000 * job.tries));
            }
        }
        this.busy = false;
        if (this.status !== 'error') this.status = 'idle';
        this.emit();
    },
    retryFailed() {
        const jobs = this.failed || [];
        this.failed = [];
        for (const j of jobs) this.print({ label: j.label, lines: j.lines, drawer: false }).catch(() => { });
    },
    async test() {
        return this.print({ label: 'Tes', lines: [{ t: 'text', s: 'ReLa POS', align: 'center', bold: true, big: true }, { t: 'text', s: 'Tes printer berhasil', align: 'center' }, { t: 'text', s: fmtDateTime(Date.now()), align: 'center' }, { t: 'hr' }] });
    }
};
