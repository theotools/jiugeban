/**
 * /api/admin/plus — 手動開通／查詢 Plus（真付款前骨架）
 * GET  → 列出有 entitlement 的用戶
 * POST { email, days, note?, revoke? } → 開通（days=0 永久）；revoke=true 取消
 */

import type { AppEnv } from '../../_lib/d1';
import { jsonResponse } from '../../_lib/d1';
import { getPlus, normalizeEmail } from '../../_lib/auth';
import { withAuth } from './_auth';

interface EntitlementRow {
  user_id: string;
  email: string;
  display_name: string;
  feature: string;
  active_until: number | null;
  source: string;
  updated_at: number;
}

export const onRequestGet: PagesFunction<AppEnv> = (ctx) =>
  withAuth(ctx.request, ctx.env, async () => {
    const db = ctx.env.DB;
    if (!db) return jsonResponse({ ok: false, error: 'DB binding missing' }, 503);
    const res = await db
      .prepare(
        `SELECT e.user_id, u.email, u.display_name, e.feature, e.active_until, e.source, e.updated_at
         FROM user_entitlement e JOIN user_account u ON u.id = e.user_id
         ORDER BY e.updated_at DESC LIMIT 200`,
      )
      .all<EntitlementRow>();
    return jsonResponse({ ok: true, entitlements: res.results ?? [] });
  });

export const onRequestPost: PagesFunction<AppEnv> = (ctx) =>
  withAuth(ctx.request, ctx.env, async (admin) => {
    const db = ctx.env.DB;
    if (!db) return jsonResponse({ ok: false, error: 'DB binding missing' }, 503);
    const body = (await ctx.request.json().catch(() => null)) as
      | { email?: string; days?: number | string; note?: string; revoke?: boolean }
      | null;
    const email = normalizeEmail(body?.email);
    if (!email) return jsonResponse({ ok: false, error: 'email required' }, 400);
    const user = await db
      .prepare('SELECT id, email FROM user_account WHERE email = ? LIMIT 1')
      .bind(email)
      .first<{ id: string; email: string }>();
    if (!user) return jsonResponse({ ok: false, error: `搵唔到用戶：${email}` }, 404);

    const now = Math.floor(Date.now() / 1000);
    const note = String(body?.note ?? '').slice(0, 500);
    if (body?.revoke) {
      await db.prepare("DELETE FROM user_entitlement WHERE user_id = ? AND feature = 'plus'").bind(user.id).run();
      await db
        .prepare("UPDATE user_subscription SET status = 'expired', updated_at = unixepoch() WHERE user_id = ? AND status = 'active'")
        .bind(user.id)
        .run();
      await db
        .prepare("INSERT INTO audit_log (actor, action, target, payload) VALUES (?, 'plus.revoke', ?, ?)")
        .bind(admin.actor, user.id, JSON.stringify({ email, note }))
        .run()
        .catch(() => {});
      return jsonResponse({ ok: true, userId: user.id, email, plus: { active: false, plan: 'free', until: null, lifetime: false, source: '' } });
    }

    const daysRaw = Number(body?.days ?? 30);
    const days = Number.isFinite(daysRaw) ? Math.floor(daysRaw) : 30;
    if (days < 0 || days > 36500) return jsonResponse({ ok: false, error: 'days 需為 0–36500（0 = 永久）' }, 400);

    const existing = await db
      .prepare("SELECT active_until FROM user_entitlement WHERE user_id = ? AND feature = 'plus' LIMIT 1")
      .bind(user.id)
      .first<{ active_until: number | null }>();
    let activeUntil: number | null;
    if (days === 0) activeUntil = null;
    else if (existing && existing.active_until === null) activeUntil = null; // 本身永久 Plus，再開通唔好降級成有限期
    else {
      const base = existing?.active_until === null ? now : Math.max(now, Number(existing?.active_until ?? 0));
      activeUntil = base + days * 86400;
    }
    await db
      .prepare(
        `INSERT INTO user_entitlement (user_id, feature, active_until, source, updated_at)
         VALUES (?, 'plus', ?, 'manual', unixepoch())
         ON CONFLICT(user_id, feature) DO UPDATE SET active_until = excluded.active_until, source = 'manual', updated_at = unixepoch()`,
      )
      .bind(user.id, activeUntil)
      .run();
    await db
      .prepare(
        `INSERT INTO user_subscription (user_id, plan, status, provider, provider_ref, current_period_end, updated_at)
         VALUES (?, 'plus', 'active', 'manual', ?, ?, unixepoch())`,
      )
      .bind(user.id, note, activeUntil)
      .run();
    await db
      .prepare("INSERT INTO audit_log (actor, action, target, payload) VALUES (?, 'plus.grant', ?, ?)")
      .bind(admin.actor, user.id, JSON.stringify({ email, days, activeUntil, note }))
      .run()
      .catch(() => {});
    const plus = await getPlus(db, user.id);
    return jsonResponse({ ok: true, userId: user.id, email, plus });
  });
