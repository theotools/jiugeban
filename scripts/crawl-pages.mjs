#!/usr/bin/env node
/**
 * 章節 page list 補齊 crawler（先支援 copymanga 快速模式）
 *
 * 用法：
 *   node scripts/crawl-pages.mjs --source=copymanga --top=20 --concurrency=6
 *   node scripts/crawl-pages.mjs --source=copymanga --keys=modujingbingdenuli,... --max=50
 *
 * 將每話 pages（圖片 URL list）寫返 src/data/generated/sources/{source}.json；
 * 之後 npm run library && npm run sync:d1 就入 D1 pages_json，Reader / 圖片代理即時可用。
 * 可重複執行（已有 pages 嘅章節會 skip）。
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCopymangaChapter, COPYMANGA } from './adapters/copymanga.mjs';
import { parseChapterPages, ZAIMANHUA } from './adapters/zaimanhua.mjs';
import { MANGABZ, parseMangabzChapterMeta, parseMangabzImagePayload } from './adapters/mangabz.mjs';
import { parse8comicChapterPages, EIGHTCOMIC } from './adapters/8comic.mjs';
import { buildManhuaguiPages, MANHUAGUI } from './adapters/manhuagui.mjs';
import { createManhuarenAdapter } from './adapters/manhuaren.mjs';
import { createBaozimhAdapter } from './adapters/baozimh.mjs';
import { createKomiicAdapter } from './adapters/komiic.mjs';
import { createDm5Adapter } from './adapters/dm5.mjs';
import { createCycomicAdapter } from './adapters/cycomic.mjs';
import { createDongmanlaAdapter } from './adapters/dongmanla.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const LIB = path.join(ROOT, 'src', 'data', 'generated', 'library.json');
const OUT_DIR = path.join(ROOT, 'src', 'data', 'generated', 'sources');
const args = Object.fromEntries(
  process.argv
    .slice(2)
    .filter((a) => a.startsWith('--'))
    .map((a) => {
      const [k, v] = a.replace(/^--/, '').split('=');
      return [k, v ?? 'true'];
    }),
);
const SOURCE = String(args.source ?? 'copymanga');
const TOP = Number(args.top ?? 20);
const CONCURRENCY = Math.max(1, Number(args.concurrency ?? 6));
const MAX = Number(args.max ?? 0);
const KEYS = args.keys ? String(args.keys).split(',').map((s) => s.trim()).filter(Boolean) : null;
const PROXY = String(args.proxy ?? process.env.MANHUAGUI_PROXY ?? '').trim();
const REFRESH = Boolean(args.refresh);
const IDS = args.ids ? new Set(String(args.ids).split(',').map((s) => s.trim()).filter(Boolean)) : null;
const EXISTING = Boolean(args.existing);
const OUT = path.join(OUT_DIR, `${SOURCE}.json`);
const log = (m) => console.log(`[crawl:${SOURCE}] ${m}`);

const UA_DESKTOP =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const UA_ZMH =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const UA_MANGABZ =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:143.0) Gecko/20100101 Firefox/143.0';
const UA_MHG =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchText(url, headers, tries = 3) {
  let lastErr;
  for (let a = 0; a < tries; a++) {
    try {
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(25000), redirect: 'follow' });
      if (res.status === 403 || res.status === 401) throw Object.assign(new Error(`HTTP ${res.status}`), { fatal: true });
      if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`);
      if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { fatal: true });
      return await res.text();
    } catch (err) {
      lastErr = err;
      if (err?.fatal || a === tries - 1) break;
      await sleep(400 * (a + 1));
    }
  }
  throw lastErr ?? new Error('fetch failed');
}

async function mangabzPagesFor(_sourceTitle, ch) {
  const base = MANGABZ.home.replace(/\/$/, '');
  const chapterUrl = `${base}/m${ch.sourceChapterId}/`;
  const headers = { 'User-Agent': UA_MANGABZ, Referer: `${base}/`, 'Accept-Language': 'zh-TW,zh;q=0.9' };
  const html = await fetchText(chapterUrl, headers);
  const meta = parseMangabzChapterMeta(html);
  const results = new Array(meta.imageCount).fill(null);
  const apiHeaders = { ...headers, Referer: chapterUrl, 'X-Requested-With': 'XMLHttpRequest' };
  async function fetchOne(page) {
    const qs = new URLSearchParams({
      cid: meta.cid,
      page: String(page),
      key: '',
      _cid: meta.cid,
      _mid: meta.mid,
      _dt: meta.viewSignDt,
      _sign: meta.viewSign,
    });
    const packed = await fetchText(`${base}/chapterimage.ashx?${qs.toString()}`, apiHeaders);
    return parseMangabzImagePayload(packed);
  }
  async function worker() {
    while (true) {
      const start = nextPage;
      nextPage += 2;
      if (start > meta.imageCount) return;
      try {
        const urls = await fetchOne(start);
        if (urls[0]) results[start - 1] = { url: urls[0] };
        if (urls[1] && start < meta.imageCount) results[start] = { url: urls[1] };
      } catch (err) {
        if (!results[start - 1]) results[start - 1] = { error: err };
      }
      await sleep(30);
    }
  }
  let nextPage = 1;
  await Promise.all(Array.from({ length: Math.min(4, Math.ceil(meta.imageCount / 2)) }, () => worker()));
  // 補漏（例如 API 只回一張）
  for (let i = 0; i < meta.imageCount; i++) {
    if (results[i] && results[i].url) continue;
    const urls = await fetchOne(i + 1).catch(() => []);
    if (!urls[0]) throw new Error(`mangabz page ${i + 1} missing`);
    results[i] = { url: urls[0] };
  }
  const pages = results.map((r) => ({ url: r.url }));
  if (pages.length === 0) throw new Error('mangabz: no pages');
  return { pages, expiresAt: null };
}

async function eightcomicPagesFor(sourceTitle, ch) {
  const url = `${EIGHTCOMIC.readerBase}new-${sourceTitle.externalId}.html?ch=${encodeURIComponent(ch.sourceChapterId)}`;
  const html = await fetchText(url, {
    'User-Agent': UA_DESKTOP,
    Referer: EIGHTCOMIC.home,
    'Accept-Language': 'zh-TW,zh;q=0.9',
  });
  const urls = parse8comicChapterPages(html, ch.sourceChapterId);
  return { pages: urls.map((u) => ({ url: u })), expiresAt: null };
}

let mhrAdapter = null;

async function manhuarenPagesFor(_sourceTitle, ch) {
  if (!mhrAdapter) mhrAdapter = createManhuarenAdapter({ log });
  return mhrAdapter.getPages({ externalId: '' }, { sourceChapterId: ch.sourceChapterId });
}

let bzmAdapter = null;
let kmcAdapter = null;

async function baozimhPagesFor(sourceTitle, ch) {
  if (!bzmAdapter) bzmAdapter = createBaozimhAdapter({ log });
  return bzmAdapter.getPages({ externalId: sourceTitle.externalId, externalKey: sourceTitle.externalKey }, { sourceChapterId: ch.sourceChapterId });
}

async function komiicPagesFor(sourceTitle, ch) {
  if (!kmcAdapter) kmcAdapter = createKomiicAdapter({ log });
  return kmcAdapter.getPages({ externalId: sourceTitle.externalId }, { sourceChapterId: ch.sourceChapterId });
}

let dm5Adapter = null;
let cycomicAdapter = null;
let dongmanlaAdapter = null;

async function dm5PagesFor(sourceTitle, ch) {
  if (!dm5Adapter) dm5Adapter = createDm5Adapter({ log });
  return dm5Adapter.getPages({ externalId: sourceTitle.externalId, externalKey: sourceTitle.externalKey }, { sourceChapterId: ch.sourceChapterId });
}
async function cycomicPagesFor(sourceTitle, ch) {
  if (!cycomicAdapter) cycomicAdapter = createCycomicAdapter({ log });
  return cycomicAdapter.getPages({ externalId: sourceTitle.externalId, externalKey: sourceTitle.externalKey }, { sourceChapterId: ch.sourceChapterId });
}
async function dongmanlaPagesFor(sourceTitle, ch) {
  if (!dongmanlaAdapter) dongmanlaAdapter = createDongmanlaAdapter({ log });
  return dongmanlaAdapter.getPages({ externalId: sourceTitle.externalId, externalKey: sourceTitle.externalKey }, { sourceChapterId: ch.sourceChapterId });
}

let mhgBrowser = null;
let mhgPage = null;
let mhgChain = Promise.resolve();

function manhuaguiProxyUrl(pathname) {
  const direct = `${MANHUAGUI.home.replace(/\/$/, '')}/${String(pathname).replace(/^\//, '')}`;
  if (!PROXY) return direct;
  const base = PROXY.replace(/\/?$/, '/');
  if (/translate\.goog/i.test(base)) {
    const u = new URL(direct);
    return `${base}${u.pathname.replace(/^\//, '')}${u.search}${u.search ? '&' : '?'}_x_tr_sl=zh-CN&_x_tr_tl=zh-TW&_x_tr_hl=zh-TW`;
  }
  return `${base}${direct}`;
}

async function manhuaguiPagesFor(sourceTitle, ch) {
  const run = async () => {
    if (!mhgBrowser) {
      const { chromium } = await import('@playwright/test');
      mhgBrowser = await chromium.launch({ headless: true });
      const ctx = await mhgBrowser.newContext({ userAgent: UA_MHG, locale: 'zh-TW' });
      await ctx.route('**/*', (route) => {
        const req = route.request();
        const type = req.resourceType();
        const u = req.url();
        if (type === 'image' || type === 'media' || type === 'font') return route.abort();
        if (/doubleclick|googletagmanager|exdynsrv|sitemaji|holmesmind|apx\.appier|scupio|criteo|aralego|adbottw|prebid|hinet\.net/i.test(u)) {
          return route.abort();
        }
        return route.continue();
      });
      mhgPage = await ctx.newPage();
    }
    const url = manhuaguiProxyUrl(`comic/${sourceTitle.externalId}/${ch.sourceChapterId}.html`);
    await mhgPage.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await mhgPage.waitForFunction(
      () => {
        const w = window;
        const filePath = w.pVars && w.pVars.manga && w.pVars.manga.filePath;
        const len = w.cInfo && w.cInfo.len;
        const first = (w.pVars && w.pVars.curFile) || document.querySelector('#mangaFile')?.getAttribute('src');
        return Boolean(filePath && len && first);
      },
      { timeout: 25000 },
    );
    const meta = await mhgPage.evaluate(() => {
      const w = window;
      const filePath = (w.pVars && w.pVars.manga && w.pVars.manga.filePath) || '';
      const len = (w.cInfo && w.cInfo.len) || 0;
      const first = (w.pVars && w.pVars.curFile) || document.querySelector('#mangaFile')?.getAttribute('src') || '';
      return { filePath, len, first };
    });
    return buildManhuaguiPages(meta.filePath, meta.first, meta.len);
  };
  const next = mhgChain.then(run, run);
  mhgChain = next.catch(() => {});
  return next;
}

