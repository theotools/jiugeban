#!/usr/bin/env node
/**
 * Production 圖片健康探測＋自動記錄 D1 chapter/source health。
 *
 * 用法：
 *   node scripts/repair-pages.mjs [--base=https://jiugeban.pages.dev] [--limit=24] [--local] [--sources=manhuaren,baozimh]
 *
 * 會經 production `/i/.../0` 抽樣檢查有 pages 章節第一頁，將 ok/failed 寫入 D1 chapter.health_* 同 source_health；
 * repair workflow 會先跑 crawl-pages refresh，再跑呢個 script。
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const LIB = path.join(ROOT, 'src', 'data', 'generated', 'library.json');
const TMP_DIR = path.join(ROOT, '.wrangler', 'tmp');
const SQL_FILE = path.join(TMP_DIR, 'repair-health.sql');
const WRANGLER = path.join(ROOT, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const DB = 'jiugeban';

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .filter((a) => a.startsWith('--'))
    .map((a) => {
      const [k, v] = a.replace(/^--/, '').split('=');
      return [k, v ?? 'true'];
    }),
);
const BASE = String(args.base ?? 'https://jiugeban.pages.dev').replace(/\/$/, '');
const LIMIT = Math.max(1, Number(args.limit ?? 24) || 24);
const LOCAL = Boolean(args.local);
const SOURCES = args.sources ? new Set(String(args.sources).split(',').map((s) => s.trim()).filter(Boolean)) : null;
const q = (v) => `'${String(v).replace(/'/g, "''")}'`;

function collectSamples(lib) {
  const all = [];
  for (const t of lib.titles ?? []) {
    for (const c of t.chapters ?? []) {
      for (const v of [c, ...(c.alt ?? [])]) {
        if (!Array.isArray(v.pages) || v.pages.length === 0) continue;
        if (SOURCES && !SOURCES.has(v.source)) continue;
        all.push({
          titleId: t.id,
          chapterId: v.id,
          source: v.source,
          url: `${BASE}/i/${v.source}/${encodeURIComponent(v.sourceExternalKey)}/${encodeURIComponent(v.sourceExternalId)}/${encodeURIComponent(v.sourceChapterId)}/0`,
        });
      }
    }
  }
  if (all.length <= LIMIT) return all;
  const step = all.length / LIMIT;
  return Array.from({ length: LIMIT }, (_, i) => all[Math.floor(i * step)]).filter(Boolean);
}

async function main() {
  if (!existsSync(LIB)) {
    console.error('library.json missing');
    process.exit(1);
  }
  const lib = JSON.parse(await readFile(LIB, 'utf8'));
  const samples = collectSamples(lib);
  const bySource = new Map();
  const sampleResults = [];
  for (const s of samples) {
    if (!bySource.has(s.source)) bySource.set(s.source, { ok: 0, fail: 0, errors: [] });
    const stat = bySource.get(s.source);
    try {
      const started = Date.now();
      const res = await fetch(s.url, { headers: { accept: 'image/*' }, signal: AbortSignal.timeout(30000) });
      const type = res.headers.get('content-type') ?? '';
      const ms = Date.now() - started;
      const ok = res.ok && /^image\//i.test(type);
      if (ok) stat.ok += 1;
      else {
        stat.fail += 1;
        stat.errors.push(`${s.chapterId} HTTP ${res.status} ${ms}ms`);
      }
      sampleResults.push({ ...s, ok });
    } catch (err) {
      stat.fail += 1;
      stat.errors.push(`${s.chapterId} ${err instanceof Error ? err.message : String(err)}`);
      sampleResults.push({ ...s, ok: false });
    }
  }

  const lines = [];
  const failedIds = [];
  for (const [source, stat] of bySource.entries()) {
    const err = stat.errors.slice(0, 5).join(' | ');
    lines.push(
      `INSERT INTO source_health (source, last_ok_at, last_fail_at, success_count, fail_count, last_error, updated_at) VALUES (${q(source)}, ${stat.ok > 0 ? 'unixepoch()' : 'NULL'}, ${stat.fail > 0 ? 'unixepoch()' : 'NULL'}, ${stat.ok}, ${stat.fail}, ${q(err)}, unixepoch()) ` +
        `ON CONFLICT(source) DO UPDATE SET last_ok_at = CASE WHEN excluded.success_count > 0 THEN unixepoch() ELSE source_health.last_ok_at END, last_fail_at = CASE WHEN excluded.fail_count > 0 THEN unixepoch() ELSE source_health.last_fail_at END, success_count = source_health.success_count + excluded.success_count, fail_count = source_health.fail_count + excluded.fail_count, last_error = CASE WHEN excluded.fail_count > 0 THEN excluded.last_error ELSE source_health.last_error END, updated_at = unixepoch();`,
    );
  }
  for (const r of sampleResults) {
    if (r.ok) {
      lines.push(
        `UPDATE chapter SET health_status = 'ok', last_ok_at = unixepoch(), failure_count = 0, next_check_at = unixepoch() + 21600 WHERE id = ${q(r.chapterId)};`,
      );
    } else {
      failedIds.push(r.chapterId);
      lines.push(
        `UPDATE chapter SET health_status = 'failed', failure_count = failure_count + 1, next_check_at = unixepoch() + 3600 WHERE id = ${q(r.chapterId)};`,
      );
    }
  }
  if (lines.length === 0) return;

  await mkdir(TMP_DIR, { recursive: true });
  await writeFile(SQL_FILE, lines.join('\n') + '\n', 'utf8');
  if (args['dry-run']) {
    console.log(`[repair] dry-run：${samples.length} samples，${failedIds.length} failed`);
  } else {
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      try {
        execFileSync(process.execPath, [WRANGLER, 'd1', 'execute', DB, LOCAL ? '--local' : '--remote', '--file', SQL_FILE], {
          cwd: ROOT,
          encoding: 'utf8',
          maxBuffer: 16 * 1024 * 1024,
          env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' },
        });
        break;
      } catch (err) {
        const text = `${err?.stdout ?? ''}\n${err?.stderr ?? ''}\n${err?.message ?? ''}`;
        if (attempt === 5 || !/long-running import|another import|timeout/i.test(text)) throw err;
        await new Promise((r) => setTimeout(r, 8000 * attempt));
      }
    }
  }
  const summary = {};
  for (const [source, stat] of bySource.entries()) summary[source] = { ok: stat.ok, fail: stat.fail };
  console.log(`[repair] 探測 ${samples.length} 章節；failed ${failedIds.length}；sources=${JSON.stringify(summary)}`);
  if (failedIds.length) console.log(`[repair] failed samples: ${failedIds.slice(0, 12).join(', ')}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
