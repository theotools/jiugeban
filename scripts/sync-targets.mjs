#!/usr/bin/env node
/**
 * 定向加入作品／關鍵字 discovery → 寫入 source JSON（L1 或少量 L2 sample）
 *
 * 用法：
 *   node scripts/sync-targets.mjs --targets=manhuaren:444,mangabz:142bz
 *   node scripts/sync-targets.mjs --keywords=火影忍者,進擊的巨人
 *   node scripts/sync-targets.mjs --keywords-file=src/data/discovery-keywords.json --limit-keywords=12
 *   node scripts/sync-targets.mjs --targets=... --chapters-per-title=0   # 只加 metadata/chapters，唔抓 pages
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as OpenCC from 'opencc-js';
import { createHttpClient, SourceError } from './lib/http.mjs';
import { createCopymangaAdapter, COPYMANGA } from './adapters/copymanga.mjs';
import { createZaimanhuaAdapter, ZAIMANHUA } from './adapters/zaimanhua.mjs';
import { createMangabzAdapter, MANGABZ } from './adapters/mangabz.mjs';
import { create8comicAdapter, EIGHTCOMIC } from './adapters/8comic.mjs';
import { createManhuaguiAdapter, MANHUAGUI } from './adapters/manhuagui.mjs';
import { createBaozimhAdapter, BAOZIMH } from './adapters/baozimh.mjs';
import { createManhuarenAdapter, MANHUAREN } from './adapters/manhuaren.mjs';
import { createKomiicAdapter, KOMIIC } from './adapters/komiic.mjs';
import { createDm5Adapter, DM5 } from './adapters/dm5.mjs';
import { createCycomicAdapter, CYCOMIC } from './adapters/cycomic.mjs';
import { createDongmanlaAdapter, DONGMANLA } from './adapters/dongmanla.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SRC_DIR = path.join(ROOT, 'src', 'data', 'generated', 'sources');
const LIB_PATH = path.join(ROOT, 'src', 'data', 'generated', 'library.json');

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .filter((a) => a.startsWith('--'))
    .map((a) => {
      const [k, v] = a.replace(/^--/, '').split('=');
      return [k, v ?? 'true'];
    }),
);

const PAGES_PER_TITLE = Number(args['chapters-per-title'] ?? 4);
const KEYWORDS = args.keywords ? String(args.keywords).split(',').map((s) => s.trim()).filter(Boolean) : [];
const KEYWORDS_FILE = args['keywords-file'] ? path.resolve(ROOT, String(args['keywords-file'])) : '';
const LIMIT_KEYWORDS = Number(args['limit-keywords'] ?? 12);
const TARGETS = args.targets
  ? String(args.targets)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => {
        const [source, key] = s.split(':');
        return { source: String(source ?? '').trim(), key: String(key ?? '').trim() };
      })
  : [];
const DRY_RUN = Boolean(args['dry-run']);
const log = (m) => console.log(`[targets] ${m}`);

const toHant = OpenCC.Converter({ from: 'cn', to: 'tw' });
const toHans = OpenCC.Converter({ from: 'tw', to: 'cn' });
const toHantFromHant = (s) => toHant(toHans(s));
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const norm = (s) => toHans(clean(s)).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

const SOURCE_META = {
  copymanga: { prefix: 'copy', name: '拷貝漫畫', adapter: createCopymangaAdapter, const: COPYMANGA, pages: true },
  zaimanhua: { prefix: 'zmh', name: '再漫畫', adapter: createZaimanhuaAdapter, const: ZAIMANHUA, pages: true },
  manhuaren: { prefix: 'mhr', name: '漫畫人', adapter: createManhuarenAdapter, const: MANHUAREN, pages: true },
  baozimh: { prefix: 'bzm', name: '包子漫畫', adapter: createBaozimhAdapter, const: BAOZIMH, pages: true },
  komiic: { prefix: 'kmc', name: 'Komiic', adapter: createKomiicAdapter, const: KOMIIC, pages: true },
  mangabz: { prefix: 'mbz', name: 'Mangabz', adapter: createMangabzAdapter, const: MANGABZ, pages: false },
  manhuagui: { prefix: 'mhg', name: '看漫畫', adapter: createManhuaguiAdapter, const: MANHUAGUI, pages: false },
  '8comic': { prefix: '8c', name: '8comic 無限動漫', adapter: create8comicAdapter, const: EIGHTCOMIC, pages: false },
  dm5: { prefix: 'dm5', name: '動漫屋 DM5', adapter: createDm5Adapter, const: DM5, pages: true },
  cycomic: { prefix: 'cyc', name: '次元漫畫', adapter: createCycomicAdapter, const: CYCOMIC, pages: true },
  dongmanla: { prefix: 'dml', name: '動漫啦', adapter: createDongmanlaAdapter, const: DONGMANLA, pages: true },
};
const SEARCH_ORDER = ['copymanga', 'zaimanhua', 'manhuaren', 'dm5', 'cycomic', 'dongmanla', 'baozimh', 'komiic', 'mangabz', 'manhuagui', '8comic'];
const adapters = new Map();

function adapterFor(source) {
  const meta = SOURCE_META[source];
  if (!meta) throw new Error(`unsupported source ${source}`);
  if (!adapters.has(source)) {
    const http = createHttpClient({
      source: meta.const?.key ?? source,
      minDelayMs: source === 'komiic' || source === 'manhuaren' ? 800 : 1000,
      jitterMs: 300,
      log,
    });
    adapters.set(source, meta.adapter({ http, log, proxyPrefix: process.env.MANHUAGUI_PROXY || '' }));
  }
  return adapters.get(source);
}

function inferStatus(raw) {
  const s = clean(raw.status || raw.statusLabel || '');
  if (/完結|完结|已完|END|COMPLETE/i.test(s)) return 'completed';
  if (/連載|连载|ONGOING/i.test(s)) return 'ongoing';
  if (/短篇|ONE.?SHOT|SHORT/i.test(s)) return 'oneshot';
  return 'unknown';
}

async function existingLibrarySlugs() {
  if (!existsSync(LIB_PATH)) return new Set();
  try {
    const lib = JSON.parse(await readFile(LIB_PATH, 'utf8'));
    const keys = new Set();
    for (const t of lib.titles ?? []) {
      keys.add(norm(t.title));
      keys.add(norm(t.titleHans));
      for (const a of t.aliases ?? []) keys.add(norm(a));
    }
    return keys;
  } catch {
    return new Set();
  }
}

function mapRawTitle(source, raw) {
  const meta = SOURCE_META[source];
  const titleId = `${meta.prefix}-${raw.externalId}`;
  const titleHant = toHantFromHant(raw.title);
  const authors = Array.isArray(raw.authors) ? raw.authors : raw.author ? [raw.author] : [];
  const authorRaw = clean(authors.join('、'));
  const tags = [...new Set((raw.tags ?? []).map(toHantFromHant).filter(Boolean))];
  const tagsHans = [...new Set(tags.map(toHans).filter(Boolean))];
  const chapters = (raw.chapters ?? [])
    .filter((ch) => ch && ch.sourceChapterId != null)
    .map((ch, i) => ({
      id: `${titleId}-${ch.sourceChapterId}`,
      source,
      sourceChapterId: String(ch.sourceChapterId),
      title: toHantFromHant(ch.title),
      titleHans: toHans(ch.title),
      order: Number(ch.order ?? i + 1) || i + 1,
      publishedAt: ch.publishedAt ?? null,
      sourceUrl: ch.sourceUrl,
    }));
  const last = chapters[chapters.length - 1] ?? null;
  return {
    id: titleId,
    slug: `${meta.prefix}-${raw.externalId}`,
    source,
    sourceName: meta.name,
    externalId: String(raw.externalId),
    externalKey: String(raw.externalKey),
    title: titleHant,
    titleHans: toHans(raw.title),
    aliases: [...new Set((raw.aliases ?? []).map(toHantFromHant).filter(Boolean))],
    author: toHantFromHant(authorRaw),
    authorHans: toHans(authorRaw),
    status: raw.status || inferStatus(raw),
    statusLabel: toHantFromHant(raw.statusLabel || ''),
    tags,
    tagsHans,
    description: toHantFromHant(raw.description || ''),
    descriptionHans: toHans(raw.description || ''),
    coverUrl: raw.coverUrl || '',
    sourceUrl: raw.sourceUrl || '',
    mode: 'L1',
    hot: Number(raw.hot ?? raw.heat ?? 0) || 1000,
    lastUpdatedAt: raw.lastUpdatedAt ?? raw.updatedAt ?? (chapters.reduce((m, c) => Math.max(m, c.publishedAt ?? 0), 0) || null),
    latestChapter: raw.latestChapter || last?.title || null,
    chapters,
    syncedAt: Math.floor(Date.now() / 1000),
  };
}

async function fetchSamplePages(source, raw, title) {
  if (PAGES_PER_TITLE <= 0 || !SOURCE_META[source].pages) return 0;
  const adapter = adapterFor(source);
  const targets = (raw.chapters ?? []).slice(0, PAGES_PER_TITLE);
  let ok = 0;
  for (const ch of targets) {
    const chapterOut = title.chapters.find((c) => c.sourceChapterId === String(ch.sourceChapterId));
    if (!chapterOut || (chapterOut.pages?.length && chapterOut.pages.every((p) => !String(p?.url ?? '').includes('&amp;')))) {
      ok += 1;
      continue;
    }
    try {
      let ctx;
      if (source === 'copymanga') ctx = { externalKey: raw.externalKey };
      else if (source === 'zaimanhua') ctx = { externalKey: raw.externalKey, externalId: raw.externalId };
      else if (source === 'baozimh') ctx = { externalId: raw.externalId, externalKey: raw.externalKey };
      else ctx = { externalId: raw.externalId, externalKey: raw.externalKey };
      const res = await adapter.getPages(ctx, { sourceChapterId: chapterOut.sourceChapterId });
      if (res.pages?.length) {
        chapterOut.pages = res.pages;
        chapterOut.expiresAt = res.expiresAt ?? null;
        ok += 1;
      }
    } catch (err) {
      log(`  ✗ pages ${source}:${raw.externalKey} ${chapterOut.title}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (ok > 0) title.mode = 'L2';
  return ok;
}

async function saveTarget(source, rawTitle) {
  const outFile = path.join(SRC_DIR, `${source}.json`);
  let doc = { generatedAt: Math.floor(Date.now() / 1000), source, titles: [] };
  if (existsSync(outFile)) {
    try {
      doc = JSON.parse(await readFile(outFile, 'utf8'));
      if (!Array.isArray(doc.titles)) doc.titles = [];
    } catch {
      /* overwrite empty */
    }
  }
  const title = mapRawTitle(source, rawTitle);
  const idx = doc.titles.findIndex((t) => t.externalKey === title.externalKey || t.externalId === title.externalId);
  if (idx >= 0) {
    const old = doc.titles[idx];
    const oldChById = new Map((old.chapters ?? []).map((c) => [String(c.sourceChapterId), c]));
    for (const ch of title.chapters) {
      const cached = oldChById.get(ch.sourceChapterId);
      if (cached?.pages?.length) {
        ch.pages = cached.pages.map((p) => ({ ...p, url: String(p?.url ?? '').replace(/&amp;/g, '&') }));
        ch.expiresAt = cached.expiresAt ?? null;
      }
    }
    if (title.mode !== 'L2' && (old.chapters ?? []).some((c) => c.pages?.length)) title.mode = 'L2';
  }
  const addedPages = await fetchSamplePages(source, rawTitle, title);
  if (idx >= 0) doc.titles[idx] = title;
  else doc.titles.push(title);
  doc.generatedAt = Math.floor(Date.now() / 1000);
  if (!DRY_RUN) {
    await mkdir(SRC_DIR, { recursive: true });
    await writeFile(outFile, JSON.stringify(doc) + '\n', 'utf8');
  }
  log(`✓ ${idx >= 0 ? '更新' : '加入'} ${source}:${title.externalKey} 《${title.title}》（${title.chapters.length} 話，sample pages ${addedPages}）`);
  return title;
}