async function closeHelpers() {
  if (mhgBrowser) {
    await mhgBrowser.close().catch(() => {});
    mhgBrowser = null;
    mhgPage = null;
  }
}

async function pagesFor(sourceTitle, ch) {
  if (SOURCE === 'copymanga') {
    const url = `${COPYMANGA.home}comic/${encodeURIComponent(sourceTitle.externalKey)}/chapter/${ch.sourceChapterId}`;
    const html = await fetchText(url, {
      'User-Agent': UA_DESKTOP,
      Referer: COPYMANGA.home,
      'Accept-Language': 'zh-TW,zh;q=0.9',
    });
    const parsed = parseCopymangaChapter(html);
    return { pages: parsed.pages, expiresAt: parsed.expiresAt };
  }
  if (SOURCE === 'zaimanhua') {
    const url = `${ZAIMANHUA.home}view/${encodeURIComponent(sourceTitle.externalKey)}/${sourceTitle.externalId}/${ch.sourceChapterId}`;
    const html = await fetchText(url, { 'User-Agent': UA_ZMH, Referer: ZAIMANHUA.home });
    const parsed = parseChapterPages(html);
    return { pages: parsed.pages, expiresAt: parsed.expiresAt };
  }
  if (SOURCE === 'mangabz') return mangabzPagesFor(sourceTitle, ch);
  if (SOURCE === '8comic') return eightcomicPagesFor(sourceTitle, ch);
  if (SOURCE === 'manhuagui') return manhuaguiPagesFor(sourceTitle, ch);
  if (SOURCE === 'manhuaren') return manhuarenPagesFor(sourceTitle, ch);
  if (SOURCE === 'baozimh') return baozimhPagesFor(sourceTitle, ch);
  if (SOURCE === 'komiic') return komiicPagesFor(sourceTitle, ch);
  if (SOURCE === 'dm5') return dm5PagesFor(sourceTitle, ch);
  if (SOURCE === 'cycomic') return cycomicPagesFor(sourceTitle, ch);
  if (SOURCE === 'dongmanla') return dongmanlaPagesFor(sourceTitle, ch);
  throw new Error(`crawl-pages: unsupported source ${SOURCE}`);
}

