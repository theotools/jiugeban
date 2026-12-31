#!/usr/bin/env node
/**
 * 九格半 sync：再漫畫（zaimanhua）→ src/data/generated/library.json
 *
 * 用法：
 *   npm run sync
 *   npm run sync -- --limit=20 --categories=2 --pages-titles=3 --chapters-per-title=2
 *
 * 流程：
 *   1. 由 /rank、首頁、分類頁拎 comic_py slugs（HTML，www.zaimanhua.com）
 *   2. 逐個 slug 打 detail API（v4api.zaimanhua.com）拎 metadata + 章節
 *   3. 揀熱門頭幾個作品，抓頭幾話內頁（page_url + 簽名 TTL）→ 呢幾話可以本站閱讀（L2）
 *   4. 其餘章節係 L1：只存 metadata，點入跳原站
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as OpenCC from 'opencc-js';
import { createHttpClient, SourceError } from './lib/http.mjs';
import { createZaimanhuaAdapter, ZAIMANHUA } from './adapters/zaimanhua.mjs';
import { mergeExistingSource } from './lib/source-preserve.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'src', 'data', 'generated', 'sources', 'zaimanhua.json');

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .filter((a) => a.startsWith('--'))
    .map((a) => {
      const [k, v] = a.replace(/^--/, '').split('=');
      return [k, v ?? 'true'];
    }),
);
const LIMIT = Number(args.limit ?? 30);
const CATEGORY_COUNT = Number(args.categories ?? 3);
const PAGES_TITLES = Number(args['pages-titles'] ?? 4);
const CHAPTERS_PER_TITLE = Number(args['chapters-per-title'] ?? 2);
const MIN_DELAY = Number(args['min-delay'] ?? 1200);
const MAX_CHAPTERS = Number(args['max-chapters'] ?? 0); // 0 = 全部

const toHant = OpenCC.Converter({ from: 'cn', to: 'tw' });

const log = (msg) => console.log(`[sync] ${msg}`);

function clean(s) {
  return String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

function hant(s) {
  return toHant(clean(s));
}

function slugify(s) {
  return clean(s)
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** @param {string} html */
function extractSlugs(html) {
  const out = [];
  const seen = new Set();
  const re = /href="(?:https?:\/\/[^/"]+)?(?:\/info\/|\/details\/[^/"]+\/)([^/"?]+)\.html"/g;
  let m;
  while ((m = re.exec(html))) {
    const slug = decodeURIComponent(m[1]);
    if (!seen.has(slug)) {
      seen.add(slug);
      out.push(slug);
    }
  }
  return out;
}

function extractCategoryLinks(html) {
  const out = [];
  const seen = new Set();
  const re = /href="([^"]*\/category\/[^"]+\.html)"/g;
  let m;
  while ((m = re.exec(html))) {
    let href = m[1];
    if (href.startsWith('/')) href = `${ZAIMANHUA.home.replace(/\/$/, '')}${href}`;
    if (!seen.has(href)) {
      seen.add(href);
      out.push(href);
    }
  }
  return out;
}

/** 已有 library.json 時保留之前抓過嘅 pages（唔使每次重抓） */
async function readExistingPages() {
  /** @type {Map<string, { pages: { url: string }[], expiresAt: number | null }>} */
  const map = new Map();
  if (!existsSync(OUT)) return map;
  try {
    const old = JSON.parse(await readFile(OUT, 'utf8'));
    for (const t of old.titles ?? []) {
      for (const ch of t.chapters ?? []) {
        if (Array.isArray(ch.pages) && ch.pages.length > 0) {
          map.set(`${t.externalKey}:${ch.sourceChapterId}`, { pages: ch.pages, expiresAt: ch.expiresAt ?? null });
        }
      }
    }
  } catch {
    /* ignore */
  }
  return map;
}

