/** GET /api/mobile/browse?tag=&q=&sort=hot|updated|readable&limit=30&offset=0 — 分類／題材瀏覽 */

import type { AppEnv } from '../../_lib/d1';
import { jsonResponse } from '../../_lib/d1';
import { listCatalogTitles, MOBILE_CORS } from '../../_lib/catalog';

export const onRequestGet: PagesFunction<AppEnv> = async ({ request, env }) => {
  const db = env.DB;
  if (!db) return jsonResponse({ ok: false, error: 'DB binding missing' }, 503, MOBILE_CORS);
  const url = new URL(request.url);
  const titles = await listCatalogTitles(db, {
    limit: url.searchParams.get('limit') ?? 30,
    offset: url.searchParams.get('offset') ?? 0,
    q: url.searchParams.get('q') ?? '',
    tag: url.searchParams.get('tag') ?? '',
    sort: url.searchParams.get('sort') ?? 'hot',
  });
  return jsonResponse({ ok: true, titles, count: titles.length }, 200, MOBILE_CORS);
};
