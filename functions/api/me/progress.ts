/** POST /api/me/progress — Reader 單章進度即時上傳（cookie 或 Bearer 都可） */

import type { AppEnv } from '../../_lib/d1';
import { jsonResponse } from '../../_lib/d1';
import { getAuth, unauthorized } from '../../_lib/auth';
import { upsertProgress } from '../../_lib/user-state';

export const onRequestPost: PagesFunction<AppEnv> = async ({ request, env }) => {
  const db = env.DB;
  if (!db) return jsonResponse({ ok: false, error: 'DB binding missing' }, 503);
  const auth = await getAuth(request, env);
  if (!auth) return unauthorized();
  const body = (await request.json().catch(() => null)) as { history?: unknown } | null;
  const entry = await upsertProgress(db, auth.user.id, body?.history ?? body);
  const newRev = (Number(auth.user.state_rev ?? 0) || 0) + 1;
  await db
    .prepare('UPDATE user_account SET state_rev = ?, updated_at = unixepoch() WHERE id = ?')
    .bind(newRev, auth.user.id)
    .run()
    .catch(() => {});
  return jsonResponse({ ok: true, entry, rev: newRev });
};
