/** GET /api/mobile/manga/:slug — 手機 App 作品詳情＋章節列表 */

import type { AppEnv } from '../../../_lib/d1';
import { jsonResponse } from '../../../_lib/d1';
import { getCatalogTitleDetail, MOBILE_CORS } from '../../../_lib/catalog';

export const onRequestGet: PagesFunction<AppEnv> = async ({ env, params }) => {
  const db = env.DB;
  if (!db) return jsonResponse({ ok: false, error: 'DB binding missing' }, 503, MOBILE_CORS);
  const raw = params.slug as string | string[] | undefined;
  const slug = (Array.isArray(raw) ? raw.join('/') : String(raw ?? '')).replace(/\/+$/, '');
  if (!slug) return jsonResponse({ ok: false, error: 'slug required' }, 400, MOBILE_CORS);
  const detail = await getCatalogTitleDetail(db, slug);
  if (!detail) return jsonResponse({ ok: false, error: 'title not found' }, 404, MOBILE_CORS);
  return jsonResponse({ ok: true, ...detail }, 200, MOBILE_CORS);
};
