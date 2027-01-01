/** GET /api/search/external?q=... — 本地書庫冇結果時，查 Copymanga／Zaimanhua 公開搜尋 API 作 fallback */

import type { AppEnv } from '../../_lib/d1';
import { jsonResponse } from '../../_lib/d1';
import { MOBILE_CORS } from '../../_lib/catalog';

interface ExternalItem {
  source: string;
  externalKey: string;
  title: string;
  author: string;
  cover: string;
  statusLabel: string;
}

async function searchCopymanga(q: string): Promise<ExternalItem[]> {
  const url = `https://api.copy4000.com/api/v3/search/comic?platform=1&q=${encodeURIComponent(q)}&limit=10&offset=0`;
  const res = await fetch(url, {
    headers: {
      platform: '1',
      version: '2026.10.16',
      Accept: 'application/json',
      'User-Agent': 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36',
      Referer: 'https://www.mangacopy.com/',
    },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) return [];
  const data = (await res.json().catch(() => null)) as { results?: { list?: unknown[] } } | null;
  const list = Array.isArray(data?.results?.list) ? data.results.list : [];
  return list.slice(0, 8).map((raw) => {
    const it = raw as Record<string, unknown>;
    const authors = Array.isArray(it.author) ? (it.author as { name?: string }[]).map((a) => a?.name).filter(Boolean) : [];
    const st = it.status as { display?: string } | string | undefined;
    return {
      source: 'copymanga',
      externalKey: String(it.path_word ?? ''),
      title: String(it.name ?? ''),
      author: authors.join('、'),
      cover: String(it.cover ?? ''),
      statusLabel: typeof st === 'string' ? st : String(st?.display ?? ''),
    };
  }).filter((x) => x.externalKey && x.title);
}

async function searchZaimanhua(q: string): Promise<ExternalItem[]> {
  const url = `https://v4api.zaimanhua.com/app/v1/search/index?keyword=${encodeURIComponent(q)}&source=0&page=1&size=10`;
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0', Referer: 'https://www.zaimanhua.com/' }, signal: AbortSignal.timeout(12000) });
  if (!res.ok) return [];
  const data = (await res.json().catch(() => null)) as { errno?: number; data?: { list?: unknown[] } } | null;
  if (!data || data.errno !== 0) return [];
  const list = Array.isArray(data.data?.list) ? data.data.list : [];
  return list.slice(0, 8).map((raw) => {
    const it = raw as Record<string, unknown>;
    return {
      source: 'zaimanhua',
      externalKey: String(it.comic_py ?? it.id ?? ''),
      title: String(it.title ?? ''),
      author: String(it.authors ?? ''),
      cover: String(it.cover ?? ''),
      statusLabel: String(it.status ?? ''),
    };
  }).filter((x) => x.externalKey && x.title);
}

export const onRequestGet: PagesFunction<AppEnv> = async ({ request }) => {
  const url = new URL(request.url);
  const q = (url.searchParams.get('q') ?? '').trim().slice(0, 80);
  if (!q) return jsonResponse({ ok: true, items: [] }, 200, MOBILE_CORS);
  const results = await Promise.allSettled([searchCopymanga(q), searchZaimanhua(q)]);
  const items = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
  return jsonResponse({ ok: true, items: items.slice(0, 12), count: items.length }, 200, MOBILE_CORS);
};
