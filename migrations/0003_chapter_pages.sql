-- 九格半 D1 schema v3 — 動態 Reader＋章節 page list 存 D1
-- 目的：L2 章節可以由 crawler 隨時新增，Reader Function 直接讀 D1 pages_json＋R2 圖片，
-- 唔使為每話 build 靜態 /read 頁，亦唔使逐個 page list 上傳 R2 先可讀。

ALTER TABLE chapter ADD COLUMN source TEXT NOT NULL DEFAULT '';
ALTER TABLE chapter ADD COLUMN source_external_key TEXT NOT NULL DEFAULT '';
ALTER TABLE chapter ADD COLUMN source_external_id TEXT NOT NULL DEFAULT '';
ALTER TABLE chapter ADD COLUMN pages_json TEXT NOT NULL DEFAULT '[]';

CREATE INDEX IF NOT EXISTS idx_chapter_pages_lookup
  ON chapter(source, source_external_key, source_external_id, source_chapter_id);
