#!/usr/bin/env node
/**
 * 九格半 sync：Komiic（L1）→ src/data/generated/sources/komiic.json
 * 用法：node scripts/sync-komiic.mjs --limit=24 --pages=1
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as OpenCC from 'opencc-js';
import { createHttpClient, SourceError } from './lib/http.mjs';
import { createKomiicAdapter, KOMIIC, mapStatus } from './adapters/komiic.mjs';
import { mergeExistingSource } from './lib/source-preserve.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'src', 'data', 'generated', 'sources', 'komiic.json');
const args = Object.fromEntries(
  process.argv
    .slice(2)
    .filter((a) => a.startsWith('--'))
    .map((a) => {
      const [k, v] = a.replace(/^--/, '').split('=');
      return [k, v ?? 'true'];
    }),
);
const LIMIT = Number(args.limit ?? 24);
const ADULT_LIMIT = Number(args['adult-limit'] ?? 12);
const LIST_PAGES = Number(args.pages ?? 1);
const PAGES_TITLES = Number(args['pages-titles'] ?? 6);
const CHAPTERS_PER_TITLE = Number(args['chapters-per-title'] ?? 2);
const MIN_DELAY = Number(args['min-delay'] ?? 1000);

const toHant = OpenCC.Converter({ from: 'cn', to: 'tw' });
const toHans = OpenCC.Converter({ from: 'tw', to: 'cn' });
const toHantFromHant = (s) => toHant(toHans(s));
const log = (m) => console.log(`[sync:komiic] ${m}`);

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
  const http = createHttpClient({ source: KOMIIC.key, minDelayMs: MIN_DELAY, jitterMs: 300, log });
  const adapter = createKomiicAdapter({ http, log });

  /** @type {Map<string, { title: string, score: number, hot: number, adult: boolean }>} */
  const cands = new Map();
  for (let p = 1; p <= LIST_PAGES; p++) {
    try {
      const items = await adapter.listPopular(p, { adult: false });
      items.forEach((it, i) => {
        if (!cands.has(it.externalKey)) cands.set(it.externalKey, { title: it.title, score: (LIST_PAGES - p + 1) * 1000 - i * 5, hot: it.hot, adult: false });
      });
      log(`熱門 p${p}: ${items.length} 部`);
      if (items.length === 0) break;
    } catch (err) {
      log(`熱門 p${p} 失敗：${err instanceof Error ? err.message : String(err)}`);
    }
  }
  const regular = [...cands.entries()]
    .sort((a, b) => b[1].hot - a[1].hot || b[1].score - a[1].score)
    .slice(0, LIMIT)
    .map(([k, v]) => ({ key: k, ...v }));
  /** @type {{ key: string, title: string, score: number, hot: number, adult: boolean }[]} */
  const adultList = [];
  if (ADULT_LIMIT > 0) {
    /** @type {Map<string, { title: string, score: number, hot: number, adult: boolean }>} */
    const adultCands = new Map();
    for (let p = 1; p <= LIST_PAGES; p++) {
      try {
        const items = await adapter.listPopular(p, { adult: true, contentType: 'H_MANGA' });
        items.forEach((it, i) => {
          if (!adultCands.has(it.externalKey)) adultCands.set(it.externalKey, { title: it.title, score: (LIST_PAGES - p + 1) * 1000 - i * 5, hot: it.hot, adult: true });
        });
        log(`成人熱門 p${p}: ${items.length} 部`);
        if (items.length === 0) break;
      } catch (err) {
        log(`成人熱門 p${p} 失敗：${err instanceof Error ? err.message : String(err)}`);
      }
    }
    adultList.push(
      ...[...adultCands.entries()]
        .sort((a, b) => b[1].hot - a[1].hot || b[1].score - a[1].score)
        .slice(0, ADULT_LIMIT)
        .map(([k, v]) => ({ key: k, ...v })),
    );
  }
  const seenKeys = new Set(regular.map((c) => c.key));
  const ordered = [...regular, ...adultList.filter((c) => !seenKeys.has(c.key))];
  log(`發現 ${ordered.length} 部（常規 ${regular.length}＋成人 ${adultList.length}），準備抓詳情`);

  const nowSec = Math.floor(Date.now() / 1000);
  const existingPages = await readExistingPages();
  /** @type {any[]} */
  const titles = [];
  const previews = [];
  let tried = 0;
  for (const c of ordered) {
    tried += 1;
    let raw;
    try {
      raw = await adapter.getTitle(c.key);
    } catch (err) {
      const msg = err instanceof SourceError ? `${err.code} ${err.message}` : String(err);
      log(`  ✗ ${c.key}: ${msg}`);
      continue;
    }
    if (!raw.chapters.length) {
      log(`  - ${c.key}: 冇章節，跳過`);
      continue;
    }
    const titleId = `kmc-${raw.externalId}`;
    const titleHant = toHantFromHant(raw.title);
    const titleHans = toHans(raw.title);
    const tags = [...new Set([...(raw.tags ?? []).map(toHantFromHant).filter(Boolean), ...(c.adult ? ['成人'] : [])])];
    const tagsHans = [...new Set(tags.map(toHans).filter(Boolean))];
    const pairs = raw.chapters.map((ch) => {
      const key = `${raw.externalKey}:${ch.sourceChapterId}`;
      const cached = existingPages.get(key);
      /** @type {any} */
      const out = {
        id: `${titleId}-${ch.sourceChapterId}`,
        source: 'komiic',
        sourceChapterId: ch.sourceChapterId,
        title: toHantFromHant(ch.title),
        titleHans: toHans(ch.title),
        order: ch.order,
        publishedAt: ch.publishedAt ?? null,
        sourceUrl: ch.sourceUrl,
      };
      if (cached?.pages?.length) {
        out.pages = cached.pages;
        out.expiresAt = cached.expiresAt;
      }
      return { out, raw: ch };
    });
    const chapters = pairs.map((p) => p.out);
    const last = chapters[chapters.length - 1];
    const meta = {
      id: titleId,
      slug: `kmc-${raw.externalId}`,
      source: 'komiic',
      sourceName: KOMIIC.name,
      externalId: raw.externalId,
      externalKey: raw.externalKey,
      title: titleHant,
      titleHans,
      aliases: [...new Set(raw.aliases.map(toHantFromHant).filter(Boolean))],
      author: toHantFromHant(raw.author || ''),
      authorHans: toHans(raw.author || ''),
      status: mapStatus(raw.status),
      statusLabel: toHantFromHant(raw.statusLabel || ''),
      tags,
      tagsHans,
      description: toHantFromHant(raw.description || ''),
      descriptionHans: toHans(raw.description || ''),
      coverUrl: raw.coverUrl,
      sourceUrl: raw.sourceUrl,
      mode: 'L1',
      hot: Math.max(Number(raw.hot ?? 0), c.score),
      lastUpdatedAt: raw.lastUpdatedAt ?? null,
      latestChapter: last ? last.title : null,
      chapters,
      syncedAt: nowSec,
    };
    titles.push(meta);
    previews.push({ title: meta, pairs });
    log(`  ✓ ${titleHant}（${chapters.length} 話 / ${raw.statusLabel || '?'}）`);
  }

  // ---------- L2：頭幾個作品抓頭幾話內頁 ----------
  let pagesFetched = 0;
  for (const { title, pairs } of previews) {
    if (pagesFetched >= PAGES_TITLES) break;
    let ok = 0;
    for (const pair of pairs.slice(0, CHAPTERS_PER_TITLE)) {
      if (pair.out.pages?.length) {
        ok += 1;
        continue;
      }
      try {
        const res = await adapter.getPages(
          { externalId: title.externalId, externalKey: title.externalKey },
          { sourceChapterId: pair.out.sourceChapterId },
        );
        pair.out.pages = res.pages;
        pair.out.expiresAt = res.expiresAt;
        ok += 1;
        log(`  ↳ ${title.title} · ${pair.out.title}：${res.pages.length} 頁`);
      } catch (err) {
        const msg = err instanceof SourceError ? `${err.code} ${err.message}` : String(err);
        log(`  ✗ 內頁失敗 ${title.title} · ${pair.out.title}: ${msg}`);
      }
    }
    if (ok > 0) {
      title.mode = 'L2';
      pagesFetched += 1;
    }
  }

  await mkdir(path.dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify({ generatedAt: nowSec, source: 'komiic', titles: await mergeExistingSource(OUT, titles) }) + '\n', 'utf8');
  const l2Chapters = titles.reduce((n, t) => n + t.chapters.filter((c) => c.pages?.length).length, 0);
  log(`完成：${titles.length}/${tried} 部、${titles.reduce((n, t) => n + t.chapters.length, 0)} 話（${l2Chapters} 話有內頁可站內閱讀）`);
  log(`HTTP stats: ${JSON.stringify(http.stats)}`);
  log(`耗時 ${((Date.now() - t0) / 1000).toFixed(1)}s → ${path.relative(ROOT, OUT)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
