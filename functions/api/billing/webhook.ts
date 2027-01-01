/** POST /api/billing/webhook — Stripe webhook：checkout.session.completed → 開通 Plus entitlement */

import type { AppEnv } from '../../_lib/d1';
import { jsonResponse } from '../../_lib/d1';

function hex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function verifyStripeSignature(payload: string, header: string, secret: string): Promise<boolean> {
  const parts = header.split(',').map((p) => p.trim());
  const tPart = parts.find((p) => p.startsWith('t='));
  const v1Parts = parts.filter((p) => p.startsWith('v1=')).map((p) => p.slice(3));
  if (!tPart || v1Parts.length === 0) return false;
  const t = tPart.slice(2);
  const expected = await crypto.subtle.sign(
    'HMAC',
    await crypto.subtle.importKey('raw', new TextEncoder().encode(secret) as unknown as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']),
    new TextEncoder().encode(`${t}.${payload}`) as unknown as BufferSource,
  );
  const expectedHex = hex(new Uint8Array(expected));
  return v1Parts.some((v) => v.length === expectedHex.length && v === expectedHex);
}

function planDurationSeconds(plan: string): number | null {
  if (plan === 'monthly') return 30 * 86400;
  if (plan === 'yearly') return 365 * 86400;
  return null; // lifetime
}

export const onRequestPost: PagesFunction<AppEnv> = async ({ request, env }) => {
  const db = env.DB;
  if (!db) return jsonResponse({ ok: false, error: 'DB binding missing' }, 503);
  const payload = await request.text();
  const signature = request.headers.get('stripe-signature') ?? '';
  if (env.STRIPE_WEBHOOK_SECRET) {
    const valid = await verifyStripeSignature(payload, signature, env.STRIPE_WEBHOOK_SECRET);
    if (!valid) return jsonResponse({ ok: false, error: 'bad signature' }, 400);
  } else if (signature) {
    return jsonResponse({ ok: false, error: 'webhook secret missing' }, 503);
  }
  const event = JSON.parse(payload) as {
    id?: string;
    type?: string;
    data?: { object?: { id?: string; client_reference_id?: string; metadata?: Record<string, string>; customer_email?: string } };
  };
  if (event.type !== 'checkout.session.completed') return jsonResponse({ ok: true, ignored: true }, 200);

  const session = event.data?.object ?? {};
  const userId = String(session.metadata?.user_id || session.client_reference_id || '').trim();
  const plan = String(session.metadata?.plan || 'monthly');
  if (!userId) return jsonResponse({ ok: false, error: 'user_id missing' }, 400);
  const user = await db.prepare('SELECT id FROM user_account WHERE id = ? LIMIT 1').bind(userId).first<{ id: string }>();
  if (!user) return jsonResponse({ ok: false, error: 'user not found' }, 404);

  const now = Math.floor(Date.now() / 1000);
  const duration = planDurationSeconds(plan);
  const activeUntil = duration === null ? null : now + duration;

  await db
    .prepare(
      `INSERT INTO user_subscription (user_id, plan, status, provider, provider_ref, current_period_end, updated_at)
       VALUES (?, 'plus', 'active', 'stripe', ?, ?, unixepoch())`,
    )
    .bind(userId, String(session.id ?? event.id ?? ''), activeUntil)
    .run();
  await db
    .prepare(
      `INSERT INTO user_entitlement (user_id, feature, active_until, source, updated_at)
       VALUES (?, 'plus', ?, 'stripe', unixepoch())
       ON CONFLICT(user_id, feature) DO UPDATE SET
         active_until = CASE
           WHEN active_until IS NULL THEN NULL
           WHEN excluded.active_until IS NULL THEN NULL
           WHEN excluded.active_until > active_until THEN excluded.active_until
           ELSE active_until
         END,
         source = 'stripe',
         updated_at = unixepoch()`,
    )
    .bind(userId, activeUntil)
    .run();
  await db
    .prepare("INSERT INTO audit_log (actor, action, target, payload) VALUES ('stripe', 'billing.plus', ?, ?)")
    .bind(userId, JSON.stringify({ plan, session: session.id ?? '', activeUntil, event: event.id ?? '' }))
    .run()
    .catch(() => {});
  return jsonResponse({ ok: true, userId, plan, activeUntil }, 200);
};
