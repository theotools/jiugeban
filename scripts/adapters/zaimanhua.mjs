/**
 * 再漫畫 adapter（2006-12-26 實測）
 *
 * 實測到嘅嘢（比手冊 v1.0 更新）：
 * - 站已經改咗用 API：搜尋 app/v1/search/index、詳情 api/v1/comic1/comic/detail（免登入、免 cookie）
 * - 詳情 API 已經直接回章節列表（chapterList[].data[]），唔使刮 HTML
 * - chapter 頁 /view/{comicPy}/{comicId}/{chapterId} 嘅內頁 page_url[] 仍然要由 window.__NUXT__ 抽
 * - 圖片無 Referer 都 200；但照帶 Referer + 正常 UA 最穩陣
 * - 每域併發 1、間隔 1200ms ± 400ms
 */

import { createHttpClient, SourceError } from '../lib/http.mjs';

export const ZAIMANHUA = {
  key: 'zaimanhua',
  name: '再漫畫',
  home: 'https://www.zaimanhua.com/',
  apiBase: 'https://v4api.zaimanhua.com',
  imageHost: 'images.zaimanhua.com',
  imageReferer: 'https://www.zaimanhua.com/',
};

/** @param {string | number | null | undefined} s */
function cleanText(s) {
  return String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** @param {string | null | undefined} s */
function splitList(s) {
  return cleanText(s)
    .split(/[,，、/]+/)
    .map((x) => x.trim())
    .filter(Boolean);
}

/** @param {unknown} raw */
export function mapStatus(raw) {
  const s = cleanText(raw);
  if (/连载|連載/.test(s)) return 'ongoing';
  if (/完结|完結/.test(s)) return 'completed';
  if (/短篇/.test(s)) return 'oneshot';
  return 'unknown';
}

/**
 * @param {string} html
 * @returns {{ pages: { url: string }[], expiresAt: number | null }}
 */
export function parseChapterPages(html) {
  const m = html.match(/page_url:\s*(\[[^\]]*\])/s);
  if (!m) {
    throw new SourceError('PARSE_ERROR', 'zaimanhua: page_url array not found in chapter page', {
      source: ZAIMANHUA.key,
    });
  }
  /** @type {unknown} */
  let arr;
  try {
    arr = JSON.parse(m[1]);
  } catch (err) {
    throw new SourceError('PARSE_ERROR', 'zaimanhua: page_url is not valid JSON', {
      source: ZAIMANHUA.key,
      cause: err,
    });
  }
  if (!Array.isArray(arr)) {
    throw new SourceError('PARSE_ERROR', 'zaimanhua: page_url is not an array', { source: ZAIMANHUA.key });
  }
  const pages = arr
    .filter((u) => typeof u === 'string' && /^https?:\/\//.test(u))
    .map((url) => ({ url }));
  if (pages.length === 0) {
    throw new SourceError('PARSE_ERROR', 'zaimanhua: page_url array is empty', { source: ZAIMANHUA.key });
  }
  let expiresAt = null;
  try {
    const t = new URL(pages[0].url).searchParams.get('t');
    if (t && /^\d+$/.test(t)) expiresAt = Number(t);
  } catch {
    /* ignore */
  }
  return { pages, expiresAt };
}

/**
 * @param {{ http?: ReturnType<typeof createHttpClient>, log?: (msg: string) => void }} [opts]
 */
export function createZaimanhuaAdapter(opts = {}) {
  const log = opts.log ?? (() => {});
  const http =
    opts.http ??
    createHttpClient({ source: ZAIMANHUA.key, log });

  const apiHeaders = { Platform: 'pc' };

  /**
   * 搜尋
   * @param {string} q
   * @param {number} [page]
   */
  async function search(q, page = 1) {
    const url = `${ZAIMANHUA.apiBase}/app/v1/search/index?keyword=${encodeURIComponent(q)}&source=0&page=${page}&size=20`;
    const data = /** @type {any} */ (await http.getJson(url, { referer: ZAIMANHUA.home }));
    if (!data || data.errno !== 0) {
      throw new SourceError('API_ERROR', `zaimanhua search failed: ${data?.errmsg ?? 'unknown'}`, {
        source: ZAIMANHUA.key,
        url,
      });
    }
    const list = Array.isArray(data.data?.list) ? data.data.list : [];
    return {
      total: Number(data.data?.total ?? list.length),
      page: Number(data.data?.page ?? page),
      items: list.map((/** @type {any} */ it) => ({
        externalId: String(it.id),
        externalKey: cleanText(it.comic_py || it.comicPy || it.id),
        title: cleanText(it.title),
        aliases: splitList(it.alias_name),
        author: cleanText(it.authors),
        coverUrl: cleanText(it.cover),
        status: mapStatus(it.status),
        statusLabel: cleanText(it.status),
        tags: splitList(it.types),
        hot: Number(it.hot_hits ?? 0),
        latestChapter: cleanText(it.last_update_chapter_name),
        updatedAt: Number(it.last_updatetime ?? 0) || null,
      })),
    };
  }

  /**
   * 作品詳情 + 章節列表
   * @param {string} externalKey comic_py
   */
  async function getTitle(externalKey) {
    const key = cleanText(externalKey);
    const url = `${ZAIMANHUA.apiBase}/api/v1/comic1/comic/detail?comic_py=${encodeURIComponent(key)}`;
    const data = /** @type {any} */ (await http.getJson(url, { referer: ZAIMANHUA.home, headers: apiHeaders }));
    if (!data || data.errno !== 0 || !data.data?.comicInfo) {
      throw new SourceError('API_ERROR', `zaimanhua detail failed for "${key}": ${data?.errmsg ?? 'unknown'}`, {
        source: ZAIMANHUA.key,
        url,
      });
    }
    const c = data.data.comicInfo;
    const comicId = String(c.id);
    const comicKey = cleanText(c.comicPy || c.comic_py || key);
    const groups = Array.isArray(c.chapterList) ? c.chapterList : [];
    /** @type {any[]} */
    const rawChapters = [];
    for (const group of groups) {
      const arr = Array.isArray(group?.data) ? group.data : [];
      for (const ch of arr) rawChapters.push({ ...ch, groupTitle: cleanText(group?.title) });
    }
    const seen = new Set();
    const chapters = rawChapters
      .filter((ch) => Number(ch.chapter_id) > 0)
      .filter((ch) => {
        const id = String(ch.chapter_id);
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      })
      .map((ch, i) => {
        const chapterId = String(ch.chapter_id);
        const order = Number.isFinite(Number(ch.chapter_order)) && Number(ch.chapter_order) > 0 ? Number(ch.chapter_order) : i + 1;
        return {
          externalId: comicId,
          externalKey: comicKey,
          sourceChapterId: chapterId,
          title: cleanText(ch.chapter_title) || `第 ${order} 話`,
          order,
          publishedAt: Number(ch.updatetime) > 0 ? Number(ch.updatetime) : null,
          isFee: Boolean(ch.is_fee),
          sourceUrl: `${ZAIMANHUA.home}view/${encodeURIComponent(comicKey)}/${comicId}/${chapterId}`,
        };
      })
      .sort((a, b) => a.order - b.order || a.publishedAt - b.publishedAt);

    return {
      externalId: comicId,
      externalKey: comicKey,
      title: cleanText(c.title),
      aliases: splitList(c.aliasName),
      author: cleanText(c.authorInfo?.authorName ?? ''),
      status: mapStatus(c.status),
      statusLabel: cleanText(c.status),
      tags: [...splitList(c.types), cleanText(c.readerGroup)].filter(Boolean),
      description: cleanText(c.description),
      coverUrl: cleanText(c.cover),
      sourceUrl: `${ZAIMANHUA.home}info/${encodeURIComponent(comicKey)}.html`,
      lastUpdatedAt: Number(c.lastUpdateTime) > 0 ? Number(c.lastUpdateTime) : null,
      latestChapter: cleanText(c.lastUpdateChapterName),
      hot: Number(c.hotNum ?? 0) || 0,
      chapters,
    };
  }

  /**
   * 章節內頁（由 chapter 頁 Nuxt payload 抽 page_url）
   * @param {{ externalKey: string, externalId: string | number }} comic
   * @param {{ sourceChapterId: string | number }} chapter
   */
  async function getPages(comic, chapter) {
    const url = `${ZAIMANHUA.home}view/${encodeURIComponent(comic.externalKey)}/${comic.externalId}/${chapter.sourceChapterId}`;
    const html = await http.getText(url, { referer: ZAIMANHUA.home });
    const parsed = parseChapterPages(html);
    return {
      ...parsed,
      refreshStrategy: 'refetch-chapter',
      sourceUrl: url,
    };
  }

  async function healthCheck() {
    const start = Date.now();
    try {
      const r = await search('搜神', 1);
      return { ok: r.items.length > 0, latencyMs: Date.now() - start, checkedAt: Date.now() };
    } catch (err) {
      log(`healthCheck failed: ${err instanceof Error ? err.message : String(err)}`);
      return { ok: false, latencyMs: Date.now() - start, checkedAt: Date.now() };
    }
  }

  return {
    key: ZAIMANHUA.key,
    name: ZAIMANHUA.name,
    home: ZAIMANHUA.home,
    http,
    search,
    getTitle,
    getChapters: async (externalKey) => (await getTitle(externalKey)).chapters,
    getPages,
    healthCheck,
  };
}
