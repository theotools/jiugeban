-- 九格半 D1 schema v6 — canonical chapter grouping、state rev、sync source、第九格半互動
-- 只加欄／加表／加 index；相容 0001–0005。

ALTER TABLE chapter ADD COLUMN is_alt INTEGER NOT NULL DEFAULT 0;
ALTER TABLE chapter ADD COLUMN canonical_chapter_id TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_chapter_title_canonical ON chapter(title_id, is_alt, canonical_chapter_id);
CREATE INDEX IF NOT EXISTS idx_chapter_canonical ON chapter(canonical_chapter_id);

ALTER TABLE user_account ADD COLUMN state_rev INTEGER NOT NULL DEFAULT 0;

INSERT OR IGNORE INTO source (key, name, base_url) VALUES ('sync', 'D1 Sync', 'https://jiugeban.pages.dev/');

-- 第九格半：章節表情反應＋短評（reader 用）
CREATE TABLE IF NOT EXISTS chapter_reaction (
  chapter_id  TEXT NOT NULL,
  title_id    TEXT NOT NULL DEFAULT '',
  emoji       TEXT NOT NULL,
  count       INTEGER NOT NULL DEFAULT 0,
  updated_at  INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (chapter_id, emoji)
);

CREATE TABLE IF NOT EXISTS chapter_comment (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  chapter_id    TEXT NOT NULL,
  title_id      TEXT NOT NULL DEFAULT '',
  user_id       TEXT REFERENCES user_account(id) ON DELETE SET NULL,
  display_name  TEXT NOT NULL DEFAULT '',
  body          TEXT NOT NULL,
  spoiler       INTEGER NOT NULL DEFAULT 0,
  status        TEXT NOT NULL DEFAULT 'visible' CHECK (status IN ('visible', 'hidden')),
  created_at    INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_chapter_comment_chapter
  ON chapter_comment(chapter_id, status, created_at DESC);