async function main() {
  if (!existsSync(OUT)) {
    console.error(`[crawl] 搵唔到 ${path.relative(ROOT, OUT)}`);
    process.exit(1);
  }
  const src = JSON.parse(await readFile(OUT, 'utf8'));
  const sourceTitles = src.titles ?? [];
  const lib = existsSync(LIB) ? JSON.parse(await readFile(LIB, 'utf8')) : { titles: [] };

  let selectedKeys = new Set();
  if (KEYS) {
    selectedKeys = new Set(KEYS);
  } else {
    // 按 canonical 熱度順序，揀有呢個 source 線路嘅 Top N
    for (const t of lib.titles ?? []) {
      if (selectedKeys.size >= TOP) break;
      const line = (t.lines ?? []).find((l) => l.source === SOURCE);
      if (line?.externalKey) selectedKeys.add(line.externalKey);
    }
  }
  const targets = sourceTitles.filter((t) => selectedKeys.has(t.externalKey));
  log(`目標 ${targets.length} 部作品（source keys: ${[...selectedKeys].slice(0, 25).join(', ')}…）`);

  /** @type {{ title: any, ch: any }[]} */
  const jobs = [];
  let skipped = 0;
  if (!REFRESH) {
    for (const t of targets) {
      for (const ch of t.chapters ?? []) {
        if (IDS && !IDS.has(String(ch.sourceChapterId))) continue;
        if (Array.isArray(ch.pages) && ch.pages.length > 0) {
          skipped += 1;
          continue;
        }
        jobs.push({ title: t, ch });
        if (MAX > 0 && jobs.length >= MAX) break;
      }
      if (MAX > 0 && jobs.length >= MAX) break;
    }
  } else {
    for (const t of targets) {
      for (const ch of t.chapters ?? []) {
        if (IDS && !IDS.has(String(ch.sourceChapterId))) continue;
        if (EXISTING && !(Array.isArray(ch.pages) && ch.pages.length > 0)) continue;
        jobs.push({ title: t, ch });
        if (MAX > 0 && jobs.length >= MAX) break;
      }
      if (MAX > 0 && jobs.length >= MAX) break;
    }
  }
  log(`待抓 ${jobs.length} 話（${REFRESH ? 'refresh 模式；' : ''}已有 pages skip ${skipped} 話），concurrency=${CONCURRENCY}`);

  let done = 0;
  let failed = 0;
  let pagesTotal = 0;
  let cursor = 0;
  const t0 = Date.now();
  let lastLog = Date.now();
  let lastSave = Date.now();

  async function save() {
    for (const t of targets) {
      t.mode = (t.chapters ?? []).some((c) => Array.isArray(c.pages) && c.pages.length > 0) ? 'L2' : 'L1';
    }
    src.titles = sourceTitles;
    await writeFile(OUT, JSON.stringify(src) + '\n', 'utf8');
    lastSave = Date.now();
  }

  async function worker() {
    while (true) {
      const i = cursor++;
      if (i >= jobs.length) return;
      const job = jobs[i];
      try {
        const res = await pagesFor(job.title, job.ch);
        job.ch.pages = res.pages;
        job.ch.expiresAt = res.expiresAt ?? null;
        done += 1;
        pagesTotal += res.pages.length;
      } catch (err) {
        failed += 1;
        if (failed <= 30) log(`  ✗ ${job.title.title} · ${job.ch.title}: ${err instanceof Error ? err.message : String(err)}`);
      }
      if (done + failed >= 1 && Date.now() - lastLog > 5000) {
        const rate = done / Math.max(1, (Date.now() - t0) / 1000);
        log(`進度 ${done + failed}/${jobs.length}（${rate.toFixed(1)} 話/s）成功 ${done} 失敗 ${failed} 頁數 ${pagesTotal}`);
        lastLog = Date.now();
      }
      if (Date.now() - lastSave > 15000) await save();
      await sleep(40);
    }
  }

  await mkdir(OUT_DIR, { recursive: true });
  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  await closeHelpers();
  await save();
  log(`完成：成功 ${done} 話、失敗 ${failed} 話、新頁數 ${pagesTotal}；總耗時 ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
