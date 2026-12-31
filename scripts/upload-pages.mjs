#!/usr/bin/env node
/**
 * 將「已抓內頁」章節嘅 page list 上傳到 R2（pages/{source}/{key}/{comicId}/{chapterId}.json）
 *
 * 點解要：copymanga 嘅 chapter 頁對 Cloudflare Worker egress 會回 "error"（5 bytes），
 * Worker 解析唔到 cct/contentKey；所以 sync 時已知嘅頁面清單要預先放入 R2，
 * 圖片代理 cache miss 時先讀 R2 page list，再去 CDN 抓圖。
 * （D1 pages_json 有 fallback；R2 page list 主要係 copymanga / baozimh / manhuaren。）
 *
 * 用法：
 *   node scripts/upload-pages.mjs [--source=copymanga|baozimh|manhuaren|all|a,b]
 *                                 [--changed] [--concurrency=8]
 *   --changed：只上傳同 git HEAD 嘅 library.json 相比有新增／改動 pages 嘅章節
 * 需要 CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID 或本機 `wrangler login`；預設上傳到 remote bucket。
 */

import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const LIB = path.join(ROOT, 'src', 'data', 'generated', 'library.json');
const WRANGLER = path.join(ROOT, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const BUCKET = 'jiugeban-images';

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .filter((a) => a.startsWith('--'))
    .map((a) => {
      const [k, v] = a.replace(/^--/, '').split('=');
      return [k, v ?? 'true'];
    }),
);
const SOURCE = String(args.source ?? 'all');
const SOURCES = SOURCE === 'all' ? null : new Set(SOURCE.split(',').map((s) => s.trim()).filter(Boolean));
const ONLY_CHANGED = args.changed === 'true';
const CONCURRENCY = Math.max(1, Math.min(24, Number(args.concurrency ?? 8) || 8));

function jobsFromLibrary(lib) {
  /** @type {{ key: string, urls: string[], label: string, source: string }[]} */
  const jobs = [];
  for (const t of lib.titles ?? []) {
    for (const c of t.chapters ?? []) {
      for (const v of [c, ...(c.alt ?? [])]) {
        if (SOURCES && !SOURCES.has(v.source)) continue;
        if (!Array.isArray(v.pages) || v.pages.length === 0) continue;
        const key = `pages/${v.source}/${v.sourceExternalKey}/${v.sourceExternalId}/${v.sourceChapterId}.json`;
        jobs.push({
          key,
          source: v.source,
          urls: v.pages.map((p) => p.url),
          label: `${t.title} · ${v.title}（${v.pages.length} 頁）`,
        });
      }
    }
  }
  // 同一章節可能出現多次（primary + alt），用 key dedupe
  return [...new Map(jobs.map((j) => [j.key, j])).values()];
}

function oldJobsFromHead() {
  try {
    const raw = execFileSync('git', ['show', 'HEAD:src/data/generated/library.json'], {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 512 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const oldLib = JSON.parse(raw);
    const map = new Map();
    for (const t of oldLib.titles ?? []) {
      for (const c of t.chapters ?? []) {
        for (const v of [c, ...(c.alt ?? [])]) {
          if (!Array.isArray(v.pages) || v.pages.length === 0) continue;
          const key = `pages/${v.source}/${v.sourceExternalKey}/${v.sourceExternalId}/${v.sourceChapterId}.json`;
          map.set(key, JSON.stringify(v.pages.map((p) => p.url)));
        }
      }
    }
    return map;
  } catch {
    return null;
  }
}

async function putObject(job, file) {
  let lastErr;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      await execFileAsync(
        process.execPath,
        [WRANGLER, 'r2', 'object', 'put', `${BUCKET}/${job.key}`, '--file', file, '--content-type', 'application/json', '--remote', '--force'],
        {
          cwd: ROOT,
          maxBuffer: 4 * 1024 * 1024,
          env: { ...process.env, WRANGLER_HIDE_BANNER: 'true', CI: '1' },
        },
      );
      return;
    } catch (err) {
      lastErr = err;
      if (attempt < 2) await new Promise((r) => setTimeout(r, 500 * attempt));
    }
  }
  throw lastErr;
}

async function main() {
  if (!existsSync(LIB)) {
    console.error('未有 library.json，先 build-library');
    process.exit(1);
  }
  const lib = JSON.parse(await readFile(LIB, 'utf8'));
  let jobs = jobsFromLibrary(lib);

  if (ONLY_CHANGED) {
    const oldMap = oldJobsFromHead();
    if (oldMap) {
      jobs = jobs.filter((j) => oldMap.get(j.key) !== JSON.stringify(j.urls));
    }
  }
  console.log(`[pages] 準備上傳 ${jobs.length} 個章節 page list → ${BUCKET}（source=${SOURCE}，changed=${ONLY_CHANGED}，concurrency=${CONCURRENCY}）`);
  if (jobs.length === 0) return;

  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'jgb-pages-'));
  let next = 0;
  let ok = 0;
  let done = 0;
  const failures = [];
  try {
    async function worker() {
      while (true) {
        const i = next;
        next += 1;
        if (i >= jobs.length) return;
        const job = jobs[i];
        const file = path.join(tmpDir, `${i}.json`);
        try {
          await writeFile(file, JSON.stringify({ urls: job.urls, savedAt: Math.floor(Date.now() / 1000), expiresAt: null }), 'utf8');
          await putObject(job, file);
          ok += 1;
        } catch (err) {
          const stderr = err && typeof err === 'object' && 'stderr' in err ? String(err.stderr) : String(err);
          const msg = `${job.label}: ${stderr.split('\n').filter(Boolean).slice(-2).join(' | ')}`;
          failures.push(msg);
          console.error(`  ✗ ${msg}`);
        } finally {
          await rm(file, { force: true });
          done += 1;
          if (done % 100 === 0 || done === jobs.length) console.log(`  … ${done}/${jobs.length}（ok ${ok}，fail ${failures.length}）`);
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, jobs.length) }, () => worker()));
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
  console.log(`[pages] 完成：${ok}/${jobs.length} 上傳成功`);
  if (ok !== jobs.length) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
