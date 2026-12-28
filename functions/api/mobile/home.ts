/** GET /api/mobile/home?limit=30 — 手機 App 首頁作品列表（只讀 D1，跟 hidden/L0） */

import type { AppEnv } from '../../_lib/d1';
import { jsonResponse } from '../../_lib/d1';
import { listCatalogTitles, MOBILE_CORS } from '../../_lib/catalog';

export const onRequestGet: PagesFunction<AppEnv> = async ({ request, env }) => {
  const db = env.DB;
  if (!db) return jsonResponse({ ok: false, error: 'DB binding missing' }, 503, MOBILE_CORS);
  const url = new URL(request.url);
  const titles = await listCatalogTitles(db, { limit: url.searchParams.get('limit') ?? 30, offset: url.searchParams.get('offset') ?? 0 });
  return jsonResponse({ ok: true, titles, count: titles.length }, 200, MOBILE_CORS);
};
