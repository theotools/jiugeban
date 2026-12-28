/**
 * GET /manga/:slug — D1 runtime gate（靜態 shell + D1 hidden/L0 檢查）
 * hidden=1 或 mode='L0' → 410；否則出返靜態作品頁。
 */

import type { AppEnv } from '../_lib/d1';
import { getTitleBySlug, goneHtml } from '../_lib/d1';

export const onRequestGet: PagesFunction<AppEnv> = async ({ request, env, params }) => {
  const raw = params.slug as string | string[] | undefined;
  const slug = (Array.isArray(raw) ? raw.join('/') : String(raw ?? '')).replace(/\/+$/, '');
  const db = env.DB;
  if (db && slug) {
    try {
      const title = await getTitleBySlug(db, slug);
      if (title && (title.hidden === 1 || title.mode === 'L0')) {
        return goneHtml(title.slug);
      }
    } catch (err) {
      console.warn('[manga] D1 lookup failed', err);
    }
  }
  const asset = env.ASSETS ? await env.ASSETS.fetch(request) : await fetch(request);
  const headers = new Headers(asset.headers);
  headers.set('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=30');
  headers.set('X-JGB-Runtime', 'd1-gate');
  return new Response(asset.body, { status: asset.status, statusText: asset.statusText, headers });
};
