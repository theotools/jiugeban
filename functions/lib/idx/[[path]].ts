/**
 * GET /lib/idx/meta.json 同 /lib/idx/{hash}/search-{n}.json
 * D1 runtime 過濾：hidden=1 / mode='L0' 嘅作品即時由搜尋結果移除，唔使 rebuild。
 */

import type { AppEnv } from '../../_lib/d1';
import { listHiddenTitleIds } from '../../_lib/d1';

function noStoreJson(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

export const onRequestGet: PagesFunction<AppEnv> = async ({ request, env, params }) => {
  const asset = env.ASSETS ? await env.ASSETS.fetch(request) : await fetch(request);
  if (!asset.ok) return asset;
  const raw = params.path as string | string[] | undefined;
  const parts = (Array.isArray(raw) ? raw : String(raw ?? '').split('/')).filter(Boolean);
  const file = parts[parts.length - 1] ?? '';
  if (!file.endsWith('.json') || !env.DB) return asset;

  let hidden: Set<string>;
  try {
    hidden = await listHiddenTitleIds(env.DB);
  } catch (err) {
    console.warn('[idx] D1 hidden lookup failed', err);
    return asset;
  }

  if (file === 'meta.json') {
    const meta = (await asset.json()) as Record<string, unknown> & { total?: number };
    if (hidden.size > 0 && typeof meta.total === 'number') {
      meta.total = Math.max(0, meta.total - hidden.size);
    }
    return noStoreJson(meta);
  }

  if (/^search-\d+\.json$/.test(file) && hidden.size > 0) {
    const rows = (await asset.json()) as unknown[];
    const filtered = rows.filter((row) => !(Array.isArray(row) && hidden.has(String(row[0] ?? ''))));
    return noStoreJson(filtered);
  }
  return asset;
};
