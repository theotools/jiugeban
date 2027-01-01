/**
 * Komiic adapter（L1：metadata + 章節索引；2026-12-28 實測）
 *
 * - 官網：https://komiic.com/
 * - API：POST https://komiic.com/api/query（GraphQL；公開讀取免登入）
 * - 熱門：hotComics(pagination: {limit,offset,orderBy:MONTH_VIEWS,asc:false}, adult:false, contentType:REGULAR)
 * - 搜尋：searchComicsAndAuthors(keyword)（部分關鍵字會回空；discovery 用熱門榜）
 * - 詳情：comicById(comicId)
 * - 章節：chaptersByComicId(comicId, includeSpecials:true)
 * - 章節頁：https://komiic.com/comic/{comicId}/chapter/{chapterId}
 *
 * 全部 L1；官方入口有成人分類（H_MANGA），呢度只取 adult:false / REGULAR。
 */

import { createHttpClient, SourceError } from '../lib/http.mjs';

export const KOMIIC = {
  key: 'komiic',
  name: 'Komiic',
  home: 'https://komiic.com/',
  api: 'https://komiic.com/api/query',
};

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

export function mapStatus(raw) {
  const s = clean(raw).toUpperCase();
  if (s === 'ONGOING' || /連載|连载/.test(s)) return 'ongoing';
  if (s === 'COMPLETED' || s === 'END' || /完結|完结/.test(s)) return 'completed';
  if (s === 'SHORT' || s === 'ONESHOT' || /短篇/.test(s)) return 'oneshot';
  return 'unknown';
}

function parseIso(s) {
  if (!s) return null;
  const t = Date.parse(String(s));
  return Number.isFinite(t) ? Math.floor(t / 1000) : null;
}

const COMIC_FIELDS = `
  id title status year imageUrl
  authors { id name }
  categories { id name }
  dateUpdated views monthViews favoriteCount
  lastChapterUpdate
`;

/** 將 GraphQL comic node 轉 adapter 格式（列表用；詳情會另加 description） */
export function parseKomiicComic(node) {
  if (!node || node.id == null) throw new SourceError('PARSE_ERROR', 'komiic: bad comic node', { source: KOMIIC.key });
  const id = clean(node.id);
  return {
    externalId: id,
    externalKey: id,
    title: clean(node.title),
    aliases: Array.isArray(node.otherTitles) ? node.otherTitles.map(clean).filter(Boolean) : [],
    author: (Array.isArray(node.authors) ? node.authors.map((a) => clean(a?.name)).filter(Boolean) : []).join('、'),
    status: mapStatus(node.status),
    statusLabel: clean(node.status),
    tags: Array.isArray(node.categories) ? node.categories.map((c) => clean(c?.name)).filter(Boolean) : [],
    description: clean(node.description),
    coverUrl: clean(node.imageUrl),
    sourceUrl: `${KOMIIC.home}comic/${id}`,
    hot: Number(node.monthViews ?? 0) || Number(node.views ?? 0) || 0,
    lastUpdatedAt: parseIso(node.dateUpdated),
    latestChapter: node.lastChapterUpdate != null ? `第 ${clean(node.lastChapterUpdate)} 話` : null,
  };
}

/** 將 GraphQL chapters 陣列轉章節（正篇跟 API 次序，特別篇排最後） */
export function parseKomiicChapters(list, comicId) {
  if (!Array.isArray(list)) throw new SourceError('PARSE_ERROR', 'komiic: chapters not array', { source: KOMIIC.key });
  const seen = new Set();
  const rows = list
    .filter((ch) => ch && ch.id != null)
    .filter((ch) => {
      const id = clean(ch.id);
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    })
    .map((ch, i) => {
      const isSpecial =
        /special|extra|番外/i.test(clean(ch.type)) || /^特別篇/.test(clean(ch.title));
      const serial = clean(ch.serial) || String(i + 1);
      const serialNum = Number.parseFloat(serial);
      return {
        ch,
        i,
        isSpecial,
        serial,
        serialNum: Number.isFinite(serialNum) ? serialNum : 10000 + i,
      };
    });
  rows.sort((a, b) => {
    if (a.isSpecial !== b.isSpecial) return a.isSpecial ? 1 : -1;
    if (!a.isSpecial && a.serialNum !== b.serialNum) return a.serialNum - b.serialNum;
    return a.i - b.i;
  });
  return rows.map(({ ch, isSpecial, serial }, i) => {
    const id = clean(ch.id);
    const name = clean(ch.title);
    const title = isSpecial
      ? `特別篇 ${serial}${name ? `：${name}` : ''}`
      : name
        ? `第 ${serial} 話：${name}`
        : `第 ${serial} 話`;
    return {
      sourceChapterId: id,
      title,
      order: i + 1,
      publishedAt: parseIso(ch.dateCreated),
      pageCount: Number(ch.size ?? 0) || 0,
      sourceUrl: `${KOMIIC.home}comic/${comicId}/chapter/${id}`,
    };
  });
}

/** GraphQL imagesByChapterId 陣列 → page list（圖片經 komiic.com/api/image/{kid}） */
export function parseKomiicPages(images) {
  if (!Array.isArray(images)) throw new SourceError('PARSE_ERROR', 'komiic: images not array', { source: KOMIIC.key });
  const pages = images
    .filter((img) => img && typeof img.kid === 'string' && img.kid)
    .map((img) => ({ url: `https://komiic.com/api/image/${img.kid}` }));
  if (pages.length === 0) throw new SourceError('PARSE_ERROR', 'komiic: no page images', { source: KOMIIC.key });
  return pages;
}

