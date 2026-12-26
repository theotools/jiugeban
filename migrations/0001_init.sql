-- 九格半 D1 schema v1
-- 原則：title.mode 預設 L1；mode 包括 L0（完全下架）、L1（索引/連結）、L2（圖片代理）、L3（全存）。
-- 靜態 build 目前由 src/data/generated/library.json 出資料；D1 係下一 slice 嘅 runtime source of truth。
-- 改 schema 前先 `npm run db:backup`。D1 冇 down migration：加表／加欄安全；改型別要開新表。

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS source (
  key         TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  base_url    TEXT NOT NULL,
  enabled     INTEGER NOT NULL DEFAULT 1,
  health      TEXT NOT NULL DEFAULT 'ok' CHECK (health IN ('ok', 'degraded', 'down')),
  last_ok_at  INTEGER,
  created_at  INTEGER NOT NULL DEFAULT (unixepoch())
);

INSERT OR IGNORE INTO source (key, name, base_url) VALUES
  ('zaimanhua', '再漫畫', 'https://www.zaimanhua.com/'),
  ('manhuagui', '看漫畫', 'https://www.manhuagui.com/');

CREATE TABLE IF NOT EXISTS title (
  id            TEXT PRIMARY KEY,                    -- e.g. zmh-87931
  slug          TEXT NOT NULL UNIQUE,
  source        TEXT NOT NULL REFERENCES source(key),
  external_id   TEXT NOT NULL,
  external_key  TEXT NOT NULL,                       -- zaimanhua comic_py
  title_hant    TEXT NOT NULL,
  title_hans    TEXT NOT NULL,
  aliases       TEXT NOT NULL DEFAULT '[]',          -- JSON array
  author_hant   TEXT NOT NULL DEFAULT '',
  author_hans   TEXT NOT NULL DEFAULT '',
  status        TEXT NOT NULL DEFAULT 'unknown'
                CHECK (status IN ('ongoing', 'completed', 'oneshot', 'unknown')),
  status_label  TEXT NOT NULL DEFAULT '',
  tags_hant     TEXT NOT NULL DEFAULT '[]',
  tags_hans     TEXT NOT NULL DEFAULT '[]',
  description_hant TEXT NOT NULL DEFAULT '',
  description_hans TEXT NOT NULL DEFAULT '',
  cover_url     TEXT NOT NULL DEFAULT '',
  source_url    TEXT NOT NULL DEFAULT '',
  mode          TEXT NOT NULL DEFAULT 'L1'
                CHECK (mode IN ('L0', 'L1', 'L2', 'L3')),
  hidden        INTEGER NOT NULL DEFAULT 0,           -- 1 = L0 完全下架
  epoch         INTEGER NOT NULL DEFAULT 1,           -- 圖片 URL 版本；下架/purge 時 +1
  hot           INTEGER NOT NULL DEFAULT 0,
  priority      INTEGER NOT NULL DEFAULT 0,
  last_updated_at INTEGER,
  latest_chapter_hant TEXT,
  synced_at     INTEGER NOT NULL,
  created_at    INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at    INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_title_hot ON title(hot DESC);
CREATE INDEX IF NOT EXISTS idx_title_mode ON title(mode, priority DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_title_source_ext ON title(source, external_id);

CREATE TABLE IF NOT EXISTS chapter (
  id                TEXT PRIMARY KEY,               -- e.g. zmh-87931-199932
  title_id          TEXT NOT NULL REFERENCES title(id) ON DELETE CASCADE,
  source_chapter_id TEXT NOT NULL,
  title_hant        TEXT NOT NULL,
  title_hans        TEXT NOT NULL,
  ord               INTEGER NOT NULL DEFAULT 0,
  published_at      INTEGER,
  page_count        INTEGER NOT NULL DEFAULT 0,      -- 只喺抓過內頁之後才知
  has_pages         INTEGER NOT NULL DEFAULT 0,      -- 0 = L1 連結；1 = 有 pages 可閱讀
  expires_at        INTEGER,                         -- 簽名到期 unix 秒
  source_url        TEXT NOT NULL,
  fetched_at        INTEGER,                         -- 最近一次抓 chapter 頁
  created_at        INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at        INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE (title_id, source_chapter_id)
);

CREATE INDEX IF NOT EXISTS idx_chapter_title ON chapter(title_id, ord);
CREATE INDEX IF NOT EXISTS idx_chapter_updated ON chapter(updated_at DESC);

-- 圖片快取帳本：R2 物件 key 對應邊一話、邊一頁、幾時過期／幾時 purge
CREATE TABLE IF NOT EXISTS page_cache (
  chapter_id    TEXT NOT NULL REFERENCES chapter(id) ON DELETE CASCADE,
  idx           INTEGER NOT NULL,
  r2_key        TEXT NOT NULL,
  content_hash  TEXT,
  content_type  TEXT NOT NULL DEFAULT 'image/jpeg',
  bytes         INTEGER,
  epoch         INTEGER NOT NULL DEFAULT 1,
  expires_at    INTEGER,                             -- origin 簽名 TTL
  purged_at     INTEGER,
  created_at    INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (chapter_id, idx, epoch)
);

CREATE INDEX IF NOT EXISTS idx_page_cache_expires ON page_cache(expires_at);

-- 下架紀錄：一條投訴一行；scope 可以係全站作品（L0/L1/L2/L3）或單一章節/頁
CREATE TABLE IF NOT EXISTS takedown (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  title_id           TEXT REFERENCES title(id) ON DELETE SET NULL,
  chapter_id         TEXT REFERENCES chapter(id) ON DELETE SET NULL,
  scope              TEXT NOT NULL DEFAULT 'L0' CHECK (scope IN ('L0', 'L1', 'L2', 'L3', 'page')),
  claimant           TEXT NOT NULL DEFAULT '',
  contact            TEXT NOT NULL DEFAULT '',
  note               TEXT NOT NULL DEFAULT '',
  evidence           TEXT NOT NULL DEFAULT '',        -- URL / 截圖 / email message-id
  state              TEXT NOT NULL DEFAULT 'received'
                     CHECK (state IN ('received', 'acting', 'done', 'rejected')),
  received_at        INTEGER NOT NULL DEFAULT (unixepoch()),
  deadline_at        INTEGER,                         -- received_at + 48h
  acted_at           INTEGER,
  purge_verified_at  INTEGER,
  created_at         INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_takedown_title ON takedown(title_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_takedown_state ON takedown(state, deadline_at);

-- Append-only 操作審計（mode 切換、下架、purge、同步）
CREATE TABLE IF NOT EXISTS audit_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  actor      TEXT NOT NULL DEFAULT 'system',          -- email / 'system'
  action     TEXT NOT NULL,                           -- e.g. title.mode, takedown.create, cache.purge
  target     TEXT NOT NULL DEFAULT '',
  payload    TEXT NOT NULL DEFAULT '{}',              -- JSON
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at DESC);

-- 每次 sync 記錄：成功／失敗、抓了幾多、錯誤
CREATE TABLE IF NOT EXISTS crawl_run (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  source      TEXT NOT NULL REFERENCES source(key),
  status      TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'ok', 'partial', 'failed')),
  started_at  INTEGER NOT NULL DEFAULT (unixepoch()),
  finished_at INTEGER,
  stats       TEXT NOT NULL DEFAULT '{}',             -- JSON
  error       TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_crawl_run_source ON crawl_run(source, started_at DESC);