async function main() {
  const t0 = Date.now();
  const http = createHttpClient({ source: ZAIMANHUA.key, minDelayMs: MIN_DELAY, jitterMs: 400, log });
  const adapter = createZaimanhuaAdapter({ http, log });

  // ---------- 1. discovery ----------
  /** @type {Map<string, number>} slug -> hot score */
  const candidates = new Map();
  /** @param {string} slug @param {number} score */
  const add = (slug, score) => {
    if (!slug) return;
    candidates.set(slug, Math.max(candidates.get(slug) ?? 0, score));
  };

  // /rank：頁面順序就係排名，順序掃落去（rank 頁所有 slug 都按排名次序）
  try {
    log(`抓排行榜：${ZAIMANHUA.home}rank`);
    const html = await http.getText(`${ZAIMANHUA.home}rank`);
    extractSlugs(html).forEach((slug, i) => add(slug, 10000 - i * 100));
  } catch (err) {
    log(`排行榜失敗（跳過）：${err instanceof Error ? err.message : String(err)}`);
  }

  let categoryLinks = [];
  try {
    log('抓首頁');
    const html = await http.getText(ZAIMANHUA.home);
    extractSlugs(html).forEach((slug, i) => add(slug, 6000 - i * 20));
    categoryLinks = extractCategoryLinks(html);
  } catch (err) {
    log(`首頁失敗（跳過）：${err instanceof Error ? err.message : String(err)}`);
  }

  for (const [i, url] of categoryLinks.slice(0, CATEGORY_COUNT).entries()) {
    try {
      log(`抓分類頁 ${i + 1}/${Math.min(CATEGORY_COUNT, categoryLinks.length)}：${url}`);
      const html = await http.getText(url);
      extractSlugs(html).forEach((slug, j) => add(slug, 4000 - j * 10));
    } catch (err) {
      log(`分類頁失敗（跳過）：${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const ordered = [...candidates.entries()].sort((a, b) => b[1] - a[1]).map(([slug]) => slug);
  log(`發現 ${ordered.length} 個作品 slug，準備抓詳情（最多 ${LIMIT} 部）`);

  // ---------- 2. details ----------
  const existingPages = await readExistingPages();
  /** @type {import('../src/data/types').Title[]} */
  const titles = [];
  const nowSec = Math.floor(Date.now() / 1000);
  let tried = 0;

  for (const slug of ordered) {
    if (titles.length >= LIMIT) break;
    tried += 1;
    let raw;
    try {
      raw = await adapter.getTitle(slug);
    } catch (err) {
      const msg = err instanceof SourceError ? `${err.code} ${err.message}` : String(err);
      log(`  ✗ ${slug}: ${msg}`);
      continue;
    }
    if (!raw.chapters || raw.chapters.length === 0) {
      log(`  - ${slug}: 冇章節，跳過`);
      continue;
    }

    const titleId = `zmh-${raw.externalId}`;
    let slugOut = slugify(raw.externalKey) || `zmh-${raw.externalId}`;
    if (titles.some((t) => t.slug === slugOut)) slugOut = `${slugOut}-${raw.externalId}`;

    const aliases = [...new Set(raw.aliases.map(hant).filter(Boolean))];
    const tagsHans = [...new Set(raw.tags.filter(Boolean))];
    const tags = [...new Set(tagsHans.map(hant))];
    const chapters = raw.chapters
      .slice(0, MAX_CHAPTERS > 0 ? MAX_CHAPTERS : undefined)
      .map((ch) => {
        const titleH = hant(ch.title);
        const key = `${raw.externalKey}:${ch.sourceChapterId}`;
        const cached = existingPages.get(key);
        /** @type {import('../src/data/types').Chapter} */
        const chapter = {
          id: `${titleId}-${ch.sourceChapterId}`,
          source: 'zaimanhua',
          sourceChapterId: ch.sourceChapterId,
          title: titleH,
          titleHans: ch.title,
          order: ch.order,
          publishedAt: ch.publishedAt,
          sourceUrl: ch.sourceUrl,
        };
        if (cached && cached.pages?.length) {
          chapter.pages = cached.pages;
          chapter.expiresAt = cached.expiresAt;
        }
        return chapter;
      });

    /** @type {import('../src/data/types').Title} */
    const title = {
      id: titleId,
      slug: slugOut,
      source: 'zaimanhua',
      sourceName: ZAIMANHUA.name,
      externalId: raw.externalId,
      externalKey: raw.externalKey,
      title: hant(raw.title),
      titleHans: raw.title,
      aliases,
      author: hant(raw.author),
      authorHans: raw.author,
      status: raw.status,
      statusLabel: hant(raw.statusLabel),
      tags,
      tagsHans,
      description: hant(raw.description),
      descriptionHans: raw.description,
      coverUrl: raw.coverUrl,
      sourceUrl: raw.sourceUrl,
      mode: 'L1',
      hot: Math.round(candidates.get(slug) ?? 0) + (raw.hot || 0),
      lastUpdatedAt: raw.lastUpdatedAt,
      latestChapter: raw.latestChapter ? hant(raw.latestChapter) : null,
      chapters,
      syncedAt: nowSec,
    };
    titles.push(title);
    log(`  ✓ ${title.title}（${title.chapters.length} 話）`);
  }

  log(`詳情完成：${titles.length}/${tried} 部成功`);

  // ---------- 3. 抓熱門作品頭幾話內頁（L2 示範） ----------
  titles.sort((a, b) => b.hot - a.hot);
  let pagesFetched = 0;
  for (const title of titles) {
    if (pagesFetched >= PAGES_TITLES) break;
    const targets = title.chapters.slice(0, CHAPTERS_PER_TITLE);
    let ok = 0;
    for (const chapter of targets) {
      if (chapter.pages && chapter.pages.length > 0) {
        ok += 1;
        continue;
      }
      try {
        const res = await adapter.getPages(
          { externalKey: title.externalKey, externalId: title.externalId },
          { sourceChapterId: chapter.sourceChapterId },
        );
        chapter.pages = res.pages;
        chapter.expiresAt = res.expiresAt;
        ok += 1;
        log(`  ↳ ${title.title} · ${chapter.title}：${res.pages.length} 頁（簽名至 ${res.expiresAt ? new Date(res.expiresAt * 1000).toLocaleString('zh-HK', { hour12: false }) : '未知'}）`);
      } catch (err) {
        const e = err instanceof SourceError ? `${err.code} ${err.message}` : String(err);
        log(`  ✗ 內頁失敗 ${title.title} · ${chapter.title}: ${e}`);
      }
    }
    if (ok > 0) {
      title.mode = 'L2';
      pagesFetched += 1;
    }
  }

  // ---------- 4. 寫檔 ----------
  const lib = {
    generatedAt: nowSec,
    source: 'zaimanhua',
    titles: await mergeExistingSource(OUT, titles),
  };
  await mkdir(path.dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(lib, null, 1) + '\n', 'utf8');

  const totalChapters = titles.reduce((n, t) => n + t.chapters.length, 0);
  const l2Chapters = titles.reduce((n, t) => n + t.chapters.filter((c) => c.pages?.length).length, 0);
  log(`完成：${titles.length} 部、${totalChapters} 話（其中 ${l2Chapters} 話有內頁可本站閱讀）`);
  log(`HTTP stats: ${JSON.stringify(http.stats)}`);
  log(`耗時 ${((Date.now() - t0) / 1000).toFixed(1)}s → ${path.relative(ROOT, OUT)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
