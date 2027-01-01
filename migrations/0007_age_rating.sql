-- 18+ age rating for titles (general | r15 | r18); manual admin override survives sync-d1
ALTER TABLE title ADD COLUMN age_rating TEXT NOT NULL DEFAULT 'general';
ALTER TABLE title ADD COLUMN age_rating_source TEXT NOT NULL DEFAULT 'auto';
