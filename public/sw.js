// Service worker: app shell cache-first (aman offline), API selalu ke jaringan, foto menu di-cache permanen.
const VERSION = '1.3.1+202612230057';
const CACHE = 'relapos-buku-' + VERSION;
const IMG_CACHE = 'relapos-buku-img';

const SHELL = [
    '/', '/index.html', '/pos.html', '/kds.html', '/backoffice.html', '/admin.html',
    '/manifest.json', '/css/app.css',
    '/icons/icon-192.png', '/icons/icon-512.png', '/icons/favicon-32.png', '/icons/favicon.ico', '/icons/apple-touch-icon.png', '/brand/relapos-icon.svg',
    '/vendor/sweetalert2.all.min.js', '/vendor/chart.umd.js', '/vendor/fontawesome/css/all.min.css',
    '/vendor/fontawesome/webfonts/fa-solid-900.woff2', '/vendor/fontawesome/webfonts/fa-regular-400.woff2', '/vendor/fontawesome/webfonts/fa-brands-400.woff2',
    '/js/shared/money.js', '/js/shared/features.js', '/js/shared/order-ops.js', '/js/shared/pricing.js', '/js/shared/bundle.js', '/js/shared/menu-template.js', '/js/shared/retail.js', '/js/shared/barcode.js',
    '/js/core/utils.js', '/js/core/api.js', '/js/core/idb.js', '/js/core/realtime.js', '/js/core/pwa.js',
    '/js/core/escpos.js', '/js/core/receipt.js', '/js/core/printer.js', '/js/core/xlsx.js',
    '/js/index.js',
    '/js/pos/app.js', '/js/pos/sync.js', '/js/pos/order.js', '/js/pos/tables.js', '/js/pos/payment.js', '/js/pos/shift.js', '/js/pos/selforder.js', '/js/pos/catalog.js', '/js/pos/returns.js', '/js/pos/deposits.js', '/js/shared/weborder.js', '/js/pos/webshop.js',
    '/js/kds/app.js',
    '/js/backoffice/app.js', '/js/backoffice/dashboard.js', '/js/backoffice/transactions.js', '/js/backoffice/reports.js',
    '/js/backoffice/menu.js', '/js/backoffice/outlets.js', '/js/backoffice/staff.js', '/js/backoffice/inventory.js',
    '/js/backoffice/marketing.js', '/js/backoffice/settings.js', '/js/backoffice/books.js', '/js/backoffice/bookstock.js', '/js/backoffice/bookfin.js', '/js/backoffice/deposits.js', '/js/backoffice/webshop.js',
    '/js/admin/ai.js', '/js/admin/system.js', '/js/admin/app.js',
    '/tutorial.html', '/syarat.html', '/privasi.html', '/js/tutorial-content.js', '/js/tutorial.js', '/js/tutorial-chat.js', '/js/shared/tutorial-search.js'
];

self.addEventListener('install', event => {
    event.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE && k !== IMG_CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())
    );
});

self.addEventListener('message', event => {
    if (event.data && event.data.action === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', event => {
    const req = event.request;
    if (req.method !== 'GET') return;
    const url = new URL(req.url);
    // Foto menu: id acak & immutable → cache permanen (aman offline). Dari /api/f/ atau domain gambar R2 (<id usaha>/<id foto>).
    const mediaHost = url.origin !== self.location.origin && req.destination === 'image' && /^\/\d+\/[\w-]+$/.test(url.pathname);
    if ((url.origin === self.location.origin && url.pathname.startsWith('/api/f/')) || mediaHost) {
        event.respondWith(caches.open(IMG_CACHE).then(async c => {
            const hit = await c.match(req);
            if (hit) return hit;
            const res = await fetch(req);
            if (res.ok || res.type === 'opaque') c.put(req, res.clone()).catch(() => { });
            return res;
        }));
        return;
    }
    if (url.origin !== self.location.origin) return;
    if (url.pathname.startsWith('/api/') || url.pathname === '/version.json') return;

    // App shell: cache-first, fallback jaringan (lalu simpan)
    event.respondWith((async () => {
        const cache = await caches.open(CACHE);
        const key = req.mode === 'navigate' ? (url.pathname === '/' ? '/index.html' : url.pathname) : url.pathname;
        const hit = await cache.match(key) || await cache.match(req, { ignoreSearch: true });
        if (hit) return hit;
        try {
            const res = await fetch(req);
            if (res.ok && res.type === 'basic') cache.put(key, res.clone());
            return res;
        } catch (e) {
            if (req.mode === 'navigate') return (await cache.match('/index.html')) || Response.error();
            return Response.error();
        }
    })());
});
