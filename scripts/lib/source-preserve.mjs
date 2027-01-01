/**
 * Sync scripts 共用：喺覆寫 source JSON 之前，將舊檔入面「今次 discovery 冇再出現嘅作品」
 * 同「仍然存在章節嘅 pages」保留落嚟，避免熱門榜輪替或 sync 失敗令已抓 L2 內頁／作品消失。
 */
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';

export async function mergeExistingSource(outFile, titles) {
  if (!existsSync(outFile)) return titles;
  /** @type {any} */
  let old;
  try {
    old = JSON.parse(await readFile(outFile, 'utf8'));
  } catch {
    return titles;
  }
  const oldTitles = Array.isArray(old?.titles) ? old.titles : [];
  if (oldTitles.length === 0) return titles;
  // 來源今次 discovery 完全失敗（0 部）時，保留舊檔全部作品，避免一次 transient 失敗洗走 source
  if (titles.length === 0) return oldTitles;

  /** @type {Map<string, any>} */
  const oldChapterById = new Map();
  for (const t of oldTitles) {
    for (const ch of t.chapters ?? []) {
      if (ch?.id) oldChapterById.set(ch.id, ch);
    }
  }

  for (const t of titles) {
    for (const ch of t.chapters ?? []) {
      if (!Array.isArray(ch.pages) || ch.pages.length === 0) {
        const cached = oldChapterById.get(ch.id);
        if (Array.isArray(cached?.pages) && cached.pages.length > 0) {
          ch.pages = cached.pages;
          ch.expiresAt = cached.expiresAt ?? null;
        }
      }
    }
    const hasPages = (t.chapters ?? []).some((ch) => Array.isArray(ch.pages) && ch.pages.length > 0);
    if (hasPages) t.mode = 'L2';
  }

  const seen = new Set(titles.map((t) => t.id));
  for (const oldTitle of oldTitles) {
    if (!oldTitle?.id || seen.has(oldTitle.id)) continue;
    // 保留已抓內頁嘅舊作品（唔好因熱門榜輪替失去可讀章節）；純 L1 舊作品可以自然輪替，避免 source/library 無限膨脹。
    const hasPages = (oldTitle.chapters ?? []).some((ch) => Array.isArray(ch.pages) && ch.pages.length > 0);
    if (hasPages) {
      titles.push(oldTitle);
      seen.add(oldTitle.id);
    }
  }
  return titles;
}
