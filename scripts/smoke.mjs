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
import { parse8comicDetail, parse8comicList } from './adapters/8comic.mjs';
import { parseMangabzDetail, parseMangabzChapterMeta, parseMangabzImagePayload } from './adapters/mangabz.mjs';
import { parse8comicChapterPages } from './adapters/8comic.mjs';
import { buildManhuaguiPages } from './adapters/manhuagui.mjs';
import { chapterNumberKey, chineseToNumber, normChapterTitle } from './lib/chapter-key.mjs';
import { parseBaozimhList, parseBaozimhDetail, parseBaozimhChapters } from './adapters/baozimh.mjs';
import { parseManhuarenDetail, parseManhuarenPages } from './adapters/manhuaren.mjs';
import { parseKomiicComic, parseKomiicChapters, parseKomiicPages } from './adapters/komiic.mjs';
import { parseManhuaguiList, parseManhuaguiDetail } from './adapters/manhuagui.mjs';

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

// ---------- 其他來源 parser fixtures（合成 HTML／API payload） ----------
await test('8comic parser：列表卡片、詳情、cview 章節抽取', () => {
  const listHtml = `<article class="cu-card" data-update-id="17810"><a class="cu-title" href="/html/17810.html">海賊王</a><img data-cc-src="/c/17810.jpg"></article>`;
  const list = parse8comicList(listHtml);
  assert.equal(list.length, 1);
  assert.equal(list[0].externalId, '17810');
  assert.equal(list[0].title, '海賊王');
  const html = `<li class="h2">海賊王</li>
    <div class="p-0 item-cover"><img src="/c/17810.jpg"></div>
    <span class="item-info-author">作者：尾田榮一郎</span>
    <span class="item-info-status">連載</span>
    <nav class="comic-topic-tags"><a>冒險</a><a>熱血</a></nav>
    <li class="item_info_detail">測試簡介</li>
    <div id="chapters">
      <a onclick="cview('17810-2.html',1)" href="javascript:;">第2話</a>
      <a onclick="cview('17810-1.html',1)" href="javascript:;">第1話</a>
    </div>`;
  const d = parse8comicDetail(html, '17810');
  assert.equal(d.title, '海賊王');
  assert.equal(d.author, '尾田榮一郎');
  assert.deepEqual(d.chapters.map((c) => c.sourceChapterId), ['1', '2']);
  assert.match(d.chapters[0].sourceUrl, /new-17810\.html\?ch=1$/);
});

await test('mangabz parser：詳情 metadata + m-id 章節排序', () => {
  const html = `<p class="detail-info-title">鬼滅之刃</p>
    <img class="detail-info-cover" src="https://cover.mangabz.com/1.jpg">
    <p class="detail-info-tip">作者：<span>吾峠呼世晴</span>狀態：<span>連載中</span><span class="item">冒險</span></p>
    <p class="detail-info-content">測試簡介</p>
    <div id="chapterlistload">
      <a href="/m102/" class="detail-list-form-item">第2話<span>(20P)</span></a>
      <a href="/m101/" class="detail-list-form-item">第1話<span>(18P)</span></a>
    </div>`;
  const d = parseMangabzDetail(html);
  assert.equal(d.title, '鬼滅之刃');
  assert.equal(d.author, '吾峠呼世晴');
  assert.equal(d.chapters.length, 2);
  assert.deepEqual(d.chapters.map((c) => c.chapterId), ['101', '102']);
  assert.equal(d.chapters[0].pageCount, 18);
});

await test('章節配對 key：中文數字、阿拉伯數字、卷／番外分開', () => {
  assert.equal(chineseToNumber('十二'), 12);
  assert.equal(chineseToNumber('二十三'), 23);
  assert.equal(chineseToNumber('一百零五'), 105);
  assert.equal(chapterNumberKey('第12話 標題'), 'num:12');
  assert.equal(chapterNumberKey('第012话'), 'num:12');
  assert.equal(chapterNumberKey('第十二話'), 'num:12');
  assert.equal(chapterNumberKey('Chapter 12'), 'num:12');
  assert.equal(chapterNumberKey('第23卷'), 'vol:23');
  assert.equal(chapterNumberKey('番外1'), 'special:1');
  assert.equal(normChapterTitle('第01話：開始！'), normChapterTitle('第1话 开始'));
});

await test('mangabz L2 parser：chapter metadata + unpack image payload', () => {
  const metaHtml = `<script>var MANGABZ_MID=73; var MANGABZ_CID=10344; var MANGABZ_IMAGE_COUNT=54; var MANGABZ_VIEWSIGN="abc"; var MANGABZ_VIEWSIGN_DT="2026-12-28 23:00:00";</script>`;
  const meta = parseMangabzChapterMeta(metaHtml);
  assert.equal(meta.cid, '10344');
  assert.equal(meta.mid, '73');
  assert.equal(meta.imageCount, 54);
  const payload = `var d; d = ["https://image.mangabz.com/1/73/10344/1_8453.jpg?cid=10344&key=k&uk="];`;
  assert.deepEqual(parseMangabzImagePayload(payload), ['https://image.mangabz.com/1/73/10344/1_8453.jpg?cid=10344&key=k&uk=']);
});

