/** POST /api/billing/checkout — 建立 Stripe Checkout Session（需要登入；未設 STRIPE_SECRET_KEY 會清晰回 503） */

import type { AppEnv } from '../../_lib/d1';
import { jsonResponse } from '../../_lib/d1';
import { getAuth } from '../../_lib/auth';
import { MOBILE_CORS } from '../../_lib/catalog';
import { PLANS } from './plans';

const CORS = { ...MOBILE_CORS, 'access-control-allow-headers': 'content-type, authorization', 'access-control-allow-methods': 'POST, OPTIONS' };

export const onRequestOptions: PagesFunction<AppEnv> = async () => new Response(null, { status: 204, headers: CORS });

export const onRequestPost: PagesFunction<AppEnv> = async ({ request, env }) => {
  if (!env.DB) return jsonResponse({ ok: false, error: 'DB binding missing' }, 503, CORS);
  const auth = await getAuth(request, env);
  if (!auth) return jsonResponse({ ok: false, error: 'login required' }, 401, CORS);
  const body = (await request.json().catch(() => null)) as { plan?: string } | null;
  const plan = PLANS.find((p) => p.id === body?.plan);
  if (!plan) return jsonResponse({ ok: false, error: 'bad plan' }, 400, CORS);
  if (!env.STRIPE_SECRET_KEY) {
    return jsonResponse({ ok: false, error: 'stripe_not_configured', message: '請設定 Cloudflare Pages secret STRIPE_SECRET_KEY' }, 503, CORS);
  }
  const base = (env.PUBLIC_SITE || new URL(request.url).origin).replace(/\/$/, '');
  const form = new URLSearchParams();
  form.set('mode', plan.mode);
  form.set('client_reference_id', auth.user.id);
  form.set('customer_email', auth.user.email);
  form.set('line_items[0][quantity]', '1');
  form.set('line_items[0][price_data][currency]', 'hkd');
  form.set('line_items[0][price_data][product_data][name]', `九格半 9½ ${plan.name}`);
  form.set('line_items[0][price_data][unit_amount]', String(plan.priceHkd * 100));
  if (plan.interval) {
    form.set('line_items[0][price_data][recurring][interval]', plan.interval);
  }
  form.set('metadata[user_id]', auth.user.id);
  form.set('metadata[plan]', plan.id);
  form.set('subscription_data[metadata][user_id]', auth.user.id);
  form.set('subscription_data[metadata][plan]', plan.id);
  form.set('success_url', `${base}/account?checkout=success`);
  form.set('cancel_url', `${base}/account?checkout=cancel`);
  const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      'Stripe-Version': '2024-06-20',
    },
    body: form.toString(),
  });
  const data = (await res.json().catch(() => null)) as { id?: string; url?: string; error?: { message?: string } } | null;
  if (!res.ok || !data?.url) {
    return jsonResponse({ ok: false, error: data?.error?.message || `stripe ${res.status}` }, 502, CORS);
  }
  return jsonResponse({ ok: true, id: data.id, url: data.url }, 200, CORS);
};
