#!/usr/bin/env node
/**
 * Expo Push sender（追漫新話通知發送器）
 *
 * 用法：
 *   node scripts/send-push.mjs [--local] [--dry-run] [--base=<prev-ref>]
 *
 * 1. 讀 D1 user_push_token 取得已登記 Expo push tokens（預設 remote，--local 用本機）
 * 2. 對比目前 library.json 同 git base（預設 HEAD~1）嘅最新章節，搵有更新嘅作品
 * 3. 經 Expo Push API 分批發送（每批 100）；未有 token 或冇更新就 no-op
 */
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const LIB = path.join(ROOT, 'src', 'data', 'generated', 'library.json');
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
const DRY = Boolean(args['dry-run']);
const BASE = String(args.base ?? 'HEAD~1');
const log = (m) => console.log(`[push] ${m}`);

async function readTokens() {
  const out = execFileSync(
    process.execPath,
    [WRANGLER, 'd1', 'execute', DB, LOCAL ? '--local' : '--remote', '--json', '--command', 'SELECT token, platform FROM user_push_token LIMIT 5000'],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' } },
  );
  const data = JSON.parse(out.slice(out.indexOf('[')));
  return (data?.[0]?.results ?? []).map((r) => r.token).filter((t) => typeof t === 'string' && /^Expo(nent)?Token/.test(t));
}

async function readPrevLibrary() {
  try {
    const raw = execFileSync('git', ['show', `${BASE}:src/data/generated/library.json`], {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 512 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function main() {
  if (!existsSync(LIB)) {
    log('library.json missing，跳過');
    return;
  }
  const lib = JSON.parse(await readFile(LIB, 'utf8'));
  const prev = await readPrevLibrary();
  if (!prev) {
    log(`搵唔到對比基準 ${BASE}，跳過`);
    return;
  }
  const prevBySlug = new Map((prev.titles ?? []).map((t) => [t.slug, t]));
  const changed = [];
  for (const t of lib.titles ?? []) {
    const old = prevBySlug.get(t.slug);
    if (!old) continue;
    const latest = t.latestChapter ?? '';
    if (latest && latest !== (old.latestChapter ?? '')) {
      changed.push({ slug: t.slug, title: t.title, latest });
    }
  }
  if (changed.length === 0) {
    log('冇新章節變化，跳過');
    return;
  }
  log(`有更新作品 ${changed.length} 部（例如 ${changed.slice(0, 3).map((c) => c.title).join('、')}）`);

  const tokens = await readTokens();
  log(`已登記 push tokens：${tokens.length}`);
  if (tokens.length === 0) return;
  if (DRY) {
    log(`dry-run：會發 ${Math.min(changed.length, 3)} 條通知俾 ${tokens.length} 個 token`);
    return;
  }

  const messages = [];
  const titles = changed.slice(0, 3);
  for (const t of titles) {
    for (const to of tokens) {
      messages.push({
        to,
        sound: 'default',
        title: '九格半 9½ · 追漫更新',
        body: `《${t.title}》更新：${t.latest}`,
        data: { slug: t.slug },
      });
    }
  }
  let sent = 0;
  for (let i = 0; i < messages.length; i += 100) {
    const batch = messages.slice(i, i + 100);
    const res = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(batch),
      signal: AbortSignal.timeout(20000),
    });
    if (res.ok) sent += batch.length;
    else log(`Expo push HTTP ${res.status}`);
  }
  log(`已發送 ${sent}/${messages.length} 條 Expo push`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
