/** POST /api/auth/login — email + password 登入 */

import type { AppEnv } from '../../_lib/d1';
import { jsonResponse } from '../../_lib/d1';
import {
  createSession,
  getPlus,
  normalizeEmail,
  publicUser,
  sessionCookie,
  verifyPassword,
  type UserRow,
} from '../../_lib/auth';

export const onRequestPost: PagesFunction<AppEnv> = async ({ request, env }) => {
  const db = env.DB;
  if (!db) return jsonResponse({ ok: false, error: 'DB binding missing' }, 503);
  const body = (await request.json().catch(() => null)) as { email?: string; password?: string } | null;
  const email = normalizeEmail(body?.email);
  const password = String(body?.password ?? '');
  if (!email || !password) return jsonResponse({ ok: false, error: '請輸入 email 同密碼' }, 400);
  const user = await db.prepare('SELECT * FROM user_account WHERE email = ? LIMIT 1').bind(email).first<UserRow>();
  if (!user || !(await verifyPassword(password, user.password_hash))) {
    return jsonResponse({ ok: false, error: 'email 或密碼不正確' }, 401);
  }
  const session = await createSession(db, user.id, request);
  const plus = await getPlus(db, user.id);
  return jsonResponse(
    { ok: true, user: publicUser(user, plus), token: session.token },
    200,
    { 'set-cookie': sessionCookie(session.token, request) },
  );
};
