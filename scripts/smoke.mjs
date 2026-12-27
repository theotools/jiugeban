#!/usr/bin/env node
/**
 * 離線 smoke test：唔使網絡，檢查 library.json、搜尋索引、parser（zaimanhua + copymanga）。
 * 只驗資料不變量；真正上網抓取嘅測試係 `npm run sync` / `npm run crawl:test`。
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseChapterPages, mapStatus } from './adapters/zaimanhua.mjs';
import { parseCopymangaChapter } from './adapters/copymanga.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LIB = path.join(ROOT, 'src', 'data', 'generated', 'library.json');
const META = path.join(ROOT, 'public', 'lib', 'idx', 'meta.json');

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

console.log('[smoke] 九格半');

// ---------- zaimanhua parser（fixture inline） ----------
await test('zaimanhua parseChapterPages：解析 NUXT page_url、保留 %2F、讀 t 過期時間', () => {
  const html = String.raw`<script>window.__NUXT__=(function(a){return {data:{getChapters:{chapterInfo:{chapter_id:1,page_url:["https:\u002F\u002Fimages.zaimanhua.com\u002Fimg%2Fchapterpic%2F1%2F2%2F1.jpg?sign=abc&t=1798289923","https:\u002F\u002Fimages.zaimanhua.com\u002Fimg%2Fchapterpic%2F1%2F2%2F2.jpg?sign=def&t=1798289923"]}}}}})(1)</script>`;
  const out = parseChapterPages(html);
  assert.equal(out.pages.length, 2);
  assert.equal(out.expiresAt, 1798289923);
  assert.match(out.pages[0].url, /chapterpic%2F1%2F2%2F1\.jpg\?sign=abc&t=1798289923$/);
  assert.ok(!out.pages[0].url.includes('\\u002F'));
});

await test('zaimanhua parseChapterPages：冇 page_url 會 throw PARSE_ERROR', () => {
  assert.throws(
    () => parseChapterPages('<html><body>nothing</body></html>'),
    (err) => err && err.code === 'PARSE_ERROR',
  );
});

await test('mapStatus：簡繁狀態映射', () => {
  assert.equal(mapStatus('连载中'), 'ongoing');
  assert.equal(mapStatus('已完结'), 'completed');
  assert.equal(mapStatus('短篇'), 'oneshot');
  assert.equal(mapStatus('???'), 'unknown');
  assert.equal(mapStatus('連載中'), 'ongoing');
  assert.equal(mapStatus('已完結'), 'completed');
});

// ---------- copymanga parser（用 Node crypto 砌一個 AES-128-CBC fixture） ----------
await test('copymanga parseCopymangaChapter：AES-128-CBC(contentKey) 解密 → 圖片 URL', () => {
  const cct = '0p0zzpvv.nmn.oop';
  const ivStr = 'AbCdEfGh12345678';
  const payload = JSON.stringify([
    { url: 'https://sh.mangafunb.fun/h/test/1.jpg.c1500x.jpg' },
    { url: 'https://sh.mangafunb.fun/h/test/2.jpg.c1500x.jpg' },
  ]);
  const cipher = crypto.createCipheriv('aes-128-cbc', Buffer.from(cct, 'utf8'), Buffer.from(ivStr, 'utf8'));
  const enc = Buffer.concat([cipher.update(Buffer.from(payload, 'utf8')), cipher.final()]);
  const html = `<script>var cct = '${cct}'; var contentKey = '${ivStr}${enc.toString('hex')}';</script>`;
  const out = parseCopymangaChapter(html);
  assert.equal(out.pages.length, 2);
  assert.equal(out.expiresAt, null);
  assert.equal(out.pages[1].url, 'https://sh.mangafunb.fun/h/test/2.jpg.c1500x.jpg');
});

await test('copymanga parseCopymangaChapter：冇 cct 會 throw PARSE_ERROR', () => {
  assert.throws(
    () => parseCopymangaChapter('<html>nothing</html>'),
    (err) => err && err.code === 'PARSE_ERROR',
  );
});

// ---------- library.json ----------
if (!existsSync(LIB)) {
  console.error('  ✗ 未有 src/data/generated/library.json — 先執行 npm run sync / build-library');
  process.exit(1);
}
const lib = JSON.parse(await readFile(LIB, 'utf8'));

const ALLOWED_SOURCES = new Set(['zaimanhua', 'copymanga', 'mangabz', 'manhuagui', 'manhuaren', 'baozimh', '8comic', 'komiic', 'dm5', 'ykmh']);

await test('library.json：有作品、canonical id/slug 唯一、lines 合法', () => {
  assert.ok(Array.isArray(lib.titles) && lib.titles.length > 0, 'titles empty');
  const ids = new Set();
  const slugs = new Set();
  for (const t of lib.titles) {
    assert.match(t.id, /^[a-z0-9-]+$/);
    assert.match(t.slug, /^[a-z0-9-]+$/);
    assert.ok(t.title && t.titleHans, `title missing: ${t.id}`);
    assert.ok(ALLOWED_SOURCES.has(t.source), `unknown source ${t.source}`);
    assert.ok(['L1', 'L2', 'L3'].includes(t.mode), `bad mode ${t.mode}`);
    assert.ok(Array.isArray(t.chapters) && t.chapters.length >= 0);
    assert.ok(Array.isArray(t.lines) && t.lines.length >= 1, `lines missing: ${t.id}`);
    assert.ok(t.lines[0].isPrimary, `primary line first: ${t.id}`);
    assert.equal(t.lines[0].id, t.id);
    assert.ok(!ids.has(t.id), `duplicate id ${t.id}`);
    assert.ok(!slugs.has(t.slug), `duplicate slug ${t.slug}`);
    ids.add(t.id);
    slugs.add(t.slug);
  }
});

await test('chapters：id 同 source context 一致、order 遞增、來源 URL 合法', () => {
  const chapterIds = new Set();
  let internal = 0;
  let alts = 0;
  for (const t of lib.titles) {
    /** @type {Map<string, number>} */
    const lastOrder = new Map();
    for (const c of t.chapters) {
      // 同一來源線路內 order 要遞增（合併後 primary 同 appended 其他線路可以跳）
      const prev = lastOrder.get(c.sourceTitleId) ?? -Infinity;
      assert.ok(c.order >= prev, `chapter order not sorted within source in ${t.slug} (${c.sourceTitleId})`);
      lastOrder.set(c.sourceTitleId, c.order);
      assert.equal(c.id, `${c.sourceTitleId}-${c.sourceChapterId}`);
      assert.ok(ALLOWED_SOURCES.has(c.source));
      assert.ok(c.sourceName && c.sourceSlug && c.sourceExternalKey && c.sourceExternalId, `chapter context missing: ${c.id}`);
      assert.ok(!chapterIds.has(c.id), `duplicate chapter id ${c.id}`);
      chapterIds.add(c.id);
      if (c.source === 'zaimanhua') assert.match(c.sourceUrl, /^https:\/\/www\.zaimanhua\.com\/view\//);
      else if (c.source === 'copymanga') assert.match(c.sourceUrl, /^https:\/\/www\.mangacopy\.com\/comic\//);
      else if (c.source === 'mangabz') assert.match(c.sourceUrl, /^https:\/\/mangabz\.com\/m\d+\//);
      else if (c.source === '8comic') assert.match(c.sourceUrl, /^https:\/\/articles\.onemoreplace\.tw\/online\/new-\d+\.html\?ch=\d+/);
      const checkPages = (v) => {
        if (Array.isArray(v.pages) && v.pages.length > 0) {
          internal += 1;
          for (const p of v.pages) assert.match(p.url, /^https:\/\//);
          assert.ok(v.expiresAt === null || typeof v.expiresAt === 'number');
        }
      };
      checkPages(c);
      for (const a of c.alt ?? []) {
        alts += 1;
        assert.ok(ALLOWED_SOURCES.has(a.source));
        assert.equal(a.id, `${a.sourceTitleId}-${a.sourceChapterId}`);
        assert.ok(!chapterIds.has(a.id), `duplicate alt chapter id ${a.id}`);
        chapterIds.add(a.id);
        checkPages(a);
      }
    }
  }
  assert.ok(chapterIds.size > 0);
  for (const t of lib.titles.filter((x) => x.mode === 'L2')) {
    const has = t.chapters.some((c) => c.pages?.length > 0 || (c.alt ?? []).some((a) => a.pages?.length > 0));
    assert.ok(has, `L2 title without pages: ${t.slug}`);
  }
  console.log(`    （${lib.titles.length} 部、${chapterIds.size} 章節、${internal} 個站內版本、${alts} 個 alt 線路）`);
});

// ---------- 搜尋索引 ----------
if (existsSync(META)) {
  const meta = JSON.parse(await readFile(META, 'utf8'));
  await test('search index：meta 同 chunk 數量', () => {
    assert.ok(meta.chunks >= 1);
    assert.equal(meta.total, lib.titles.filter((t) => !t.hidden).length);
  });
  await test('search index：meta 指向嘅 chunk 檔存在', () => {
    const first = path.join(ROOT, 'public', 'lib', 'idx', meta.hash, 'search-0.json');
    assert.ok(existsSync(first), `missing ${first}`);
  });
}

console.log(`[smoke] ${passed} 項通過`);
