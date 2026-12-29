/**
 * POST /api/me/sync — 上傳／合併本機狀態
 * body: { books?, history?, daily?, mode?: 'replace' | 'merge', rev?: number }
 *  - replace（預設）：client 現時狀態為準；如果 rev 同 server 唔夾，會自動 merge 避免舊機蓋新機
 *  - merge：與 server 現有資料合併（登入時合併訪客本機資料用）
 */

import type { AppEnv } from '../../_lib/d1';
import { jsonResponse } from '../../_lib/d1';
import { getAuth, publicUser, unauthorized } from '../../_lib/auth';
import { mergeState, parseSyncBody, readState, replaceState, type SyncBody } from '../../_lib/user-state';

interface SyncBodyWithRev extends SyncBody {
  rev?: number | string;
}

export const onRequestPost: PagesFunction<AppEnv> = async ({ request, env }) => {
  const db = env.DB;
  if (!db) return jsonResponse({ ok: false, error: 'DB binding missing' }, 503);
  const auth = await getAuth(request, env);
  if (!auth) return unauthorized();
  const body = (await request.json().catch(() => null)) as SyncBodyWithRev | null;
  const incoming = parseSyncBody(body);
  const currentRev = Number(auth.user.state_rev ?? 0) || 0;
  const rawRev = body?.rev;
  const clientRev = rawRev === undefined || rawRev === null || rawRev === '' ? null : Number(rawRev);
  let conflict = false;
  let state = incoming;
  if (body?.mode === 'merge') {
    const current = await readState(db, auth.user.id);
    state = mergeState(current, incoming);
  } else if (clientRev !== null && Number.isFinite(clientRev) && Math.floor(clientRev) !== currentRev) {
    const current = await readState(db, auth.user.id);
    state = mergeState(current, incoming);
    conflict = true;
  }
  const nextRev = currentRev + 1;
  await replaceState(db, auth.user.id, state);
  await db
    .prepare('UPDATE user_account SET state_rev = ?, updated_at = unixepoch() WHERE id = ?')
    .bind(nextRev, auth.user.id)
    .run();
  return jsonResponse({ ok: true, rev: nextRev, conflict, user: publicUser(auth.user, auth.plus), state });
};
