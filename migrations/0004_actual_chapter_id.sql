-- 九格半 D1 schema v4 — chapter 實際來源章節 id（alt / 合併章節用）
-- source_chapter_id 保留為 (title_id, source_chapter_id) 唯一鍵；actual_source_chapter_id 才是原站章節 id，
-- 用於 /i/ 路徑、R2 page list、Reader 圖片 URL。

ALTER TABLE chapter ADD COLUMN actual_source_chapter_id TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_chapter_actual_lookup
  ON chapter(source, source_external_key, source_external_id, actual_source_chapter_id);