/**
 * @param {{ http?: ReturnType<typeof createHttpClient>, log?: (m: string) => void }} [opts]
 */
export function createKomiicAdapter(opts = {}) {
  const log = opts.log ?? (() => {});
  const http = opts.http ?? createHttpClient({ source: KOMIIC.key, log });
  const headers = {
    'Content-Type': 'application/json',
    Origin: KOMIIC.home.replace(/\/$/, ''),
    Referer: KOMIIC.home,
    'Accept-Language': 'zh-TW,zh;q=0.9,en;q=0.6',
  };

  async function gql(query, variables = {}) {
    const data = /** @type {any} */ (
      await http.postJson(KOMIIC.api, JSON.stringify({ query, variables }), { referer: KOMIIC.home, headers })
    );
    if (data?.errors?.length) {
      throw new SourceError('API_ERROR', `komiic graphql: ${data.errors[0]?.message ?? 'unknown'}`, {
        source: KOMIIC.key,
      });
    }
    if (!data?.data) throw new SourceError('API_ERROR', 'komiic graphql: empty data', { source: KOMIIC.key });
    return data.data;
  }

  async function listPopular(page = 1, opts = {}) {
    const limit = Number(opts.limit ?? 24) || 24;
    const adult = opts.adult === true;
    const contentType = opts.contentType === 'H_MANGA' ? 'H_MANGA' : 'REGULAR';
    const data = await gql(
      `query hotComics($pagination: Pagination!) {
        hotComics(pagination: $pagination, adult: ${adult ? 'true' : 'false'}, contentType: ${contentType}) { ${COMIC_FIELDS} }
      }`,
      { pagination: { limit, offset: limit * (page - 1), orderBy: 'MONTH_VIEWS', asc: false } },
    );
    return (data.hotComics ?? []).map(parseKomiicComic);
  }

  async function listLatest(page = 1) {
    const limit = 24;
    const data = await gql(
      `query recentUpdate($pagination: Pagination!) {
        recentUpdate(pagination: $pagination, adult: false, contentType: REGULAR) { ${COMIC_FIELDS} }
      }`,
      { pagination: { limit, offset: limit * (page - 1), orderBy: 'DATE_UPDATED', asc: false } },
    );
    return (data.recentUpdate ?? []).map(parseKomiicComic);
  }

  async function search(q, opts = {}) {
    const keyword = clean(q);
    if (!keyword) return [];
    const adult = opts.adult === true;
    const data = await gql(
      `query searchComicAndAuthorQuery($keyword: String!) {
        searchComicsAndAuthors(keyword: $keyword, adult: ${adult ? 'true' : 'false'}, contentType: REGULAR) {
          comics { ${COMIC_FIELDS} }
        }
      }`,
      { keyword },
    );
    return (data.searchComicsAndAuthors?.comics ?? []).map(parseKomiicComic);
  }

  async function getTitle(comicId) {
    const id = clean(comicId);
    if (!/^\d{1,12}$/.test(id)) throw new SourceError('BAD_KEY', `komiic: bad comicId ${id}`, { source: KOMIIC.key });
    const data = await gql(
      `query comicById($comicId: ID!) {
        comicById(comicId: $comicId) {
          ${COMIC_FIELDS}
          description otherTitles dateCreated
        }
      }`,
      { comicId: id },
    );
    const node = data.comicById;
    if (!node) throw new SourceError('API_ERROR', `komiic: comic ${id} not found`, { source: KOMIIC.key });
    const meta = parseKomiicComic(node);
    const chData = await gql(
      `query chapterByComicId($comicId: ID!) {
        chaptersByComicId(comicId: $comicId, includeSpecials: true) {
          id serial type title dateCreated dateUpdated size
        }
      }`,
      { comicId: id },
    );
    const chapters = parseKomiicChapters(chData.chaptersByComicId, id);
    return {
      ...meta,
      chapters,
      latestChapter: chapters[chapters.length - 1]?.title ?? meta.latestChapter,
      lastUpdatedAt:
        chapters.reduce((m, c) => Math.max(m, c.publishedAt ?? 0), 0) || meta.lastUpdatedAt,
    };
  }

  /**
   * 章節內頁（imagesByChapterId → komiic.com/api/image/{kid}）
   * @param {{ externalId: string | number }} comic
   * @param {{ sourceChapterId: string | number }} chapter
   */
  async function getPages(comic, chapter) {
    const comicId = clean(comic.externalId);
    const chapterId = clean(chapter.sourceChapterId);
    const data = await gql(
      `query imagesByChapterId($chapterId: ID!) {
        imagesByChapterId(chapterId: $chapterId) { id kid height width }
      }`,
      { chapterId },
    );
    const pages = parseKomiicPages(data.imagesByChapterId);
    return {
      pages,
      expiresAt: null,
      refreshStrategy: 'refetch-chapter',
      sourceUrl: `${KOMIIC.home}comic/${comicId}/chapter/${chapterId}`,
    };
  }

  async function healthCheck() {
    const start = Date.now();
    try {
      const r = await listPopular(1);
      return { ok: r.length > 0, latencyMs: Date.now() - start, checkedAt: Date.now() };
    } catch (err) {
      log(`komiic healthCheck failed: ${err instanceof Error ? err.message : String(err)}`);
      return { ok: false, latencyMs: Date.now() - start, checkedAt: Date.now() };
    }
  }

  return {
    key: KOMIIC.key,
    name: KOMIIC.name,
    home: KOMIIC.home,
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
