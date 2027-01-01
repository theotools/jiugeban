#!/usr/bin/env node
/**
 * 合併各來源 → 單一 canonical library.json
 *
 *   src/data/generated/sources/*.json  （每個 source 一個檔，由 sync-*.mjs 產生）
 *        ↓ 跨源對齊（正規化標題／別名 + 作者）
 *   src/data/generated/library.json    （canonical Title + lines + 每章 alt 線路）
 *
 * 原則：保守合併——寧願唔合，都唔好錯合兩部無關作品。
 *  - 標題（或別名）正規化後相同，而且作者有重疊（或其中一邊冇作者資料）
 *  - 純別名 match 一定要作者重疊
 */

import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as OpenCC from 'opencc-js';
import { chapterNumberKey, normChapterTitle } from './lib/chapter-key.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const ARGS = Object.fromEntries(
  process.argv
    .slice(2)
    .filter((a) => a.startsWith('--'))
    .map((a) => {
      const [k, v] = a.replace(/^--/, '').split('=');
      return [k, v ?? 'true'];
    }),
);
const SOURCES_DIR = ARGS.dir ? path.resolve(ARGS.dir) : path.join(ROOT, 'src', 'data', 'generated', 'sources');
const OUT = ARGS.out ? path.resolve(ARGS.out) : path.join(ROOT, 'src', 'data', 'generated', 'library.json');

/** source 優先次序：數字細 = 優先做 primary（封面、title、readme/description、hot） */
const SOURCE_PRIORITY = {
  copymanga: 0,
  manhuagui: 1,
  manhuaren: 2,
  baozimh: 3,
  manwa: 4,
  '8comic': 5,
  mangabz: 6,
  komiic: 7,
  dm5: 8,
  ykmh: 9,
  zaimanhua: 10,
  cycomic: 11,
  dongmanla: 12,
};

const AGE_OVERRIDES_FILE = path.join(ROOT, 'src', 'data', 'age-ratings.json');
let ageOverrides = { r18: new Set(), r15: new Set() };
if (existsSync(AGE_OVERRIDES_FILE)) {
  try {
    const raw = JSON.parse(await readFile(AGE_OVERRIDES_FILE, 'utf8'));
    ageOverrides = {
      r18: new Set(Array.isArray(raw.r18) ? raw.r18 : []),
      r15: new Set(Array.isArray(raw.r15) ? raw.r15 : []),
    };
  } catch {
    /* ignore malformed override file */
  }
}

const ADULT_TAG_RE = /^(成人|18禁|18\+|R-?18|エロ|Hentai|Erotica|情色|色情|工口|成人向|裏本)$/i;
const ADULT_TEXT_RE = /性行為|性行为|色色|色情|情色|背德|sex|激情|推倒|露出|秘戲|秘戏|性慾|性欲|性倫理|性传染|性傳染|工口|18禁|成人向|童貞|童贞/i;
const R15_TAG_RE = /^(後宮|后宫|Ecchi|節操|节操|耽美|TL|ゆり|百合|賣肉|卖肉|校園|校园)$/i;

function detectAgeRating(title) {
  const slug = String(title.slug ?? '');
  if (ageOverrides.r18.has(slug)) return 'r18';
  if (ageOverrides.r15.has(slug)) return 'r15';
  const tags = [...(title.tags ?? []), ...(title.tagsHans ?? [])].map((s) => String(s ?? '').trim());
  const text = `${title.title ?? ''} ${title.titleHans ?? ''} ${title.description ?? ''} ${title.descriptionHans ?? ''}`;
  if (tags.some((t) => ADULT_TAG_RE.test(t)) || ADULT_TEXT_RE.test(text)) return 'r18';
  if (tags.some((t) => R15_TAG_RE.test(t))) return 'r15';
  return 'general';
}

const toHans = OpenCC.Converter({ from: 'tw', to: 'cn' });
const log = (m) => console.log(`[library] ${m}`);
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/** @type {Map<string,string>} */
const normCache = new Map();
function norm(s) {
  const raw = String(s ?? '');
  let hit = normCache.get(raw);
  if (hit !== undefined) return hit;
  hit = toHans(raw)
    .toLowerCase()
    .replace(/斉/g, '齐')
    .replace(/髙/g, '高')
    .replace(/﨑/g, '崎')
    .replace(/嶋/g, '岛')
    .replace(/[^\p{L}\p{N}]+/gu, '');
  normCache.set(raw, hit);
  return hit;
}

/** @type {Map<string,string>} */
const chapCache = new Map();
function normChap(s) {
  const raw = String(s ?? '');
  let hit = chapCache.get(raw);
  if (hit !== undefined) return hit;
  hit = normChapterTitle(raw);
  chapCache.set(raw, hit);
  return hit;
}

