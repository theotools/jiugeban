/** POST /api/title-request — 用戶要求收錄（本地搜尋冇結果時；expand workflow 會處理） */

import type { AppEnv } from '../_lib/d1';
import { jsonResponse } from '../_lib/d1';
import { MOBILE_CORS } from '../_lib/catalog';

const CORS = { ...MOBILE_CORS, 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'POST, OPTIONS' };

export const onRequestOptions: PagesFunction<AppEnv> = async () => new Response(null, { status: 204, headers: CORS });

export const onRequestPost: PagesFunction<AppEnv> = async ({ request, env }) => {
  const db = env.DB;
  if (!db) return jsonResponse({ ok: false, error: 'DB binding missing' }, 503, CORS);
  const body = (await request.json().catch(() => null)) as { keyword?: string; source?: string; externalKey?: string } | null;
  const keyword = String(body?.keyword ?? '').trim().slice(0, 100);
  const source = String(body?.source ?? '').trim().slice(0, 30);
  const externalKey = String(body?.externalKey ?? '').trim().slice(0, 120);
  if (!keyword && !externalKey) return jsonResponse({ ok: false, error: 'keyword required' }, 400, CORS);
  const dup = await db
    .prepare("SELECT id FROM title_request WHERE status = 'pending' AND (keyword = ? OR (source = ? AND external_key = ? AND external_key != '')) LIMIT 1")
    .bind(keyword, source, externalKey)
    .first<{ id: number }>();
  if (dup) return jsonResponse({ ok: true, id: dup.id, duplicate: true }, 200, CORS);
  const res = await db
    .prepare('INSERT INTO title_request (keyword, source, external_key, status, created_at, updated_at) VALUES (?, ?, ?, ?, unixepoch(), unixepoch())')
    .bind(keyword, source, externalKey, 'pending')
    .run();
  return jsonResponse({ ok: true, id: Number(res.meta?.last_row_id ?? 0) }, 200, CORS);
};
