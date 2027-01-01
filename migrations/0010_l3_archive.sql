-- 0010: L3 permanent archive manifest (bytes stored in R2 l3/ prefix)
CREATE TABLE IF NOT EXISTS l3_archive (
  chapter_id  TEXT PRIMARY KEY,
  title_id    TEXT NOT NULL DEFAULT '',
  source      TEXT NOT NULL DEFAULT '',
  page_count  INTEGER NOT NULL DEFAULT 0,
  status      TEXT NOT NULL DEFAULT 'done',
  archived_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_l3_title ON l3_archive(title_id);
