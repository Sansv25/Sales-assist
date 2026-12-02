-- ============================================================
-- Migration Tahap 7-8: Tambah kolom baru ke tabel existing
-- Jalankan di Supabase SQL Editor (aman jika sudah dijalankan)
-- ============================================================

-- Kolom tambahan untuk prospects
ALTER TABLE prospects ADD COLUMN IF NOT EXISTS platform  TEXT NOT NULL DEFAULT 'facebook';
ALTER TABLE prospects ADD COLUMN IF NOT EXISTS url       TEXT;
ALTER TABLE prospects ADD COLUMN IF NOT EXISTS draft_comments JSONB;
ALTER TABLE prospects ADD COLUMN IF NOT EXISTS draft_dms      JSONB;

-- Rename note → note (sudah ada), followup_at (sudah ada)
-- Tambah status baru jika constraint perlu diperluas:
-- ALTER TABLE prospects DROP CONSTRAINT IF EXISTS prospects_status_check;
-- ALTER TABLE prospects ADD CONSTRAINT prospects_status_check
--   CHECK (status IN ('baru','dihubungi','follow-up','closing','tidak minat'));

-- Kolom tambahan untuk templates
ALTER TABLE templates ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'komentar';
ALTER TABLE templates ADD COLUMN IF NOT EXISTS note     TEXT;
ALTER TABLE templates ADD COLUMN IF NOT EXISTS active   BOOLEAN NOT NULL DEFAULT TRUE;

-- Izin akses via anon key (jalankan jika belum ada)
GRANT SELECT, INSERT, UPDATE, DELETE ON prospects TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON templates TO anon;