await test('8comic L2 parser：inline 解碼 script → 圖片 URLs', () => {
  const html = `<script>var ixnu6ia14='x'; function comicPair(x){return x;} $("#comics-pics").html('<div class="comics-pic"><img s="%2F%2Fimg7.8comic.com%2F2%2F17810%2F1%2F001_TDx.jpg" draggable="false"></div>');</script>`;
  const pages = parse8comicChapterPages(html, '1');
  assert.deepEqual(pages, ['https://img7.8comic.com/2/17810/1/001_TDx.jpg']);
});

await test('manhuagui L2 helper：filePath + 第一頁 + 總頁數 → 全部頁 URL', () => {
  const out = buildManhuaguiPages(
    'https://eu.hamreus.com/ps4/g/gmzr_wkhsq/23/',
    'https://eu.hamreus.com/ps4/g/gmzr_wkhsq/23/001.jpg.webp?e=1798556662&m=rbk86DlVhUA71IJCqxOArw',
    3,
  );
  assert.equal(out.pages.length, 3);
  assert.equal(out.pages[0].url, 'https://eu.hamreus.com/ps4/g/gmzr_wkhsq/23/001.jpg.webp?e=1798556662&m=rbk86DlVhUA71IJCqxOArw');
  assert.match(out.pages[2].url, /\/003\.jpg\.webp\?e=1798556662&m=rbk86DlVhUA71IJCqxOArw$/);
  assert.equal(out.expiresAt, 1798556662);
});

await test('baozimh parser：列表、JSON-LD 詳情、GoDa 章節', () => {
  const listHtml = `<div class="pb-2"><a href="/manga/demo-comic"><div><img alt="demo-comic" src="https://c-nc-1.6wm.top/m/demo.webp"><h3 class="cardtitle">示範漫畫</h3></div></a></div>`;
  const list = parseBaozimhList(listHtml);
  assert.equal(list.length, 1);
  assert.equal(list[0].externalKey, 'demo-comic');
  assert.equal(list[0].title, '示範漫畫');
  const detailHtml = `<html><head><script type="application/ld+json">${JSON.stringify({
    '@type': 'ComicSeries',
    name: '示範漫畫',
    description: '示範簡介',
    genre: ['奇幻', '冒險'],
    author: [{ '@type': 'Person', name: '作者甲' }],
    image: 'https://c-nc-1.6wm.top/m/demo.webp',
    creativeWorkStatus: '連載中',
  })}</script></head><body><div id="mangachapters" data-mid="42"></div></body></html>`;
  const d = parseBaozimhDetail(detailHtml, 'demo-comic');
  assert.equal(d.mid, '42');
  assert.equal(d.author, '作者甲');
  assert.deepEqual(d.tags, ['奇幻', '冒險']);
  const chapters = parseBaozimhChapters(
    { code: 200, data: { id: '42', slug: 'demo-comic', chapters: [{ id: '9002', attributes: { title: '第2話', slug: 'c2', order: 2, updatedAt: '2026-12-02T00:00:00Z' } }, { id: '9001', attributes: { title: '第1話', slug: 'c1', order: 1, updatedAt: '2026-12-01T00:00:00Z' } }] } },
    'demo-comic',
  );
  assert.equal(chapters.length, 2);
  assert.equal(chapters[0].sourceChapterId, '9001');
  assert.equal(chapters[0].sourceUrl, 'https://baozimh.org/manga/demo-comic/c1');
});

await test('manhuaren parser：詳情／章節排序（正篇先、番外後）', () => {
  const r = {
    mangaName: '示範漫畫',
    mangaTheme: '冒險 熱血',
    mangaIsOver: 0,
    mangaIntro: '簡介',
    mangaAuthors: ['作者甲', '作者乙'],
    mangaCoverimageUrl: 'http://mhfm1us.cdndm5.com/1/1/cover.jpg',
    mangaWords: [{ sectionId: 11, sectionName: '第1話', sectionTitle: '', sectionSort: 1, releaseTime: '2026-12-01 10:00:00' }],
    mangaEpisode: [{ sectionId: 12, sectionName: '番外', sectionTitle: '特別篇', sectionSort: 2, releaseTime: '2026-12-02 10:00:00' }],
    mangaRolls: [],
  };
  const d = parseManhuarenDetail(r, '432');
  assert.equal(d.title, '示範漫畫');
  assert.equal(d.author, '作者甲、作者乙');
  assert.equal(d.status, 'ongoing');
  assert.deepEqual(d.tags, ['冒險', '熱血']);
  assert.deepEqual(d.chapters.map((c) => c.sourceChapterId), ['11', '12']);
  assert.match(d.chapters[0].sourceUrl, /manhuaren\.com\/m11\/$/);
  assert.match(d.chapters[1].title, /^\[番外\]/);
  const pages = parseManhuarenPages({
    hostList: ['http://img.cdndm5.com'],
    mangaSectionImages: ['/1/2/3.jpg', '/1/2/4.jpg'],
    query: '?key=abc',
  });
  assert.equal(pages.length, 2);
  assert.equal(pages[0].url, 'https://img.cdndm5.com/1/2/3.jpg?key=abc');
});