function authorTokens(t) {
  const raw = clean(t.authorHans || t.author || '');
  const out = new Set();
  const add = (v) => {
    const k = norm(v);
    if (k && k.length >= 2) out.add(k);
  };
  for (const part of raw.split(/[、,，/&]+/)) {
    add(part);
    // 共演者有時用空格分隔（例：「村田雄介 ONE」）→ 拆開再加
    for (const piece of part.trim().split(/\s+/)) add(piece);
  }
  return out;
}

/**
 * @param {any} t
 */
function enrichLine(t, isPrimary = false) {
  return {
    id: t.id,
    source: t.source,
    sourceName: t.sourceName ?? t.source,
    slug: t.slug,
    externalKey: t.externalKey,
    externalId: t.externalId,
    sourceUrl: t.sourceUrl,
    mode: t.mode ?? 'L1',
    hot: Number(t.hot ?? 0),
    lastUpdatedAt: t.lastUpdatedAt ?? null,
    latestChapter: t.latestChapter ?? null,
    chapterCount: t.chapters.length,
    internalChapterCount: t.chapters.filter((c) => c.pages?.length > 0).length,
    coverUrl: t.coverUrl ?? '',
    author: t.author ?? '',
    isPrimary,
  };
}

/**
 * @param {any} t
 * @param {any} c
 */
function decorateChapter(t, c) {
  /** @type {any} */
  const out = {
    id: c.id,
    source: t.source,
    sourceName: t.sourceName ?? t.source,
    sourceTitleId: t.id,
    sourceSlug: t.slug,
    sourceExternalKey: t.externalKey,
    sourceExternalId: t.externalId,
    sourceChapterId: c.sourceChapterId,
    title: c.title,
    titleHans: c.titleHans,
    order: c.order,
    publishedAt: c.publishedAt ?? null,
    sourceUrl: c.sourceUrl,
  };
  if (Array.isArray(c.pages) && c.pages.length > 0) {
    out.pages = c.pages;
    out.expiresAt = c.expiresAt ?? null;
  }
  return out;
}

class DSU {
  constructor(n) {
    this.p = Array.from({ length: n }, (_, i) => i);
  }
  find(x) {
    while (this.p[x] !== x) {
      this.p[x] = this.p[this.p[x]];
      x = this.p[x];
    }
    return x;
  }
  union(a, b) {
    a = this.find(a);
    b = this.find(b);
    if (a !== b) this.p[b] = a;
  }
}

