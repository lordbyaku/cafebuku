// Migrasi skema SQLite per tenant (Durable Object). Tambahkan migrasi baru di akhir array; jangan ubah yang lama.
export const MIGRATIONS = [
    // v1 — skema awal
    `
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT) WITHOUT ROWID;

    CREATE TABLE IF NOT EXISTS outlets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT NOT NULL,
        name TEXT NOT NULL,
        address TEXT DEFAULT '',
        phone TEXT DEFAULT '',
        tz_offset_min INTEGER NOT NULL DEFAULT 420,
        day_cutoff_hour INTEGER NOT NULL DEFAULT 4,
        tax_rate REAL NOT NULL DEFAULT 10,
        tax_label TEXT NOT NULL DEFAULT 'PBJT',
        service_rate REAL NOT NULL DEFAULT 0,
        tax_on_service INTEGER NOT NULL DEFAULT 1,
        tax_inclusive INTEGER NOT NULL DEFAULT 0,
        cash_rounding INTEGER NOT NULL DEFAULT 0,
        receipt_header TEXT DEFAULT '',
        receipt_footer TEXT DEFAULT 'Terima kasih',
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS staff (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        pin_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('manager','cashier','waiter','kitchen')),
        outlet_ids TEXT NOT NULL DEFAULT '[]',
        permissions TEXT,
        failed INTEGER NOT NULL DEFAULT 0,
        locked_until INTEGER,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS categories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        color TEXT DEFAULT '#f97316',
        station TEXT NOT NULL DEFAULT 'Dapur',
        sort INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS modifier_groups (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        min_select INTEGER NOT NULL DEFAULT 0,
        max_select INTEGER NOT NULL DEFAULT 1,
        options TEXT NOT NULL DEFAULT '[]',
        is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS menus (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        category_id INTEGER,
        name TEXT NOT NULL,
        sku TEXT DEFAULT '',
        description TEXT DEFAULT '',
        price INTEGER NOT NULL DEFAULT 0,
        station TEXT,
        taxable INTEGER NOT NULL DEFAULT 1,
        image_id TEXT,
        color TEXT,
        modifier_group_ids TEXT NOT NULL DEFAULT '[]',
        recipe TEXT NOT NULL DEFAULT '[]',
        is_active INTEGER NOT NULL DEFAULT 1,
        sort INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_menus_cat ON menus(category_id);

    CREATE TABLE IF NOT EXISTS outlet_menus (
        outlet_id INTEGER NOT NULL,
        menu_id INTEGER NOT NULL,
        price INTEGER,
        is_available INTEGER NOT NULL DEFAULT 1,
        sold_out_date TEXT,
        PRIMARY KEY (outlet_id, menu_id)
    ) WITHOUT ROWID;

    CREATE TABLE IF NOT EXISTS channel_prices (
        channel TEXT NOT NULL,
        menu_id INTEGER NOT NULL,
        price INTEGER NOT NULL,
        PRIMARY KEY (channel, menu_id)
    ) WITHOUT ROWID;

    CREATE TABLE IF NOT EXISTS areas (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        outlet_id INTEGER NOT NULL,
        name TEXT NOT NULL,
        sort INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS tables (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        outlet_id INTEGER NOT NULL,
        area_id INTEGER,
        name TEXT NOT NULL,
        capacity INTEGER NOT NULL DEFAULT 4,
        sort INTEGER NOT NULL DEFAULT 0,
        dirty INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1
    );
    CREATE INDEX IF NOT EXISTS idx_tables_outlet ON tables(outlet_id);

    CREATE TABLE IF NOT EXISTS customers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        phone TEXT DEFAULT '',
        email TEXT DEFAULT '',
        note TEXT DEFAULT '',
        points INTEGER NOT NULL DEFAULT 0,
        visits INTEGER NOT NULL DEFAULT 0,
        total_spent INTEGER NOT NULL DEFAULT 0,
        last_visit_at INTEGER,
        created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone);

    CREATE TABLE IF NOT EXISTS promos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        type TEXT NOT NULL CHECK (type IN ('percent','amount')),
        value INTEGER NOT NULL,
        min_subtotal INTEGER NOT NULL DEFAULT 0,
        days TEXT NOT NULL DEFAULT '[]',
        start_time TEXT DEFAULT '',
        end_time TEXT DEFAULT '',
        start_date TEXT DEFAULT '',
        end_date TEXT DEFAULT '',
        outlet_ids TEXT NOT NULL DEFAULT '[]',
        channels TEXT NOT NULL DEFAULT '[]',
        auto_apply INTEGER NOT NULL DEFAULT 1,
        is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS shifts (
        id TEXT PRIMARY KEY,
        outlet_id INTEGER NOT NULL,
        device_id TEXT,
        staff_id INTEGER,
        staff_name TEXT,
        business_date TEXT NOT NULL,
        opening_cash INTEGER NOT NULL DEFAULT 0,
        expected_cash INTEGER,
        closing_cash INTEGER,
        status TEXT NOT NULL DEFAULT 'open',
        summary TEXT,
        note TEXT DEFAULT '',
        opened_at INTEGER NOT NULL,
        closed_at INTEGER,
        closed_by INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_shifts_outlet ON shifts(outlet_id, business_date);

    CREATE TABLE IF NOT EXISTS cash_movements (
        id TEXT PRIMARY KEY,
        shift_id TEXT NOT NULL,
        outlet_id INTEGER NOT NULL,
        type TEXT NOT NULL CHECK (type IN ('in','out','no_sale')),
        amount INTEGER NOT NULL DEFAULT 0,
        note TEXT DEFAULT '',
        staff_id INTEGER,
        created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_cash_shift ON cash_movements(shift_id);

    CREATE TABLE IF NOT EXISTS orders (
        id TEXT PRIMARY KEY,
        outlet_id INTEGER NOT NULL,
        order_no TEXT NOT NULL,
        business_date TEXT NOT NULL,
        type TEXT NOT NULL,
        channel TEXT NOT NULL,
        table_id INTEGER,
        status TEXT NOT NULL,
        customer_id INTEGER,
        staff_id INTEGER,
        shift_id TEXT,
        total INTEGER NOT NULL DEFAULT 0,
        data TEXT NOT NULL,
        opened_at INTEGER NOT NULL,
        closed_at INTEGER,
        updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_orders_date ON orders(outlet_id, business_date);
    CREATE INDEX IF NOT EXISTS idx_orders_open ON orders(outlet_id, status) WHERE status = 'open';
    CREATE INDEX IF NOT EXISTS idx_orders_shift ON orders(shift_id);

    CREATE TABLE IF NOT EXISTS kitchen_tickets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        outlet_id INTEGER NOT NULL,
        order_id TEXT NOT NULL,
        ticket_no INTEGER NOT NULL,
        station TEXT NOT NULL,
        label TEXT NOT NULL,
        order_type TEXT,
        items TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'new',
        created_at INTEGER NOT NULL,
        started_at INTEGER,
        done_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_tickets_active ON kitchen_tickets(outlet_id, status);
    CREATE INDEX IF NOT EXISTS idx_tickets_order ON kitchen_tickets(order_id);

    CREATE TABLE IF NOT EXISTS counters (key TEXT PRIMARY KEY, value INTEGER NOT NULL) WITHOUT ROWID;

    CREATE TABLE IF NOT EXISTS ops (
        op_id TEXT PRIMARY KEY,
        type TEXT NOT NULL,
        ok INTEGER NOT NULL,
        result TEXT,
        created_at INTEGER NOT NULL
    ) WITHOUT ROWID;

    CREATE TABLE IF NOT EXISTS sales_daily (
        outlet_id INTEGER NOT NULL, business_date TEXT NOT NULL, channel TEXT NOT NULL,
        trx INTEGER NOT NULL DEFAULT 0, guests INTEGER NOT NULL DEFAULT 0, gross INTEGER NOT NULL DEFAULT 0,
        discount INTEGER NOT NULL DEFAULT 0, net INTEGER NOT NULL DEFAULT 0, service INTEGER NOT NULL DEFAULT 0,
        tax INTEGER NOT NULL DEFAULT 0, rounding INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL DEFAULT 0,
        commission INTEGER NOT NULL DEFAULT 0, tip INTEGER NOT NULL DEFAULT 0, cost INTEGER NOT NULL DEFAULT 0,
        refund_trx INTEGER NOT NULL DEFAULT 0, refund_total INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (outlet_id, business_date, channel)
    ) WITHOUT ROWID;

    CREATE TABLE IF NOT EXISTS sales_hourly (
        outlet_id INTEGER NOT NULL, business_date TEXT NOT NULL, hour INTEGER NOT NULL,
        trx INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (outlet_id, business_date, hour)
    ) WITHOUT ROWID;

    CREATE TABLE IF NOT EXISTS sales_items_daily (
        outlet_id INTEGER NOT NULL, business_date TEXT NOT NULL, item_key TEXT NOT NULL,
        menu_id INTEGER, name TEXT NOT NULL, category_id INTEGER,
        qty INTEGER NOT NULL DEFAULT 0, gross INTEGER NOT NULL DEFAULT 0, cost INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (outlet_id, business_date, item_key)
    ) WITHOUT ROWID;

    CREATE TABLE IF NOT EXISTS payments_daily (
        outlet_id INTEGER NOT NULL, business_date TEXT NOT NULL, method TEXT NOT NULL,
        name TEXT, count INTEGER NOT NULL DEFAULT 0, amount INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (outlet_id, business_date, method)
    ) WITHOUT ROWID;

    CREATE TABLE IF NOT EXISTS day_closes (
        outlet_id INTEGER NOT NULL, business_date TEXT NOT NULL,
        summary TEXT NOT NULL, closed_by TEXT, closed_at INTEGER NOT NULL,
        PRIMARY KEY (outlet_id, business_date)
    ) WITHOUT ROWID;

    CREATE TABLE IF NOT EXISTS suppliers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL, phone TEXT DEFAULT '', note TEXT DEFAULT '', is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS ingredients (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        unit TEXT NOT NULL DEFAULT 'gr',
        cost REAL NOT NULL DEFAULT 0,
        min_stock REAL NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS stock (
        outlet_id INTEGER NOT NULL, ingredient_id INTEGER NOT NULL, qty REAL NOT NULL DEFAULT 0,
        PRIMARY KEY (outlet_id, ingredient_id)
    ) WITHOUT ROWID;

    CREATE TABLE IF NOT EXISTS stock_moves (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        outlet_id INTEGER NOT NULL,
        type TEXT NOT NULL,
        ref TEXT,
        items TEXT NOT NULL,
        note TEXT DEFAULT '',
        total_cost INTEGER NOT NULL DEFAULT 0,
        by_name TEXT,
        created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_moves_outlet ON stock_moves(outlet_id, created_at);

    CREATE TABLE IF NOT EXISTS audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        outlet_id INTEGER,
        action TEXT NOT NULL,
        ref TEXT,
        actor TEXT,
        data TEXT,
        created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_audit_time ON audit_logs(created_at);

    CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, mime TEXT NOT NULL, data BLOB NOT NULL, created_at INTEGER NOT NULL) WITHOUT ROWID;

    CREATE TABLE IF NOT EXISTS revoked_devices (device_id TEXT PRIMARY KEY, revoked_at INTEGER NOT NULL) WITHOUT ROWID;
    `,
    // v2 — verifier PIN khusus tablet (terpisah dari hash server) untuk login/persetujuan offline
    `
    ALTER TABLE staff ADD COLUMN pin_check TEXT;
    `,
    // v3 — pesan mandiri (QR meja): kode rahasia per meja, saklar per outlet, antrean pesanan tamu
    `
    ALTER TABLE tables ADD COLUMN qr_token TEXT;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_tables_qr ON tables(qr_token);
    ALTER TABLE outlets ADD COLUMN self_order INTEGER NOT NULL DEFAULT 1;
    CREATE TABLE IF NOT EXISTS self_orders (
        id TEXT PRIMARY KEY,
        outlet_id INTEGER NOT NULL,
        table_id INTEGER NOT NULL,
        table_name TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        guest_name TEXT NOT NULL DEFAULT '',
        note TEXT NOT NULL DEFAULT '',
        items TEXT NOT NULL,
        total INTEGER NOT NULL DEFAULT 0,
        client_id TEXT,
        order_id TEXT,
        order_no TEXT,
        reason TEXT,
        handled_by TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS idx_self_orders_outlet ON self_orders(outlet_id, status, created_at);
    CREATE INDEX IF NOT EXISTS idx_self_orders_table ON self_orders(table_id, created_at);
    `,
    // v4 — Paket Promo: menu berisi beberapa menu (JSON isi/pilihan/jadwal); jumlah menu terjual lewat paket per hari
    `
    ALTER TABLE menus ADD COLUMN bundle TEXT;
    ALTER TABLE sales_items_daily ADD COLUMN bundle_qty INTEGER NOT NULL DEFAULT 0;
    `,
    // v5 — saklar per outlet: transaksi wajib di dalam shift kasir (1, bawaan) atau boleh tanpa shift (0)
    `
    ALTER TABLE outlets ADD COLUMN require_shift INTEGER NOT NULL DEFAULT 1;
    `,
    // v6 — Toko Buku: departemen per outlet, katalog produk ritel (buku/ATK), stok per judul per outlet, kartu stok,
    // dokumen stok (PO, penerimaan, retur, transfer, opname, penyesuaian), konsinyasi, biaya, aturan harga, laporan per departemen
    `
    ALTER TABLE outlets ADD COLUMN has_books INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE outlets ADD COLUMN has_cafe INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE outlets ADD COLUMN retail_tax_rate REAL NOT NULL DEFAULT 0;
    ALTER TABLE outlets ADD COLUMN retail_tax_label TEXT NOT NULL DEFAULT 'PPN';

    CREATE TABLE IF NOT EXISTS product_categories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'book' CHECK (kind IN ('book','merch')),
        color TEXT DEFAULT '#0ea5e9',
        taxable INTEGER NOT NULL DEFAULT 0,
        sort INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS products (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        barcode TEXT NOT NULL DEFAULT '',
        isbn TEXT NOT NULL DEFAULT '',
        sku TEXT NOT NULL DEFAULT '',
        name TEXT NOT NULL,
        author TEXT NOT NULL DEFAULT '',
        publisher TEXT NOT NULL DEFAULT '',
        year INTEGER,
        language TEXT NOT NULL DEFAULT '',
        format TEXT NOT NULL DEFAULT '',
        pages INTEGER,
        description TEXT NOT NULL DEFAULT '',
        category_id INTEGER,
        kind TEXT NOT NULL DEFAULT 'book' CHECK (kind IN ('book','merch')),
        price INTEGER NOT NULL DEFAULT 0,
        compare_price INTEGER,
        cost REAL NOT NULL DEFAULT 0,
        taxable INTEGER NOT NULL DEFAULT 0,
        ownership TEXT NOT NULL DEFAULT 'owned' CHECK (ownership IN ('owned','consign')),
        supplier_id INTEGER,
        consign_scheme TEXT,
        consign_value REAL,
        image_id TEXT,
        min_stock INTEGER NOT NULL DEFAULT 2,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode) WHERE barcode != '';
    CREATE INDEX IF NOT EXISTS idx_products_isbn ON products(isbn) WHERE isbn != '';
    CREATE INDEX IF NOT EXISTS idx_products_sku ON products(sku) WHERE sku != '';
    CREATE INDEX IF NOT EXISTS idx_products_updated ON products(updated_at);
    CREATE INDEX IF NOT EXISTS idx_products_name ON products(name);
    CREATE INDEX IF NOT EXISTS idx_products_supplier ON products(supplier_id);

    CREATE TABLE IF NOT EXISTS product_stock (
        outlet_id INTEGER NOT NULL,
        product_id INTEGER NOT NULL,
        qty INTEGER NOT NULL DEFAULT 0,
        price INTEGER,
        shelf TEXT NOT NULL DEFAULT '',
        min_stock INTEGER,
        last_sold_at INTEGER,
        last_in_at INTEGER,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (outlet_id, product_id)
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS idx_pstock_updated ON product_stock(outlet_id, updated_at);
    CREATE INDEX IF NOT EXISTS idx_pstock_product ON product_stock(product_id);

    CREATE TABLE IF NOT EXISTS product_moves (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        outlet_id INTEGER NOT NULL,
        product_id INTEGER NOT NULL,
        type TEXT NOT NULL,
        qty INTEGER NOT NULL,
        balance INTEGER NOT NULL DEFAULT 0,
        unit_cost INTEGER NOT NULL DEFAULT 0,
        ref TEXT,
        doc_id TEXT,
        note TEXT DEFAULT '',
        by_name TEXT,
        created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_pmoves_product ON product_moves(product_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_pmoves_outlet ON product_moves(outlet_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_pmoves_doc ON product_moves(doc_id);

    CREATE TABLE IF NOT EXISTS stock_docs (
        id TEXT PRIMARY KEY,
        doc_no TEXT NOT NULL,
        type TEXT NOT NULL,
        status TEXT NOT NULL,
        outlet_id INTEGER NOT NULL,
        to_outlet_id INTEGER,
        supplier_id INTEGER,
        ownership TEXT NOT NULL DEFAULT 'owned',
        ref_id TEXT,
        items TEXT NOT NULL DEFAULT '[]',
        total INTEGER NOT NULL DEFAULT 0,
        due_date TEXT,
        paid INTEGER NOT NULL DEFAULT 0,
        paid_at INTEGER,
        pay_note TEXT,
        note TEXT DEFAULT '',
        data TEXT,
        by_name TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS idx_docs_type ON stock_docs(type, status, created_at);
    CREATE INDEX IF NOT EXISTS idx_docs_outlet ON stock_docs(outlet_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_docs_to ON stock_docs(to_outlet_id, status);

    ALTER TABLE suppliers ADD COLUMN email TEXT NOT NULL DEFAULT '';
    ALTER TABLE suppliers ADD COLUMN address TEXT NOT NULL DEFAULT '';
    ALTER TABLE suppliers ADD COLUMN bank TEXT NOT NULL DEFAULT '';
    ALTER TABLE suppliers ADD COLUMN pay_terms INTEGER NOT NULL DEFAULT 30;
    ALTER TABLE suppliers ADD COLUMN consign_scheme TEXT NOT NULL DEFAULT 'percent_revenue';
    ALTER TABLE suppliers ADD COLUMN consign_value REAL NOT NULL DEFAULT 70;
    ALTER TABLE suppliers ADD COLUMN discount_mode TEXT NOT NULL DEFAULT 'store';

    CREATE TABLE IF NOT EXISTS consign_ledger (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        outlet_id INTEGER NOT NULL,
        supplier_id INTEGER NOT NULL,
        product_id INTEGER NOT NULL,
        order_id TEXT NOT NULL,
        order_no TEXT,
        item_id TEXT NOT NULL,
        business_date TEXT NOT NULL,
        qty INTEGER NOT NULL,
        gross INTEGER NOT NULL,
        net INTEGER NOT NULL,
        supplier_share INTEGER NOT NULL,
        store_commission INTEGER NOT NULL,
        scheme TEXT NOT NULL,
        scheme_value REAL NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','settled','reversed')),
        settlement_id TEXT,
        created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_consign_supplier ON consign_ledger(supplier_id, status, business_date);
    CREATE INDEX IF NOT EXISTS idx_consign_order ON consign_ledger(order_id);
    CREATE INDEX IF NOT EXISTS idx_consign_settlement ON consign_ledger(settlement_id);

    CREATE TABLE IF NOT EXISTS consign_settlements (
        id TEXT PRIMARY KEY,
        doc_no TEXT NOT NULL,
        supplier_id INTEGER NOT NULL,
        outlet_id INTEGER,
        period_from TEXT NOT NULL,
        period_to TEXT NOT NULL,
        qty INTEGER NOT NULL DEFAULT 0,
        total_sales INTEGER NOT NULL DEFAULT 0,
        total_supplier INTEGER NOT NULL DEFAULT 0,
        total_store INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','paid','cancelled')),
        paid_at INTEGER,
        pay_note TEXT,
        note TEXT DEFAULT '',
        by_name TEXT,
        created_at INTEGER NOT NULL
    ) WITHOUT ROWID;

    CREATE TABLE IF NOT EXISTS expenses (
        id TEXT PRIMARY KEY,
        outlet_id INTEGER NOT NULL,
        dept TEXT NOT NULL CHECK (dept IN ('book','cafe','shared')),
        category TEXT NOT NULL,
        amount INTEGER NOT NULL,
        business_date TEXT NOT NULL,
        note TEXT DEFAULT '',
        by_name TEXT,
        created_at INTEGER NOT NULL
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(outlet_id, business_date);

    CREATE TABLE IF NOT EXISTS price_rules (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        scope TEXT NOT NULL CHECK (scope IN ('all','category','publisher','author','supplier')),
        target TEXT NOT NULL DEFAULT '',
        pct REAL NOT NULL,
        start_date TEXT NOT NULL DEFAULT '',
        end_date TEXT NOT NULL DEFAULT '',
        outlet_ids TEXT NOT NULL DEFAULT '[]',
        is_active INTEGER NOT NULL DEFAULT 1,
        updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sale_returns (
        id TEXT PRIMARY KEY,
        outlet_id INTEGER NOT NULL,
        order_id TEXT NOT NULL,
        order_no TEXT NOT NULL,
        business_date TEXT NOT NULL,
        shift_id TEXT,
        items TEXT NOT NULL,
        amount INTEGER NOT NULL,
        method TEXT NOT NULL,
        used INTEGER NOT NULL DEFAULT 0,
        used_order_id TEXT,
        reason TEXT NOT NULL,
        staff_id INTEGER,
        by_name TEXT,
        created_at INTEGER NOT NULL
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS idx_returns_order ON sale_returns(order_id);
    CREATE INDEX IF NOT EXISTS idx_returns_shift ON sale_returns(shift_id);

    CREATE TABLE IF NOT EXISTS sales_dept_daily (
        outlet_id INTEGER NOT NULL, business_date TEXT NOT NULL, dept TEXT NOT NULL,
        trx INTEGER NOT NULL DEFAULT 0, qty INTEGER NOT NULL DEFAULT 0, gross INTEGER NOT NULL DEFAULT 0,
        discount INTEGER NOT NULL DEFAULT 0, net INTEGER NOT NULL DEFAULT 0, service INTEGER NOT NULL DEFAULT 0,
        tax INTEGER NOT NULL DEFAULT 0, rounding INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL DEFAULT 0,
        cost INTEGER NOT NULL DEFAULT 0, consign_sales INTEGER NOT NULL DEFAULT 0, consign_share INTEGER NOT NULL DEFAULT 0,
        refund_total INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (outlet_id, business_date, dept)
    ) WITHOUT ROWID;

    ALTER TABLE sales_items_daily ADD COLUMN product_id INTEGER;
    ALTER TABLE sales_items_daily ADD COLUMN dept TEXT NOT NULL DEFAULT 'cafe';
    CREATE INDEX IF NOT EXISTS idx_sid_product ON sales_items_daily(product_id, business_date);
    `,
    // v7 — jenis supplier: beli putus (regular), penitip konsinyasi (consign), atau keduanya (both); data lama diturunkan dari produknya
    `
    ALTER TABLE suppliers ADD COLUMN kind TEXT NOT NULL DEFAULT 'regular';
    UPDATE suppliers SET kind = CASE
        WHEN EXISTS (SELECT 1 FROM products p WHERE p.supplier_id = suppliers.id AND p.ownership = 'consign')
         AND EXISTS (SELECT 1 FROM products p WHERE p.supplier_id = suppliers.id AND p.ownership = 'owned') THEN 'both'
        WHEN EXISTS (SELECT 1 FROM products p WHERE p.supplier_id = suppliers.id AND p.ownership = 'consign') THEN 'consign'
        ELSE 'regular' END;
    `,
    // v8 — pre-order buku dengan DP & voucher/gift card. Uang titipan pelanggan (bukan penjualan) dicatat di deposit_moves.
    `
    CREATE TABLE IF NOT EXISTS gift_cards (
        code TEXT PRIMARY KEY,
        kind TEXT NOT NULL DEFAULT 'gift' CHECK (kind IN ('gift','promo')),
        outlet_id INTEGER,
        amount INTEGER NOT NULL,
        balance INTEGER NOT NULL,
        customer_name TEXT DEFAULT '',
        phone TEXT DEFAULT '',
        note TEXT DEFAULT '',
        expires_on TEXT,
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','void')),
        by_name TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS preorders (
        id TEXT PRIMARY KEY,
        doc_no TEXT NOT NULL UNIQUE,
        outlet_id INTEGER NOT NULL,
        customer_name TEXT NOT NULL,
        phone TEXT DEFAULT '',
        items TEXT NOT NULL DEFAULT '[]',
        total INTEGER NOT NULL DEFAULT 0,
        deposit INTEGER NOT NULL DEFAULT 0,
        used INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','ready','done','cancelled')),
        due_date TEXT,
        note TEXT DEFAULT '',
        order_id TEXT,
        order_no TEXT,
        cancel_mode TEXT,
        cancel_reason TEXT,
        by_name TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS idx_preorders_status ON preorders(status, outlet_id);
    CREATE TABLE IF NOT EXISTS deposit_moves (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        ref TEXT NOT NULL,
        outlet_id INTEGER,
        type TEXT NOT NULL,
        amount INTEGER NOT NULL,
        method TEXT,
        method_type TEXT,
        shift_id TEXT,
        order_id TEXT,
        order_no TEXT,
        business_date TEXT NOT NULL,
        by_name TEXT,
        note TEXT DEFAULT '',
        created_at INTEGER NOT NULL
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS idx_dmoves_shift ON deposit_moves(shift_id);
    CREATE INDEX IF NOT EXISTS idx_dmoves_ref ON deposit_moves(kind, ref);
    CREATE INDEX IF NOT EXISTS idx_dmoves_order ON deposit_moves(order_id);
    CREATE INDEX IF NOT EXISTS idx_dmoves_date ON deposit_moves(business_date, outlet_id);
    `,
    // v1.2.4 — indeks hemat baca baris (kuota Durable Objects): cek titipan, hak penitip pending, stok minus, log konflik
    `
    CREATE INDEX IF NOT EXISTS idx_products_consign ON products(id) WHERE ownership = 'consign';
    CREATE INDEX IF NOT EXISTS idx_consign_pending ON consign_ledger(id) WHERE status = 'pending';
    CREATE INDEX IF NOT EXISTS idx_pstock_negative ON product_stock(outlet_id, qty) WHERE qty < 0;
    CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_logs(action, created_at);
    `,
    // Toko online: berat & tampil di website per judul, stok ditahan pesanan belum dibayar, pesanan website
    `
    ALTER TABLE products ADD COLUMN weight INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE products ADD COLUMN online INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE product_stock ADD COLUMN reserved INTEGER NOT NULL DEFAULT 0;
    CREATE TABLE IF NOT EXISTS web_orders (
        id TEXT PRIMARY KEY,
        token TEXT NOT NULL UNIQUE,
        client_key TEXT NOT NULL UNIQUE,
        doc_no TEXT NOT NULL UNIQUE,
        outlet_id INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','verifying','paid','packing','ready','shipped','done','cancelled','expired','refunded')),
        held INTEGER NOT NULL DEFAULT 0,
        customer_name TEXT NOT NULL,
        phone TEXT NOT NULL,
        email TEXT DEFAULT '',
        delivery TEXT NOT NULL,
        address TEXT,
        note TEXT DEFAULT '',
        items TEXT NOT NULL,
        subtotal INTEGER NOT NULL,
        tax INTEGER NOT NULL DEFAULT 0,
        shipping INTEGER NOT NULL DEFAULT 0,
        total INTEGER NOT NULL,
        weight INTEGER NOT NULL DEFAULT 0,
        courier TEXT DEFAULT '',
        resi TEXT DEFAULT '',
        pay_method TEXT NOT NULL,
        pay_url TEXT,
        pay_ref TEXT,
        proof_id TEXT,
        proof_note TEXT,
        proof_count INTEGER NOT NULL DEFAULT 0,
        proof_at INTEGER,
        order_id TEXT,
        confirmed_by TEXT,
        cancel_reason TEXT,
        ip_hash TEXT DEFAULT '',
        expires_at INTEGER NOT NULL,
        paid_at INTEGER,
        ready_at INTEGER,
        done_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS idx_web_orders_status ON web_orders(status, created_at);
    CREATE INDEX IF NOT EXISTS idx_web_orders_created ON web_orders(created_at);
    CREATE INDEX IF NOT EXISTS idx_web_orders_phone ON web_orders(phone, status);
    CREATE INDEX IF NOT EXISTS idx_web_orders_ip ON web_orders(ip_hash, created_at);
    CREATE INDEX IF NOT EXISTS idx_web_orders_order ON web_orders(order_id);
    `,
    // Indeks hemat baca baris (kuota Durable Objects): shift terbuka per perangkat & outlet, refund per shift.
    // Parsial, jadi hampir tidak menambah baris ditulis.
    `
    CREATE INDEX IF NOT EXISTS idx_shifts_open_device ON shifts(device_id) WHERE status = 'open';
    CREATE INDEX IF NOT EXISTS idx_shifts_open_outlet ON shifts(outlet_id, business_date) WHERE status = 'open';
    CREATE INDEX IF NOT EXISTS idx_orders_refund_shift ON orders(json_extract(data, '$.refund_shift_id')) WHERE status = 'refunded';
    `,
    // Supplier per departemen: 'book' (toko buku), 'cafe' (bahan kafe), 'both'. Data lama ditebak dari pemakaiannya;
    // yang belum pernah dipakai tetap tampil di keduanya.
    `
    ALTER TABLE suppliers ADD COLUMN dept TEXT NOT NULL DEFAULT 'both';
    UPDATE suppliers SET dept = 'book' WHERE kind <> 'regular' OR id IN (SELECT supplier_id FROM products WHERE supplier_id IS NOT NULL UNION SELECT supplier_id FROM stock_docs WHERE supplier_id IS NOT NULL);
    UPDATE suppliers SET dept = CASE dept WHEN 'book' THEN 'both' ELSE 'cafe' END WHERE id IN (SELECT CAST(substr(ref, 10) AS INTEGER) FROM stock_moves WHERE ref LIKE 'supplier:%');
    `,
    // v1.6.0 — catatan khusus Laba-Rugi (lihat pnl-entries.js) & waktu opname terakhir per bahan (penentu stok awal)
    `
    CREATE TABLE IF NOT EXISTS pnl_entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        outlet_id INTEGER NOT NULL,
        business_date TEXT NOT NULL,
        dept TEXT NOT NULL,
        kind TEXT NOT NULL,
        amount INTEGER NOT NULL,
        product_id INTEGER,
        qty INTEGER NOT NULL DEFAULT 0,
        ref TEXT,
        created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_pnl_date ON pnl_entries(business_date, outlet_id);
    CREATE INDEX IF NOT EXISTS idx_pnl_product ON pnl_entries(product_id, outlet_id) WHERE product_id IS NOT NULL;
    ALTER TABLE stock ADD COLUMN counted_at INTEGER;
    `
];

