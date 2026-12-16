-- Konten landing page rela.my.id (CMS di Superadmin → Website): key = 'draft' | 'published' | 'preview'
CREATE TABLE IF NOT EXISTS site_content (
    key TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    updated_by TEXT
);
