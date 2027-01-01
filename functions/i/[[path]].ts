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
  DB?: D1Database;
  IMG_EPOCH?: string;
  ALLOW_HOSTS?: string;
}

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const ZMH_HOME = 'https://www.zaimanhua.com/';
const COPY_HOME = 'https://www.mangacopy.com/';
const BAOZI_HOME = 'https://baozimh.org/';
const KOMIIC_HOME = 'https://komiic.com/';
const KOMIIC_API = 'https://komiic.com/api/query';
const BAOZI_API = 'https://api-get-v3.mgsearcher.com';
const MANGABZ_HOME = 'https://mangabz.com/';
const EIGHTCOMIC_READER = 'https://articles.onemoreplace.tw/';
const MANHUAGUI_HOME = 'https://www.manhuagui.com/';
const CYCOMIC_HOME = 'https://2cycomic.com/';
const cycomicPagesCache = new Map<string, { urls: string[]; at: number }>();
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

/** 包子 CDN（只准 6wm.top 子域） */
const BAOZI_HOST_SUFFIXES = ['6wm.top'];
/** 漫畫人 CDN（cdndm5.com 子域） */
const MHR_HOST_SUFFIXES = ['cdndm5.com'];
/** Komiic 圖片 CDN（komiic.com / public.komiic.com） */
const KOMIIC_HOST_SUFFIXES = ['komiic.com'];
const DM5_HOST_SUFFIXES = ['cdndm5.com', 'dm5.com'];
const CYCOMIC_HOST_SUFFIXES = ['kakeno.xyz', 'tomoya.xyz', '2cycomic.com'];
const DONGMANLA_HOST_SUFFIXES = ['dongman.la'];

