/**
 * 8comic／無限動漫 adapter（L1：metadata + 章節索引；2026-12-28 實測）
 *
 * - 榜單：/comic/h-{page}.html（熱門連載）、/comic/u-{page}.html（最新更新）
 * - 搜尋：/member/search.aspx?key={q}&page={page}
 * - 詳情：/html/{comicId}.html
 * - 章節：onclick="cview('{comicId}-{ch}.html',…)"；L1 外連去 articles.onemoreplace.tw/online/new-{comicId}.html?ch={ch}
 *   （同 Keiyoushi Comicabc 一致；Worker 當 L2 用時可以再抽 script 解密，暫時只做 L1）
 */

import { createHttpClient, SourceError } from '../lib/http.mjs';

export const EIGHTCOMIC = {
  key: '8comic',
  name: '8comic 無限動漫',
  home: 'https://www.8comic.com/',
  readerBase: 'https://articles.onemoreplace.tw/online/',
  coverBase: 'https://www.8comic.com',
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
        .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
        .replace(/<[^>]+>/g, ' '),
    ),
  );
}

/** @param {string} href */
function absUrl(href) {
  if (!href) return '';
  if (/^https?:\/\//.test(href)) return href;
  return `${EIGHTCOMIC.home.replace(/\/$/, '')}${href.startsWith('/') ? '' : '/'}${href}`;
}

/** 列表：/comic/h-1.html、/comic/u-1.html、搜尋頁 */
export function parse8comicList(html) {
  const out = [];
  const seen = new Set();
  const cardRe = /<article class="cu-card"[^>]*data-update-id="(\d+)"[^>]*>([\s\S]*?)<\/article>/g;
  let m;
  while ((m = cardRe.exec(html))) {
    const id = m[1];
    if (seen.has(id)) continue;
    seen.add(id);
    const inner = m[2];
    const titleM = inner.match(/class="cu-title"[^>]*>([\s\S]*?)<\/a>/);
    const coverM = inner.match(/data-cc-src="([^"]+)"/) ?? inner.match(/<img[^>]+src="([^"]+)"/);
    const cover = coverM?.[1] ?? '';
    out.push({
      externalId: id,
      externalKey: id,
      title: stripHtml(titleM?.[1] ?? ''),
      coverUrl: cover.startsWith('http') ? cover : absUrl(cover),
      sourceUrl: `${EIGHTCOMIC.home}html/${id}.html`,
    });
  }
  return out;
}

/** @param {string} html */
export function parse8comicDetail(html, comicId) {
  const title = stripHtml(html.match(/<li class="h2[^"]*">([\s\S]*?)<\/li>/)?.[1] ?? '');
  if (!title) throw new SourceError('PARSE_ERROR', '8comic: title not found', { source: EIGHTCOMIC.key });
  const coverRaw = html.match(/<div class="p-0 item-cover">\s*<img[^>]+src="([^"]+)"/)?.[1] ?? '';
  const coverUrl = coverRaw ? absUrl(coverRaw) : '';
  const authorRaw = stripHtml(html.match(/item-info-author[^>]*>([\s\S]*?)<\/span>/)?.[1] ?? '').replace(/^作者[：:]\s*/, '');
  const statusLabel = stripHtml(html.match(/class="item-info-status"[^>]*>([\s\S]*?)<\/span>/)?.[1] ?? '');
  const tags = [...html.matchAll(/<nav class="comic-topic-tags"[\s\S]*?<\/nav>/g)]
    .flatMap((m) => [...m[0].matchAll(/<a[^>]*>([\s\S]*?)<\/a>/g)].map((a) => stripHtml(a[1])))
    .filter(Boolean);
  const description = stripHtml(html.match(/<li class="item_info_detail">([\s\S]*?)<\/li>/)?.[1] ?? '');
  const updatedLabel = stripHtml(html.match(/class="cc-meta-field item-info-date"[^>]*>([\s\S]*?)<\/span>/)?.[1] ?? '');

  const chScope = html.slice(Math.max(0, html.indexOf('id="chapters"') >= 0 ? html.indexOf('id="chapters"') : html.indexOf('comic_chapters')));
  const chapters = [];
  const seen = new Set();
  const chRe = /<a\b([^>]*)>([\s\S]*?)<\/a>/g;
  let cm;
  while ((cm = chRe.exec(chScope))) {
    const attrs = cm[1] ?? '';
    const onclickArg = attrs.match(/onclick=["']cview\('([^']+)'/i)?.[1] ?? '';
    const href = attrs.match(/href=['"]([^'"]+)['"]/i)?.[1] ?? '';
    let chId = '';
    if (onclickArg) {
      const mm = onclickArg.match(/^(\d+)-(\d+)\.html/);
      if (mm) chId = mm[2];
    } else if (/\/online\/new-\d+\.html\?ch=\d+/.test(href)) {
      chId = href.match(/[?&]ch=(\d+)/)?.[1] ?? '';
    }
    const name = stripHtml(cm[2]);
    if (!chId || !name || seen.has(chId)) continue;
    seen.add(chId);
    chapters.push({
      chapterId: chId,
      title: name,
      order: Number(chId) || chapters.length + 1,
    });
  }
  chapters.sort((a, b) => a.order - b.order);

  return {
    title,
    coverUrl,
    author: authorRaw,
    statusLabel,
    tags,
    description,
    updatedLabel,
    chapters: chapters.map((c) => ({
      sourceChapterId: c.chapterId,
      title: c.title,
      order: c.order,
      publishedAt: null,
      sourceUrl: `${EIGHTCOMIC.readerBase}new-${comicId}.html?ch=${c.chapterId}`,
    })),
  };
}

/**
 * @param {{ http?: ReturnType<typeof createHttpClient>, log?: (m: string) => void }} [opts]
 */
export function create8comicAdapter(opts = {}) {
  const log = opts.log ?? (() => {});
  const http = opts.http ?? createHttpClient({ source: EIGHTCOMIC.key, log });
  const headers = { 'Accept-Language': 'zh-TW,zh;q=0.9' };

  /** @param {string} url */
  async function getHtml(url) {
    return http.getText(url, { referer: EIGHTCOMIC.home, headers });
  }

  async function listPopular(page = 1) {
    return parse8comicList(await getHtml(`${EIGHTCOMIC.home}comic/h-${page}.html`));
  }
  async function listLatest(page = 1) {
    return parse8comicList(await getHtml(`${EIGHTCOMIC.home}comic/u-${page}.html`));
  }
  async function search(q, page = 1) {
    return parse8comicList(
      await getHtml(`${EIGHTCOMIC.home}member/search.aspx?key=${encodeURIComponent(clean(q))}&page=${page}`),
    );
  }

  /** @param {string} externalKey comic id（純數字） */
  async function getTitle(externalKey) {
    const id = clean(externalKey);
    if (!/^\d{1,10}$/.test(id)) throw new SourceError('BAD_KEY', `8comic: bad id ${id}`, { source: EIGHTCOMIC.key });
    const html = await getHtml(`${EIGHTCOMIC.home}html/${id}.html`);
    const d = parse8comicDetail(html, id);
    return {
      externalId: id,
      externalKey: id,
      ...d,
      sourceUrl: `${EIGHTCOMIC.home}html/${id}.html`,
    };
  }

  async function healthCheck() {
    const start = Date.now();
    try {
      const r = await listPopular(1);
      return { ok: r.length > 0, latencyMs: Date.now() - start, checkedAt: Date.now() };
    } catch (err) {
      log(`8comic healthCheck failed: ${err instanceof Error ? err.message : String(err)}`);
      return { ok: false, latencyMs: Date.now() - start, checkedAt: Date.now() };
    }
  }

  return { key: EIGHTCOMIC.key, name: EIGHTCOMIC.name, home: EIGHTCOMIC.home, http, listPopular, listLatest, search, getTitle, healthCheck };
}
