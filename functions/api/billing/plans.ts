/** GET /api/billing/plans — 9½ Plus 會員方案（HKD） */

import type { AppEnv } from '../../_lib/d1';
import { jsonResponse } from '../../_lib/d1';
import { MOBILE_CORS } from '../../_lib/catalog';

export const PLANS = [
  { id: 'monthly', name: 'Plus 月費', priceHkd: 28, period: '每月', interval: 'month', mode: 'subscription', days: 30 },
  { id: 'yearly', name: 'Plus 年費', priceHkd: 228, period: '每年', interval: 'year', mode: 'subscription', days: 365 },
  { id: 'lifetime', name: 'Plus 永久', priceHkd: 498, period: '一次', interval: null, mode: 'payment', days: null },
] as const;

export const onRequestGet: PagesFunction<AppEnv> = async ({ env }) =>
  jsonResponse(
    {
      ok: true,
      currency: 'HKD',
      plans: PLANS,
      features: ['全免廣告（章節內不插廣告）', '高清圖片／更順閱讀', '離線下載', '跨裝置同步', '18+ 成人專區', '主題與書籤皮膚'],
      stripeConfigured: Boolean(env.STRIPE_SECRET_KEY),
    },
    200,
    MOBILE_CORS,
  );
