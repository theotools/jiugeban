/** GET /api/auth/me — 目前登入狀態（未登入回 200 + user:null，方便前端判斷） */

import type { AppEnv } from '../../_lib/d1';
import { jsonResponse } from '../../_lib/d1';
import { getAuth, publicUser } from '../../_lib/auth';

export const onRequestGet: PagesFunction<AppEnv> = async ({ request, env }) => {
  const auth = await getAuth(request, env).catch(() => null);
  if (!auth) return jsonResponse({ ok: true, user: null });
  return jsonResponse({ ok: true, user: publicUser(auth.user, auth.plus) });
};
