/** GET /api/mobile/search?q=...&limit=40 — 手機 App 搜尋（D1 title/author/aliases LIKE） */

import type { AppEnv } from '../../_lib/d1';
import { jsonResponse } from '../../_lib/d1';
import { listCatalogTitles, MOBILE_CORS } from '../../_lib/catalog';

export const onRequestGet: PagesFunction<AppEnv> = async ({ request, env }) => {
  const db = env.DB;
  if (!db) return jsonResponse({ ok: false, error: 'DB binding missing' }, 503, MOBILE_CORS);
  const url = new URL(request.url);
  const q = (url.searchParams.get('q') ?? '').trim();
  if (!q) return jsonResponse({ ok: true, titles: [], count: 0 }, 200, MOBILE_CORS);
  const titles = await listCatalogTitles(db, { q, limit: url.searchParams.get('limit') ?? 40 });
  return jsonResponse({ ok: true, titles, count: titles.length }, 200, MOBILE_CORS);
};
