#!/usr/bin/env node
/**
 * 預熱熱門章節第一張圖到 production R2：經 `/i/{source}/{key}/{comicId}/{chapterId}/0`。
 * 用法：node scripts/warm-hot.mjs [--base=https://jiugeban.pages.dev] [--limit=12]
 */
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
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
const BASE = String(args.base ?? 'https://jiugeban.pages.dev').replace(/\/$/, '');
const LIMIT = Math.max(1, Number(args.limit ?? 12) || 12);

async function main() {
  if (!existsSync(LIB)) return;
  const lib = JSON.parse(await readFile(LIB, 'utf8'));
  const picks = [];
  for (const t of lib.titles ?? []) {
    for (const c of t.chapters ?? []) {
      for (const v of [c, ...(c.alt ?? [])]) {
        if (!Array.isArray(v.pages) || v.pages.length === 0) continue;
        picks.push(`${BASE}/i/${v.source}/${encodeURIComponent(v.sourceExternalKey)}/${encodeURIComponent(v.sourceExternalId)}/${encodeURIComponent(v.sourceChapterId)}/0`);
        break;
      }
      if (picks.length >= LIMIT) break;
    }
    if (picks.length >= LIMIT) break;
  }
  let ok = 0;
  for (const url of picks) {
    try {
      const res = await fetch(url, { headers: { accept: 'image/*' }, signal: AbortSignal.timeout(30000) });
      if (res.ok) ok += 1;
    } catch {
      /* ignore */
    }
  }
  console.log(`[warm] 熱門章節第一頁預熱：${ok}/${picks.length} OK`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
