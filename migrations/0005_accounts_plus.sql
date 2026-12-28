-- 九格半 D1 schema v5 — 帳號／雲端同步／Plus entitlement 骨架
-- 只加新表／index；相容 0001–0004。D1 冇 down migration。

CREATE TABLE IF NOT EXISTS user_account (
  id             TEXT PRIMARY KEY,
  email          TEXT NOT NULL UNIQUE,
  display_name   TEXT NOT NULL DEFAULT '',
  password_hash  TEXT NOT NULL,
  created_at     INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at     INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS user_session (
  token_hash     TEXT PRIMARY KEY,
  user_id        TEXT NOT NULL REFERENCES user_account(id) ON DELETE CASCADE,
  expires_at     INTEGER NOT NULL,
  user_agent     TEXT NOT NULL DEFAULT '',
  created_at     INTEGER NOT NULL DEFAULT (unixepoch()),
  last_seen_at   INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_user_session_user ON user_session(user_id, expires_at);

CREATE TABLE IF NOT EXISTS user_bookshelf (
  user_id    TEXT NOT NULL REFERENCES user_account(id) ON DELETE CASCADE,
  title_id   TEXT NOT NULL,
  slug       TEXT NOT NULL DEFAULT '',
  payload    TEXT NOT NULL DEFAULT '{}',
  at         INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (user_id, title_id)
);

CREATE TABLE IF NOT EXISTS user_history (
  user_id     TEXT NOT NULL REFERENCES user_account(id) ON DELETE CASCADE,
  chapter_id  TEXT NOT NULL,
  title_id    TEXT NOT NULL DEFAULT '',
  payload     TEXT NOT NULL DEFAULT '{}',
  page        INTEGER NOT NULL DEFAULT 1,
  total       INTEGER NOT NULL DEFAULT 0,
  at          INTEGER NOT NULL DEFAULT 0,
  updated_at  INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (user_id, chapter_id)
);

CREATE INDEX IF NOT EXISTS idx_user_history_at ON user_history(user_id, at DESC);

CREATE TABLE IF NOT EXISTS user_daily (
  user_id            TEXT PRIMARY KEY REFERENCES user_account(id) ON DELETE CASCADE,
  last_check_in      TEXT NOT NULL DEFAULT '',
  streak             INTEGER NOT NULL DEFAULT 0,
  coins              INTEGER NOT NULL DEFAULT 0,
  last_spin          TEXT NOT NULL DEFAULT '',
  total_spins        INTEGER NOT NULL DEFAULT 0,
  tickets            INTEGER NOT NULL DEFAULT 0,
  skins              INTEGER NOT NULL DEFAULT 0,
  badges             INTEGER NOT NULL DEFAULT 0,
  rewarded_chapters  TEXT NOT NULL DEFAULT '[]',
  updated_at         INTEGER NOT NULL DEFAULT (unixepoch())
);

-- 真實付款（Stripe／RevenueCat／App Store）日後寫入呢度；現在 admin 手動開通都用同一張表。
CREATE TABLE IF NOT EXISTS user_subscription (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id             TEXT NOT NULL REFERENCES user_account(id) ON DELETE CASCADE,
  plan                TEXT NOT NULL DEFAULT 'plus',
  status              TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'canceled', 'expired')),
  provider            TEXT NOT NULL DEFAULT 'manual',
  provider_ref        TEXT NOT NULL DEFAULT '',
  current_period_end  INTEGER,                         -- NULL = 永久／未定
  created_at          INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at          INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_user_subscription_user ON user_subscription(user_id, status);

-- entitlement 係 runtime 查權益嘅 source of truth；active_until NULL = lifetime，否則 unix 秒。
CREATE TABLE IF NOT EXISTS user_entitlement (
  user_id       TEXT NOT NULL REFERENCES user_account(id) ON DELETE CASCADE,
  feature       TEXT NOT NULL,
  active_until  INTEGER,
  source        TEXT NOT NULL DEFAULT 'manual',
  updated_at    INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (user_id, feature)
);

CREATE TABLE IF NOT EXISTS user_push_token (
  user_id     TEXT NOT NULL REFERENCES user_account(id) ON DELETE CASCADE,
  token       TEXT NOT NULL,
  platform    TEXT NOT NULL DEFAULT '',
  updated_at  INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (user_id, token)
);

-- 章節抓取隊列骨架（background crawler 可寫入；admin 可查進度）
CREATE TABLE IF NOT EXISTS crawl_job (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  source      TEXT NOT NULL,
  title_id    TEXT NOT NULL DEFAULT '',
  chapter_id  TEXT NOT NULL DEFAULT '',
  status      TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed', 'skipped')),
  attempts    INTEGER NOT NULL DEFAULT 0,
  error       TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL DEFAULT (unixepoch()),
  started_at  INTEGER,
  finished_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_crawl_job_status ON crawl_job(status, id);
