/** GET /api/mobile/tags — 手機 App 分類題材（按收錄作品數排序） */

import type { AppEnv } from '../../_lib/d1';
import { jsonResponse } from '../../_lib/d1';
import { MOBILE_CORS } from '../../_lib/catalog';

export const onRequestGet: PagesFunction<AppEnv> = async ({ env }) => {
  const db = env.DB;
  if (!db) return jsonResponse({ ok: false, error: 'DB binding missing' }, 503, MOBILE_CORS);
  const res = await db
    .prepare(`SELECT tags_hant, tags_hans FROM title WHERE hidden = 0 AND mode != 'L0'`)
    .all<{ tags_hant: string; tags_hans: string }>();
  const counts = new Map<string, { name: string; nameHans: string; count: number }>();
  for (const row of res.results ?? []) {
    let tags: string[] = [];
    let tagsHans: string[] = [];
    try {
      const a = JSON.parse(row.tags_hant || '[]');
      const b = JSON.parse(row.tags_hans || '[]');
      if (Array.isArray(a)) tags = a.filter((x): x is string => typeof x === 'string');
      if (Array.isArray(b)) tagsHans = b.filter((x): x is string => typeof x === 'string');
    } catch {
      /* ignore */
    }
    tags.forEach((name, i) => {
      const entry = counts.get(name) ?? { name, nameHans: tagsHans[i] ?? name, count: 0 };
      entry.count += 1;
      counts.set(name, entry);
    });
  }
  const tags = [...counts.values()].sort((a, b) => b.count - a.count).slice(0, 80);
  return jsonResponse({ ok: true, tags }, 200, MOBILE_CORS);
};
