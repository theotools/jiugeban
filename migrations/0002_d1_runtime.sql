-- 九格半 D1 schema v2 — runtime/admin/takedown slice
-- 只加欄／加 index／加 source；相容 0001 已 remote migrate 嘅 DB。

ALTER TABLE title ADD COLUMN lines_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE title ADD COLUMN internal_chapters INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_title_visible ON title(hidden, mode, hot DESC);
CREATE INDEX IF NOT EXISTS idx_title_slug ON title(slug);

INSERT OR IGNORE INTO source (key, name, base_url) VALUES
  ('copymanga', '拷貝漫畫', 'https://www.mangacopy.com/'),
  ('mangabz', 'Mangabz', 'https://mangabz.com/'),
  ('8comic', '8comic 無限動漫', 'https://www.8comic.com/'),
  ('manhuaren', '漫畫人', 'https://www.manhuaren.com/'),
  ('baozimh', '包子漫畫', 'https://baozimh.org/'),
  ('komiic', 'Komiic', 'https://komiic.com/');
