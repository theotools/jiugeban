/** GET /api/me/state — 下載書架／閱讀進度／每日狀態（登入後） */

import type { AppEnv } from '../../_lib/d1';
import { jsonResponse } from '../../_lib/d1';
import { getAuth, publicUser, unauthorized } from '../../_lib/auth';
import { readState } from '../../_lib/user-state';

export const onRequestGet: PagesFunction<AppEnv> = async ({ request, env }) => {
  const db = env.DB;
  if (!db) return jsonResponse({ ok: false, error: 'DB binding missing' }, 503);
  const auth = await getAuth(request, env);
  if (!auth) return unauthorized();
  const state = await readState(db, auth.user.id);
  return jsonResponse({ ok: true, rev: Number(auth.user.state_rev ?? 0) || 0, user: publicUser(auth.user, auth.plus), state });
};
