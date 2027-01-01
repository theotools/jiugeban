-- 0009: user title requests (search miss → 要求收錄 → expand worker 自動引入)
CREATE TABLE IF NOT EXISTS title_request (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  keyword      TEXT NOT NULL DEFAULT '',
  source       TEXT NOT NULL DEFAULT '',
  external_key TEXT NOT NULL DEFAULT '',
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done', 'failed')),
  error        TEXT NOT NULL DEFAULT '',
  created_at   INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at   INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_title_request_status ON title_request(status, id);
