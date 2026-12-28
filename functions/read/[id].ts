/**
 * GET /read/:id — D1 runtime gate + epoch 注入（靜態 shell + D1 title hidden/epoch）
 * hidden=1 或 mode='L0' → 410；否則將 /i/ 圖片 URL 加上 ?v={epoch}，
 * 咁 admin L0 bump epoch 之後，就算舊 HTML／快取未 rebuild 都會用新 R2 key。
 */

import type { AppEnv } from '../_lib/d1';
import { getChapterTitleState, firstReadableChapterId, goneHtml } from '../_lib/d1';

function escapeHtml(s: string): string {
  return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);
}

/** 非 L2 章節：站內「整理中」頁（仲係留喺九格半，唔跳去來源站） */
function pendingChapterHtml(
  st: { slug: string; title_hant: string; title_hans: string; chapter_title_hant: string; chapter_title_hans: string },
  readableId: string | null,
): Response {
  const readableBtn = readableId
    ? `<a class="btn btn-primary" href="/read/${encodeURIComponent(readableId)}">先讀站內已整理章節</a>`
    : '';
  const html = `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(st.chapter_title_hant)} · 整理中 | 九格半 9½</title>
<style>
:root{color-scheme:dark}*{box-sizing:border-box}body{margin:0;background:#0b0b0e;color:#f1eee8;font-family:'Noto Sans HK','PingFang HK','Microsoft JhengHei',system-ui,sans-serif;min-height:100vh;display:grid;place-items:center;padding:24px}
.card{width:min(560px,100%);background:#14141b;border:1px solid rgba(255,255,255,.09);border-radius:24px;padding:32px;text-align:center;box-shadow:0 24px 80px rgba(0,0,0,.45)}
.half{display:inline-flex;align-items:center;gap:8px;color:#ffb23e;font-weight:700;letter-spacing:.08em;font-size:.85rem;margin-bottom:16px}.half i{width:14px;height:14px;border-radius:4px;background:linear-gradient(135deg,#ffb23e,#ff5a36);display:block}
h1{font-family:Georgia,'Noto Serif HK',serif;font-size:1.55rem;margin:0 0 8px}p{color:#a7a3b3;line-height:1.8;margin:8px 0 22px}
.btns{display:flex;gap:10px;justify-content:center;flex-wrap:wrap}.btn{display:inline-flex;align-items:center;justify-content:center;padding:11px 18px;border-radius:999px;font-weight:600;text-decoration:none;font-size:.92rem}.btn-primary{background:linear-gradient(135deg,#ff5a36,#ff7a45);color:#fff}.btn-ghost{border:1px solid rgba(255,255,255,.18);color:#f1eee8}
.tag{display:inline-block;background:rgba(255,90,54,.14);color:#ff8a6a;border-radius:999px;padding:4px 10px;font-size:.78rem;margin-bottom:14px}
</style></head><body><main class="card">
<div class="half"><i></i>九格半 9½</div><div class="tag">章節整理中</div>
<h1>${escapeHtml(st.chapter_title_hant)}</h1>
<p>《${escapeHtml(st.title_hant)}》呢一話嘅圖片正在整理，好快會喺站內開放。${readableId ? '你可以先讀其他已整理章節。' : ''}</p>
<div class="btns">${readableBtn}<a class="btn btn-ghost" href="/manga/${encodeURIComponent(st.slug)}#chapters">返回作品目錄</a></div>
</main></body></html>`;
  return new Response(html, {
    status: 200,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=30',
      'x-jgb-runtime': 'chapter-pending',
    },
  });
}

export const onRequestGet: PagesFunction<AppEnv> = async ({ request, env, params }) => {
  const raw = params.id as string | string[] | undefined;
  const id = (Array.isArray(raw) ? raw.join('/') : String(raw ?? '')).replace(/\/+$/, '');
  const db = env.DB;
  let epoch = 1;
  let state: Awaited<ReturnType<typeof getChapterTitleState>> = null;
  if (db && id) {
    try {
      state = await getChapterTitleState(db, id);
      if (state) {
        if (state.hidden === 1 || state.mode === 'L0') return goneHtml(state.slug);
        epoch = Number(state.epoch ?? 1) || 1;
      }
    } catch (err) {
      console.warn('[read] D1 lookup failed', err);
    }
  }
  let asset = env.ASSETS ? await env.ASSETS.fetch(request) : await fetch(request);
  // Astro 靜態頁係 /read/{id}/index.html；Function 收到冇結尾斜線嘅 /read/{id} 時
  // ASSETS.fetch 會回 404，所以補一次結尾斜線再搵靜態 Reader。
  if (!asset.ok && !new URL(request.url).pathname.endsWith('/')) {
    const u = new URL(request.url);
    u.pathname = `${u.pathname}/`;
    const retryRequest = new Request(u.toString(), request);
    asset = env.ASSETS ? await env.ASSETS.fetch(retryRequest) : await fetch(retryRequest);
  }
  if (!asset.ok) {
    if (db && state) {
      try {
        const readableId = await firstReadableChapterId(db, state.title_id);
        return pendingChapterHtml(state, readableId);
      } catch (err) {
        console.warn('[read] pending page query failed', err);
      }
      return pendingChapterHtml(state, null);
    }
    return asset;
  }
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
