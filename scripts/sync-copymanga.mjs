#!/usr/bin/env node
/**
 * 九格半 sync：拷貝漫畫（Copymanga）→ src/data/generated/sources/copymanga.json
 *
 * 用法：
 *   node scripts/sync-copymanga.mjs --limit=60 --pages-titles=6 --chapters-per-title=2
 *
 * 流程：
 *   1. 排行榜（-popular）+ 最新更新（-datetime_updated）拎 path_word
 *   2. 逐個 comic2 拎 metadata；再逐 group 拎章節（每頁 500）
 *   3. 頭幾個熱門作品，揀每話頁數 <= 80 嘅正式話數（type=1）抓內頁（AES 解密）→ L2 示範
 *   4. 其餘 L1；連載中／已完結／短篇由 detail.status.display 對應
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as OpenCC from 'opencc-js';
import { createHttpClient, SourceError } from './lib/http.mjs';
import { createCopymangaAdapter, COPYMANGA, mapStatus } from './adapters/copymanga.mjs';
import { mergeExistingSource } from './lib/source-preserve.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'src', 'data', 'generated', 'sources', 'copymanga.json');

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .filter((a) => a.startsWith('--'))
    .map((a) => {
      const [k, v] = a.replace(/^--/, '').split('=');
      return [k, v ?? 'true'];
    }),
);
const LIMIT = Number(args.limit ?? 60);
const PAGES_TITLES = Number(args['pages-titles'] ?? 6);
const CHAPTERS_PER_TITLE = Number(args['chapters-per-title'] ?? 2);
const MIN_DELAY = Number(args['min-delay'] ?? 1200);
const MAX_CHAPTERS = Number(args['max-chapters'] ?? 0); // 0 = 全部
const DISCOVERY_PAGES = Number(args['discovery-pages'] ?? 3);

const toHant = OpenCC.Converter({ from: 'cn', to: 'tw' });
// 拷貝回傳多數係繁體；用 tw→cn 轉簡體，用 cn→tw 保持繁體一致
const toHans = OpenCC.Converter({ from: 'tw', to: 'cn' });
const toHantFromHant = (s) => toHant(toHans(s));

const log = (msg) => console.log(`[sync:copy] ${msg}`);
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const slugify = (s) =>
  clean(s)
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');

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
  const http = createHttpClient({ source: COPYMANGA.key, minDelayMs: MIN_DELAY, jitterMs: 400, log });
  const adapter = createCopymangaAdapter({ http, log });

  // ---------- 1. discovery：排行榜 + 最新更新 ----------
  /** @type {Map<string, { hot: number, updatedAt: number | null, ordering: string }>} */
  const candidates = new Map();
  /** @param {string} key @param {number} hot @param {number | null} updatedAt @param {string} ordering */
  const add = (key, hot, updatedAt, ordering) => {
    if (!key) return;
    const prev = candidates.get(key);
    if (!prev) candidates.set(key, { hot, updatedAt, ordering });
    else {
      prev.hot = Math.max(prev.hot, hot);
      if ((updatedAt ?? 0) > (prev.updatedAt ?? 0)) {
        prev.updatedAt = updatedAt;
        prev.ordering = ordering;
      }
    }
  };

  try {
    log('抓排行榜（-popular）');
    for (let p = 0; p < DISCOVERY_PAGES; p++) {
      const r = await adapter.listComics({ ordering: '-popular', limit: 30, offset: p * 30 });
      for (const it of r.items) add(it.externalKey, it.hot, it.updatedAt, '-popular');
      log(`  popular p${p + 1}: ${r.items.length} 部（total ${r.total}）`);
      if (r.items.length < 30) break;
    }
  } catch (err) {
    log(`排行榜失敗（跳過）：${err instanceof Error ? err.message : String(err)}`);
  }
  try {
    log('抓最新更新（-datetime_updated）');
    const r = await adapter.listComics({ ordering: '-datetime_updated', limit: 30, offset: 0 });
    for (const it of r.items) add(it.externalKey, it.hot, it.updatedAt, '-datetime_updated');
    log(`  latest: ${r.items.length} 部`);
  } catch (err) {
    log(`最新更新失敗（跳過）：${err instanceof Error ? err.message : String(err)}`);
  }

  const ordered = [...candidates.entries()].sort((a, b) => b[1].hot - a[1].hot).map(([key]) => key);
  log(`發現 ${ordered.length} 個作品 slug，準備抓詳情（最多 ${LIMIT} 部）`);

  // ---------- 2. details ----------
  const existingPages = await readExistingPages();
  /** @type {any[]} */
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

    const titleId = `copy-${raw.externalId}`;
    let slugOut = `copy-${slugify(raw.externalKey) || raw.externalId.slice(0, 8)}`;
    if (titles.some((t) => t.slug === slugOut)) slugOut = `${slugOut}-${raw.externalId.slice(0, 8)}`;

    const aliases = [...new Set(raw.aliases.map(toHantFromHant).filter(Boolean))];
    const titleHant = toHantFromHant(raw.title);
    const titleHans = toHans(raw.title);
    const authorRaw = raw.authors.join('、');
    const tagsHans = [...new Set(raw.tags.map(toHans).filter(Boolean))];
    const tags = [...new Set(raw.tags.map(toHantFromHant).filter(Boolean))];

    // raw chapters keep chapterType/pageCount for preview selection
    const rawChapters = raw.chapters;
    const chosen = rawChapters.slice(0, MAX_CHAPTERS > 0 ? MAX_CHAPTERS : undefined);
    const chapters = chosen.map((ch) => {
      const key = `${raw.externalKey}:${ch.sourceChapterId}`;
      const cached = existingPages.get(key);
      const titleH = toHantFromHant(ch.title);
      /** @type {any} */
      const chapter = {
        id: `${titleId}-${ch.sourceChapterId}`,
        source: 'copymanga',
        sourceChapterId: ch.sourceChapterId,
        title: titleH,
        titleHans: toHans(ch.title),
        order: ch.order,
        publishedAt: ch.publishedAt,
        sourceUrl: ch.sourceUrl,
      };
      if (cached && cached.pages?.length) {
        chapter.pages = cached.pages;
        chapter.expiresAt = cached.expiresAt;
      }
      return { chapter, raw: ch };
    });

    const meta = {
      id: titleId,
      slug: slugOut,
      source: 'copymanga',
      sourceName: COPYMANGA.name,
      externalId: raw.externalId,
      externalKey: raw.externalKey,
      title: titleHant,
      titleHans,
      aliases,
      author: toHantFromHant(authorRaw),
      authorHans: toHans(authorRaw),
      status: mapStatus(raw.statusLabel),
      statusLabel: toHantFromHant(raw.statusLabel || ''),
      tags,
      tagsHans,
      description: toHantFromHant(raw.description),
      descriptionHans: toHans(raw.description),
      coverUrl: raw.coverUrl,
      sourceUrl: raw.sourceUrl,
      mode: 'L1',
      hot: Math.max(Number(raw.hot ?? 0), Number(candidates.get(slug)?.hot ?? 0)),
      lastUpdatedAt: raw.lastUpdatedAt,
      latestChapter: raw.latestChapter ? toHantFromHant(raw.latestChapter) : null,
      chapters: chapters.map((x) => x.chapter),
      syncedAt: nowSec,
    };
    titles.push(meta);
    log(`  ✓ ${meta.title}（${meta.chapters.length} 話 / ${raw.statusLabel || '?'}）`);

    // attach raw info for preview selection in next phase (non-enumerable not needed; keep temp map)
    previewMap.set(titleId, { meta, pairs: chapters });
  }

  log(`詳情完成：${titles.length}/${tried} 部成功`);

  // ---------- 3. 抓熱門作品頭幾話內頁（L2 示範） ----------
  titles.sort((a, b) => b.hot - a.hot);
  let pagesFetched = 0;
  for (const title of titles) {
    if (pagesFetched >= PAGES_TITLES) break;
    const entry = previewMap.get(title.id);
    if (!entry) continue;
    // 揀正式話數（type=1）、頁數合理嘅頭幾話；冇就揀任何細過 80 頁嘅章節
    let targets = entry.pairs.filter((/** @type {any} */ p) => p.raw.chapterType === 1 && p.raw.pageCount > 0 && p.raw.pageCount <= 80);
    if (targets.length === 0) targets = entry.pairs.filter((/** @type {any} */ p) => p.raw.pageCount > 0 && p.raw.pageCount <= 80);
    if (targets.length === 0) targets = entry.pairs.slice(0, 1);
    targets = targets.slice(0, CHAPTERS_PER_TITLE);

    let ok = 0;
    for (const { chapter } of targets) {
      if (chapter.pages && chapter.pages.length > 0) {
        ok += 1;
        continue;
      }
      try {
        const res = await adapter.getPages({ externalKey: title.externalKey }, { sourceChapterId: chapter.sourceChapterId });
        chapter.pages = res.pages;
        chapter.expiresAt = res.expiresAt;
        ok += 1;
        log(`  ↳ ${title.title} · ${chapter.title}：${res.pages.length} 頁`);
      } catch (err) {
        const msg = err instanceof SourceError ? `${err.code} ${err.message}` : String(err);
        log(`  ✗ 內頁失敗 ${title.title} · ${chapter.title}: ${msg}`);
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
    source: 'copymanga',
    titles: await mergeExistingSource(OUT, titles),
  };
  await mkdir(path.dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(lib, null, 1) + '\n', 'utf8');

  const totalChapters = titles.reduce((n, t) => n + t.chapters.length, 0);
  const l2Chapters = titles.reduce((n, t) => n + t.chapters.filter((c) => c.pages?.length).length, 0);
  log(`完成：${titles.length} 部、${totalChapters} 話（${l2Chapters} 話有內頁可站內閱讀）`);
  log(`HTTP stats: ${JSON.stringify(http.stats)}`);
  log(`耗時 ${((Date.now() - t0) / 1000).toFixed(1)}s → ${path.relative(ROOT, OUT)}`);
}

/** @type {Map<string, { meta: any, pairs: { chapter: any, raw: any }[] }>} */
const previewMap = new Map();

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