const searchItems = (r) => (Array.isArray(r) ? r : Array.isArray(r?.items) ? r.items : []);

async function findKeyword(keyword, known) {
  const targetNorm = norm(keyword);
  if (known.has(targetNorm)) {
    log(`- 已有《${keyword}》，跳過`);
    return null;
  }
  for (const source of SEARCH_ORDER) {
    try {
      const adapter = adapterFor(source);
      const items = searchItems(await adapter.search(keyword));
      const hit =
        items.find((it) => norm(it.title) === targetNorm) ??
        items.find((it) => norm(it.title).includes(targetNorm) || targetNorm.includes(norm(it.title)));
      if (!hit) continue;
      const key = hit.externalKey || hit.externalId;
      if (!key) continue;
      log(`搜尋「${keyword}」→ ${source}:${key}《${hit.title}》`);
      const raw = await adapter.getTitle(key);
      const title = await saveTarget(source, raw);
      if (title) {
        known.add(norm(title.title));
        known.add(norm(title.titleHans));
        for (const a of title.aliases ?? []) known.add(norm(a));
      }
      return title;
    } catch (err) {
      log(`搜尋 ${source}「${keyword}」失敗：${err instanceof SourceError ? `${err.code} ${err.message}` : err instanceof Error ? err.message : String(err)}`);
    }
  }
  log(`✗ 搜尋「${keyword}」：所有來源搵唔到`);
  return null;
}

