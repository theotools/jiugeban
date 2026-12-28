/**
 * 看漫畫 Manhuagui adapter（L1：metadata + 章節索引；2026-12-28 實測）
 *
 * - 官網：https://www.manhuagui.com/（繁中鏡像 tw.manhuagui.com、mhgui.com）
 * - 列表：/list/view_p{page}.html、/list/update_p{page}.html
 * - 搜尋：/s/{q}_p{page}.html
 * - 詳情：/comic/{comicId}/
 * - 章節：詳情頁 `[id^=chapter-list-...] ul li > a.status0`；章節外連 /comic/{comicId}/{chapterId}.html
 *
 * 我哋本地網絡 DNS 將 manhuagui 指咗去 198.18.x（連線 timeout），所以 adapter 支援
 * `proxyPrefix`（例如 https://r.jina.ai/）只作抓取代理；production 可以直連。
 * 全部 L1，唔經圖片代理。頁面有 packer／限流風險，先做 metadata + 章節索引。
 */

import { createHttpClient, SourceError } from '../lib/http.mjs';

export const MANHUAGUI = {
  key: 'manhuagui',
  name: '看漫畫',
  home: 'https://www.manhuagui.com/',
  userAgent:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
};

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

function decodeEntities(s) {
  return String(s ?? '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)));
}

export function stripHtml(s) {
  return clean(
    decodeEntities(
      String(s ?? '')
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' '),
    ),
  );
}

