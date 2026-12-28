#!/usr/bin/env node
/**
 * Production 只讀監控：/api/health、/lib/idx/meta.json、L2 圖片代理 sample 403／失敗率。
 *
 * 用法：
 *   node scripts/monitor.mjs --base=https://jiugeban.pages.dev --limit=20
 *   env：BASE_URL、MONITOR_LIMIT、MONITOR_403_THRESHOLD（預設 0.2）
 * 有設 TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID 會發 Telegram；失敗預設 exit 1（--no-strict 交返 0）。
 */

import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sendTelegram } from './lib/notify.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LIB = path.join(ROOT, 'src', 'data', 'generated', 'library.json');
const args = Object.fromEntries(
  process.argv
    .slice(2)
    .filter((a) => a.startsWith('--'))
    .map((a) => {
      const [k, v] = a.replace(/^--/, '').split('=');
      return [k, v ?? 'true'];
    }),
);
const BASE = String(args.base ?? process.env.BASE_URL ?? 'https://jiugeban.pages.dev').replace(/\/$/, '');
const LIMIT = Number(args.limit ?? process.env.MONITOR_LIMIT ?? 20);
const THRESHOLD = Number(args['403-threshold'] ?? process.env.MONITOR_403_THRESHOLD ?? 0.2);
const STRICT = args['no-strict'] ? false : true;

function sampleImages(lib) {
  const out = [];
  for (const t of lib.titles ?? []) {
    for (const c of t.chapters ?? []) {
      const candidates = [c, ...(c.alt ?? [])];
      for (const v of candidates) {
        if (!Array.isArray(v.pages) || v.pages.length === 0) continue;
        const idx = Math.min(0, v.pages.length - 1);
        out.push({
          title: t.title,
          source: v.source,
          url: `${BASE}/i/${v.source}/${v.sourceExternalKey}/${v.sourceExternalId}/${v.sourceChapterId}/${idx}`,
        });
      }
    }
  }
  // 平均抽樣（唔好全部集中頭幾部）
  if (out.length <= LIMIT) return out;
  const step = out.length / LIMIT;
  return Array.from({ length: LIMIT }, (_, i) => out[Math.floor(i * step)]).filter(Boolean);
}

async function main() {
  const issues = [];
  const started = Date.now();
  let health = null;
  try {
    const res = await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(15000) });
    health = await res.json().catch(() => null);
    if (!res.ok || !health?.ok) issues.push(`/api/health ${res.status}`);
  } catch (err) {
    issues.push(`/api/health error: ${err instanceof Error ? err.message : String(err)}`);
  }

  let indexMeta = null;
  try {
    const res = await fetch(`${BASE}/lib/idx/meta.json`, { signal: AbortSignal.timeout(15000), headers: { 'cache-control': 'no-cache' } });
    indexMeta = await res.json().catch(() => null);
    if (!res.ok || !indexMeta?.hash) issues.push(`/lib/idx/meta.json ${res.status}`);
  } catch (err) {
    issues.push(`/lib/idx/meta.json error: ${err instanceof Error ? err.message : String(err)}`);
  }

  if (!existsSync(LIB)) {
    issues.push('library.json missing (cannot sample /i/)');
  }
  const samples = existsSync(LIB) ? sampleImages(JSON.parse(await readFile(LIB, 'utf8'))) : [];
  let ok = 0;
  let forbidden = 0;
  let otherBad = 0;
  const failures = [];
  for (const s of samples) {
    try {
      const res = await fetch(s.url, { signal: AbortSignal.timeout(25000), headers: { accept: 'image/*' } });
      if (res.ok && /^image\//i.test(res.headers.get('content-type') ?? '')) ok += 1;
      else if (res.status === 403) {
        forbidden += 1;
        failures.push(`${res.status} ${s.source} ${s.title}`);
      } else {
        otherBad += 1;
        failures.push(`${res.status} ${s.source} ${s.title}`);
      }
    } catch (err) {
      otherBad += 1;
      failures.push(`ERR ${s.source} ${s.title}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  const total = samples.length;
  const rate403 = total ? forbidden / total : 0;
  if (total > 0 && rate403 > THRESHOLD) issues.push(`image 403 rate ${(rate403 * 100).toFixed(1)}% > ${(THRESHOLD * 100).toFixed(0)}%`);
  if (total > 0 && ok / total < 0.5) issues.push(`image healthy rate ${((ok / total) * 100).toFixed(1)}% < 50%`);

  const summary = {
    base: BASE,
    health: health?.ok ?? false,
    indexHash: indexMeta?.hash ?? null,
    indexTotal: indexMeta?.total ?? null,
    images: { total, ok, forbidden, otherBad, rate403: Number(rate403.toFixed(3)) },
    ms: Date.now() - started,
    issues,
    failures: failures.slice(0, 10),
  };
  console.log(JSON.stringify(summary, null, 2));
  if (issues.length > 0) {
    await sendTelegram(
      `⚠️ 九格半監控\n${BASE}\n${issues.map((x) => `• ${x}`).join('\n')}\n圖片：${ok}/${total} OK，403 ${forbidden}，其他失敗 ${otherBad}${failures.length ? `\n${failures.slice(0, 5).join('\n')}` : ''}`,
    );
    if (STRICT) process.exitCode = 1;
  }
}

main().catch(async (err) => {
  console.error(err);
  await sendTelegram(`⚠️ 九格半監控 crash\n${err instanceof Error ? err.message : String(err)}`);
  if (STRICT) process.exit(1);
});