async function main() {
  const known = await existingLibrarySlugs();
  const done = [];

  for (const t of TARGETS) {
    if (!SOURCE_META[t.source] || !t.key) {
      log(`✗ 無效 target: ${t.source}:${t.key}`);
      continue;
    }
    try {
      const adapter = adapterFor(t.source);
      const raw = await adapter.getTitle(t.key);
      const title = await saveTarget(t.source, raw);
      if (title) {
        known.add(norm(title.title));
        known.add(norm(title.titleHans));
      }
      done.push(`${t.source}:${t.key}`);
    } catch (err) {
      log(`✗ ${t.source}:${t.key} 失敗：${err instanceof Error ? err.message : String(err)}`);
    }
  }

  let keywords = [...KEYWORDS];
  if (KEYWORDS_FILE && existsSync(KEYWORDS_FILE)) {
    try {
      const raw = JSON.parse(await readFile(KEYWORDS_FILE, 'utf8'));
      if (Array.isArray(raw)) keywords = raw.map(String).filter(Boolean);
    } catch {
      log(`keywords file 讀取失敗：${KEYWORDS_FILE}`);
    }
  }
  if (keywords.length > 0) {
    const unique = [...new Set(keywords)];
    const startRaw = args.offset !== undefined ? Number(args.offset) : Math.floor(Date.now() / 86400000) * LIMIT_KEYWORDS;
    const start = unique.length ? ((Number.isFinite(startRaw) ? startRaw : 0) % unique.length + unique.length) % unique.length : 0;
    const limit = Math.max(1, Math.min(LIMIT_KEYWORDS, unique.length));
    const batch = Array.from({ length: limit }, (_, i) => unique[(start + i) % unique.length]).filter(Boolean);
    log(`關鍵字 discovery：${batch.length} 個（offset ${start}）`);
    for (const kw of batch) {
      const title = await findKeyword(kw, known);
      if (title) done.push(`${title.source}:${title.externalKey}`);
    }
  }
  if (args.popular) {
    const popularLimit = Math.max(1, Number(args['popular-limit'] ?? 12) || 12);
    const specs = String(args.popular)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => {
        const [source, pages] = s.split(':');
        return { source: String(source ?? '').trim(), pages: Math.max(1, Number(pages ?? 1) || 1) };
      });
    for (const spec of specs) {
      if (!SOURCE_META[spec.source]) continue;
      try {
        const adapter = adapterFor(spec.source);
        const list = [];
        for (let p = 1; p <= spec.pages; p += 1) {
          const items = searchItems(await adapter.listPopular(p));
          for (const it of items) if (it.externalKey || it.externalId) list.push(it);
          if (items.length === 0) break;
        }
        let added = 0;
        for (const it of list) {
          if (added >= popularLimit) break;
          const key = String(it.externalKey || it.externalId);
          const titleNorm = norm(it.title || '');
          if (!key || (titleNorm && known.has(titleNorm))) continue;
          try {
            const raw = await adapter.getTitle(key);
            const title = await saveTarget(spec.source, raw);
            if (title) {
              known.add(norm(title.title));
              known.add(norm(title.titleHans));
              done.push(`${title.source}:${title.externalKey}`);
              added += 1;
            }
          } catch (err) {
            log(`✗ popular ${spec.source}:${key}：${err instanceof Error ? err.message : String(err)}`);
          }
        }
        log(`熱門 discovery ${spec.source}：新增 ${added} 部`);
      } catch (err) {
        log(`popular ${spec.source} 失敗：${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  log(`完成：處理 ${done.length} 個目標（${done.join(', ') || '冇新增'}）`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
