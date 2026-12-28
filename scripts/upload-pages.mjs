#!/usr/bin/env node
/**
 * 將「已抓內頁」章節嘅 page list 上傳到 R2（pages/{source}/{key}/{comicId}/{chapterId}.json）
 *
 * 點解要：copymanga 嘅 chapter 頁對 Cloudflare Worker egress 會回 "error"（5 bytes），
 * Worker 解析唔到 cct/contentKey；所以 sync 時已知嘅頁面清單要預先放入 R2，
 * 圖片代理 cache miss 時先讀 R2 page list，再去 CDN 抓圖。
 *
 * 用法：node scripts/upload-pages.mjs [--source=copymanga|baozimh|manhuaren|all]
 * 需要本機 `wrangler login`（或 CLOUDFLARE_API_TOKEN）；預設上傳到 remote bucket。
 */

import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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

async function main() {
  if (!existsSync(LIB)) {
    console.error('未有 library.json，先 build-library');
    process.exit(1);
  }
  const lib = JSON.parse(await readFile(LIB, 'utf8'));
  /** @type {{ key: string, urls: string[], label: string }[]} */
  const jobs = [];
  for (const t of lib.titles) {
    for (const c of t.chapters) {
      for (const v of [c, ...(c.alt ?? [])]) {
        if (SOURCE !== 'all' && v.source !== SOURCE) continue;
        if (!Array.isArray(v.pages) || v.pages.length === 0) continue;
        const key = `pages/${v.source}/${v.sourceExternalKey}/${v.sourceExternalId}/${v.sourceChapterId}.json`;
        jobs.push({
          key,
          urls: v.pages.map((p) => p.url),
          label: `${t.title} · ${v.title}（${v.pages.length} 頁）`,
        });
      }
    }
  }
  // 同一章節可能出現多次（primary + alt），用 key dedupe
  const unique = [...new Map(jobs.map((j) => [j.key, j])).values()];
  console.log(`[pages] 準備上傳 ${unique.length} 個章節 page list → ${BUCKET}`);
  if (unique.length === 0) return;

  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'jgb-pages-'));
  let ok = 0;
  try {
    for (const [i, job] of unique.entries()) {
      const file = path.join(tmpDir, `${i}.json`);
      await writeFile(file, JSON.stringify({ urls: job.urls, savedAt: Math.floor(Date.now() / 1000), expiresAt: null }), 'utf8');
      try {
        execFileSync(
          process.execPath,
          [WRANGLER, 'r2', 'object', 'put', `${BUCKET}/${job.key}`, '--file', file, '--content-type', 'application/json', '--remote', '--force'],
          { cwd: ROOT, stdio: 'pipe', env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' } },
        );
        ok += 1;
        console.log(`  ✓ ${i + 1}/${unique.length} ${job.label}`);
      } catch (err) {
        const stderr = err && typeof err === 'object' && 'stderr' in err ? String(err.stderr) : String(err);
        console.error(`  ✗ ${job.label}: ${stderr.split('\n').filter(Boolean).slice(-2).join(' | ')}`);
      }
    }
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
  console.log(`[pages] 完成：${ok}/${unique.length} 上傳成功`);
  if (ok !== unique.length) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
