/**
 * 九格半 圖片代理（Cloudflare Pages Function）
 *
 * GET /i/:source/:externalKey/:externalId/:chapterId/:idx
 *
 * 流程：
 *   1. 驗證路徑（只准 zaimanhua；key/id 白名單字元）→ 防 SSRF／開放代理
 *   2. R2 有就出（IMG_EPOCH 可以加落 key；正式版由 D1 title.epoch 控制）
 *   3. 冇就回源：抓 chapter 頁 → 抽 page_url[] → 攞 idx 對應 URL（新簽名）→ 抓圖
 *   4. 成功寫 R2（7 日 lifecycle 喺 bucket 設），回傳長 cache header
 *
 * 注意：
 *   - 併發／限流：Pages Function 分散喺 edge，冇全域 lock；L2 只開熱門作品，流量細。
 *     将来多流量時可以喺 R2／D1 加 rate limit，或者行 queue。
 *   - 一段時間內連續 403：回 502 並帶 Retry-After（Reader 會顯示重試）。
 */

interface Env {
  IMAGES?: R2Bucket;
  IMG_EPOCH?: string;
  ALLOW_HOSTS?: string;
}

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const HOME = 'https://www.zaimanhua.com/';
const MAX_BYTES = 15 * 1024 * 1024;
const CACHE_OK = 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400';
// R2 物件 7 日 lifecycle 喺 bucket 設定；cache header 七日。

function textResponse(message: string, status: number, extra: Record<string, string> = {}): Response {
  return new Response(message, {
    status,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', ...extra },
  });
}

/** 由 chapter 頁 HTML 抽 page_url[]；JSON.parse 會處理 \u002F escape */
export function parsePageUrls(html: string): string[] {
  const m = html.match(/page_url:\s*(\[[^\]]*\])/s);
  if (!m) throw new Error('page_url not found');
  const arr = JSON.parse(m[1]!) as unknown;
  if (!Array.isArray(arr)) throw new Error('page_url not array');
  return arr.filter((u): u is string => typeof u === 'string' && /^https?:\/\//.test(u));
}

async function fetchWithTimeout(url: string, init: RequestInit = {}, ms = 20000): Promise<Response> {
  return fetch(url, { ...init, signal: AbortSignal.timeout(ms) });
}

export const onRequestGet: PagesFunction<Env> = async ({ params, env, request, waitUntil }) => {
  const raw = params.path as string | string[] | undefined;
  const parts = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split('/').filter(Boolean) : [];
  // /i/cover?u=... 之類預留；而家只支援 /i/zaimanhua/... 5 段
  if (parts.length !== 5) return textResponse('Not found', 404);
  const [source, key, comicId, chapterId, idxRaw] = parts as [string, string, string, string, string];

  const idx = Number(idxRaw);
  if (source !== 'zaimanhua') return textResponse('Unknown source', 404);
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(key)) return textResponse('Bad key', 400);
  if (!/^\d{1,12}$/.test(comicId) || !/^\d{1,12}$/.test(chapterId)) return textResponse('Bad id', 400);
  if (!Number.isInteger(idx) || idx < 0 || idx > 500) return textResponse('Bad page index', 400);

  const epoch = new URL(request.url).searchParams.get('v') || env.IMG_EPOCH || '1';
  const r2Key = `img/${source}/${key}/${comicId}/${chapterId}/${idx}-${epoch}.webp`;
  const bucket = env.IMAGES;

  // 1. R2 hit
  if (bucket) {
    try {
      const obj = await bucket.get(r2Key);
      if (obj) {
        const headers = new Headers();
        obj.writeHttpMetadata(headers);
        headers.set('Cache-Control', CACHE_OK);
        headers.set('X-JGB-Cache', 'HIT');
        headers.set('Content-Type', headers.get('Content-Type') || 'image/jpeg');
        return new Response(obj.body, { headers });
      }
    } catch (err) {
      console.warn('[img] R2 get failed', err);
    }
  }

  // 2. Resolve fresh signed URL from chapter page
  let pageUrls: string[];
  try {
    const chapterUrl = `${HOME}view/${encodeURIComponent(key)}/${comicId}/${chapterId}`;
    const pageRes = await fetchWithTimeout(chapterUrl, {
      headers: {
        'User-Agent': UA,
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'zh-TW,zh;q=0.9',
        Referer: HOME,
      },
    });
    if (!pageRes.ok) {
      return textResponse(`origin chapter ${pageRes.status}`, pageRes.status === 404 ? 404 : 502, {
        'Retry-After': '30',
      });
    }
    pageUrls = parsePageUrls(await pageRes.text());
  } catch (err) {
    console.warn('[img] resolve failed', err);
    return textResponse('origin unavailable', 502, { 'Retry-After': '15' });
  }

  if (idx >= pageUrls.length) return textResponse('page out of range', 404);
  const target = pageUrls[idx]!;
  let targetHost = '';
  try {
    targetHost = new URL(target).hostname;
  } catch {
    return textResponse('bad origin url', 502);
  }
  if (!/(^|\.)zaimanhua\.com$/i.test(targetHost)) return textResponse('origin host not allowed', 502);

  // 3. Fetch image from origin
  let imgRes: Response;
  try {
    imgRes = await fetchWithTimeout(target, {
      headers: {
        'User-Agent': UA,
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        'Accept-Language': 'zh-TW,zh;q=0.9',
        Referer: HOME,
      },
    });
  } catch (err) {
    console.warn('[img] origin fetch failed', err);
    return textResponse('origin image timeout', 502, { 'Retry-After': '10' });
  }
  if (!imgRes.ok) {
    return textResponse(`origin image ${imgRes.status}`, imgRes.status === 404 ? 404 : 502, { 'Retry-After': '20' });
  }
  const contentType = imgRes.headers.get('content-type') || 'image/jpeg';
  if (!/^image\//i.test(contentType)) return textResponse('origin not an image', 502);

  const buf = await imgRes.arrayBuffer();
  if (buf.byteLength === 0 || buf.byteLength > MAX_BYTES) return textResponse('origin image bad size', 502);

  // 4. Store in R2（唔阻回應；失敗唔影響讀者）
  if (bucket) {
    const put = bucket
      .put(r2Key, buf, {
        httpMetadata: {
          contentType,
          cacheControl: CACHE_OK,
        },
        customMetadata: { source, chapterId, idx: String(idx), origin: target },
      })
      .catch((err) => console.warn('[img] R2 put failed', err));
    if (waitUntil) waitUntil(put);
    else await put;
  }

  return new Response(buf, {
    headers: {
      'Content-Type': contentType,
      'Content-Length': String(buf.byteLength),
      'Cache-Control': CACHE_OK,
      'X-JGB-Cache': bucket ? 'MISS' : 'BYPASS',
    },
  });
};
