/**
 * 九格半 圖片代理（Cloudflare Pages Function）
 *
 * GET /i/:source/:externalKey/:externalId/:chapterId/:idx
 *
 * 支援：
 *   zaimanhua — 回源抓 /view/{key}/{comicId}/{chapterId}，抽 page_url[]（帶 t 簽名）
 *   copymanga — 回源抓 /comic/{key}/chapter/{chapterUuid}，抽 cct + contentKey，AES-128-CBC 解密 [{url}]
 *
 * 流程：
 *   1. 驗證路徑（source 白名單＋key/id 格式）→ 防 SSRF／開放代理
 *   2. R2 有就出（v query／IMG_EPOCH 可以做快取 epoch）
 *   3. 冇就回源：抓 chapter 頁 → 攞 idx 對應 URL → 抓圖（只准白名單 host）
 *   4. 成功寫 R2（7 日 lifecycle 喺 bucket 設），回傳長 cache header
 */

interface Env {
  IMAGES?: R2Bucket;
  IMG_EPOCH?: string;
  ALLOW_HOSTS?: string;
}

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const ZMH_HOME = 'https://www.zaimanhua.com/';
const COPY_HOME = 'https://www.mangacopy.com/';
const MAX_BYTES = 15 * 1024 * 1024;
const CACHE_OK = 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400';
// R2 物件 7 日 lifecycle 喺 bucket 設定；cache header 七日。

/** Copymanga 圖片 CDN hosts（只准呢啲 suffix，防 SSRF） */
const COPY_HOST_SUFFIXES = [
  'mangafunb.fun',
  'mangafunb.com',
  'mangacopy.com',
  'copy4000.com',
  'copy5000.com',
  'copymanga.fun',
  'copymanga.site',
  'mangacopy.cn',
];

function textResponse(message: string, status: number, extra: Record<string, string> = {}): Response {
  return new Response(message, {
    status,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', ...extra },
  });
}

/** 再漫畫：由 chapter 頁 HTML 抽 page_url[]；JSON.parse 會處理 \u002F escape */
export function parsePageUrls(html: string): string[] {
  const m = html.match(/page_url:\s*(\[[^\]]*\])/s);
  if (!m) throw new Error('page_url not found');
  const arr = JSON.parse(m[1]!) as unknown;
  if (!Array.isArray(arr)) throw new Error('page_url not array');
  return arr.filter((u): u is string => typeof u === 'string' && /^https?:\/\//.test(u));
}

function hexToBytes(hex: string): Uint8Array {
  if (hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) throw new Error('bad hex');
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/** 拷貝漫畫：由 desktop chapter 頁 HTML 抽 cct + contentKey，AES-128-CBC 解密 [{url}] */
export async function parseCopymangaPageUrls(html: string): Promise<string[]> {
  const cct = html.match(/var\s+cct\s*=\s*'([^']+)'/)?.[1];
  const contentKey = html.match(/var\s+contentKey\s*=\s*'([^']+)'/)?.[1];
  if (!cct || !contentKey || contentKey.length <= 16) throw new Error('cct/contentKey not found');
  const enc = new TextEncoder();
  const keyBuf = await crypto.subtle.importKey('raw', enc.encode(cct), { name: 'AES-CBC' }, false, ['decrypt']);
  const iv = enc.encode(contentKey.slice(0, 16));
  const hexBytes = hexToBytes(contentKey.slice(16));
  const dataBuf = new ArrayBuffer(hexBytes.byteLength);
  new Uint8Array(dataBuf).set(hexBytes);
  const plainBuf = await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, keyBuf, dataBuf);
  const arr = JSON.parse(new TextDecoder().decode(plainBuf)) as unknown;
  if (!Array.isArray(arr)) throw new Error('copymanga payload not array');
  return arr
    .map((it) => (it && typeof it === 'object' && typeof (it as { url?: unknown }).url === 'string' ? (it as { url: string }).url : null))
    .filter((u): u is string => typeof u === 'string' && /^https?:\/\//.test(u));
}

function hostMatches(host: string, suffix: string): boolean {
  const h = host.toLowerCase();
  const s = suffix.toLowerCase();
  return h === s || h.endsWith(`.${s}`);
}

async function fetchWithTimeout(url: string, init: RequestInit = {}, ms = 20000): Promise<Response> {
  return fetch(url, { ...init, signal: AbortSignal.timeout(ms) });
}

