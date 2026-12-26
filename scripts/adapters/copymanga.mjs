/**
 * 拷貝漫畫 Copymanga adapter（2026-12-26 實測）
 *
 * 入口：
 * - 官網：https://www.mangacopy.com/
 * - API：https://api.copy4000.com/api/v3（域名常轉，見 DOMAINS）
 *   headers：platform: 1、version: 2026.10.16（+ 手機 UA）—— 冇呢兩個 header API 會回空 list
 * - 排行榜：GET /comics?ordering=-popular|-datetime_updated&limit=&offset=
 * - 搜尋：GET /search/comic?platform=1&q=&limit=&offset=
 * - 詳情：GET /comic2/{path_word}?platform=1 → results.comic + results.groups
 * - 章節：GET /comic/{path_word}/group/{group}/chapters?limit=500&offset=
 * - 內頁：GET https://www.mangacopy.com/comic/{path_word}/chapter/{chapter_uuid}（desktop UA）
 *   HTML 內有 `var cct = '...'`（AES-128 key）同 `var contentKey = '...'`
 *   contentKey 前 16 字元 = IV，其餘 hex → AES-128-CBC（PKCS#7）解密 → JSON [{url}]
 *
 * 實測 2026-12-26：總數 57,095 部；API 免登入；圖片 CDN 免 Referer 都得，但照帶最穩。
 */

import crypto from 'node:crypto';
import { createHttpClient, SourceError } from '../lib/http.mjs';

export const COPYMANGA = {
  key: 'copymanga',
  name: '拷貝漫畫',
  home: 'https://www.mangacopy.com/',
  apiBase: 'https://api.copy4000.com/api/v3',
  apiVersion: '2026.10.16',
  imageReferer: 'https://www.mangacopy.com/',
  // 官方／鏡像域名（Keiyoushi DOMAINS + 2026 用戶回報）
  domains: ['mangacopy.com', 'copy4000.com', 'copy5000.com', 'copy20.com', 'copymanga.fun'],
  apiUserAgent:
    'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  desktopUserAgent:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
};

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

function splitList(s) {
  return clean(s)
    .split(/[,，、/]+/)
    .map((x) => x.trim())
    .filter(Boolean);
}

export function mapStatus(raw) {
  const s = clean(raw);
  if (/连载|連載|連载/.test(s)) return 'ongoing';
  if (/完结|完結|已完/.test(s)) return 'completed';
  if (/短篇/.test(s)) return 'oneshot';
  return 'unknown';
}

/** "2026-12-25" → unix 秒（當日 00:00 UTC）；parse 唔到回 null */
export function parseDate(s) {
  const m = clean(s).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const t = Date.parse(`${m[1]}-${m[2]}-${m[3]}T00:00:00Z`);
  return Number.isFinite(t) ? Math.floor(t / 1000) : null;
}

/**
 * 章節頁 HTML → 圖片 URL 陣列
 * @param {string} html
 * @returns {{ pages: {url: string}[], expiresAt: null, refreshStrategy: 'refetch-chapter' }}
 */
export function parseCopymangaChapter(html) {
  const cct = html.match(/var\s+cct\s*=\s*'([^']+)'/)?.[1];
  const contentKey = html.match(/var\s+contentKey\s*=\s*'([^']+)'/)?.[1];
  if (!cct || !contentKey) {
    throw new SourceError('PARSE_ERROR', 'copymanga: cct/contentKey not found in chapter page', {
      source: COPYMANGA.key,
    });
  }
  if (contentKey.length <= 16) {
    throw new SourceError('PARSE_ERROR', 'copymanga: contentKey too short', { source: COPYMANGA.key });
  }
  const key = Buffer.from(cct, 'utf8');
  const iv = Buffer.from(contentKey.slice(0, 16), 'utf8');
  const data = Buffer.from(contentKey.slice(16), 'hex');
  let plain;
  try {
    const decipher = crypto.createDecipheriv('aes-128-cbc', key, iv);
    plain = Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8').trim();
  } catch (err) {
    throw new SourceError('PARSE_ERROR', 'copymanga: AES decrypt failed', { source: COPYMANGA.key, cause: err });
  }
  /** @type {unknown} */
  let arr;
  try {
    arr = JSON.parse(plain);
  } catch (err) {
    throw new SourceError('PARSE_ERROR', 'copymanga: decrypted payload is not JSON', { source: COPYMANGA.key, cause: err });
  }
  if (!Array.isArray(arr)) throw new SourceError('PARSE_ERROR', 'copymanga: payload not array', { source: COPYMANGA.key });
  const pages = arr
    .map((it) => (it && typeof it === 'object' && typeof (/** @type {any} */ (it).url) === 'string' ? /** @type {any} */ (it).url : null))
    .filter((u) => typeof u === 'string' && /^https?:\/\//.test(u))
    .map((url) => ({ url }));
  if (pages.length === 0) throw new SourceError('PARSE_ERROR', 'copymanga: no pages', { source: COPYMANGA.key });
  return { pages, expiresAt: null, refreshStrategy: 'refetch-chapter' };
}

