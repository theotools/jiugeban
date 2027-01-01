#!/usr/bin/env node
/**
 * 將 library.json 切成靜態搜尋索引分塊：
 *   public/lib/idx/{hash}/search-{n}.json
 *   public/lib/idx/meta.json   （no-store；前端每次 build 對 hash）
 *
 * 行格式同 src/data/types.ts 嘅 SearchRow 一致。
 */

import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const LIB = path.join(ROOT, 'src', 'data', 'generated', 'library.json');
const OUT_DIR = path.join(ROOT, 'public', 'lib', 'idx');
const CHUNK = 1500;

async function main() {
  await mkdir(OUT_DIR, { recursive: true });

  /** @type {{ titles?: any[], generatedAt?: number } | null} */
  let lib = null;
  if (existsSync(LIB)) {
    try {
      lib = JSON.parse(await readFile(LIB, 'utf8'));
    } catch (err) {
      console.error('[index] library.json 讀取失敗：', err);
      process.exitCode = 1;
      return;
    }
  }
  const list = (lib?.titles ?? []).filter((t) => !t.hidden);
  const rows = list.map((t) => {
    let readable = 0;
    for (const c of t.chapters ?? []) {
      if (Array.isArray(c.pages) && c.pages.length > 0) readable += 1;
      for (const a of c.alt ?? []) if (Array.isArray(a.pages) && a.pages.length > 0) readable += 1;
    }
    return [
      t.id,
      t.slug,
      t.title,
      t.titleHans,
      (t.aliases ?? []).join(' '),
      t.author,
      t.authorHans,
      [...(t.tags ?? []), ...(t.tagsHans ?? [])].join(' '),
      t.status,
      t.hot,
      t.coverUrl,
      t.latestChapter ?? '',
      `${t.externalKey} ${t.slug} ${t.id}`,
      readable,
      t.ageRating ?? 'general',
    ];
  });

  const hash = createHash('sha1').update(JSON.stringify(rows)).digest('hex').slice(0, 10);
  // 清走舊 hash 目錄，只保留最新一版
  for (const entry of await readdir(OUT_DIR, { withFileTypes: true })) {
    if (entry.isDirectory() && entry.name !== hash) {
      await rm(path.join(OUT_DIR, entry.name), { recursive: true, force: true });
    }
  }

  const dir = path.join(OUT_DIR, hash);
  await mkdir(dir, { recursive: true });
  const chunks = Math.max(1, Math.ceil(rows.length / CHUNK));
  for (let i = 0; i < chunks; i++) {
    const slice = rows.slice(i * CHUNK, (i + 1) * CHUNK);
    await writeFile(path.join(dir, `search-${i}.json`), JSON.stringify(slice), 'utf8');
  }
  const meta = {
    hash,
    chunks,
    total: rows.length,
    chunkSize: CHUNK,
    builtAt: Math.floor(Date.now() / 1000),
    generatedAt: lib?.generatedAt ?? 0,
  };
  await writeFile(path.join(OUT_DIR, 'meta.json'), JSON.stringify(meta, null, 2) + '\n', 'utf8');
  console.log(`[index] ${rows.length} 部作品 → ${chunks} 塊（hash ${hash}）`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
