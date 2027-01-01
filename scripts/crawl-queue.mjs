#!/usr/bin/env node
/**
 * crawl_job 隊列工具（D1 crawl_job table）
 *
 * 用法：
 *   node scripts/crawl-queue.mjs --enqueue --source=manhuaren --limit=200 [--local]
 *   node scripts/crawl-queue.mjs --stats [--local]
 *   node scripts/crawl-queue.mjs --next --limit=20 [--local]
 *
 * 預設寫 remote D1（需要 CLOUDFLARE_API_TOKEN / wrangler login）；加 --local 寫本機 D1。
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const LIB = path.join(ROOT, 'src', 'data', 'generated', 'library.json');
const TMP_DIR = path.join(ROOT, '.wrangler', 'tmp');
const SQL_FILE = path.join(TMP_DIR, 'crawl-queue.sql');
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
const LOCAL = Boolean(args.local);
const SOURCE = String(args.source ?? '');
const LIMIT = Number(args.limit ?? 200);

const q = (v) => `'${String(v).replace(/'/g, "''")}'`;

const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function runWrangler(args) {
  let lastErr;
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    try {
      return execFileSync(process.execPath, [WRANGLER, ...args], {
        cwd: ROOT,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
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

function d1(sql) {
  const base = ['d1', 'execute', DB, LOCAL ? '--local' : '--remote'];
  if (sql.startsWith('SELECT') || sql.startsWith('WITH')) {
    const out = runWrangler([...base, '--json', '--command', sql]);
    return JSON.parse(out.slice(out.indexOf('[')));
  }
  const r = runWrangler([...base, '--file', SQL_FILE]);
  return [{ results: [], output: r }];
}

async function main() {
  await mkdir(TMP_DIR, { recursive: true });
  if (args.resolve) {
    if (!SOURCE) {
      console.error('--resolve requires --source=<source>');
      process.exit(1);
    }
    const status = String(args.status ?? 'done');
    if (!['done', 'failed', 'skipped'].includes(status)) {
      console.error('--resolve status must be done|failed|skipped');
      process.exit(1);
    }
    const err = String(args.error ?? '').slice(0, 300);
    const sql = `UPDATE crawl_job SET status = ${q(status)}, finished_at = unixepoch(), error = ${q(err)} WHERE source = ${q(SOURCE)} AND status IN ('queued','running');`;
    await writeFile(SQL_FILE, sql + '\n', 'utf8');
    d1(sql);
    console.log(`crawl_job: 已將 ${SOURCE} 的 queued/running 標記為 ${status}（${LOCAL ? 'local' : 'remote'}）`);
    return;
  }
  if (args.stats || (!args.enqueue && !args.next)) {
    const res = d1('SELECT status, COUNT(*) AS count FROM crawl_job GROUP BY status ORDER BY status');
    const rows = res?.[0]?.results ?? [];
    if (rows.length === 0) console.log('crawl_job: 暫無工作');
    for (const r of rows) console.log(`crawl_job ${r.status}: ${r.count}`);
    return;
  }
  if (args.next) {
    const res = d1(`SELECT id, source, title_id, chapter_id, attempts FROM crawl_job WHERE status = 'queued' ORDER BY id ASC LIMIT ${Math.max(1, LIMIT)}`);
    console.log(JSON.stringify(res?.[0]?.results ?? [], null, 2));
    return;
  }
  if (args.enqueue) {
    if (!SOURCE) {
      console.error('--enqueue requires --source=<source>');
      process.exit(1);
    }
    if (!existsSync(LIB)) {
      console.error('library.json missing; run npm run library first');
      process.exit(1);
    }
    const lib = JSON.parse(await readFile(LIB, 'utf8'));
    /** @type {{ titleId: string, chapterId: string }[]} */
    const rows = [];
    for (const t of lib.titles ?? []) {
      for (const c of t.chapters ?? []) {
        for (const v of [c, ...(c.alt ?? [])]) {
          if (v.source !== SOURCE) continue;
          if (Array.isArray(v.pages) && v.pages.length > 0) continue;
          rows.push({ titleId: t.id, chapterId: v.id });
          if (rows.length >= LIMIT) break;
        }
        if (rows.length >= LIMIT) break;
      }
      if (rows.length >= LIMIT) break;
    }
    if (rows.length === 0) {
      console.log(`crawl_job: source ${SOURCE} 冇需要排隊章節`);
      return;
    }
    const lines = rows.map(
      (r) =>
        `INSERT INTO crawl_job (source, title_id, chapter_id, status) SELECT ${q(SOURCE)}, ${q(r.titleId)}, ${q(r.chapterId)}, 'queued' WHERE NOT EXISTS (SELECT 1 FROM crawl_job WHERE chapter_id = ${q(r.chapterId)} AND status IN ('queued','running'));`,
    );
    await writeFile(SQL_FILE, lines.join('\n') + '\n', 'utf8');
    d1(lines.join('\n') + '\n');
    console.log(`crawl_job: 已排隊 ${rows.length} 個 ${SOURCE} 章節（${LOCAL ? 'local' : 'remote'}）`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