/** Skema bagi hasil konsinyasi yang didukung (fase 1). value: persen hak supplier / fee toko per unit / harga titip nett per unit */
export const CONSIGN_SCHEMES = ['percent_revenue', 'fixed_fee', 'net_price'];

export const DEFAULT_CHANNELS = [
    { code: 'dine_in', name: 'Dine-in', type: 'dine_in', markup_pct: 0, commission_pct: 0, active: true },
    { code: 'take_away', name: 'Take Away', type: 'take_away', markup_pct: 0, commission_pct: 0, active: true },
    { code: 'delivery', name: 'Delivery', type: 'delivery', markup_pct: 0, commission_pct: 0, active: false },
    { code: 'gofood', name: 'GoFood', type: 'online', markup_pct: 20, commission_pct: 20, active: true },
    { code: 'grabfood', name: 'GrabFood', type: 'online', markup_pct: 20, commission_pct: 20, active: true },
    { code: 'shopeefood', name: 'ShopeeFood', type: 'online', markup_pct: 20, commission_pct: 20, active: false }
];

export const DEFAULT_PAYMENT_METHODS = [
    { code: 'cash', name: 'Tunai', type: 'cash', active: true },
    { code: 'qris', name: 'QRIS', type: 'noncash', active: true },
    { code: 'debit', name: 'Kartu Debit', type: 'noncash', active: true },
    { code: 'credit', name: 'Kartu Kredit', type: 'noncash', active: false },
    { code: 'transfer', name: 'Transfer', type: 'noncash', active: true },
    { code: 'gopay', name: 'GoPay', type: 'noncash', active: false },
    { code: 'ovo', name: 'OVO', type: 'noncash', active: false },
    { code: 'online', name: 'Bayar di Aplikasi', type: 'noncash', active: true },
    { code: 'ar', name: 'Piutang', type: 'noncash', active: false },
    { code: 'compliment', name: 'Kompliment', type: 'noncash', active: true },
    // Kredit dari retur barang (tukar barang) — dipakai otomatis oleh fitur Tukar, bukan dipilih manual
    { code: 'exchange', name: 'Tukar barang', type: 'noncash', active: true, system: true },
    // Voucher / gift card & DP pre-order — saldo dicek server (kode di kolom No. ref)
    { code: 'voucher', name: 'Voucher', type: 'noncash', active: true, system: true },
    { code: 'deposit', name: 'DP Pre-order', type: 'noncash', active: true, system: true }
];

export const DEFAULT_SETTINGS = {
    allow_negative_stock: false, // false: kasir online menolak buku yang stoknya tidak cukup (offline tetap tercatat & ditandai konflik)
    expense_categories: ['Gaji', 'Sewa', 'Listrik & air', 'Internet', 'Perlengkapan', 'Pemasaran', 'Perawatan', 'Lain-lain'],
    loyalty: { enabled: false, amount_per_point: 10000 },
    discount_limit_pct: 10, // diskon manual di atas ini butuh PIN manager
    stations: ['Dapur', 'Bar', 'Pastry'],
    kitchen_targets: {} // menit per stasiun; kosong = 15 menit
};

// Hak akses default per peran staff (PIN)
export const ROLE_PERMS = {
    manager: ['order', 'pay', 'void', 'discount', 'refund', 'shift', 'cash', 'reprint', 'table', 'soldout', 'close_day', 'kds', 'reports', 'inventory'],
    cashier: ['order', 'pay', 'shift', 'cash', 'reprint', 'table', 'soldout'],
    waiter: ['order', 'table'],
    kitchen: ['kds']
};
export const ALL_STAFF_PERMS = ROLE_PERMS.manager;
