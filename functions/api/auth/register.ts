/** POST /api/auth/register — email + password 註冊（建立 session，回傳 user + token 俾 mobile Bearer 用） */

import type { AppEnv } from '../../_lib/d1';
import { jsonResponse } from '../../_lib/d1';
import {
  createSession,
  hashPassword,
  normalizeEmail,
  publicUser,
  sessionCookie,
  validEmail,
  type UserRow,
} from '../../_lib/auth';
import { newUserId } from '../../_lib/auth';

export const onRequestPost: PagesFunction<AppEnv> = async ({ request, env }) => {
  const db = env.DB;
  if (!db) return jsonResponse({ ok: false, error: 'DB binding missing' }, 503);
  const body = (await request.json().catch(() => null)) as
    | { email?: string; password?: string; displayName?: string }
    | null;
  const email = normalizeEmail(body?.email);
  const password = String(body?.password ?? '');
  const displayName = String(body?.displayName ?? '').trim().slice(0, 60);
  if (!validEmail(email)) return jsonResponse({ ok: false, error: '請輸入有效 email' }, 400);
  if (password.length < 8 || password.length > 128) {
    return jsonResponse({ ok: false, error: '密碼需要 8–128 個字元' }, 400);
  }
  const existing = await db.prepare('SELECT id FROM user_account WHERE email = ? LIMIT 1').bind(email).first<{ id: string }>();
  if (existing) return jsonResponse({ ok: false, error: '此 email 已註冊' }, 409);

  const now = Math.floor(Date.now() / 1000);
  const id = newUserId();
  const passwordHash = await hashPassword(password);
  try {
    await db
      .prepare(
        `INSERT INTO user_account (id, email, display_name, password_hash, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .bind(id, email, displayName, passwordHash, now, now)
      .run();
  } catch {
    return jsonResponse({ ok: false, error: '此 email 已註冊' }, 409);
  }
  const session = await createSession(db, id, request);
  const user: UserRow = { id, email, display_name: displayName, password_hash: passwordHash, state_rev: 0, created_at: now, updated_at: now };
  return jsonResponse(
    {
      ok: true,
      user: publicUser(user, { active: false, plan: 'free', until: null, lifetime: false, source: '' }),
      token: session.token,
    },
    200,
    { 'set-cookie': sessionCookie(session.token, request) },
  );
};