/**
 * @param {{ http?: ReturnType<typeof createHttpClient>, log?: (m: string) => void }} [opts]
 */
export function createCopymangaAdapter(opts = {}) {
  const log = opts.log ?? (() => {});
  const http = opts.http ?? createHttpClient({ source: COPYMANGA.key, log });

  const apiHeaders = {
    platform: '1',
    version: COPYMANGA.apiVersion,
    Accept: 'application/json',
    'User-Agent': COPYMANGA.apiUserAgent,
    Referer: `${COPYMANGA.home}`,
  };

  /**
   * @param {string} path
   * @param {Record<string, string | number | undefined>} [params]
   */
  async function api(path, params = {}) {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null) qs.set(k, String(v));
    }
    const url = `${COPYMANGA.apiBase}/${path.replace(/^\//, '')}${qs.size ? `?${qs}` : ''}`;
    const data = /** @type {any} */ (await http.getJson(url, { referer: COPYMANGA.home, headers: apiHeaders }));
    if (!data || data.code !== 200) {
      throw new SourceError('API_ERROR', `copymanga ${path} failed: ${data?.message ?? 'unknown'}`, {
        source: COPYMANGA.key,
        url,
      });
    }
    return data.results;
  }

  /** @param {any} it */
  function mapListItem(it) {
    return {
      externalKey: clean(it.path_word),
      title: clean(it.name),
      aliases: splitList(it.alias),
      authors: (Array.isArray(it.author) ? it.author : []).map((a) => clean(a?.name)).filter(Boolean),
      coverUrl: clean(it.cover),
      tags: (Array.isArray(it.theme) ? it.theme : []).map((t) => clean(t?.name ?? t)).filter(Boolean),
      hot: Number(it.popular ?? 0) || 0,
      updatedAt: parseDate(it.datetime_updated),
      latestChapter: clean(it.last_chapter?.name ?? it.last_chapter ?? ''),
      statusLabel: clean(it.status?.display ?? it.status ?? ''),
    };
  }

  /**
   * 排行榜／最新更新
   * @param {{ ordering?: string, limit?: number, offset?: number }} [o]
   */
  async function listComics(o = {}) {
    const ordering = o.ordering ?? '-popular';
    const limit = o.limit ?? 30;
    const offset = o.offset ?? 0;
    const r = await api('comics', { ordering, theme: '', limit, offset });
    const list = Array.isArray(r?.list) ? r.list : [];
    return { total: Number(r?.total ?? 0), items: list.map(mapListItem) };
  }

  /** @param {string} q @param {{limit?: number, offset?: number}} [o] */
  async function search(q, o = {}) {
    const r = await api('search/comic', {
      platform: '1',
      q: clean(q),
      limit: o.limit ?? 20,
      offset: o.offset ?? 0,
    });
    const list = Array.isArray(r?.list) ? r.list : [];
    return { total: Number(r?.total ?? 0), items: list.map(mapListItem) };
  }

  /**
   * 詳情 + 全章節
   * @param {string} pathWord
   */
  async function getTitle(pathWord) {
    const pw = clean(pathWord);
    const r = await api(`comic2/${encodeURIComponent(pw)}`, { platform: '1' });
    const c = r?.comic;
    if (!c || !c.uuid) {
      throw new SourceError('API_ERROR', `copymanga detail missing comic for "${pw}"`, { source: COPYMANGA.key });
    }
    const comicKey = clean(c.path_word || pw);
    const comicUuid = clean(c.uuid);

    const groups = Object.values(r.groups ?? {}).filter((g) => g && Number(g.count) > 0);
    /** @type {any[]} */
    const rawChapters = [];
    for (const g of groups) {
      const gPath = clean(/** @type {any} */ (g).path_word || 'default');
      const count = Number(/** @type {any} */ (g).count ?? 0);
      let offset = 0;
      let got = 0;
      while (got < count) {
        const cr = await api(`comic/${encodeURIComponent(comicKey)}/group/${encodeURIComponent(gPath)}/chapters`, {
          limit: 500,
          offset,
        });
        const list = Array.isArray(cr?.list) ? cr.list : [];
        rawChapters.push(...list.map((ch) => ({ ...ch, groupPath: gPath })));
        got += list.length;
        offset += list.length;
        if (list.length === 0) break;
      }
    }

    const seen = new Set();
    const chapters = rawChapters
      .filter((ch) => ch && ch.uuid)
      .filter((ch) => {
        const id = clean(ch.uuid);
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      })
      .map((ch, i) => {
        const uuid = clean(ch.uuid);
        const ordered = Number(ch.ordered);
        const order = Number.isFinite(ordered) && ordered > 0 ? ordered : i + 1;
        return {
          externalKey: comicKey,
          externalId: comicUuid,
          sourceChapterId: uuid,
          title: clean(ch.name) || `第 ${order} 話`,
          order,
          publishedAt: parseDate(ch.datetime_created),
          pageCount: Number(ch.size ?? 0) || 0,
          chapterType: Number(ch.type ?? 0) || 0,
          groupPath: clean(ch.group_path_word || ch.groupPath || 'default'),
          sourceUrl: `${COPYMANGA.home}comic/${encodeURIComponent(comicKey)}/chapter/${uuid}`,
        };
      })
      .sort((a, b) => a.order - b.order || (a.publishedAt ?? 0) - (b.publishedAt ?? 0));

    const authors = (Array.isArray(c.author) ? c.author : []).map((a) => clean(a?.name)).filter(Boolean);
    const tags = [
      ...(Array.isArray(c.theme) ? c.theme : []).map((t) => clean(t?.name ?? t)).filter(Boolean),
      ...(Array.isArray(c.parodies) ? c.parodies : []).map((t) => clean(t?.name ?? t)).filter(Boolean),
    ];

    return {
      externalId: comicUuid,
      externalKey: comicKey,
      title: clean(c.name),
      aliases: splitList(c.alias),
      authors,
      statusLabel: clean(c.status?.display ?? c.status ?? ''),
      tags,
      description: clean(c.brief),
      coverUrl: clean(c.cover),
      sourceUrl: `${COPYMANGA.home}comic/${encodeURIComponent(comicKey)}`,
      lastUpdatedAt: parseDate(c.datetime_updated),
      latestChapter: clean(c.last_chapter?.name ?? c.last_chapter ?? ''),
      hot: Number(c.popular ?? 0) || 0,
      chapters,
    };
  }

  /**
   * 章節內頁（desktop 章節頁 → AES 解密 contentKey）
   * @param {{ externalKey: string }} comic
   * @param {{ sourceChapterId: string }} chapter
   */
  async function getPages(comic, chapter) {
    const url = `${COPYMANGA.home}comic/${encodeURIComponent(comic.externalKey)}/chapter/${chapter.sourceChapterId}`;
    const html = await http.getText(url, {
      referer: COPYMANGA.home,
      headers: { 'User-Agent': COPYMANGA.desktopUserAgent, 'Accept-Language': 'zh-TW,zh;q=0.9' },
    });
    const parsed = parseCopymangaChapter(html);
    return { ...parsed, sourceUrl: url };
  }

  async function healthCheck() {
    const start = Date.now();
    try {
      const r = await listComics({ limit: 1 });
      return { ok: r.total > 0 && r.items.length > 0, latencyMs: Date.now() - start, checkedAt: Date.now(), total: r.total };
    } catch (err) {
      log(`copymanga healthCheck failed: ${err instanceof Error ? err.message : String(err)}`);
      return { ok: false, latencyMs: Date.now() - start, checkedAt: Date.now() };
    }
  }

  return {
    key: COPYMANGA.key,
    name: COPYMANGA.name,
    home: COPYMANGA.home,
    http,
    search,
    listComics,
    getTitle,
    getChapters: async (pw) => (await getTitle(pw)).chapters,
    getPages,
    healthCheck,
  };
}
