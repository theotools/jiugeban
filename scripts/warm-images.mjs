#!/usr/bin/env node
/**
 * 預熱圖片 bytes 入 R2（img/{source}/{key}/{comicId}/{chapterId}/{idx}-1.webp）
 *
 * 用途：
 *  - Komiic 匿名圖片 ticket 有每日 quota，Worker 共享 IP 容易 402/QUOTA_EXCEEDED；
 *    先由本機逐張取 ticket＋download，寫入 R2，Reader 就唔使 Worker 回源。
 *  - 其他 source 日後亦可選擇性預熱。
 *
 * 用法：
 *   node scripts/warm-images.mjs --source=komiic --chapters=kmc-1696-43706,kmc-1069-19402
 *   需要 wrangler login（remote R2）。
 */

import { execFileSync } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const WRANGLER = path.join(ROOT, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const BUCKET = 'jiugeban-images';
const TMP = path.join(ROOT, '.wrangler', 'tmp', 'warm');
const args = Object.fromEntries(
  process.argv
    .slice(2)
    .filter((a) => a.startsWith('--'))
    .map((a) => {
      const [k, v] = a.replace(/^--/, '').split('=');
      return [k, v ?? 'true'];
    }),
);
const SOURCE = String(args.source ?? 'komiic');
const CHAPTERS = String(args.chapters ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const KOMIIC_API = 'https://komiic.com/api/query';

async function gql(query, variables) {
  const res = await fetch(KOMIIC_API, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': UA,
      Origin: 'https://komiic.com',
      Referer: 'https://komiic.com/',
    },
    body: JSON.stringify({ query, variables }),
  });
  const data = await res.json();
  if (data?.errors?.length) throw new Error(data.errors[0]?.message ?? 'graphql error');
  return data.data;
}

function putR2(key, file, contentType) {
  execFileSync(
    process.execPath,
    [WRANGLER, 'r2', 'object', 'put', `${BUCKET}/${key}`, '--file', file, '--content-type', contentType, '--remote', '--force'],
    { cwd: ROOT, stdio: 'pipe', env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' } },
  );
}

async function warmKomiic() {
  const src = JSON.parse(await readFile(path.join(ROOT, 'src', 'data', 'generated', 'sources', 'komiic.json'), 'utf8'));
  const jobs = [];
  for (const t of src.titles ?? []) {
    for (const ch of t.chapters ?? []) {
      if (!ch.pages?.length) continue;
      if (CHAPTERS.length > 0 && !CHAPTERS.includes(ch.id)) continue;
      jobs.push({ title: t, ch });
    }
  }
  console.log(`[warm] Komiic 準備 ${jobs.length} 話、${jobs.reduce((n, j) => n + j.ch.pages.length, 0)} 頁`);
  await mkdir(TMP, { recursive: true });
  let ok = 0;
  let failed = 0;
  for (const { title, ch } of jobs) {
    const chapterId = String(ch.sourceChapterId);
    const imgs = await gql(
      'query imagesByChapterId($chapterId: ID!) { imagesByChapterId(chapterId: $chapterId) { kid } }',
      { chapterId },
    );
    const kids = (imgs?.imagesByChapterId ?? []).map((x) => x.kid).filter(Boolean);
    console.log(`  · ${title.title} · ${ch.title}（${kids.length} 頁）`);
    for (let idx = 0; idx < kids.length; idx++) {
      try {
        const ticket = await fetch(KOMIIC_API, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': UA,
            Origin: 'https://komiic.com',
            Referer: 'https://komiic.com/',
          },
          body: JSON.stringify({
            query: 'query getImageTicket($kid: String!) { getImageTicket(kid: $kid) { url ticket } }',
            variables: { kid: kids[idx] },
          }),
        }).then((r) => r.json());
        if (ticket?.errors?.length) throw new Error(ticket.errors[0]?.message ?? 'ticket error');
        const tk = ticket?.data?.getImageTicket;
        if (!tk?.url || !tk?.ticket) throw new Error('ticket missing');
        const img = await fetch(tk.url, { headers: { 'User-Agent': UA, 'X-Image-Ticket': tk.ticket } });
        if (!img.ok) throw new Error(`image HTTP ${img.status}`);
        let ct = img.headers.get('content-type') || '';
        if (!/^image\//i.test(ct)) ct = 'image/jpeg';
        const buf = Buffer.from(await img.arrayBuffer());
        const file = path.join(TMP, `${title.id}-${chapterId}-${idx}.img`);
        await writeFile(file, buf);
        const key = `img/${SOURCE}/${title.externalKey}/${title.externalId}/${chapterId}/${idx}-1.webp`;
        putR2(key, file, ct);
        ok += 1;
        await rm(file, { force: true });
        if ((idx + 1) % 10 === 0 || idx === kids.length - 1) console.log(`      ${idx + 1}/${kids.length}`);
      } catch (err) {
        failed += 1;
        console.log(`      ✗ idx ${idx}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }
  console.log(`[warm] 完成：${ok} 成功 / ${failed} 失敗`);
  if (failed > 0 && ok === 0) process.exitCode = 1;
}

async function main() {
  if (SOURCE !== 'komiic') {
    console.error('[warm] 暫時只支援 --source=komiic');
    process.exit(1);
  }
  if (!existsSync(path.join(ROOT, 'src', 'data', 'generated', 'sources', 'komiic.json'))) {
    console.error('[warm] 未有 komiic.json');
    process.exit(1);
  }
  await warmKomiic();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
