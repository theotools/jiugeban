/**
 * POST /api/me/sync — 上傳／合併本機狀態
 * body: { books?, history?, daily?, mode?: 'replace' | 'merge' }
 *  - replace（預設）：client 現時狀態為準（跨裝置刪除都同步到）
 *  - merge：與 server 現有資料合併（登入時合併訪客本機資料用）
 */

import type { AppEnv } from '../../_lib/d1';
import { jsonResponse } from '../../_lib/d1';
import { getAuth, publicUser, unauthorized } from '../../_lib/auth';
import { mergeState, parseSyncBody, readState, replaceState, type SyncBody } from '../../_lib/user-state';

export const onRequestPost: PagesFunction<AppEnv> = async ({ request, env }) => {
  const db = env.DB;
  if (!db) return jsonResponse({ ok: false, error: 'DB binding missing' }, 503);
  const auth = await getAuth(request, env);
  if (!auth) return unauthorized();
  const body = (await request.json().catch(() => null)) as SyncBody | null;
  const incoming = parseSyncBody(body);
  let state = incoming;
  if (body?.mode === 'merge') {
    const current = await readState(db, auth.user.id);
    state = mergeState(current, incoming);
  }
  await replaceState(db, auth.user.id, state);
  await db.prepare('UPDATE user_account SET updated_at = unixepoch() WHERE id = ?').bind(auth.user.id).run().catch(() => {});
  return jsonResponse({ ok: true, user: publicUser(auth.user, auth.plus), state });
};
