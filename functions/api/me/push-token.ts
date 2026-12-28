/** POST /api/me/push-token — 手機 App 登記 Expo push token（骨架，日後由 sync/monitor 推新話） */

import type { AppEnv } from '../../_lib/d1';
import { jsonResponse } from '../../_lib/d1';
import { getAuth, unauthorized } from '../../_lib/auth';

export const onRequestPost: PagesFunction<AppEnv> = async ({ request, env }) => {
  const db = env.DB;
  if (!db) return jsonResponse({ ok: false, error: 'DB binding missing' }, 503);
  const auth = await getAuth(request, env);
  if (!auth) return unauthorized();
  const body = (await request.json().catch(() => null)) as { token?: string; platform?: string } | null;
  const token = String(body?.token ?? '').trim().slice(0, 400);
  if (!token) return jsonResponse({ ok: false, error: 'token required' }, 400);
  const platform = String(body?.platform ?? '').trim().slice(0, 20);
  await db
    .prepare(
      `INSERT INTO user_push_token (user_id, token, platform, updated_at) VALUES (?, ?, ?, unixepoch())
       ON CONFLICT(user_id, token) DO UPDATE SET platform = excluded.platform, updated_at = unixepoch()`,
    )
    .bind(auth.user.id, token, platform)
    .run();
  return jsonResponse({ ok: true });
};
