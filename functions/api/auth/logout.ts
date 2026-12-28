/** POST /api/auth/logout — 清除 session（cookie + Bearer token 都支援） */

import type { AppEnv } from '../../_lib/d1';
import { jsonResponse } from '../../_lib/d1';
import { clearSessionCookie, sessionTokenFromRequest, sha256Hex } from '../../_lib/auth';

export const onRequestPost: PagesFunction<AppEnv> = async ({ request, env }) => {
  const db = env.DB;
  const token = sessionTokenFromRequest(request);
  if (db && token) {
    const tokenHash = await sha256Hex(token);
    await db.prepare('DELETE FROM user_session WHERE token_hash = ?').bind(tokenHash).run().catch(() => {});
  }
  return jsonResponse({ ok: true }, 200, { 'set-cookie': clearSessionCookie(request) });
};
