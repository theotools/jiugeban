/**
 * Mangabz adapter（L1：metadata + 章節索引；2026-12-27 實測）
 *
 * - 站點：https://mangabz.com/（繁中；鏡像 xmanhua.com、yymanhua.com）
 * - 排行榜：/manga-list-p{page}/（每頁 12 部）
 * - 搜尋：/search?title={q}&page={page}
 * - 詳情：/{slug}bz/（例：/73bz/）
 * - 章節：/m{chapterId}/（頁面只有 index，圖片要 chapterimage.ashx + JS unpack，L2 留待日後）
 *
 * 只做 L1：章節點入跳原站；圖片/封面唔經 proxy（封面直連 cover.mangabz.com）。
 */

import vm from 'node:vm';
import { createHttpClient, SourceError } from '../lib/http.mjs';

export const MANGABZ = {
  key: 'mangabz',
  name: 'Mangabz',
  home: 'https://mangabz.com/',
  userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:143.0) Gecko/20100101 Firefox/143.0',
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
  return clean(decodeEntities(String(s ?? '').replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')));
}

/** @param {string} html */
function parseList(html) {
  const out = [];
  const seen = new Set();
  const re = /<div class="mh-item">\s*<a href="\/([a-z0-9]+)bz\/">\s*<img class="mh-cover" src="([^"]+)"[\s\S]*?<h2 class="title">\s*<a[^>]*title="([^"]+)"/g;
  let m;
  while ((m = re.exec(html))) {
    const extKey = `${m[1]}bz`;
    if (seen.has(extKey)) continue;
    seen.add(extKey);
    out.push({
      externalId: m[1],
      externalKey: extKey,
      title: decodeEntities(clean(m[3])),
      coverUrl: m[2],
    });
  }
  return out;
}

/**
 * @param {string} html
 */
export function parseMangabzDetail(html) {
  const titleM = html.match(/<p class="detail-info-title">([\s\S]*?)<\/p>/);
  const title = titleM ? stripHtml(titleM[1]) : '';
  const coverTagM = html.match(/<img[^>]*class="detail-info-cover"[^>]*>/);
  const coverUrl = coverTagM ? (coverTagM[0].match(/src="([^"]+)"/)?.[1] ?? '') : '';
  if (!title) throw new SourceError('PARSE_ERROR', 'mangabz: title not found', { source: MANGABZ.key });

  const tipM = html.match(/<p class="detail-info-tip">([\s\S]*?)<\/p>/);
  const tip = tipM ? tipM[1] : '';
  const author = clean(stripHtml(tip.match(/作者：([\s\S]*?)(?=<\/span>)/)?.[1] ?? ''));
  const statusLabel = clean(stripHtml(tip.match(/狀態：([\s\S]*?)(?=<\/span>\s*<\/span>|<\/span>)/)?.[1] ?? ''));
  const tags = [...tip.matchAll(/<span class="item">([\s\S]*?)<\/span>/g)].map((x) => stripHtml(x[1])).filter(Boolean);

  let desc = '';
  const descM = html.match(/<p class="detail-info-content">([\s\S]*?)<\/p>/);
  if (descM) {
    desc = stripHtml(descM[1].replace(/<a[^>]*class="fold_(?:open|close)"[^>]*>[\s\S]*?<\/a>/g, ' '))
      .replace(/\[\+展開\]|\[-折疊\]/g, '')
      .trim();
  }

  // 章節：detail-list-form-item（href=/m{id}/），頁數喺 <span>（NP）</span>
  const chapters = [];
  const seen = new Set();
  const start = html.indexOf('id="chapterlistload"');
  const scope = start >= 0 ? html.slice(start) : html;
  const chRe = /<a href="\/m(\d+)\/"[^>]*class="detail-list-form-item[^"]*"[^>]*>([\s\S]*?)<\/a>/g;
  let cm;
  while ((cm = chRe.exec(scope))) {
    const id = cm[1];
    if (seen.has(id)) continue;
    seen.add(id);
    const inner = cm[2];
    const pc = inner.match(/[（(]\s*(\d+)\s*P\s*[）)]/i)?.[1];
    const name = clean(stripHtml(inner.replace(/<span[^>]*>[\s\S]*?<\/span>/g, ' '))) || `第 ${id} 話`;
    chapters.push({ chapterId: id, title: name, pageCount: pc ? Number(pc) : 0 });
  }
  // 舊→新：m id 遞增（開始閱讀通常係最細 id）
  chapters.sort((a, b) => Number(a.chapterId) - Number(b.chapterId));

  return { title, coverUrl, author, statusLabel, tags, description: desc, chapters };
}

