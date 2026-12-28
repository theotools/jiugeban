/**
 * GET /read/:id — D1 runtime gate + epoch 注入（靜態 shell + D1 title hidden/epoch）
 * hidden=1 或 mode='L0' → 410；否則將 /i/ 圖片 URL 加上 ?v={epoch}，
 * 咁 admin L0 bump epoch 之後，就算舊 HTML／快取未 rebuild 都會用新 R2 key。
 */

import type { AppEnv } from '../_lib/d1';
import { getChapterTitleState, goneHtml } from '../_lib/d1';

export const onRequestGet: PagesFunction<AppEnv> = async ({ request, env, params }) => {
  const raw = params.id as string | string[] | undefined;
  const id = (Array.isArray(raw) ? raw.join('/') : String(raw ?? '')).replace(/\/+$/, '');
  const db = env.DB;
  let epoch = 1;
  if (db && id) {
    try {
      const st = await getChapterTitleState(db, id);
      if (st) {
        if (st.hidden === 1 || st.mode === 'L0') return goneHtml(st.slug);
        epoch = Number(st.epoch ?? 1) || 1;
      }
    } catch (err) {
      console.warn('[read] D1 lookup failed', err);
    }
  }
  const asset = env.ASSETS ? await env.ASSETS.fetch(request) : await fetch(request);
  if (!asset.ok) return asset;
  let html = await asset.text();
  if (epoch > 1) {
    html = html.replace(/src="(\/i\/[^"?]+)"/g, `src="$1?v=${epoch}"`);
  }
  const headers = new Headers(asset.headers);
  headers.delete('content-length');
  headers.set('content-type', 'text/html; charset=utf-8');
  headers.set('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=30');
  headers.set('X-JGB-Runtime', `d1-gate;epoch=${epoch}`);
  return new Response(html, { status: asset.status, statusText: asset.statusText, headers });
};
