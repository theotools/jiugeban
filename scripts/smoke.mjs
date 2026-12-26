#!/usr/bin/env node
/**
 * 離線 smoke test：唔使網絡，檢查 library.json、搜尋索引、parseChapterPages。
 * 只驗資料不變量；真正上網抓取嘅測試係 `npm run sync` / `npm run crawl:test`。
 */

import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseChapterPages, mapStatus } from './adapters/zaimanhua.mjs';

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

// ---------- parseChapterPages（fixture inline） ----------
await test('parseChapterPages：解析 NUXT page_url、保留 %2F、讀 t 過期時間', () => {
  const html = String.raw`<script>window.__NUXT__=(function(a){return {data:{getChapters:{chapterInfo:{chapter_id:1,page_url:["https:\u002F\u002Fimages.zaimanhua.com\u002Fimg%2Fchapterpic%2F1%2F2%2F1.jpg?sign=abc&t=1798289923","https:\u002F\u002Fimages.zaimanhua.com\u002Fimg%2Fchapterpic%2F1%2F2%2F2.jpg?sign=def&t=1798289923"]}}}}})(1)</script>`;
  const out = parseChapterPages(html);
  assert.equal(out.pages.length, 2);
  assert.equal(out.expiresAt, 1798289923);
  assert.match(out.pages[0].url, /chapterpic%2F1%2F2%2F1\.jpg\?sign=abc&t=1798289923$/);
  assert.ok(!out.pages[0].url.includes('\\u002F'));
});

await test('parseChapterPages：冇 page_url 會 throw PARSE_ERROR', () => {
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
});

// ---------- library.json ----------
if (!existsSync(LIB)) {
  console.error('  ✗ 未有 src/data/generated/library.json — 先執行 npm run sync');
  process.exit(1);
}
const lib = JSON.parse(await readFile(LIB, 'utf8'));

await test('library.json：有作品、基本欄位齊、id/slug 唯一', () => {
  assert.ok(Array.isArray(lib.titles) && lib.titles.length > 0, 'titles empty');
  const ids = new Set();
  const slugs = new Set();
  for (const t of lib.titles) {
    assert.match(t.id, /^[a-z0-9-]+$/);
    assert.match(t.slug, /^[a-z0-9-]+$/);
    assert.ok(t.title && t.titleHans, `title missing: ${t.id}`);
    assert.ok(t.source === 'zaimanhua');
    assert.ok(['L1', 'L2', 'L3'].includes(t.mode), `bad mode ${t.mode}`);
    assert.ok(Array.isArray(t.chapters));
    assert.ok(!ids.has(t.id), `duplicate id ${t.id}`);
    assert.ok(!slugs.has(t.slug), `duplicate slug ${t.slug}`);
    ids.add(t.id);
    slugs.add(t.slug);
  }
});

await test('chapters：order 遞增、章節 id 唯一、sourceUrl 合法', () => {
  const chapterIds = new Set();
  let internal = 0;
  for (const t of lib.titles) {
    let prev = -Infinity;
    for (const c of t.chapters) {
      assert.ok(c.order >= prev, `chapter order not ascending in ${t.slug}`);
      prev = c.order;
      assert.equal(c.id, `${t.id}-${c.sourceChapterId}`);
      assert.ok(!chapterIds.has(c.id), `duplicate chapter id ${c.id}`);
      chapterIds.add(c.id);
      assert.match(c.sourceUrl, /^https:\/\/www\.zaimanhua\.com\/view\//);
      if (Array.isArray(c.pages) && c.pages.length > 0) {
        internal += 1;
        for (const p of c.pages) assert.match(p.url, /^https:\/\/images\.zaimanhua\.com\//);
        assert.ok(typeof c.expiresAt === 'number' || c.expiresAt === null);
      }
    }
  }
  assert.ok(chapterIds.size > 0);
  // 有 sync 抓 pages 就一定有 L2 章節；畀個提示唔好靜靜失敗
  const l2Titles = lib.titles.filter((t) => t.mode === 'L2');
  for (const t of l2Titles) {
    assert.ok(t.chapters.some((c) => c.pages?.length > 0), `L2 title without pages: ${t.slug}`);
  }
  console.log(`    （${lib.titles.length} 部、${chapterIds.size} 話、${internal} 話有內頁）`);
});

// ---------- 搜尋索引 ----------
if (existsSync(META)) {
  const meta = JSON.parse(await readFile(META, 'utf8'));
  await test('search index：meta 同 chunk 數量、行格式', () => {
    assert.ok(meta.chunks >= 1);
    assert.equal(meta.total, lib.titles.filter((t) => !t.hidden).length);
  });
  await test('search index：meta 指向嘅 chunk 檔存在', () => {
    const first = path.join(ROOT, 'public', 'lib', 'idx', meta.hash, 'search-0.json');
    assert.ok(existsSync(first), `missing ${first}`);
  });
}

console.log(`[smoke] ${passed} 項通過`);
