#!/usr/bin/env node
/**
 * 九格半 sync：漫畫人（Manhuaren，L1）→ src/data/generated/sources/manhuaren.json
 * 用法：node scripts/sync-manhuaren.mjs --limit=24 --pages=1
 */

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as OpenCC from 'opencc-js';
import { createHttpClient, SourceError } from './lib/http.mjs';
import { createManhuarenAdapter, MANHUAREN, mapStatus } from './adapters/manhuaren.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'src', 'data', 'generated', 'sources', 'manhuaren.json');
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
const LIST_PAGES = Number(args.pages ?? 1);
const MIN_DELAY = Number(args['min-delay'] ?? 1200);

const toHant = OpenCC.Converter({ from: 'cn', to: 'tw' });
const toHans = OpenCC.Converter({ from: 'tw', to: 'cn' });
const toHantFromHant = (s) => toHant(toHans(s));
const log = (m) => console.log(`[sync:manhuaren] ${m}`);

async function main() {
  const t0 = Date.now();
  const http = createHttpClient({ source: MANHUAREN.key, minDelayMs: MIN_DELAY, jitterMs: 400, log });
  const adapter = createManhuarenAdapter({ http, log });

  /** @type {Map<string, { title: string, score: number }>} */
  const cands = new Map();
  for (let p = 1; p <= LIST_PAGES; p++) {
    try {
      const items = await adapter.listPopular(p);
      items.forEach((it, i) => {
        if (!cands.has(it.externalKey)) cands.set(it.externalKey, { title: it.title, score: (LIST_PAGES - p + 1) * 1000 - i * 5 });
      });
      log(`熱門 p${p}: ${items.length} 部`);
      if (items.length === 0) break;
    } catch (err) {
      log(`熱門 p${p} 失敗：${err instanceof Error ? err.message : String(err)}`);
    }
  }
  const ordered = [...cands.entries()].sort((a, b) => b[1].score - a[1].score).map(([k, v]) => ({ key: k, ...v }));
  log(`發現 ${ordered.length} 部，準備抓詳情（最多 ${LIMIT} 部）`);

  const nowSec = Math.floor(Date.now() / 1000);
  /** @type {any[]} */
  const titles = [];
  let tried = 0;
  for (const c of ordered) {
    if (titles.length >= LIMIT) break;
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
    const titleId = `mhr-${raw.externalId}`;
    const titleHant = toHantFromHant(raw.title);
    const titleHans = toHans(raw.title);
    const tags = [...new Set((raw.tags ?? []).map(toHantFromHant).filter(Boolean))];
    const tagsHans = [...new Set(tags.map(toHans).filter(Boolean))];
    const chapters = raw.chapters.map((ch) => ({
      id: `${titleId}-${ch.sourceChapterId}`,
      source: 'manhuaren',
      sourceChapterId: ch.sourceChapterId,
      title: toHantFromHant(ch.title),
      titleHans: toHans(ch.title),
      order: ch.order,
      publishedAt: ch.publishedAt ?? null,
      sourceUrl: ch.sourceUrl,
    }));
    const last = chapters[chapters.length - 1];
    titles.push({
      id: titleId,
      slug: `mhr-${raw.externalId}`,
      source: 'manhuaren',
      sourceName: MANHUAREN.name,
      externalId: raw.externalId,
      externalKey: raw.externalKey,
      title: titleHant,
      titleHans,
      aliases: [],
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
      hot: c.score,
      lastUpdatedAt: raw.lastUpdatedAt ?? null,
      latestChapter: last ? last.title : null,
      chapters,
      syncedAt: nowSec,
    });
    log(`  ✓ ${titleHant}（${chapters.length} 話 / ${raw.statusLabel || '?'}）`);
  }
  await mkdir(path.dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify({ generatedAt: nowSec, source: 'manhuaren', titles }, null, 1) + '\n', 'utf8');
  log(`完成：${titles.length}/${tried} 部、${titles.reduce((n, t) => n + t.chapters.length, 0)} 話`);
  log(`HTTP stats: ${JSON.stringify(http.stats)}`);
  log(`耗時 ${((Date.now() - t0) / 1000).toFixed(1)}s → ${path.relative(ROOT, OUT)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