/** 由 browser 拎到 manhuagui 章節 metadata（filePath／第一頁 signed URL／總頁數）→ 全部頁 URL */
export function buildManhuaguiPages(filePath, firstUrl, total) {
  const len = Number(total);
  if (!filePath || !firstUrl || !Number.isFinite(len) || len <= 0) {
    throw new SourceError('PARSE_ERROR', 'manhuagui: chapter metadata missing', { source: MANHUAGUI.key });
  }
  const first = /^https?:\/\//.test(firstUrl)
    ? firstUrl
    : new URL(firstUrl.replace(/^\//, ''), filePath.endsWith('/') ? filePath : `${filePath}/`).toString();
  const m = first.match(/^(.*?\/)(\d+)(\.[^/?#]+(?:\.[^/?#]+)?)(\?.*)?$/);
  if (!m) throw new SourceError('PARSE_ERROR', 'manhuagui: unexpected page url format', { source: MANHUAGUI.key });
  const [, dir, num, ext, query = ''] = m;
  const width = num.length;
  const pages = Array.from({ length: len }, (_, i) => ({
    url: `${dir}${String(i + 1).padStart(width, '0')}${ext}${query}`,
  }));
  let expiresAt = null;
  try {
    const e = new URL(first).searchParams.get('e');
    if (e && /^\d+$/.test(e)) expiresAt = Number(e);
  } catch { /* ignore */ }
  return { pages, expiresAt };
}

export function mapStatus(raw) {
  const s = clean(raw);
  if (/連載中|连载中/.test(s)) return 'ongoing';
  if (/已完結|已完结/.test(s)) return 'completed';
  if (/短篇/.test(s)) return 'oneshot';
  return 'unknown';
}

function absUrl(href) {
  if (!href) return '';
  if (href.startsWith('//')) return `https:${href}`;
  if (/^https?:\/\//.test(href)) return href;
  return `${MANHUAGUI.home.replace(/\/$/, '')}${href.startsWith('/') ? '' : '/'}${href}`;
}

/** 列表／搜尋 HTML → [{ externalId, externalKey, title, coverUrl, sourceUrl }] */
export function parseManhuaguiList(html) {
  const out = [];
  const seen = new Set();
  const aRe = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = aRe.exec(html))) {
    const attrs = m[1] ?? '';
    if (!/\bbcover\b/i.test(attrs)) continue;
    const href = attrs.match(/\bhref=["']([^"']+)["']/i)?.[1] ?? '';
    const id = href.match(/\/comic\/(\d+)\/?/)?.[1];
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const inner = m[2] ?? '';
    const imgTag = inner.match(/<img\b[^>]*>/i)?.[0] ?? '';
    const cover =
      imgTag.match(/\bdata-src=["']([^"']+)["']/i)?.[1] ??
      imgTag.match(/\bsrc=["']([^"']+)["']/i)?.[1] ??
      '';
    const titleAttr = attrs.match(/\btitle=["']([^"']*)["']/i)?.[1] ?? '';
    out.push({
      externalId: id,
      externalKey: id,
      title: clean(decodeEntities(titleAttr)) || stripHtml(inner),
      coverUrl: absUrl(cover),
      sourceUrl: `${MANHUAGUI.home}comic/${id}/`,
    });
  }
  // 搜尋結果卡片：href=/comic/{id}/ title=...
  const searchRe = /<a\b([^>]*href=["']([^"']*\/comic\/(\d+)\/?[^"']*)["'][^>]*)>([\s\S]*?)<\/a>/gi;
  while ((m = searchRe.exec(html))) {
    const attrs = m[1] ?? '';
    if (/\bbcover\b/i.test(attrs)) continue;
    const id = m[3];
    if (!id || seen.has(id)) continue;
    const title = attrs.match(/\btitle=["']([^"']*)["']/i)?.[1] ?? '';
    if (!title) continue;
    seen.add(id);
    out.push({
      externalId: id,
      externalKey: id,
      title: clean(decodeEntities(title)),
      coverUrl: '',
      sourceUrl: `${MANHUAGUI.home}comic/${id}/`,
    });
  }
  return out;
}

/** 作品詳情頁 → metadata + chapters */
export function parseManhuaguiDetail(html, comicId) {
  const title =
    stripHtml(html.match(/<div[^>]*class=["'][^"']*book-title[^"']*["'][^>]*>[\s\S]*?<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? '') ||
    stripHtml(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? '');
  if (!title) throw new SourceError('PARSE_ERROR', 'manhuagui: title not found', { source: MANHUAGUI.key });

  const descRaw = html.match(/<div[^>]*id=["']intro-all["'][^>]*>([\s\S]*?)<\/div>/i)?.[1] ?? '';
  const description = stripHtml(descRaw);

  const coverTag = html.match(/<p[^>]*class=["'][^"']*hcover[^"']*["'][^>]*>[\s\S]*?<img\b[^>]*>/i)?.[0] ?? '';
  const coverRaw =
    coverTag.match(/\bsrc=["']([^"']+)["']/i)?.[1] ??
    coverTag.match(/\bdata-src=["']([^"']+)["']/i)?.[1] ??
    '';

  const authorRaw = html.match(
    /<span[^>]*>(?:(?!<\/span>)[\s\S])*?(?:漫畫作者|漫画作者)[：:]?(?:(?!<\/span>)[\s\S])*<\/span>/i,
  )?.[0];
  const author = [...(authorRaw ?? '').matchAll(/<a[^>]*>([\s\S]*?)<\/a>/gi)]
    .map((a) => stripHtml(a[1]))
    .filter(Boolean)
    .join('、');

  const tagsRaw = html.match(
    /<span[^>]*>(?:(?!<\/span>)[\s\S])*?(?:漫畫劇情|漫画剧情)[：:]?(?:(?!<\/span>)[\s\S])*<\/span>/i,
  )?.[0];
  const tags = [...(tagsRaw ?? '').matchAll(/<a[^>]*>([\s\S]*?)<\/a>/gi)]
    .map((a) => stripHtml(a[1]))
    .filter(Boolean);

  const statusRaw =
    html.match(
      /<li[^>]*class=["'][^"']*\bstatus\b[^"']*["'][^>]*>[\s\S]*?<strong[^>]*>\s*(?:漫畫狀態|漫画状态)[：:]?\s*<\/strong>\s*<span[^>]*>([\s\S]*?)<\/span>/i,
    )?.[1] ??
    html.match(/<strong[^>]*>\s*(?:漫畫狀態|漫画状态)[：:]?\s*<\/strong>\s*<span[^>]*>([\s\S]*?)<\/span>/i)?.[1] ??
    '';
  const statusLabel = stripHtml(statusRaw);

  // 章節：每個 chapter-list 區塊內有多個 ul，閱讀順序係 ul 反轉、每 ul 內章節由上至下
  const chapters = [];
  const seen = new Set();
  const sectionRe = /<div[^>]*id=["']chapter-list-[^"']*["'][^>]*>([\s\S]*?)(?=<div[^>]*id=["']chapter-list-|<div[^>]*class=["'][^"']*(?:book-detail|chapter-expand)|$)/gi;
  let sm;
  /** @type {string[]} */
  const sections = [];
  while ((sm = sectionRe.exec(html))) sections.push(sm[1]);
  for (const section of sections) {
    const uls = [...section.matchAll(/<ul\b[^>]*>([\s\S]*?)<\/ul>/gi)].map((u) => u[1]).reverse();
    for (const ul of uls) {
      const aRe = /<a\b([^>]*class=["'][^"']*\bstatus\d\b[^"']*["'][^>]*)>([\s\S]*?)<\/a>/gi;
      let am;
      while ((am = aRe.exec(ul))) {
        const attrs = am[1];
        const href = attrs.match(/\bhref=["']([^"']+)["']/i)?.[1] ?? '';
        const titleAttr = attrs.match(/\btitle=["']([^"']*)["']/i)?.[1] ?? '';
        const inner = am[2];
        const name = clean(decodeEntities(titleAttr)) || stripHtml(inner.replace(/<i[\s\S]*?<\/i>/gi, ' '));
        const cm = href.match(/\/comic\/\d+\/(\d+)\.html/);
        const chapterId = cm?.[1] ?? href.match(/(\d+)\.html/)?.[1] ?? '';
        if (!chapterId || !name || seen.has(chapterId)) continue;
        seen.add(chapterId);
        chapters.push({
          sourceChapterId: chapterId,
          title: name,
          order: chapters.length + 1,
          publishedAt: null,
          sourceUrl: `${MANHUAGUI.home}comic/${comicId}/${chapterId}.html`,
        });
      }
    }
  }
  // 如果冇 section wrapper（舊／測試 fixture），fallback 直接掃 status0
  if (chapters.length === 0) {
    const re = /<a\b([^>]*class=["'][^"']*\bstatus0\b[^"']*["'][^>]*)>([\s\S]*?)<\/a>/gi;
    let m;
    while ((m = re.exec(html))) {
      const href = m[1].match(/\bhref=["']([^"']+)["']/i)?.[1] ?? '';
      const name = clean(decodeEntities(m[1].match(/\btitle=["']([^"']*)["']/i)?.[1] ?? '')) || stripHtml(m[2]);
      const chapterId = href.match(/\/(\d+)\.html/)?.[1] ?? '';
      if (!chapterId || !name || seen.has(chapterId)) continue;
      seen.add(chapterId);
      chapters.push({
        sourceChapterId: chapterId,
        title: name,
        order: chapters.length + 1,
        publishedAt: null,
        sourceUrl: `${MANHUAGUI.home}comic/${comicId}/${chapterId}.html`,
      });
    }
  }

  return {
    externalId: String(comicId),
    externalKey: String(comicId),
    title,
    author,
    status: mapStatus(statusLabel),
    statusLabel,
    tags,
    description,
    coverUrl: absUrl(coverRaw),
    sourceUrl: `${MANHUAGUI.home}comic/${comicId}/`,
    chapters,
  };
}

/**
 * @param {{ http?: ReturnType<typeof createHttpClient>, log?: (m: string) => void, proxyPrefix?: string }} [opts]
 */
export function createManhuaguiAdapter(opts = {}) {
  const log = opts.log ?? (() => {});
  const http = opts.http ?? createHttpClient({ source: MANHUAGUI.key, log });
  const proxyPrefix = opts.proxyPrefix ?? process.env.MANHUAGUI_PROXY ?? '';
  const proxyBase = proxyPrefix ? proxyPrefix.replace(/\/?$/, '/') : '';
  const headers = { 'User-Agent': MANHUAGUI.userAgent, 'Accept-Language': 'zh-CN,zh;q=0.9,zh-TW;q=0.8' };

  /** @param {string} pathOrUrl */
  async function getHtml(pathOrUrl) {
    const direct = pathOrUrl.startsWith('http') ? pathOrUrl : new URL(pathOrUrl.replace(/^\//, ''), MANHUAGUI.home).toString();
    if (proxyBase) {
      if (/translate\.goog/i.test(proxyBase)) {
        const u = new URL(direct);
        const proxied = `${proxyBase}${u.pathname.replace(/^\//, '')}${u.search}${u.search ? '&' : '?'}_x_tr_sl=zh-CN&_x_tr_tl=zh-TW&_x_tr_hl=zh-TW`;
        return http.getText(proxied, {
          referer: proxyBase,
          headers: { ...headers, Accept: 'text/html' },
        });
      }
      const proxied = `${proxyBase}${direct}`;
      return http.getText(proxied, {
        referer: proxyBase,
        headers: { ...headers, 'x-respond-with': 'html', Accept: 'text/html' },
      });
    }
    return http.getText(direct, { referer: MANHUAGUI.home, headers });
  }

  async function listPopular(page = 1) {
    return parseManhuaguiList(await getHtml(`/list/view_p${page}.html`));
  }
  async function listLatest(page = 1) {
    return parseManhuaguiList(await getHtml(`/list/update_p${page}.html`));
  }
  async function search(q, page = 1) {
    return parseManhuaguiList(await getHtml(`/s/${encodeURIComponent(clean(q))}_p${page}.html`));
  }

  async function getTitle(comicId) {
    const id = clean(comicId);
    if (!/^\d{1,10}$/.test(id)) throw new SourceError('BAD_KEY', `manhuagui: bad comicId ${id}`, { source: MANHUAGUI.key });
    const html = await getHtml(`/comic/${id}/`);
    return parseManhuaguiDetail(html, id);
  }

  async function healthCheck() {
    const start = Date.now();
    try {
      const r = await listPopular(1);
      return { ok: r.length > 0, latencyMs: Date.now() - start, checkedAt: Date.now() };
    } catch (err) {
      log(`manhuagui healthCheck failed: ${err instanceof Error ? err.message : String(err)}`);
      return { ok: false, latencyMs: Date.now() - start, checkedAt: Date.now() };
    }
  }

  return {
    key: MANHUAGUI.key,
    name: MANHUAGUI.name,
    home: MANHUAGUI.home,
    http,
    proxyPrefix: proxyBase,
    listPopular,
    listLatest,
    search,
    getTitle,
    getChapters: async (id) => (await getTitle(id)).chapters,
    healthCheck,
  };
}
