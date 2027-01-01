-- 0008: chapter/source health, real title events for trending ranking, query indexes
ALTER TABLE chapter ADD COLUMN health_status TEXT NOT NULL DEFAULT 'unknown';
ALTER TABLE chapter ADD COLUMN last_ok_at INTEGER;
ALTER TABLE chapter ADD COLUMN failure_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE chapter ADD COLUMN next_check_at INTEGER;

CREATE TABLE IF NOT EXISTS source_health (
  source        TEXT PRIMARY KEY,
  last_ok_at    INTEGER,
  last_fail_at  INTEGER,
  success_count INTEGER NOT NULL DEFAULT 0,
  fail_count    INTEGER NOT NULL DEFAULT 0,
  last_error    TEXT NOT NULL DEFAULT '',
  updated_at    INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS title_event (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  event      TEXT NOT NULL,
  title_id   TEXT NOT NULL DEFAULT '',
  slug       TEXT NOT NULL DEFAULT '',
  chapter_id TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_title_event_created ON title_event(created_at, title_id);
CREATE INDEX IF NOT EXISTS idx_title_event_title ON title_event(title_id, event);
CREATE INDEX IF NOT EXISTS idx_title_hot ON title(hot DESC);
CREATE INDEX IF NOT EXISTS idx_title_updated ON title(last_updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_chapter_title_pages ON chapter(title_id, has_pages, ord);
