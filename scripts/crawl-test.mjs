#!/usr/bin/env node
/**
 * CLI：印 adapter 解析結果，方便 debug selector / API 改版
 *
 *   node scripts/crawl-test.mjs search "海贼王"
 *   node scripts/crawl-test.mjs title soushen1
 *   node scripts/crawl-test.mjs pages soushen1 87931 199932
 *   node scripts/crawl-test.mjs health
 */

import { createHttpClient } from './lib/http.mjs';
import { createZaimanhuaAdapter } from './adapters/zaimanhua.mjs';

const [cmd, a, b, c] = process.argv.slice(2);
const http = createHttpClient({ source: 'zaimanhua', minDelayMs: 1200, log: console.log });
const adapter = createZaimanhuaAdapter({ http, log: () => {} });

function short(obj) {
  return JSON.stringify(obj, null, 2);
}

try {
  if (cmd === 'search') {
    const r = await adapter.search(a ?? '', 1);
    console.log(`total=${r.total} returned=${r.items.length}`);
    console.table(r.items.map((x) => ({ id: x.externalId, key: x.externalKey, title: x.title, status: x.status, hot: x.hot })));
  } else if (cmd === 'title') {
    const t = await adapter.getTitle(a ?? '');
    const { chapters, ...meta } = t;
    console.log(short(meta));
    console.log(`chapters=${chapters.length}`);
    console.table(chapters.slice(0, 5).map((ch) => ({ id: ch.sourceChapterId, order: ch.order, title: ch.title, at: ch.publishedAt })));
    console.log('...last 2:');
    console.table(chapters.slice(-2).map((ch) => ({ id: ch.sourceChapterId, order: ch.order, title: ch.title, at: ch.publishedAt })));
  } else if (cmd === 'pages') {
    const r = await adapter.getPages({ externalKey: a, externalId: b }, { sourceChapterId: c });
    console.log(short({ count: r.pages.length, expiresAt: r.expiresAt, refreshStrategy: r.refreshStrategy, first: r.pages[0], last: r.pages.at(-1) }));
  } else if (cmd === 'health') {
    console.log(short(await adapter.healthCheck()));
  } else {
    console.log('用法：crawl-test.mjs <search|title|pages|health> ...');
    process.exitCode = 1;
  }
  console.log('HTTP stats:', short(http.stats));
} catch (err) {
  console.error(err);
  process.exit(1);
}