/** 章節頁 HTML → 圖片 API 所需 metadata（MANGABZ_* 變數） */
export function parseMangabzChapterMeta(html) {
  const pick = (name, quoted = false) => {
    const re = quoted
      ? new RegExp(`${name}\\s*=\\s*["']([^"']*)["']`)
      : new RegExp(`${name}\\s*=\\s*(\\d+)`);
    return String(html ?? '').match(re)?.[1] ?? '';
  };
  const cid = pick('MANGABZ_CID');
  const mid = pick('MANGABZ_MID');
  const imageCount = Number(pick('MANGABZ_IMAGE_COUNT') || 0);
  const viewSign = pick('MANGABZ_VIEWSIGN', true);
  const viewSignDt = pick('MANGABZ_VIEWSIGN_DT', true);
  if (!cid || !mid || !imageCount || !viewSign || !viewSignDt) {
    throw new SourceError('PARSE_ERROR', 'mangabz: chapter metadata not found', { source: MANGABZ.key });
  }
  return { cid, mid, imageCount, viewSign, viewSignDt };
}

/** chapterimage.ashx 回傳嘅 packed JS → 圖片 URL array（例如 page 1 回傳 page1 + page2） */
export function parseMangabzImagePayload(packed) {
  const rawText = String(packed ?? '').trim();
  let inner = '';
  try {
    vm.runInNewContext(rawText, { eval: (s) => { inner = String(s ?? ''); } });
  } catch {
    inner = '';
  }
  if (!inner) inner = rawText;
  if (!inner) throw new SourceError('PARSE_ERROR', 'mangabz: empty image payload', { source: MANGABZ.key });
  const ctx = {};
  vm.runInNewContext(inner, ctx);
  const arr = ctx.d;
  if (!Array.isArray(arr) || arr.length === 0) {
    throw new SourceError('PARSE_ERROR', 'mangabz: image payload has no urls', { source: MANGABZ.key });
  }
  return Array.from(arr).filter((u) => typeof u === 'string' && /^https?:\/\//.test(u));
}

/** 由 packed payload 抽純 JS 函數（for smoke fixture／離線解析） */
export function unpackMangabzImagePayload(packed) {
  const rawText = String(packed ?? '').trim();
  let inner = '';
  try {
    vm.runInNewContext(rawText, { eval: (s) => { inner = String(s ?? ''); } });
  } catch {
    inner = '';
  }
  return inner || rawText;
}

/**
 * @param {{ http?: ReturnType<typeof createHttpClient>, log?: (m: string) => void }} [opts]
 */
export function createMangabzAdapter(opts = {}) {
  const log = opts.log ?? (() => {});
  const http = opts.http ?? createHttpClient({ source: MANGABZ.key, log });
  const headers = { 'User-Agent': MANGABZ.userAgent, 'Accept-Language': 'zh-TW,zh;q=0.9' };

  /** @param {string} path */
  async function getHtml(path) {
    return http.getText(new URL(path, MANGABZ.home).toString(), { referer: MANGABZ.home, headers });
  }

  /** @param {number} page */
  async function listPopular(page = 1) {
    const html = await getHtml(`manga-list-p${page}/`);
    return parseList(html).map((it) => ({ ...it, sourceUrl: `${MANGABZ.home}${it.externalKey}/` }));
  }

  /** @param {string} q @param {number} page */
  async function search(q, page = 1) {
    const html = await getHtml(`search?title=${encodeURIComponent(clean(q))}&page=${page}`);
    return parseList(html).map((it) => ({ ...it, sourceUrl: `${MANGABZ.home}${it.externalKey}/` }));
  }

  /** @param {string} externalKey 例：73bz */
  async function getTitle(externalKey) {
    const key = clean(externalKey);
    if (!/^[a-z0-9]+bz$/.test(key)) throw new SourceError('BAD_KEY', `mangabz: bad key ${key}`, { source: MANGABZ.key });
    const html = await getHtml(`${key}/`);
    const d = parseMangabzDetail(html);
    const numeric = key.replace(/bz$/, '');
    return {
      externalId: numeric,
      externalKey: key,
      title: d.title,
      author: d.author,
      statusLabel: d.statusLabel,
      tags: d.tags,
      description: d.description,
      coverUrl: d.coverUrl,
      sourceUrl: `${MANGABZ.home}${key}/`,
      chapters: d.chapters.map((c, i) => ({
        sourceChapterId: c.chapterId,
        title: c.title,
        order: Number(c.chapterId) || i + 1,
        publishedAt: null,
        pageCount: c.pageCount,
        sourceUrl: `${MANGABZ.home}m${c.chapterId}/`,
      })),
    };
  }

  async function healthCheck() {
    const start = Date.now();
    try {
      const r = await search('鬼滅之刃', 1);
      return { ok: r.length > 0, latencyMs: Date.now() - start, checkedAt: Date.now() };
    } catch (err) {
      log(`mangabz healthCheck failed: ${err instanceof Error ? err.message : String(err)}`);
      return { ok: false, latencyMs: Date.now() - start, checkedAt: Date.now() };
    }
  }

  return {
    key: MANGABZ.key,
    name: MANGABZ.name,
    home: MANGABZ.home,
    http,
    listPopular,
    search,
    getTitle,
    getChapters: async (key) => (await getTitle(key)).chapters,
    healthCheck,
  };
}