export const onRequestGet: PagesFunction<Env> = async ({ params, env, request, waitUntil }) => {
  const raw = params.path as string | string[] | undefined;
  const parts = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split('/').filter(Boolean) : [];
  if (parts.length !== 5) return textResponse('Not found', 404);
  const [source, key, comicId, chapterId, idxRaw] = parts as [string, string, string, string, string];

  const idx = Number(idxRaw);
  if (!Number.isInteger(idx) || idx < 0 || idx > 500) return textResponse('Bad page index', 400);

  /** @type {() => Promise<string[]>} */
  let resolvePages: () => Promise<string[]>;
  let imgReferer = ZMH_HOME;

  if (source === 'zaimanhua') {
    if (!/^[a-zA-Z0-9_-]{1,80}$/.test(key)) return textResponse('Bad key', 400);
    if (!/^\d{1,12}$/.test(comicId) || !/^\d{1,12}$/.test(chapterId)) return textResponse('Bad id', 400);
    resolvePages = async () => {
      const chapterUrl = `${ZMH_HOME}view/${encodeURIComponent(key)}/${comicId}/${chapterId}`;
      const res = await fetchWithTimeout(chapterUrl, {
        headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'zh-TW,zh;q=0.9', Referer: ZMH_HOME },
      });
      if (!res.ok) throw new Error(`origin chapter ${res.status}`);
      return parsePageUrls(await res.text());
    };
  } else if (source === 'copymanga') {
    imgReferer = COPY_HOME;
    if (!/^[a-zA-Z0-9_-]{1,120}$/.test(key)) return textResponse('Bad key', 400);
    if (!/^[0-9a-fA-F-]{32,40}$/.test(comicId) || !/^[0-9a-fA-F-]{32,40}$/.test(chapterId)) return textResponse('Bad id', 400);
    resolvePages = async () => {
      const hostParam = new URL(request.url).searchParams.get('host') || '';
      const hostAllowed =
        /^[a-z0-9.-]+$/i.test(hostParam) && COPY_HOST_SUFFIXES.some((s) => hostMatches(hostParam, s));
      const copyHost = hostAllowed ? hostParam : 'www.mangacopy.com';
      const chapterUrl = `https://${copyHost}/comic/${encodeURIComponent(key)}/chapter/${chapterId}`;
      const res = await fetchWithTimeout(chapterUrl, {
        headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'zh-TW,zh;q=0.9', Referer: COPY_HOME },
      });
      if (!res.ok) throw new Error(`origin chapter ${res.status}`);
      const html = await res.text();
      try {
        return await parseCopymangaPageUrls(html);
      } catch (err) {
        throw new Error(`${err instanceof Error ? err.message : String(err)} | len=${html.length} | ${html.replace(/\s+/g, ' ').slice(0, 180)}`);
      }
    };
  } else {
    return textResponse('Unknown source', 404);
  }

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

  // 2. Resolve page URLs:
  //    copymanga 先試 R2 預先上傳嘅 page list（Worker 直接 fetch 漫畫站會收到 "error" 5 bytes），冇先回源
  let pageUrls: string[] | undefined;
  if (source === 'copymanga' && bucket) {
    try {
      const meta = await bucket.get(`pages/${source}/${key}/${comicId}/${chapterId}.json`);
      if (meta) {
        const j = (await meta.json()) as { urls?: unknown };
        if (Array.isArray(j.urls) && j.urls.length > 0 && j.urls.every((u) => typeof u === 'string')) {
          pageUrls = j.urls as string[];
        }
      }
    } catch (err) {
      console.warn('[img] R2 page-list read failed', err);
    }
  }
  if (!pageUrls) {
    try {
      pageUrls = await resolvePages();
    } catch (err) {
      console.warn('[img] resolve failed', err);
      const debug = new URL(request.url).searchParams.get('debug') === '1';
      const msg = err instanceof Error ? err.message : String(err);
      return textResponse(debug ? `origin unavailable: ${msg}` : 'origin unavailable', 502, { 'Retry-After': '15' });
    }
  }

  if (idx >= pageUrls.length) return textResponse('page out of range', 404);
  const target = pageUrls[idx]!;
  let targetHost = '';
  try {
    targetHost = new URL(target).hostname;
  } catch {
    return textResponse('bad origin url', 502);
  }
  const allowed =
    source === 'zaimanhua'
      ? hostMatches(targetHost, 'zaimanhua.com')
      : COPY_HOST_SUFFIXES.some((s) => hostMatches(targetHost, s));
  if (!allowed) return textResponse('origin host not allowed', 502);

  // 3. Fetch image from origin
  let imgRes: Response;
  try {
    imgRes = await fetchWithTimeout(target, {
      headers: {
        'User-Agent': UA,
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        'Accept-Language': 'zh-TW,zh;q=0.9',
        Referer: imgReferer,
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
        httpMetadata: { contentType, cacheControl: CACHE_OK },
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
