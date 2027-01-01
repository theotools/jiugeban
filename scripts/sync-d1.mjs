#!/usr/bin/env node
/**
 * 將 canonical library.json 寫入 Cloudflare D1（source/title/chapter/page_cache）
 *
 * 用法：
 *   node scripts/sync-d1.mjs            # 寫 remote（需要 wrangler login / CLOUDFLARE_API_TOKEN）
 *   node scripts/sync-d1.mjs --local    # 寫本機 wrangler D1（.wrangler/state）
 *
 * 重要：title.mode / hidden / epoch 由 admin 控制，ON CONFLICT 時唔會覆蓋，
 *       所以 L0 下架之後再 sync 都唔會自動升返 L1/L2（crawler exclusion）。
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const LIB = path.join(ROOT, 'src', 'data', 'generated', 'library.json');
const TMP_DIR = path.join(ROOT, '.wrangler', 'tmp');
const SQL_FILE = path.join(TMP_DIR, 'sync-d1.sql');
const DB_NAME = 'jiugeban';

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .filter((a) => a.startsWith('--'))
    .map((a) => {
      const [k, v] = a.replace(/^--/, '').split('=');
      return [k, v ?? 'true'];
    }),
);
const LOCAL = Boolean(args.local);
const DB = typeof args.db === 'string' ? args.db : DB_NAME;

const log = (m) => console.log(`[d1] ${m}`);

const SOURCE_BASE = {
  zaimanhua: ['再漫畫', 'https://www.zaimanhua.com/'],
  copymanga: ['拷貝漫畫', 'https://www.mangacopy.com/'],
  mangabz: ['Mangabz', 'https://mangabz.com/'],
  manhuagui: ['看漫畫', 'https://www.manhuagui.com/'],
  manhuaren: ['漫畫人', 'https://www.manhuaren.com/'],
  baozimh: ['包子漫畫', 'https://baozimh.org/'],
  '8comic': ['8comic 無限動漫', 'https://www.8comic.com/'],
  komiic: ['Komiic', 'https://komiic.com/'],
  dm5: ['動漫屋 DM5', 'https://www.dm5.com/'],
  cycomic: ['次元漫畫', 'https://2cycomic.com/'],
  dongmanla: ['動漫啦', 'https://www.dongman.la/'],
  ykmh: ['優酷漫畫', 'https://www.ykmh.net/'],
};

function q(v) {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  return `'${String(v).replace(/'/g, "''")}'`;
}

function json(v) {
  return q(JSON.stringify(v ?? []));
}

function statusOf(s) {
  return ['ongoing', 'completed', 'oneshot', 'unknown'].includes(s) ? s : 'unknown';
}

function modeOf(m) {
  return ['L0', 'L1', 'L2', 'L3'].includes(m) ? m : 'L1';
}

async function main() {
  if (!existsSync(LIB)) {
    console.error(`[d1] 搵唔到 ${path.relative(ROOT, LIB)} — 先跑 npm run library`);
    process.exit(1);
  }
  const lib = JSON.parse(await readFile(LIB, 'utf8'));
  const titles = Array.isArray(lib.titles) ? lib.titles : [];
  const now = Math.floor(Date.now() / 1000);
  const lines = [];
  lines.push('PRAGMA foreign_keys = ON;');

  for (const [key, [name, base]] of Object.entries(SOURCE_BASE)) {
    lines.push(
      `INSERT INTO source (key, name, base_url) VALUES (${q(key)}, ${q(name)}, ${q(base)}) ON CONFLICT(key) DO UPDATE SET name = excluded.name, base_url = excluded.base_url;`,
    );
  }

  let chapterCount = 0;
  let pageRows = 0;
  const pageCacheValues = [];
  for (const t of titles) {
    const linesJson = Array.isArray(t.lines) ? t.lines : [];
    const internal = (t.chapters ?? []).reduce(
      (n, c) => n + (c.pages?.length ? 1 : 0) + (c.alt ?? []).filter((a) => a.pages?.length).length,
      0,
    );
    const ageRating = ['general', 'r15', 'r18'].includes(t.ageRating) ? t.ageRating : 'general';
    const values = [
      q(t.id),
      q(t.slug),
      q(t.source),
      q(t.externalId ?? ''),
      q(t.externalKey ?? ''),
      q(t.title ?? ''),
      q(t.titleHans ?? t.title ?? ''),
      json(t.aliases ?? []),
      q(t.author ?? ''),
      q(t.authorHans ?? t.author ?? ''),
      q(statusOf(t.status)),
      q(t.statusLabel ?? ''),
      json(t.tags ?? []),
      json(t.tagsHans ?? []),
      q(t.description ?? ''),
      q(t.descriptionHans ?? t.description ?? ''),
      q(t.coverUrl ?? ''),
      q(t.sourceUrl ?? ''),
      q(modeOf(t.mode)),
      t.hidden ? 1 : 0,
      1, // epoch（新 row 預設 1；現有 row 由 admin 控制，conflict 時保留）
      Number(t.hot ?? 0) || 0,
      linesJson.length,
      q(t.lastUpdatedAt ?? null),
      q(t.latestChapter ?? null),
      Number(t.syncedAt ?? now) || now,
      json(linesJson),
      internal,
      q(ageRating),
      q('auto'),
      now,
    ];
    lines.push(
      `INSERT INTO title (id, slug, source, external_id, external_key, title_hant, title_hans, aliases, author_hant, author_hans, status, status_label, tags_hant, tags_hans, description_hant, description_hans, cover_url, source_url, mode, hidden, epoch, hot, priority, last_updated_at, latest_chapter_hant, synced_at, lines_json, internal_chapters, age_rating, age_rating_source, updated_at) VALUES (${values.join(', ')}) ` +
        `ON CONFLICT(id) DO UPDATE SET slug = excluded.slug, source = excluded.source, external_id = excluded.external_id, external_key = excluded.external_key, title_hant = excluded.title_hant, title_hans = excluded.title_hans, aliases = excluded.aliases, author_hant = excluded.author_hant, author_hans = excluded.author_hans, status = excluded.status, status_label = excluded.status_label, tags_hant = excluded.tags_hant, tags_hans = excluded.tags_hans, description_hant = excluded.description_hant, description_hans = excluded.description_hans, cover_url = excluded.cover_url, source_url = excluded.source_url, hot = excluded.hot, priority = excluded.priority, last_updated_at = excluded.last_updated_at, latest_chapter_hant = excluded.latest_chapter_hant, synced_at = excluded.synced_at, lines_json = excluded.lines_json, internal_chapters = excluded.internal_chapters, age_rating = CASE WHEN title.age_rating_source = 'manual' THEN title.age_rating ELSE excluded.age_rating END, age_rating_source = CASE WHEN title.age_rating_source = 'manual' THEN title.age_rating_source ELSE excluded.age_rating_source END, updated_at = excluded.updated_at;`,
    );

    const titleChapterIds = [];
    for (const c of t.chapters ?? []) {
      const canonicalId = c.id;
      const variants = [c, ...(c.alt ?? [])];
      for (let vi = 0; vi < variants.length; vi++) {
        const variant = variants[vi];
        const isAlt = vi === 0 ? 0 : 1;
        titleChapterIds.push(variant.id);
        const pageUrls = (variant.pages ?? []).map((p) => (typeof p === 'string' ? p : p?.url)).filter(Boolean);
        const pageCount = pageUrls.length;
        const hasPages = pageCount > 0 ? 1 : 0;
        const uniqueChapterId = variant.sourceTitleId === t.id ? (variant.sourceChapterId ?? '') : variant.id;
        const actualChapterId = variant.sourceChapterId ?? '';
        const cvalues = [
          q(variant.id),
          q(t.id),
          q(uniqueChapterId),
          q(variant.title ?? ''),
          q(variant.titleHans ?? variant.title ?? ''),
          Number(variant.order ?? 0) || 0,
          q(variant.publishedAt ?? null),
          pageCount,
          hasPages,
          q(variant.expiresAt ?? null),
          q(variant.sourceUrl ?? ''),
          q(hasPages ? now : null),
          now,
          q(variant.source ?? t.source),
          q(variant.sourceExternalKey ?? t.externalKey ?? ''),
          q(variant.sourceExternalId ?? t.externalId ?? ''),
          q(JSON.stringify(pageUrls)),
          q(actualChapterId),
          isAlt,
          q(canonicalId),
        ];
        lines.push(
          `INSERT INTO chapter (id, title_id, source_chapter_id, title_hant, title_hans, ord, published_at, page_count, has_pages, expires_at, source_url, fetched_at, updated_at, source, source_external_key, source_external_id, pages_json, actual_source_chapter_id, is_alt, canonical_chapter_id) VALUES (${cvalues.join(', ')}) ` +
            `ON CONFLICT(id) DO UPDATE SET title_id = excluded.title_id, source_chapter_id = excluded.source_chapter_id, title_hant = excluded.title_hant, title_hans = excluded.title_hans, ord = excluded.ord, published_at = excluded.published_at, page_count = excluded.page_count, has_pages = excluded.has_pages, expires_at = excluded.expires_at, source_url = excluded.source_url, fetched_at = COALESCE(excluded.fetched_at, chapter.fetched_at), updated_at = excluded.updated_at, source = excluded.source, source_external_key = excluded.source_external_key, source_external_id = excluded.source_external_id, pages_json = excluded.pages_json, actual_source_chapter_id = excluded.actual_source_chapter_id, is_alt = excluded.is_alt, canonical_chapter_id = excluded.canonical_chapter_id;`,
        );
        chapterCount += 1;

        if (hasPages) {
          for (let idx = 0; idx < pageCount; idx++) {
            const r2Key = `img/${variant.source}/${variant.sourceExternalKey}/${variant.sourceExternalId}/${variant.sourceChapterId}/${idx}-1.webp`;
            pageCacheValues.push(
              `(${q(variant.id)}, ${idx}, ${q(r2Key)}, 'image/jpeg', 1, ${q(variant.expiresAt ?? null)})`,
            );
            pageRows += 1;
          }
        }
      }
    }
    // 清走因章節配對／跨源合併而被移除嘅舊 duplicate rows（先清 page_cache 再清 chapter，避免 FK 問題）
    if (titleChapterIds.length > 0) {
      const keep = titleChapterIds.map((id) => q(id)).join(', ');
      lines.push(
        `DELETE FROM page_cache WHERE chapter_id IN (SELECT id FROM chapter WHERE title_id = ${q(t.id)} AND id NOT IN (${keep}));`,
      );
      lines.push(`DELETE FROM chapter WHERE title_id = ${q(t.id)} AND id NOT IN (${keep});`);
    }
  }

  // 清走 library 已經冇咗嘅 stale titles／chapters／page_cache（例如 discovery 輪替或舊 sync 留低）
  const keepTitleIds = titles.map((t) => q(t.id)).join(', ');
  if (keepTitleIds) {
    lines.push(
      `DELETE FROM page_cache WHERE chapter_id IN (SELECT id FROM chapter WHERE title_id NOT IN (${keepTitleIds}));`,
    );
    lines.push(`DELETE FROM chapter WHERE title_id NOT IN (${keepTitleIds});`);
    lines.push(`DELETE FROM title WHERE id NOT IN (${keepTitleIds});`);
  }

  // page_cache ledger 用 multi-row batch，避免 40 萬條 INSERT 令 wrangler D1 execute 太慢
  for (let i = 0; i < pageCacheValues.length; i += 200) {
    const chunk = pageCacheValues.slice(i, i + 200);
    lines.push(
      `INSERT OR IGNORE INTO page_cache (chapter_id, idx, r2_key, content_type, epoch, expires_at) VALUES ${chunk.join(', ')};`,
    );
  }

  const stats = {
    titles: titles.length,
    chapters: chapterCount,
    pageRows,
    local: LOCAL,
    generatedAt: lib.generatedAt ?? null,
  };
  lines.push(
    `INSERT INTO audit_log (actor, action, target, payload) VALUES ('system', 'sync.d1', ${q(path.basename(LIB))}, ${q(JSON.stringify(stats))});`,
  );
  lines.push(
    `INSERT INTO crawl_run (source, status, started_at, finished_at, stats) VALUES ('sync', 'ok', ${now}, ${now}, ${q(JSON.stringify(stats))});`,
  );


  await mkdir(TMP_DIR, { recursive: true });
  await writeFile(SQL_FILE, lines.join('\n') + '\n', 'utf8');
  log(`SQL ${lines.length} 行（${titles.length} 部、${chapterCount} 章、${pageRows} 頁 cache rows）→ ${path.relative(ROOT, SQL_FILE)}`);

  const wranglerArgs = ['wrangler', 'd1', 'execute', DB, LOCAL ? '--local' : '--remote', `--file=${SQL_FILE}`];
  log(`執行：npx ${wranglerArgs.join(' ')}`);
  const r = spawnSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', wranglerArgs, {
    cwd: ROOT,
    stdio: 'inherit',
    env: process.env,
    shell: process.platform === 'win32',
  });
  if (r.status !== 0) {
    console.error(`[d1] wrangler 失敗（exit ${r.status}）`);
    process.exit(r.status ?? 1);
  }
  log(`完成：${titles.length} 部、${chapterCount} 章（${LOCAL ? 'local' : 'remote'}）`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
