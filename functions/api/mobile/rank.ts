/** GET /api/mobile/rank?limit=50&sort=hot|updated|readable|trending — 手機 App 排行榜 */

import type { AppEnv } from '../../_lib/d1';
import { jsonResponse } from '../../_lib/d1';
import { listCatalogTitles, listTrendingTitles, MOBILE_CORS } from '../../_lib/catalog';

export const onRequestGet: PagesFunction<AppEnv> = async ({ request, env }) => {
  const db = env.DB;
  if (!db) return jsonResponse({ ok: false, error: 'DB binding missing' }, 503, MOBILE_CORS);
  const url = new URL(request.url);
  const sort = url.searchParams.get('sort') ?? 'hot';
  const limit = url.searchParams.get('limit') ?? 50;
  const offset = url.searchParams.get('offset') ?? 0;
  const titles =
    sort === 'trending'
      ? await listTrendingTitles(db, limit, offset)
      : await listCatalogTitles(db, { limit, offset, sort });
  return jsonResponse({ ok: true, titles, count: titles.length }, 200, MOBILE_CORS);
};
