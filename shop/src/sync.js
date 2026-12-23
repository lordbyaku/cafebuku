// Salinan katalog POS di D1 website. Pengunjung membaca salinan ini, bukan POS, sehingga ramainya website tidak memakan
// kuota kasir. Harga & stok selalu dicek ulang langsung ke POS di keranjang dan checkout.
const SCHEMA = [
    `CREATE TABLE IF NOT EXISTS products (
        id INTEGER PRIMARY KEY, active INTEGER NOT NULL, show INTEGER NOT NULL, title TEXT NOT NULL, author TEXT, publisher TEXT, year INTEGER, isbn TEXT,
        category_id INTEGER, price INTEGER NOT NULL, list_price INTEGER NOT NULL, stock INTEGER NOT NULL, weight INTEGER, pages INTEGER, format TEXT, language TEXT,
        description TEXT, image TEXT, created_at INTEGER, sold INTEGER NOT NULL DEFAULT 0, search TEXT NOT NULL)`,
    'CREATE INDEX IF NOT EXISTS ix_new ON products(show, created_at)',
    'CREATE INDEX IF NOT EXISTS ix_sold ON products(show, sold)',
    'CREATE INDEX IF NOT EXISTS ix_price ON products(show, price)',
    'CREATE INDEX IF NOT EXISTS ix_cat ON products(show, category_id, created_at)',
    'CREATE INDEX IF NOT EXISTS ix_isbn ON products(isbn)',
    'CREATE VIRTUAL TABLE IF NOT EXISTS products_fts USING fts5(search)',
    'CREATE TRIGGER IF NOT EXISTS tr_ins AFTER INSERT ON products BEGIN INSERT INTO products_fts(rowid, search) VALUES (new.id, new.search); END',
    `CREATE TRIGGER IF NOT EXISTS tr_upd AFTER UPDATE OF search ON products WHEN old.search <> new.search BEGIN
        DELETE FROM products_fts WHERE rowid = old.id; INSERT INTO products_fts(rowid, search) VALUES (new.id, new.search); END`,
    'CREATE TABLE IF NOT EXISTS state (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID'
];
const F = (k, path) => `json_extract(value, '$.${path}') AS ${k}`;
const COLS = { id: 'id', active: 'on', title: 't', author: 'a', publisher: 'pb', year: 'y', isbn: 'i', category_id: 'c', price: 'p', list_price: 'l', stock: 's', weight: 'w', pages: 'pg', format: 'f', language: 'g', description: 'd', image: 'm', created_at: 'n', search: 'q' };
const NAMES = Object.keys(COLS);
const UPDATE = [...NAMES.filter(n => n !== 'id'), 'show'];
const UPSERT = `INSERT INTO products (${NAMES.join(', ')}, show)
    SELECT *, (active = 1 AND stock > 0) FROM (SELECT ${NAMES.map(n => F(n, COLS[n])).join(', ')} FROM json_each(?1)) WHERE true
    ON CONFLICT(id) DO UPDATE SET ${UPDATE.map(n => `${n} = excluded.${n}`).join(', ')}
    WHERE ${UPDATE.map(n => `products.${n} IS NOT excluded.${n}`).join(' OR ')}`;

let ready = false;
export async function ensureSchema(env) {
    if (ready) return;
    await env.DB.batch(SCHEMA.map(s => env.DB.prepare(s)));
    ready = true;
}

export async function getState(env) {
    await ensureSchema(env);
    const { results } = await env.DB.prepare('SELECT key, value FROM state').all();
    const s = {};
    for (const r of results) { try { s[r.key] = JSON.parse(r.value); } catch { /* abaikan */ } }
    return s;
}
export const setState = (env, obj) => env.DB.batch(Object.entries(obj).map(([k, v]) => env.DB.prepare('INSERT INTO state (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value WHERE value <> excluded.value').bind(k, JSON.stringify(v))));

/** Panggil POS. Melempar { status, code, message, data } bila ditolak. */
export async function pos(env, method, path, body) {
    let r;
    try { r = await env.POS.call(Number(env.TENANT_ID), method, path, body); }
    catch (e) { console.error('POS tidak bisa dihubungi:', e && e.message); throw Object.assign(new Error('Toko sedang tidak bisa dihubungi. Coba lagi sebentar lagi.'), { status: 503, code: 'pos_down' }); }
    if (r.status >= 400) throw Object.assign(new Error(r.data.error || 'Gagal memproses'), { status: r.status, code: r.data.code || 'error', data: r.data });
    return r.data;
}

/** Ambil pengaturan & tampilan toko saja (tanpa katalog) */
export async function pullConfig(env, st) {
    try {
        const cfg = await pos(env, 'GET', '/config');
        await setState(env, { config: cfg.config, categories: cfg.categories, config_at: Date.now() });
        return cfg;
    } catch (e) {
        if (e.code === 'shop_closed') await setState(env, { config: { ...(st.config || {}), open: false }, synced_at: Date.now() });
        throw e;
    }
}

/** Tarik perubahan dari POS. Aman dijalankan berulang; satu jalan paling banyak MAX halaman (batas subrequest), sisanya jalan berikutnya. */
export async function sync(env, { max = 12 } = {}) {
    const st = await getState(env);
    if (st.lock && Date.now() - st.lock < 60000) return { skipped: 'locked' };
    await setState(env, { lock: Date.now() });
    try {
        await pos(env, 'POST', '/tick', {}).catch(() => { });
        const cfg = await pullConfig(env, st);
        // outlet atau promo berubah → hitung ulang semua harga (hanya baris yang berubah yang ditulis)
        const reset = st.stamp !== cfg.stamp;
        let since = reset ? 0 : st.since || 0, rows = 0, done = false;
        await setState(env, { stamp: cfg.stamp, since });
        for (let i = 0; i < max && !done; i++) {
            const page = await pos(env, 'GET', `/catalog?since=${since}&limit=800`);
            if (page.pages.length) await env.DB.batch(page.pages.map(p => env.DB.prepare(UPSERT).bind(p)));
            rows += page.count; since = page.next; done = page.done;
            await setState(env, { since });
        }
        const extra = {};
        if (done && (rows || !st.counts) && Date.now() - (st.counts_at || 0) > (reset ? 0 : 6 * 3600000)) {
            const top = await pos(env, 'GET', '/top');
            const json = JSON.stringify(top.items);
            await env.DB.batch([
                env.DB.prepare('UPDATE products SET sold = 0 WHERE sold > 0 AND id NOT IN (SELECT json_extract(value, \'$.id\') FROM json_each(?1))').bind(json),
                env.DB.prepare('UPDATE products SET sold = j.sold FROM (SELECT json_extract(value, \'$.id\') AS id, json_extract(value, \'$.sold\') AS sold FROM json_each(?1)) AS j WHERE products.id = j.id AND products.sold <> j.sold').bind(json)
            ]);
            const { results } = await env.DB.prepare('SELECT category_id AS id, COUNT(*) AS n FROM products WHERE show = 1 GROUP BY category_id').all();
            extra.counts = Object.fromEntries(results.map(r => [r.id || 0, r.n]));
            extra.counts_at = Date.now();
        }
        await setState(env, { ...extra, synced_at: Date.now() });
        return { rows, done };
    } finally { await setState(env, { lock: 0 }); }
}