async function main() {
  await mkdir(path.dirname(OUT), { recursive: true });
  const files = existsSync(SOURCES_DIR) ? (await readdir(SOURCES_DIR)).filter((f) => f.endsWith('.json')) : [];
  if (files.length === 0) {
    log(`✗ 搵唔到來源檔：${path.relative(ROOT, SOURCES_DIR)}/*.json`);
    process.exit(1);
  }

  /** @type {any[]} */
  const entries = [];
  const sourceStats = {};
  for (const file of files.sort()) {
    const lib = JSON.parse(await readFile(path.join(SOURCES_DIR, file), 'utf8'));
    for (const t of lib.titles ?? []) {
      if (!t || !t.id || !t.slug || !t.source) continue;
      entries.push(t);
      sourceStats[t.source] = (sourceStats[t.source] ?? 0) + 1;
    }
  }
  log(`來源檔 ${files.length} 個：${Object.entries(sourceStats).map(([k, v]) => `${k}=${v}`).join('、')}（共 ${entries.length} 部來源作品）`);

  // ---------- 1. 建索引：標題、別名、作者 ----------
  const n = entries.length;
  /** @type {{exact:Set<string>, aliases:Set<string>, authors:Set<string>}[]} */
  const meta = entries.map((t) => {
    const exact = new Set([norm(t.title), norm(t.titleHans)].filter((k) => k.length >= 1));
    const aliases = new Set();
    for (const a of t.aliases ?? []) {
      const k = norm(a);
      if (k.length >= 2) aliases.add(k);
    }
    return { exact, aliases, authors: authorTokens(t) };
  });

  /** @type {Map<string, number[]>} */
  const buckets = new Map();
  /** @param {string} key @param {number} i */
  const push = (key, i) => {
    if (!key) return;
    const arr = buckets.get(key);
    if (arr) arr.push(i);
    else buckets.set(key, [i]);
  };
  meta.forEach((m, i) => {
    for (const k of m.exact) push(k, i);
    for (const k of m.aliases) push(k, i);
  });

  const dsu = new DSU(n);
  let aliasMerges = 0;
  for (const [key, list] of buckets) {
    if (list.length < 2) continue;
    for (let x = 0; x < list.length; x++) {
      for (let y = x + 1; y < list.length; y++) {
        const i = list[x];
        const j = list[y];
        if (dsu.find(i) === dsu.find(j)) continue;
        const mi = meta[i];
        const mj = meta[j];
        const overlap = [...mi.authors].some((a) => mj.authors.has(a));
        const bothAuthors = mi.authors.size > 0 && mj.authors.size > 0;
        const exactBoth = mi.exact.has(key) && mj.exact.has(key);
        if (exactBoth) {
          // exact title：作者重疊，或者其中一邊冇作者資料（保守：有兩邊作者但唔重疊就唔合）
          if (!bothAuthors || overlap) dsu.union(i, j);
        } else if (overlap && key.length >= 2) {
          // 別名 match：一定要作者重疊
          dsu.union(i, j);
          aliasMerges += 1;
        }
      }
    }
  }

  /** @type {Map<number, number[]>} */
  const groups = new Map();
  for (let i = 0; i < n; i++) {
    const r = dsu.find(i);
    const g = groups.get(r);
    if (g) g.push(i);
    else groups.set(r, [i]);
  }

  // ---------- 2. 每組砌 canonical title ----------
  let mergedGroups = 0;
  /** @type {any[]} */
  const outTitles = [];
  const usedSlugs = new Set();

  for (const idxs of groups.values()) {
    const sorted = idxs
      .slice()
      .sort((a, b) => {
        const pa = SOURCE_PRIORITY[entries[a].source] ?? 99;
        const pb = SOURCE_PRIORITY[entries[b].source] ?? 99;
        return pa - pb || Number(entries[b].hot ?? 0) - Number(entries[a].hot ?? 0);
      });
    const primaryRaw = entries[sorted[0]];
    const othersRaw = sorted.slice(1).map((i) => entries[i]);

    // slug：primary 本身已 source-prefixed； collision 保險
    let slug = primaryRaw.slug;
    if (usedSlugs.has(slug)) {
      const p = SOURCE_PRIORITY[primaryRaw.source] ?? 99;
      slug = `${primaryRaw.slug}-${p}`;
      let k = 2;
      while (usedSlugs.has(slug)) slug = `${primaryRaw.slug}-${p}-${k++}`;
    }
    usedSlugs.add(slug);

    const lines = [enrichLine({ ...primaryRaw, slug }, true), ...othersRaw.map((t) => enrichLine(t, false))];

    // 主線章節
    /** @type {any[]} */
    const chapters = primaryRaw.chapters.map((c) => decorateChapter(primaryRaw, c));
    if (othersRaw.length > 0) {
      mergedGroups += 1;

      const canonicalTitleKeys = new Set(chapters.map((c) => normChap(c.title)).filter(Boolean));
      const canonicalNumKeys = new Set(chapters.map((c) => chapterNumberKey(c.title)).filter(Boolean));
      let matchedByTitle = 0;
      let matchedByNumber = 0;
      let matchedByPosition = 0;

      for (const other of othersRaw) {
        const otherChaps = other.chapters.map((c) => decorateChapter(other, c));
        const usedOther = new Set();
        const matchedPrimary = new Set();

        // 1) 正規化章節標題完全一樣
        for (let oi = 0; oi < otherChaps.length; oi++) {
          const key = normChap(otherChaps[oi].title);
          if (!key) continue;
          const pi = chapters.findIndex((pc, i) => !matchedPrimary.has(i) && normChap(pc.title) === key);
          if (pi >= 0) {
            (chapters[pi].alt ??= []).push(otherChaps[oi]);
            matchedPrimary.add(pi);
            usedOther.add(oi);
            matchedByTitle += 1;
          }
        }

        // 2) 章節數字 key（第1話／第01话／第一話／Chapter 1 互通；卷／番外分開）
        for (let oi = 0; oi < otherChaps.length; oi++) {
          if (usedOther.has(oi)) continue;
          const nk = chapterNumberKey(otherChaps[oi].title);
          if (!nk) continue;
          const pi = chapters.findIndex((pc, i) => !matchedPrimary.has(i) && chapterNumberKey(pc.title) === nk);
          if (pi >= 0) {
            (chapters[pi].alt ??= []).push(otherChaps[oi]);
            matchedPrimary.add(pi);
            usedOther.add(oi);
            matchedByNumber += 1;
          }
        }

        if (usedOther.size === 0 && otherChaps.length === chapters.length && otherChaps.length > 0) {
          // 標題完全唔同（例如「第1話」vs「1」）但章節數一樣：按排序位置對齊
          otherChaps.forEach((oc, i) => {
            (chapters[i].alt ??= []).push(oc);
            usedOther.add(i);
            matchedPrimary.add(i);
          });
          matchedByPosition += otherChaps.length;
        }

        // 未配對到嘅其他線路章節（特別篇／番外／新章）補喺尾；
        // 但如果 canonical 已經有同標題或同章節號，代表係重複，唔好再 append 一次。
        for (let oi = 0; oi < otherChaps.length; oi++) {
          if (usedOther.has(oi)) continue;
          const oc = otherChaps[oi];
          const tk = normChap(oc.title);
          const nk = chapterNumberKey(oc.title);
          if ((tk && canonicalTitleKeys.has(tk)) || (nk && canonicalNumKeys.has(nk))) continue;
          chapters.push(oc);
          if (tk) canonicalTitleKeys.add(tk);
          if (nk) canonicalNumKeys.add(nk);
        }
      }
      // 保留 primary 章節順序；其他線路未配對到嘅章節已補喺尾（唔好再按 order 重排，跨源 order scale 唔同）
      if (matchedByNumber > 0 || matchedByPosition > 0) {
        // 只喺有需要時 log，避免正常 rebuild 太嘈
        if (matchedByNumber > 200) log(`  ${primaryRaw.slug}: 數字配對 ${matchedByNumber} 話、位置配對 ${matchedByPosition} 話`);
      }
    }

    // 合併 metadata
    const aliases = new Set();
    for (const t of [primaryRaw, ...othersRaw]) {
      for (const a of t.aliases ?? []) if (a) aliases.add(a);
      // 其他線路嘅標題本身都做別名（方便跨源搜尋）
      if (t !== primaryRaw) {
        if (t.title) aliases.add(t.title);
        if (t.titleHans) aliases.add(t.titleHans);
      }
    }
    aliases.delete(primaryRaw.title);
    aliases.delete(primaryRaw.titleHans);

    const tags = [...(primaryRaw.tags ?? [])];
    const tagsHans = [...(primaryRaw.tagsHans ?? [])];
    const tagSeen = new Set(tags);
    for (const t of othersRaw) {
      for (const tg of t.tags ?? []) {
        if (!tagSeen.has(tg)) {
          tagSeen.add(tg);
          tags.push(tg);
          const i = (t.tags ?? []).indexOf(tg);
          tagsHans.push(t.tagsHans?.[i] ?? tg);
        }
      }
    }

    let description = primaryRaw.description ?? '';
    let descriptionHans = primaryRaw.descriptionHans ?? '';
    for (const t of othersRaw) {
      if ((t.description?.length ?? 0) > description.length) {
        description = t.description;
        descriptionHans = t.descriptionHans ?? description;
      }
    }

    const allLines = [primaryRaw, ...othersRaw];
    const hot = Math.max(...allLines.map((t) => Number(t.hot ?? 0)));
    const lastUpdatedAt = Math.max(...allLines.map((t) => Number(t.lastUpdatedAt ?? 0))) || null;
    const latestChapter = primaryRaw.latestChapter || othersRaw.find((t) => t.latestChapter)?.latestChapter || null;

    outTitles.push({
      ...primaryRaw,
      slug,
      aliases: [...aliases],
      tags,
      tagsHans,
      description,
      descriptionHans,
      hot,
      lastUpdatedAt,
      latestChapter,
      chapters,
      lines,
      ageRating: detectAgeRating({
        slug,
        tags,
        tagsHans,
        title: primaryRaw.title,
        titleHans: primaryRaw.titleHans,
        description,
        descriptionHans,
      }),
    });
  }

  outTitles.sort((a, b) => Number(b.hot ?? 0) - Number(a.hot ?? 0));

  const lib = {
    generatedAt: Math.floor(Date.now() / 1000),
    source: 'merged',
    sources: Object.keys(sourceStats),
    titles: outTitles,
  };
  await writeFile(OUT, JSON.stringify(lib) + '\n', 'utf8');

  const totalLines = outTitles.reduce((n, t) => n + (t.lines?.length ?? 1), 0);
  const totalChapters = outTitles.reduce((n, t) => n + t.chapters.length, 0);
  const internal = outTitles.reduce(
    (n, t) => n + t.chapters.reduce((m, c) => m + (c.pages?.length ? 1 : 0) + (c.alt ?? []).filter((a) => a.pages?.length).length, 0),
    0,
  );
  const multiLine = outTitles.filter((t) => (t.lines?.length ?? 1) > 1).length;
  log(`canonical 作品 ${outTitles.length} 部（其中 ${multiLine} 部合併咗多線路；alias merges ${aliasMerges}）`);
  log(`線路總數 ${totalLines}、章節 ${totalChapters} 話、可站內閱讀 ${internal} 話`);
  for (const t of outTitles.filter((x) => x.lines.length > 1).slice(0, 12)) {
    log(`  ⇄ ${t.title}：${t.lines.map((l) => l.sourceName).join(' + ')}（${t.chapters.length} 話）`);
  }
  log(`→ ${path.relative(ROOT, OUT)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
