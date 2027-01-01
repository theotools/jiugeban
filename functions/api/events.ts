/** POST /api/events — 匿名閱讀／點擊事件（用於本週飆升榜；不含個人資料） */

import type { AppEnv } from '../_lib/d1';
import { jsonResponse } from '../_lib/d1';
import { MOBILE_CORS } from '../_lib/catalog';

const CORS = { ...MOBILE_CORS, 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'POST, OPTIONS' };
const ALLOWED = new Set(['view', 'read', 'shelf', 'search']);

export const onRequestOptions: PagesFunction<AppEnv> = async () => new Response(null, { status: 204, headers: CORS });

export const onRequestPost: PagesFunction<AppEnv> = async ({ request, env }) => {
  const db = env.DB;
  if (!db) return jsonResponse({ ok: false, error: 'DB binding missing' }, 503, CORS);
  const body = (await request.json().catch(() => null)) as {
    event?: string;
    titleId?: string;
    slug?: string;
    chapterId?: string;
  } | null;
  const event = String(body?.event ?? '').slice(0, 20);
  if (!ALLOWED.has(event)) return jsonResponse({ ok: false, error: 'bad event' }, 400, CORS);
  let titleId = String(body?.titleId ?? '').slice(0, 80);
  const slug = String(body?.slug ?? '').slice(0, 120);
  const chapterId = String(body?.chapterId ?? '').slice(0, 160);
  if (!titleId && !slug && !chapterId) return jsonResponse({ ok: false, error: 'target required' }, 400, CORS);
  if (!titleId) {
    try {
      if (slug) {
        const row = await db.prepare('SELECT id FROM title WHERE slug = ? LIMIT 1').bind(slug).first<{ id: string }>();
        if (row?.id) titleId = row.id;
      }
      if (!titleId && chapterId) {
        const row = await db.prepare('SELECT title_id FROM chapter WHERE id = ? LIMIT 1').bind(chapterId).first<{ title_id: string }>();
        if (row?.title_id) titleId = row.title_id;
      }
    } catch {
      /* ignore resolution errors */
    }
  }
  await db
    .prepare('INSERT INTO title_event (event, title_id, slug, chapter_id, created_at) VALUES (?, ?, ?, ?, unixepoch())')
    .bind(event, titleId, slug, chapterId)
    .run();
  return jsonResponse({ ok: true, titleId }, 200, CORS);
};
