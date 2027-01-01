#!/usr/bin/env node
/**
 * 處理 D1 title_request pending 要求：呼叫 sync-targets.mjs 加入作品，再標記 done/failed。
 * 用法：node scripts/process-title-requests.mjs [--local] [--limit=10]
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const TMP_DIR = path.join(ROOT, '.wrangler', 'tmp');
const SQL_FILE = path.join(TMP_DIR, 'title-requests.sql');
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
const LIMIT = Math.max(1, Number(args.limit ?? 10) || 10);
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

async function main() {
  await mkdir(TMP_DIR, { recursive: true });
  const out = runWrangler(
    ['d1', 'execute', DB, LOCAL ? '--local' : '--remote', '--json', '--command', `SELECT id, keyword, source, external_key FROM title_request WHERE status = 'pending' ORDER BY id LIMIT ${LIMIT}`],
    32 * 1024 * 1024,
  );
  const data = JSON.parse(out.slice(out.indexOf('[')));
  const rows = data?.[0]?.results ?? [];
  if (rows.length === 0) {
    console.log('[requests] 冇 pending 要求');
    return;
  }
  const targets = rows
    .filter((r) => r.source && r.external_key)
    .map((r) => `${r.source}:${r.external_key}`);
  const keywords = rows.filter((r) => r.keyword && !(r.source && r.external_key)).map((r) => r.keyword);
  const targetArgs = [`scripts/sync-targets.mjs`, `--chapters-per-title=2`];
  if (targets.length) targetArgs.push(`--targets=${targets.join(',')}`);
  if (keywords.length) targetArgs.push(`--keywords=${keywords.join(',')}`);

  let ok = false;
  try {
    execFileSync(process.execPath, targetArgs, { cwd: ROOT, stdio: 'inherit' });
    ok = true;
  } catch (err) {
    console.error('[requests] sync-targets 失敗', err instanceof Error ? err.message : String(err));
  }
  const ids = rows.map((r) => Number(r.id)).filter(Boolean).join(', ');
  if (ids) {
    const sql = `UPDATE title_request SET status = ${q(ok ? 'done' : 'failed')}, error = ${q(ok ? '' : 'sync-targets failed')}, updated_at = unixepoch() WHERE id IN (${ids});`;
    await writeFile(SQL_FILE, sql + '\n', 'utf8');
    runWrangler(['d1', 'execute', DB, LOCAL ? '--local' : '--remote', '--file', SQL_FILE]);
  }
  console.log(`[requests] 已處理 ${rows.length} 個要求（${ok ? 'done' : 'failed'}）`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
