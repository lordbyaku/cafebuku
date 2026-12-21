-- Usaha demo: transaksi demo harian otomatis (cron tiap jam). Hanya diaktifkan admin untuk usaha demo.
ALTER TABLE tenants ADD COLUMN demo_daily INTEGER NOT NULL DEFAULT 0;