await test('komiic parser：GraphQL comic／chapters（特別篇排尾）', () => {
  const c = parseKomiicComic({
    id: '1696',
    title: '腦洞學生會',
    status: 'ONGOING',
    imageUrl: 'https://public.komiic.com/x/cover.jpg',
    authors: [{ name: 'むちまろ' }],
    categories: [{ name: '喜劇' }],
    monthViews: 1234,
    dateUpdated: '2026-12-27T00:00:00Z',
  });
  assert.equal(c.externalId, '1696');
  assert.equal(c.author, 'むちまろ');
  assert.equal(c.status, 'ongoing');
  const chapters = parseKomiicChapters(
    [
      { id: '9', serial: '00', type: 'special', title: '特別篇', dateCreated: '2026-01-01T00:00:00Z', size: 2 },
      { id: '7', serial: '2', type: 'chapter', title: null, dateCreated: '2026-01-03T00:00:00Z', size: 20 },
      { id: '6', serial: '1', type: 'chapter', title: null, dateCreated: '2026-01-02T00:00:00Z', size: 18 },
    ],
    '1696',
  );
  assert.deepEqual(chapters.map((x) => x.sourceChapterId), ['6', '7', '9']);
  assert.match(chapters[0].sourceUrl, /komiic\.com\/comic\/1696\/chapter\/6$/);
  const pages = parseKomiicPages([{ id: '1', kid: 'abc-1' }, { id: '2', kid: 'def-2' }]);
  assert.equal(pages[0].url, 'https://komiic.com/api/image/abc-1');
  assert.equal(pages.length, 2);
});

await test('manhuagui parser：列表 bcover、詳情 metadata、chapter-list 章節', () => {
  const listHtml = `<ul id="contList"><li><a class="bcover" href="/comic/123/" title="測試漫畫"><img src="//cf.mhgui.com/cpic/b/123.jpg"><span class="tt">更新至第2話</span></a></li></ul>`;
  const list = parseManhuaguiList(listHtml);
  assert.equal(list.length, 1);
  assert.equal(list[0].externalId, '123');
  assert.equal(list[0].coverUrl, 'https://cf.mhgui.com/cpic/b/123.jpg');
  const detailHtml = `<div class="book-title"><h1>測試漫畫</h1></div>
    <p class="hcover"><img src="//cf.mhgui.com/cpic/h/123.jpg"></p>
    <ul class="detail-list">
      <li><span><strong>漫畫劇情：</strong><a>冒險</a><a>科幻</a></span></li>
      <li><span><strong>漫畫作者：</strong><a>作者甲</a></span></li>
      <li class="status"><span><strong>漫畫狀態：</strong><span class="red">連載中</span>。更新至第2話</span></li>
    </ul>
    <div id="intro-all"><p>測試簡介</p></div>
    <div class="chapter-list" id="chapter-list-0"><ul style="display:block">
      <li><a href="/comic/123/2002.html" title="第2話" class="status0" target="_blank"><span>第2話<i>20p</i></span></a></li>
      <li><a href="/comic/123/2001.html" title="第1話" class="status0" target="_blank"><span>第1話<i>18p</i></span></a></li>
    </ul></div>`;
  const d = parseManhuaguiDetail(detailHtml, '123');
  assert.equal(d.title, '測試漫畫');
  assert.equal(d.author, '作者甲');
  assert.equal(d.status, 'ongoing');
  assert.deepEqual(d.tags, ['冒險', '科幻']);
  assert.equal(d.chapters.length, 2);
  assert.equal(d.chapters[0].sourceUrl, 'https://www.manhuagui.com/comic/123/2002.html');
});

// ---------- library.json ----------
if (!existsSync(LIB)) {
  console.error('  ✗ 未有 src/data/generated/library.json — 先執行 npm run sync / build-library');
  process.exit(1);
}
const lib = JSON.parse(await readFile(LIB, 'utf8'));

const ALLOWED_SOURCES = new Set(['zaimanhua', 'copymanga', 'mangabz', 'manhuagui', 'manhuaren', 'baozimh', '8comic', 'komiic', 'dm5', 'cycomic', 'dongmanla', 'ykmh']);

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
      else if (c.source === 'manhuagui') assert.match(c.sourceUrl, /^https:\/\/www\.manhuagui\.com\/comic\/\d+\/\d+\.html$/);
      else if (c.source === 'manhuaren') assert.match(c.sourceUrl, /^https:\/\/www\.manhuaren\.com\/m\d+\/$/);
      else if (c.source === 'baozimh') assert.match(c.sourceUrl, /^https:\/\/baozimh\.org\/manga\//);
      else if (c.source === 'komiic') assert.match(c.sourceUrl, /^https:\/\/komiic\.com\/comic\/\d+\/chapter\/\d+$/);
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
