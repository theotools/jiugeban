#!/usr/bin/env node
/**
 * L3 permanent archive：將熱門作品指定章節全部圖片經 /i/...?archive=1 寫入 R2 l3/ 永久層，
 * 並記錄 D1 l3_archive manifest（分批小量，定時 incremental）。
 *
 * 用法：node scripts/l3-archive.mjs [--base=https://jiugeban.pages.dev] [--limit-titles=8] [--max-chapters=2] [--local]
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
const SQL_FILE = path.join(TMP_DIR, 'l3-archive.sql');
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
const LIMIT_TITLES = Math.max(1, Number(args['limit-titles'] ?? 8) || 8);
const MAX_CHAPTERS = Math.max(1, Number(args['max-chapters'] ?? 2) || 2);
const LOCAL = Boolean(args.local);
const q = (v) => `'${String(v).replace(/'/g, "''")}'`;
const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function runWrangler(wargs, maxBuffer = 16 * 1024 * 1024) {
  let lastErr;
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    try {
      return execFileSync(process.execPath, [WRANGLER, ...wargs], {
        cwd: ROOT,
        encoding: 'utf8',
        maxBuffer,
        env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' },
      });
    } catch (err) {
      lastErr = err;
      const text = `${err?.stdout ?? ''}\n${err?.stderr ?? ''}\n${err?.message ?? ''}`;
      if (!/long-running import|another import|timeout/i.test(text) || attempt === 5) throw err;
      sleepSync(8000 * attempt);
    }
  }
  throw lastErr;
}

async function archivedSet() {
  try {
    const out = runWrangler(
      ['d1', 'execute', DB, LOCAL ? '--local' : '--remote', '--json', '--command', 'SELECT chapter_id FROM l3_archive WHERE status = \'done\' LIMIT 5000'],
      32 * 1024 * 1024,
    );
    return new Set(JSON.parse(out.slice(out.indexOf('[')))?.[0]?.results?.map((r) => r.chapter_id) ?? []);
  } catch {
    return new Set();
  }
}

async function main() {
  if (!existsSync(LIB)) return;
  const lib = JSON.parse(await readFile(LIB, 'utf8'));
  const done = await archivedSet();
  const rows = [];
  let requests = 0;
  let ok = 0;
  for (const t of lib.titles ?? []) {
    if (rows.length >= LIMIT_TITLES * MAX_CHAPTERS) break;
    if (!(t.chapters ?? []).length) continue;
    let archivedForTitle = 0;
    for (const c of t.chapters) {
      if (archivedForTitle >= MAX_CHAPTERS) break;
      const variants = [c, ...(c.alt ?? [])];
      const best = variants.find((v) => Array.isArray(v.pages) && v.pages.length > 0);
      if (!best) continue;
      if (done.has(best.id)) continue;
      // Quick probe first page with archive=1，成功才批量存其餘頁
      const baseUrl = `${BASE}/i/${best.source}/${encodeURIComponent(best.sourceExternalKey)}/${encodeURIComponent(best.sourceExternalId)}/${encodeURIComponent(best.sourceChapterId)}`;
      let chapterOk = true;
      for (let i = 0; i < best.pages.length; i += 1) {
        requests += 1;
        try {
          const res = await fetch(`${baseUrl}/${i}?archive=1`, { headers: { accept: 'image/*' }, signal: AbortSignal.timeout(30000) });
          if (!res.ok) {
            chapterOk = false;
            break;
          }
          ok += 1;
        } catch {
          chapterOk = false;
          break;
        }
      }
      if (chapterOk) {
        rows.push({ chapterId: best.id, titleId: t.id, source: best.source, pages: best.pages.length });
        archivedForTitle += 1;
      }
    }
  }
  if (rows.length === 0) {
    console.log('[l3] 冇新章節需要 archive');
    return;
  }
  const lines = rows.map(
    (r) =>
      `INSERT INTO l3_archive (chapter_id, title_id, source, page_count, status, archived_at) VALUES (${q(r.chapterId)}, ${q(r.titleId)}, ${q(r.source)}, ${r.pages}, 'done', unixepoch()) ON CONFLICT(chapter_id) DO UPDATE SET page_count = excluded.page_count, status = 'done', archived_at = unixepoch();`,
  );
  await mkdir(TMP_DIR, { recursive: true });
  await writeFile(SQL_FILE, lines.join('\n') + '\n', 'utf8');
  if (!args['dry-run']) {
    runWrangler(['d1', 'execute', DB, LOCAL ? '--local' : '--remote', '--file', SQL_FILE]);
  }
  console.log(`[l3] archived ${rows.length} chapters（${ok}/${requests} images OK）`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
