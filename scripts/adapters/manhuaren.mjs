/**
 * 漫畫人 Manhuaren adapter（L1：metadata + 章節索引；2026-12-28 實測）
 *
 * - 官網：https://www.manhuaren.com/（與 DM5 同源舊版 App API）
 * - API：https://mangaapi.manhuaren.com
 * - 匿名用戶：POST /v1/user/createAnonyUser2（RSA/ECB/PKCS1Padding 加密 IMEI/androidId/uuid）
 * - 列表：GET /v2/manga/getCategoryMangas?subCategoryType=0&subCategoryId=0&start=&limit=&sort=0|1
 * - 搜尋：GET /v1/search/getSearchManga?keywords=&start=&limit=
 * - 詳情：GET /v1/manga/getDetail?mangaId=
 * - 章節頁：https://www.manhuaren.com/m{sectionId}/
 *
 * 簽名：gsn = md5(salt + method + sorted(params) + salt)，params 值做 URL encode；
 *       Authorization: `${scheme} ${parameter}`。Anony token 只喺 process memory cache。
 */

import crypto from 'node:crypto';
import { createHttpClient, SourceError } from '../lib/http.mjs';

export const MANHUAREN = {
  key: 'manhuaren',
  name: '漫畫人',
  home: 'https://www.manhuaren.com/',
  apiBase: 'https://mangaapi.manhuaren.com',
  site: 'https://www.manhuaren.com',
  gsnSalt: '4e0a48e1c0b54041bce9c8f0e036124d',
  publicKey:
    'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAmFCg289dTws27v8GtqIffkP4zgFR+MYIuUIeVO5AGiBV0rfpRh5gg7i8RrT12E9j6XwKoe3xJz1khDnPc65P5f7CJcNJ9A8bj7Al5K4jYGxz+4Q+n0YzSllXPit/Vz/iW5jFdlP6CTIgUVwvIoGEL2sS4cqqqSpCDKHSeiXh9CtMsktc6YyrSN+8mQbBvoSSew18r/vC07iQiaYkClcs7jIPq9tuilL//2uR9kWn5jsp8zHKVjmXuLtHDhM9lObZGCVJwdlN2KDKTh276u/pzQ1s5u8z/ARtK26N8e5w8mNlGcHcHfwyhjfEQurvrnkqYH37+12U3jGk5YNHGyOPcwIDAQAB',
};

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/** 將 /v1/manga/getDetail response 轉 adapter title + chapters（純 function，方便 fixture test） */
export function parseManhuarenDetail(r, id) {
  if (!r || !r.mangaName) {
    throw new SourceError('API_ERROR', `manhuaren detail failed for ${id}`, { source: MANHUAREN.key });
  }
  const authors = Array.isArray(r.mangaAuthors) ? r.mangaAuthors.map(clean).filter(Boolean) : [];
  const rawAll = [
    ...(Array.isArray(r.mangaWords) ? r.mangaWords : []).map((c) => ({ ...c, group: 'words' })),
    ...(Array.isArray(r.mangaRolls) ? r.mangaRolls : []).map((c) => ({ ...c, group: 'rolls' })),
    ...(Array.isArray(r.mangaEpisode) ? r.mangaEpisode : []).map((c) => ({ ...c, group: 'episode' })),
  ];
  const raw = rawAll.sort((a, b) => {
    const rank = { words: 0, rolls: 1, episode: 2 };
    return (rank[a.group] ?? 9) - (rank[b.group] ?? 9);
  });
  const seen = new Set();
  const chapters = raw
    .filter((ch) => ch && ch.sectionId != null)
    .filter((ch) => {
      const k = String(ch.sectionId);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .map((ch, i) => {
      const sid = String(ch.sectionId);
      const baseName = clean(ch.sectionName) || `第 ${ch.sectionSort ?? i + 1} 話`;
      const name = ch.sectionTitle ? `${baseName}：${clean(ch.sectionTitle)}` : baseName;
      const prefix = ch.group === 'episode' ? '[番外] ' : '';
      return {
        sourceChapterId: sid,
        title: `${prefix}${name}`,
        order: i + 1,
        publishedAt: parseDate(ch.releaseTime),
        sourceUrl: `${MANHUAREN.site}/m${sid}/`,
      };
    });
  const cover = clean(r.mangaCoverimageUrl || r.mangaPicimageUrl || r.shareIcon || '').replace(/^http:\/\//, 'https://');
  return {
    externalId: String(id),
    externalKey: String(id),
    title: clean(r.mangaName),
    aliases: [],
    author: authors.join('、'),
    status: mapStatus(r.mangaIsOver),
    statusLabel: r.mangaIsOver === 1 ? '已完結' : r.mangaIsOver === 0 ? '連載中' : '',
    tags: clean(r.mangaTheme).split(/\s+/).filter(Boolean),
    description: clean(r.mangaIntro),
    coverUrl: cover,
    sourceUrl: `${MANHUAREN.site}/showcomic/?id=${id}`,
    chapters,
    latestChapter: chapters[chapters.length - 1]?.title ?? null,
    lastUpdatedAt: chapters.length
      ? Math.max(...chapters.map((c) => c.publishedAt ?? 0)) || null
      : null,
  };
}

/** 將 /v1/manga/getRead response 轉 page list（hostList[0] + image + query） */
export function parseManhuarenPages(r) {
  const host = Array.isArray(r?.hostList) ? clean(r.hostList[0]) : '';
  const images = Array.isArray(r?.mangaSectionImages) ? r.mangaSectionImages : [];
  const query = clean(r?.query ?? '');
  if (!host || images.length === 0) {
    throw new SourceError('PARSE_ERROR', 'manhuaren: empty page list', { source: MANHUAREN.key });
  }
  return images
    .filter((src) => typeof src === 'string' && src)
    .map((src) => ({ url: `${host}${src}${query}`.replace(/^http:\/\//, 'https://') }));
}

export function mapStatus(raw) {
  if (raw === 1 || raw === '1') return 'completed';
  if (raw === 0 || raw === '0') return 'ongoing';
  const s = clean(raw);
  if (/完结|完結|已完/.test(s)) return 'completed';
  if (/连载|連載/.test(s)) return 'ongoing';
  return 'unknown';
}

function parseDate(s) {
  const m = clean(s).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const t = Date.parse(`${m[1]}-${m[2]}-${m[3]}T00:00:00Z`);
  return Number.isFinite(t) ? Math.floor(t / 1000) : null;
}

/** Java URLEncoder 風格（同 Keiyoushi：空格 %20、* %2A） */
function javaUrlEncode(v) {
  return encodeURIComponent(String(v ?? ''))
    .replace(/%20/g, '+')
    .replace(/!/g, '%21')
    .replace(/'/g, '%27')
    .replace(/\(/g, '%28')
    .replace(/\)/g, '%29')
    .replace(/\*/g, '%2A');
}

function randomDigits(n) {
  let s = '';
  for (let i = 0; i < n; i++) s += String(crypto.randomInt(0, 10));
  return s;
}

function addLuhn(str) {
  let sum = 0;
  for (let i = 0; i < str.length; i++) {
    let v = Number(str[i]);
    if (i % 2 === 0) {
      sum += v;
    } else {
      v *= 2;
      sum += v < 10 ? v : v - 9;
    }
  }
  let check = sum % 10;
  if (check !== 0) check = 10 - check;
  return `${str}${check}`;
}

function nowTimestamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}+${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/**
 * @param {{ http?: ReturnType<typeof createHttpClient>, log?: (m: string) => void }} [opts]
 */
export function createManhuarenAdapter(opts = {}) {
  const log = opts.log ?? (() => {});
  const http = opts.http ?? createHttpClient({ source: MANHUAREN.key, log });
  const pubKey = crypto.createPublicKey({
    key: Buffer.from(MANHUAREN.publicKey, 'base64'),
    format: 'der',
    type: 'spki',
  });

  const imei = addLuhn(randomDigits(14));
  const firstUsed = String(Date.now());
  /** @type {{ token: string, userId: string } | null} */
  let auth = null;

  function rsaEncrypt(message) {
    return crypto
      .publicEncrypt({ key: pubKey, padding: crypto.constants.RSA_PKCS1_PADDING }, Buffer.from(message, 'utf8'))
      .toString('base64');
  }

  function qsciHeader() {
    return JSON.stringify({
      at: -1,
      av: '7.0.1',
      ciso: 'us',
      cl: 'dm5',
      cy: 'US',
      di: imei,
      dm: 'Pixel 7',
      fcl: 'dm5',
      ft: 'mhr',
      fut: firstUsed,
      installation: 'dm5',
      le: 'zh',
      ln: '',
      lut: firstUsed,
      nt: 3,
      os: 1,
      ov: '33_13',
      pt: 'com.ilike.cartoon',
      rn: '1080x1920',
      st: 0,
    });
  }

  function qsppHeader() {
    return JSON.stringify({
      ciso: 'us',
      laut: '0',
      lot: '',
      lat: '',
      cut: 'GMT+8',
      fcc: '',
      flg: '',
      lcc: '',
      lcn: '',
      flcc: '',
      flot: '',
      flat: '',
      ac: '',
    });
  }

  function baseHeaders(userId) {
    return {
      'User-Agent': 'okhttp/4.12.0',
      'X-Yq-Yqci': qsciHeader(),
      'X-Yq-Yqpp': qsppHeader(),
      'X-Yq-Key': userId,
      yq_is_anonymous: '1',
      'x-request-id': crypto.randomUUID(),
    };
  }

  function buildUrl(path, extraParams, userId) {
    const u = new URL(path.replace(/^\//, ''), `${MANHUAREN.apiBase}/`);
    const params = {
      gsm: 'md5',
      gft: 'json',
      gak: 'android_manhuaren2',
      gat: '',
      gui: userId,
      gts: nowTimestamp(),
      gut: '0',
      gem: '1',
      gaui: userId,
      gln: '',
      gcy: 'US',
      gle: 'zh',
      gcl: 'dm5',
      gos: '1',
      gov: '33_13',
      gav: '7.0.1',
      gdi: imei,
      gfcl: 'dm5',
      gfut: firstUsed,
      glut: firstUsed,
      gpt: 'com.ilike.cartoon',
      gciso: 'us',
      glot: '',
      glat: '',
      gflot: '',
      gflat: '',
      glbsaut: '0',
      gac: '',
      gcut: 'GMT+8',
      gfcc: '',
      gflg: '',
      glcn: '',
      glcc: '',
      gflcc: '',
      ...extraParams,
    };
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null) u.searchParams.set(k, String(v));
    }
    return u;
  }

  function addGsn(url, method, body) {
    const u = new URL(url);
    const keys = [...u.searchParams.keys()];
    if (method === 'POST') keys.push('body');
    let str = MANHUAREN.gsnSalt + method;
    for (const k of [...new Set(keys)].sort()) {
      if (k === 'gsn') continue;
      const v = method === 'POST' && k === 'body' ? body : (u.searchParams.get(k) ?? '');
      str += `${k}${javaUrlEncode(v)}`;
    }
    str += MANHUAREN.gsnSalt;
    const gsn = crypto.createHash('md5').update(str, 'utf8').digest('hex');
    u.searchParams.set('gsn', gsn);
    return u.toString();
  }

  async function ensureAuth(force = false) {
    if (auth && !force) return auth;
    const url = buildUrl('v1/user/createAnonyUser2', {}, '-1');
    const body = JSON.stringify({
      keys: [
        { key: rsaEncrypt(imei), keyType: '0' },
        { key: rsaEncrypt(crypto.randomBytes(8).toString('hex').toUpperCase()), keyType: '2' },
        { key: rsaEncrypt(crypto.randomUUID()), keyType: '-1' },
      ],
    });
    const signed = addGsn(url.toString(), 'POST', body);
    const data = await http.postJson(signed, body, {
      referer: MANHUAREN.home,
      headers: baseHeaders('-1'),
    });
    const resp = data?.response;
    if (!resp?.tokenResult?.scheme || !resp?.tokenResult?.parameter || resp.userId == null) {
      const msg = data?.errorResponse?.message ?? 'unknown';
      throw new SourceError('AUTH_ERROR', `manhuaren createAnonyUser2 failed: ${msg}`, {
        source: MANHUAREN.key,
      });
    }
    auth = {
      token: `${resp.tokenResult.scheme} ${resp.tokenResult.parameter}`,
      userId: String(resp.userId),
    };
    return auth;
  }

  async function apiGet(path, params = {}, retried = false) {
    const a = await ensureAuth(retried);
    const url = buildUrl(path, params, a.userId);
    const signed = addGsn(url.toString(), 'GET', null);
    const data = await http.getJson(signed, {
      referer: MANHUAREN.home,
      headers: { ...baseHeaders(a.userId), Authorization: a.token },
    });
    if (data?.errorResponse && !retried) {
      // token 過期／簽名問題：重新建立匿名用戶再試一次
      auth = null;
      return apiGet(path, params, true);
    }
    if (data?.errorResponse) {
      throw new SourceError('API_ERROR', `manhuaren ${path} failed: ${data.errorResponse.message ?? 'unknown'}`, {
        source: MANHUAREN.key,
        url: signed,
      });
    }
    return data?.response;
  }

  function mapListItem(it) {
    return {
      externalId: String(it.mangaId),
      externalKey: String(it.mangaId),
      title: clean(it.mangaName),
      author: clean(it.mangaAuthor || ''),
      coverUrl: clean(it.mangaCoverimageUrl || it.mangaPicimageUrl || ''),
      status: mapStatus(it.mangaIsOver),
      latestChapter: clean(it.mangaNewestContent || ''),
      lastUpdatedAt: parseIsoDate(it.mangaNewestTime),
      hot: Number(it.mangaIsNewest ?? 0) ? 1000 : 0,
      sourceUrl: `${MANHUAREN.site}/showcomic/?id=${it.mangaId}`,
    };
  }

  async function listPopular(page = 1) {
    const limit = 20;
    const r = await apiGet('v2/manga/getCategoryMangas', {
      subCategoryType: '0',
      subCategoryId: '0',
      start: String(limit * (page - 1)),
      limit: String(limit),
      sort: '0',
    });
    const list = Array.isArray(r?.mangas) ? r.mangas : Array.isArray(r?.result) ? r.result : [];
    return list.map(mapListItem);
  }

  async function listLatest(page = 1) {
    const limit = 20;
    const r = await apiGet('v2/manga/getCategoryMangas', {
      subCategoryType: '0',
      subCategoryId: '0',
      start: String(limit * (page - 1)),
      limit: String(limit),
      sort: '1',
    });
    const list = Array.isArray(r?.mangas) ? r.mangas : Array.isArray(r?.result) ? r.result : [];
    return list.map(mapListItem);
  }

  async function search(q, page = 1) {
    const limit = 20;
    const r = await apiGet('v1/search/getSearchManga', {
      start: String(limit * (page - 1)),
      limit: String(limit),
      keywords: clean(q),
    });
    const list = Array.isArray(r?.mangas) ? r.mangas : Array.isArray(r?.result) ? r.result : [];
    return list.map(mapListItem);
  }

  /** @param {string | number} mangaId */
  async function getTitle(mangaId) {
    const id = clean(mangaId);
    if (!/^\d{1,10}$/.test(id)) throw new SourceError('BAD_KEY', `manhuaren: bad mangaId ${id}`, { source: MANHUAREN.key });
    const r = await apiGet('v1/manga/getDetail', { mangaId: id });
    return parseManhuarenDetail(r, id);
  }

  /**
   * 章節內頁（App API getRead）
   * @param {{ externalId: string | number }} comic
   * @param {{ sourceChapterId: string | number }} chapter
   */
  async function getPages(_comic, chapter) {
    const sid = clean(chapter.sourceChapterId);
    if (!/^\d{1,12}$/.test(sid)) {
      throw new SourceError('BAD_KEY', `manhuaren: bad sectionId ${sid}`, { source: MANHUAREN.key });
    }
    const r = await apiGet('v1/manga/getRead', {
      mangaSectionId: sid,
      netType: '4',
      loadreal: '1',
      imageQuality: '2',
    });
    const pages = parseManhuarenPages(r);
    return {
      pages,
      expiresAt: null,
      refreshStrategy: 'refetch-chapter',
      sourceUrl: `${MANHUAREN.site}/m${sid}/`,
    };
  }

  async function healthCheck() {
    const start = Date.now();
    try {
      const r = await listPopular(1);
      return { ok: r.length > 0, latencyMs: Date.now() - start, checkedAt: Date.now() };
    } catch (err) {
      log(`manhuaren healthCheck failed: ${err instanceof Error ? err.message : String(err)}`);
      return { ok: false, latencyMs: Date.now() - start, checkedAt: Date.now() };
    }
  }

  return {
    key: MANHUAREN.key,
    name: MANHUAREN.name,
    home: MANHUAREN.home,
    http,
    listPopular,
    listLatest,
    search,
    getTitle,
    getChapters: async (id) => (await getTitle(id)).chapters,
    getPages,
    healthCheck,
  };
}

function parseIsoDate(s) {
  const m = clean(s).match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  const t = Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}+08:00`);
  return Number.isFinite(t) ? Math.floor(t / 1000) : null;
}