function decodeBaozimhImages(input: string): { url: string; order?: number }[] {
  const PREFIX = 'J7r';
  const MARKER1 = 'kD';
  const MARKER2 = 'W4s';
  const SUFFIX = 'nQ';
  const GROUP = 7;
  const STD = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const CUSTOM = '_-9876543210abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const table = new Map([...CUSTOM].map((ch, i) => [ch, STD[i]]));
  if (!input.startsWith(PREFIX) || !input.endsWith(SUFFIX)) throw new Error('baozimh: unknown image format');
  const body = input.slice(PREFIX.length, input.length - SUFFIX.length);
  const payloadLen = body.length - MARKER1.length - MARKER2.length;
  const aLen = Math.floor(payloadLen / 3);
  const bLen = Math.floor((payloadLen - aLen) / 2);
  const cLen = payloadLen - aLen - bLen;
  const part1 = body.slice(0, bLen);
  const marker1 = body.slice(bLen, bLen + MARKER1.length);
  const part2 = body.slice(bLen + MARKER1.length, bLen + MARKER1.length + cLen);
  const marker2 = body.slice(bLen + MARKER1.length + cLen, bLen + MARKER1.length + cLen + MARKER2.length);
  const part3 = body.slice(bLen + MARKER1.length + cLen + MARKER2.length);
  if (marker1 !== MARKER1 || marker2 !== MARKER2) throw new Error('baozimh: bad image markers');
  const reordered = part3 + part1 + part2;
  let unzig = '';
  for (let i = 0, block = 0; i < reordered.length; i += GROUP, block++) {
    const chunk = reordered.slice(i, i + GROUP);
    unzig += block % 2 === 1 ? [...chunk].reverse().join('') : chunk;
  }
  let mapped = '';
  for (const ch of unzig) {
    const m = table.get(ch);
    if (!m) throw new Error('baozimh: bad image char');
    mapped += m;
  }
  const b64 = mapped.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (mapped.length % 4)) % 4);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const arr = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  return Array.isArray(arr) ? (arr as { url: string; order?: number }[]) : [];
}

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
  const komiicTickets = new Map<string, string>();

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
  } else if (source === 'baozimh') {
    imgReferer = BAOZI_HOME;
    if (!/^[a-z0-9-]{1,160}$/.test(key)) return textResponse('Bad key', 400);
    if (!/^\d{1,12}$/.test(comicId) || !/^\d{1,12}$/.test(chapterId)) return textResponse('Bad id', 400);
    resolvePages = async () => {
      const url = `${BAOZI_API}/api/v2/chapter/getinfo?m=${comicId}&c=${chapterId}`;
      const res = await fetchWithTimeout(url, {
        headers: { 'User-Agent': UA, Accept: 'application/json', Referer: BAOZI_HOME, 'Accept-Language': 'zh-TW,zh;q=0.9' },
      });
      if (!res.ok) throw new Error(`origin chapter ${res.status}`);
      const data = (await res.json()) as { data?: { info?: { images?: { images?: string } } } };
      const encoded = data?.data?.info?.images?.images;
      if (!encoded) throw new Error('baozimh images missing');
      return decodeBaozimhImages(encoded)
        .filter((it) => it && typeof it.url === 'string')
        .sort((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0))
        .map((it) => (it.url.startsWith('http') ? it.url : `https://c-nd2-1.6wm.top${it.url.startsWith('/') ? '' : '/'}${it.url}`));
    };
  } else if (source === 'manhuaren') {
    imgReferer = 'https://www.dm5.com/dm5api/';
    if (!/^\d{1,12}$/.test(key)) return textResponse('Bad key', 400);
    if (!/^\d{1,12}$/.test(comicId) || !/^\d{1,12}$/.test(chapterId)) return textResponse('Bad id', 400);
    resolvePages = async () => {
      // 漫畫人 App API 需要 RSA＋gsn 簽名；Worker 先讀 R2 page list，冇就用預備 page list 缺漏回 502
      throw new Error('manhuaren page list missing in R2');
    };
  } else if (source === 'komiic') {
    imgReferer = `${KOMIIC_HOME}comic/${comicId}/chapter/${chapterId}`;
    if (!/^\d{1,12}$/.test(key)) return textResponse('Bad key', 400);
    if (!/^\d{1,12}$/.test(comicId) || !/^\d{1,12}$/.test(chapterId)) return textResponse('Bad id', 400);
    resolvePages = async () => {
      // imagesByChapterId 只需 kid 清單；實際圖片用 getImageTicket(kid) 即取短效 URL+ticket
      // （唔用 imageTicketsByChapterId 一次攞全部，避免 200 頁 chapter 即爆每日 300 張 quota）
      const res = await fetchWithTimeout(KOMIIC_API, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': UA,
          Origin: KOMIIC_HOME.replace(/\/$/, ''),
          Referer: `${KOMIIC_HOME}comic/${comicId}/chapter/${chapterId}`,
        },
        body: JSON.stringify({
          query: 'query imagesByChapterId($chapterId: ID!) { imagesByChapterId(chapterId: $chapterId) { id kid } }',
          variables: { chapterId },
        }),
      });
      if (!res.ok) throw new Error(`komiic images ${res.status}`);
      const data = (await res.json()) as {
        errors?: Array<{ message?: string }>;
        data?: { imagesByChapterId?: Array<{ kid?: string }> };
      };
      if (data.errors?.length) throw new Error(`komiic images: ${data.errors[0]?.message ?? 'error'}`);
      const kids = (data?.data?.imagesByChapterId ?? []).map((it) => it.kid).filter((k): k is string => typeof k === 'string' && !!k);
      if (kids.length === 0) throw new Error('komiic images empty');
      return kids.map((kid) => `${KOMIIC_HOME}api/image/${kid}`);
    };
  } else if (source === 'mangabz') {
    imgReferer = MANGABZ_HOME;
    if (!/^[a-z0-9]{1,40}bz$/i.test(key)) return textResponse('Bad key', 400);
    if (!/^\d{1,12}$/.test(comicId) || !/^\d{1,12}$/.test(chapterId)) return textResponse('Bad id', 400);
    resolvePages = async () => {
      throw new Error('mangabz page list missing in D1');
    };
  } else if (source === '8comic') {
    imgReferer = EIGHTCOMIC_READER;
    if (!/^\d{1,12}$/.test(key)) return textResponse('Bad key', 400);
    if (!/^\d{1,12}$/.test(comicId) || !/^\d{1,12}$/.test(chapterId)) return textResponse('Bad id', 400);
    resolvePages = async () => {
      throw new Error('8comic page list missing in D1');
    };
  } else if (source === 'manhuagui') {
    imgReferer = MANHUAGUI_HOME;
    if (!/^\d{1,12}$/.test(key)) return textResponse('Bad key', 400);
    if (!/^\d{1,12}$/.test(comicId) || !/^\d{1,12}$/.test(chapterId)) return textResponse('Bad id', 400);
    resolvePages = async () => {
      throw new Error('manhuagui page list missing in D1');
    };
  } else if (source === 'dm5') {
    imgReferer = 'https://m.dm5.com/';
    if (!/^[a-z0-9-]{3,120}$/i.test(key) || !/^[a-z0-9-]{3,120}$/i.test(comicId) || !/^\d{1,12}$/.test(chapterId)) {
      return textResponse('Bad id', 400);
    }
    resolvePages = async () => {
      throw new Error('dm5 page list missing in D1');
    };
  } else if (source === 'cycomic') {
    imgReferer = CYCOMIC_HOME;
    if (!/^\d{1,12}$/.test(comicId) || !/^\d{1,12}$/.test(chapterId)) return textResponse('Bad id', 400);
    resolvePages = async () => {
      const cacheKey = `${comicId}:${chapterId}`;
      const cached = cycomicPagesCache.get(cacheKey);
      if (cached && Date.now() - cached.at < 30000) return cached.urls;
      const url = `${CYCOMIC_HOME}chapter/${comicId}/${chapterId}.html`;
      const res = await fetchWithTimeout(url, {
        headers: { 'User-Agent': UA, Accept: 'text/html,*/*', 'Accept-Language': 'zh-CN,zh;q=0.9', Referer: `${CYCOMIC_HOME}book/${comicId}/` },
      });
      if (!res.ok) throw new Error(`cycomic chapter ${res.status}`);
      const html = await res.text();
      const chunk = html.match(/id="img-box"([\s\S]*?)(?:id="js_footMenu"|class="read-footer|<\/body>)/i)?.[1] ?? html;
      const urls: string[] = [];
      const re = /<img\b[^>]*>/gi;
      let m: RegExpExecArray | null;
      while ((m = re.exec(chunk))) {
        let src = m[0].match(/\bdata-km-pace-url="([^"]+)"/i)?.[1] || m[0].match(/\bdata-src="([^"]+)"/i)?.[1] || m[0].match(/\bsrc="([^"]+)"/i)?.[1] || '';
        if (!src) continue;
        while (src.includes('&amp;')) src = src.replace(/&amp;/g, '&');
        if (/\/static\/|cover\/co\d+|logo|banner/i.test(src)) continue;
        if (!/\/mkimg\.|\/picbed\/|\.(?:jpe?g|png|webp)(?:\?|$)/i.test(src)) continue;
        if (src.startsWith('//')) src = `https:${src}`;
        if (!/^https?:\/\//i.test(src)) src = `${CYCOMIC_HOME}${src.replace(/^\/+/, '')}`;
        // mkimg host 對帶 UA/Referer 請求回 403；pic.tomoya.xyz 同一 path 正常
        src = src.replace(/^https:\/\/mkimg\.kakeno\.xyz\//i, 'https://pic.tomoya.xyz/');
        if (!urls.includes(src)) urls.push(src);
      }
      if (urls.length === 0) throw new Error('cycomic images empty');
      cycomicPagesCache.set(cacheKey, { urls, at: Date.now() });
      return urls;
    };
  } else if (source === 'dongmanla') {
    imgReferer = 'https://www.dongman.la/';
    if (!/^\d{1,12}$/.test(comicId) || !/^\d{1,12}$/.test(chapterId)) return textResponse('Bad id', 400);
    resolvePages = async () => {
      throw new Error('dongmanla page list missing in D1');
    };
  } else {
    return textResponse('Unknown source', 404);
  }

  const reqUrl = new URL(request.url);
  const epoch = reqUrl.searchParams.get('v') || env.IMG_EPOCH || '1';
  const archiveMode = reqUrl.searchParams.get('archive') === '1';
  const r2Key = `img/${source}/${key}/${comicId}/${chapterId}/${idx}-${epoch}.webp`;
  const l3Key = `l3/${source}/${key}/${comicId}/${chapterId}/${idx}.webp`;
  const bucket = env.IMAGES;

  // 1. R2 hit（L3 永久層優先，其次 7 日 img 快取）
  if (bucket) {
    for (const keyToTry of [l3Key, r2Key]) {
      try {
        const obj = await bucket.get(keyToTry);
        if (obj) {
          const headers = new Headers();
          obj.writeHttpMetadata(headers);
          headers.set('Cache-Control', CACHE_OK);
          headers.set('X-JGB-Cache', keyToTry === l3Key ? 'HIT-L3' : 'HIT');
          const storedType = headers.get('Content-Type') || '';
          headers.set('Content-Type', /^image\//i.test(storedType) ? storedType : 'image/jpeg');
          return new Response(obj.body, { headers });
        }
      } catch (err) {
        console.warn('[img] R2 get failed', err);
      }
    }
  }

  // 2. Resolve page URLs:
  //    copymanga / baozimh / manhuaren 先讀 R2 預先上傳嘅 page list；
  //    （copymanga Worker 直接 fetch 漫畫站會收到 "error" 5 bytes；manhuaren 要簽名；baozimh 可直接解碼但讀 R2 更快）
  async function readD1PageUrls(): Promise<string[] | undefined> {
    if (!env.DB || source === 'zaimanhua' || source === 'cycomic') return undefined;
    try {
      const row = await env.DB.prepare(
        `SELECT pages_json FROM chapter
         WHERE source = ? AND source_external_key = ? AND source_external_id = ? AND actual_source_chapter_id = ?
         LIMIT 1`,
      )
        .bind(source, key, comicId, chapterId)
        .first<{ pages_json?: string }>();
      if (row?.pages_json) {
        const arr = JSON.parse(row.pages_json) as unknown;
        if (Array.isArray(arr) && arr.length > 0 && arr.every((u) => typeof u === 'string')) {
          return arr as string[];
        }
      }
    } catch (err) {
      console.warn('[img] D1 page-list read failed', err);
    }
    return undefined;
  }

  let pageUrls: string[] | undefined;
  let pageUrlsFromR2 = false;
  if (bucket && ['copymanga', 'baozimh', 'manhuaren'].includes(source)) {
    try {
      const meta = await bucket.get(`pages/${source}/${key}/${comicId}/${chapterId}.json`);
      if (meta) {
        const j = (await meta.json()) as { urls?: unknown };
        if (Array.isArray(j.urls) && j.urls.length > 0 && j.urls.every((u) => typeof u === 'string')) {
          pageUrls = j.urls as string[];
          pageUrlsFromR2 = true;
        }
      }
    } catch (err) {
      console.warn('[img] R2 page-list read failed', err);
    }
  }
  // D1 pages_json fallback（新 crawler / sync-d1 會將 page list 存 D1；唔使逐個上傳 R2）
  // zaimanhua 簽名 TTL 短：由 resolvePages 每次回源拎新鮮 URL，唔用 D1 存嘅舊簽名。
  if (!pageUrls) {
    pageUrls = await readD1PageUrls();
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
  let target = pageUrls[idx]!;
  if (source === 'komiic') {
    // target 係 https://komiic.com/api/image/{kid}；用 kid 換單張 ticket 再抓 img.komiic.com
    const kid = target.split('/').pop() ?? '';
    const res = await fetchWithTimeout(KOMIIC_API, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': UA,
        Origin: KOMIIC_HOME.replace(/\/$/, ''),
        Referer: imgReferer,
      },
      body: JSON.stringify({
        query: 'query getImageTicket($kid: String!) { getImageTicket(kid: $kid) { url ticket kid } }',
        variables: { kid },
      }),
    });
    const data = (await res.json().catch(() => null)) as {
      errors?: Array<{ message?: string }>;
      data?: { getImageTicket?: { url?: string; ticket?: string } };
    };
    const ticket = data?.data?.getImageTicket;
    if (!ticket?.url || !ticket?.ticket) {
      const msg = data?.errors?.[0]?.message ?? 'ticket missing';
      if (new URL(request.url).searchParams.get('debug') === '1') {
        return textResponse(`komiic ticket: ${msg}`, 502, { 'Retry-After': '15' });
      }
      return textResponse('origin unavailable', 502, { 'Retry-After': '15' });
    }
    target = ticket.url;
    komiicTickets.set(target, ticket.ticket);
  }
  let targetHost = '';
  try {
    targetHost = new URL(target).hostname;
  } catch {
    return textResponse('bad origin url', 502);
  }
  const allowed =
    source === 'zaimanhua'
      ? hostMatches(targetHost, 'zaimanhua.com')
      : source === 'baozimh'
        ? BAOZI_HOST_SUFFIXES.some((s) => hostMatches(targetHost, s))
        : source === 'manhuaren'
          ? MHR_HOST_SUFFIXES.some((s) => hostMatches(targetHost, s))
          : source === 'komiic'
            ? KOMIIC_HOST_SUFFIXES.some((s) => hostMatches(targetHost, s))
            : source === 'mangabz'
              ? hostMatches(targetHost, 'mangabz.com')
              : source === '8comic'
                ? hostMatches(targetHost, '8comic.com')
                : source === 'manhuagui'
                  ? hostMatches(targetHost, 'hamreus.com') || hostMatches(targetHost, 'mhgui.com')
                  : source === 'dm5'
                    ? DM5_HOST_SUFFIXES.some((s) => hostMatches(targetHost, s))
                    : source === 'cycomic'
                      ? CYCOMIC_HOST_SUFFIXES.some((s) => hostMatches(targetHost, s))
                      : source === 'dongmanla'
                        ? DONGMANLA_HOST_SUFFIXES.some((s) => hostMatches(targetHost, s))
                        : COPY_HOST_SUFFIXES.some((s) => hostMatches(targetHost, s));
  if (!allowed) return textResponse('origin host not allowed', 502);

  // 3. Fetch image from origin
  const ticket = source === 'komiic' ? komiicTickets.get(target) : undefined;
  const fetchOrigin = (u: string) =>
    fetchWithTimeout(u, {
      headers: {
        'User-Agent': UA,
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        'Accept-Language': 'zh-TW,zh;q=0.9',
        Referer: imgReferer,
        ...(ticket ? { 'X-Image-Ticket': ticket } : {}),
      },
    });
  let imgRes: Response;
  try {
    imgRes = await fetchOrigin(target);
  } catch (err) {
    console.warn('[img] origin fetch failed', err);
    return textResponse('origin image timeout', 502, { 'Retry-After': '10' });
  }
  if (!imgRes.ok && pageUrlsFromR2 && source === 'manhuaren') {
    // 舊 R2 page list 簽名過期：試 D1 pages_json（sync-d1 更新後較新）
    const d1Pages = await readD1PageUrls();
    const alt = d1Pages?.[idx];
    if (alt && alt !== target) {
      try {
        const altHost = new URL(alt).hostname;
        if (MHR_HOST_SUFFIXES.some((s) => hostMatches(altHost, s))) {
          const retry = await fetchOrigin(alt);
          if (retry.ok) {
            imgRes = retry;
            target = alt;
          }
        }
      } catch {
        /* ignore */
      }
    }
  }
  if (!imgRes.ok) {
    return textResponse(`origin image ${imgRes.status}`, imgRes.status === 404 ? 404 : 502, { 'Retry-After': '20' });
  }
  const contentType = imgRes.headers.get('content-type') || 'image/jpeg';
  if (!/^image\//i.test(contentType)) return textResponse('origin not an image', 502);

  const buf = await imgRes.arrayBuffer();
  if (buf.byteLength === 0 || buf.byteLength > MAX_BYTES) return textResponse('origin image bad size', 502);

  // 4. Store in R2（唔阻回應；失敗唔影響讀者）；archive=1 會同時寫入永久 l3 層
  if (bucket) {
    const put = (async () => {
      try {
        await bucket.put(r2Key, buf, {
          httpMetadata: { contentType, cacheControl: CACHE_OK },
          customMetadata: { source, chapterId, idx: String(idx), origin: target },
        });
        if (archiveMode) {
          await bucket.put(l3Key, buf, {
            httpMetadata: { contentType, cacheControl: CACHE_OK },
            customMetadata: { source, chapterId, idx: String(idx), origin: target, tier: 'l3' },
          });
        }
      } catch (err) {
        console.warn('[img] R2 put failed', err);
      }
    })();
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
