/**
 * 包子漫畫 Baozimh adapter（L1：metadata + 章節索引；2026-12-28 實測）
 *
 * - 官網：https://baozimh.org/（Cloudflare 網頁有 403 風險；SSR 頁面實測 200）
 * - 列表：/hots、/manga/page/{n}
 * - 詳情：/manga/{slug}（HTML JSON-LD 提供作者／題材／狀態／簡介；data-mid 提供 GoDa mid）
 * - 章節：GoDa API `https://api-get-v3.mgsearcher.com/api/manga/get?mid={mid}&mode=all`
 *   章節頁：https://baozimh.org/manga/{slug}/{chapterSlug}
 *
 * 全部 L1（外連原站）；章節圖文解碼留待日後 L2。
 */

import { createHttpClient, SourceError } from '../lib/http.mjs';

export const BAOZIMH = {
  key: 'baozimh',
  name: '包子漫畫',
  home: 'https://baozimh.org/',
  apiBase: 'https://api-get-v3.mgsearcher.com',
};

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

function decodeEntities(s) {
  return String(s ?? '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)));
}

export function stripHtml(s) {
  return clean(
    decodeEntities(
      String(s ?? '')
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
        .replace(/<[^>]+>/g, ' '),
    ),
  );
}

export function mapStatus(raw) {
  const s = clean(raw);
  if (/連載|连载|ongoing/i.test(s)) return 'ongoing';
  if (/完結|完结|completed|停止更新/i.test(s)) return 'completed';
  if (/短篇|oneshot/i.test(s)) return 'oneshot';
  return 'unknown';
}

/** 首頁／列表頁 → [{ slug, title }] */
export function parseBaozimhList(html) {
  const out = [];
  const seen = new Set();
  const re = /href="\/manga\/([a-z0-9][a-z0-9-]*)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const slug = m[1].toLowerCase();
    if (slug === 'page' || seen.has(slug)) continue;
    const inner = m[2];
    const imgAlt = inner.match(/<img[^>]*alt="([^"]+)"/i)?.[1];
    const imgTitle = inner.match(/<img[^>]*title="([^"]+)"/i)?.[1];
    const h3 = inner.match(/<h3[^>]*>([\s\S]*?)<\/h3>/i)?.[1];
    const textTitle = stripHtml(inner);
    const candidates = [stripHtml(h3 ?? ''), decodeEntities(imgTitle ?? ''), decodeEntities(imgAlt ?? ''), textTitle];
    const title = clean(candidates.find((t) => t && t.toLowerCase() !== slug) || candidates.find(Boolean) || '');
    if (!title) continue;
    seen.add(slug);
    const cover =
      inner.match(/<img[^>]*src="([^"]+)"/i)?.[1] ??
      inner.match(/<img[^>]*data-src="([^"]+)"/i)?.[1] ??
      '';
    out.push({ externalKey: slug, title, coverUrl: cover });
  }
  return out;
}

/** 詳情頁 HTML → metadata（JSON-LD + data-mid） */
export function parseBaozimhDetail(html, slug) {
  const mid =
    html.match(/data-mid="(\d+)"/)?.[1] ??
    html.match(/id="mangachapters"[^>]*data-mid="(\d+)"/)?.[1] ??
    '';
  if (!mid) throw new SourceError('PARSE_ERROR', 'baozimh: data-mid not found', { source: BAOZIMH.key });

  /** @type {any} */
  let ld = null;
  const ldRe = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let lm;
  while ((lm = ldRe.exec(html))) {
    try {
      const j = JSON.parse(lm[1]);
      if (j && (j['@type'] === 'ComicSeries' || j.name)) {
        ld = j;
        break;
      }
    } catch {
      /* ignore bad ld+json */
    }
  }

  const ldAuthor = Array.isArray(ld?.author)
    ? ld.author.map((a) => clean(a?.name)).filter(Boolean)
    : ld?.author?.name
      ? [clean(ld.author.name)]
      : [];
  const author =
    ldAuthor.join('、') ||
    [...html.matchAll(/href="\/manga-author\/[^"]+"[^>]*>\s*<span>([\s\S]*?)<\/span>/gi)]
      .map((m) => stripHtml(m[1]).replace(/[,，]\s*$/, ''))
      .filter(Boolean)
      .join('、');

  const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? '';
  const h1Title = stripHtml(h1.replace(/<span[\s\S]*?<\/span>/gi, ' '));
  const title = clean(ld?.name || h1Title);
  if (!title) throw new SourceError('PARSE_ERROR', 'baozimh: title not found', { source: BAOZIMH.key });

  const statusLabel = clean(
    ld?.creativeWorkStatus ||
      html.match(/<h1[^>]*>[\s\S]*?<span[^>]*>([\s\S]*?)<\/span>[\s\S]*?<\/h1>/i)?.[1] ||
      '',
  );
  const statusLabelText = stripHtml(statusLabel);
  const tags = Array.isArray(ld?.genre) ? ld.genre.map((g) => clean(g)).filter(Boolean) : [];
  const description = clean(ld?.description || '') || stripHtml(html.match(/<p[^>]*class="[^"]*text-sm[^"]*"[^>]*>([\s\S]*?)<\/p>/i)?.[1] ?? '');
  const coverUrl = clean(
    ld?.image ||
      html.match(/data-cover="([^"]+)"/)?.[1] ||
      html.match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/)?.[1] ||
      '',
  );

  return {
    externalId: mid,
    externalKey: slug,
    mid,
    title,
    author,
    statusLabel: statusLabelText,
    tags,
    description,
    coverUrl,
    sourceUrl: `${BAOZIMH.home}manga/${slug}`,
  };
}

/** GoDa API payload → 章節 */
export function parseBaozimhChapters(payload, slug) {
  const data = payload?.data;
  if (!data || !Array.isArray(data.chapters)) {
    throw new SourceError('PARSE_ERROR', 'baozimh: chapters missing in GoDa payload', { source: BAOZIMH.key });
  }
  const seen = new Set();
  const rows = data.chapters
    .filter((ch) => ch && ch.id != null && ch.attributes)
    .map((ch, i) => {
      const id = clean(ch.id);
      const at = ch.attributes ?? {};
      const order = Number.isFinite(Number(at.order)) ? Number(at.order) : i;
      return {
        id,
        slug: clean(at.slug),
        title: clean(at.title) || `第 ${order + 1} 話`,
        order: order + 1,
        publishedAt: parseIso(at.updatedAt),
        index: i,
      };
    })
    .filter((ch) => {
      if (!ch.id || seen.has(ch.id)) return false;
      seen.add(ch.id);
      return true;
    })
    .sort((a, b) => a.order - b.order || a.index - b.index);
  return rows.map((ch) => ({
    sourceChapterId: ch.id,
    title: ch.title,
    order: ch.order,
    publishedAt: ch.publishedAt,
    sourceUrl: ch.slug
      ? `${BAOZIMH.home}manga/${slug}/${ch.slug}`
      : `${BAOZIMH.home}manga/${slug}/${ch.id}`,
  }));
}

/**
 * 包子 GoDa chapter images 混淆解碼（同 Keiyoushi ChapterImageDecoder）
 * 回傳 [{url, order}]，url 加上 CDN host。
 */
export function decodeBaozimhImages(input) {
  const PREFIX = 'J7r';
  const MARKER1 = 'kD';
  const MARKER2 = 'W4s';
  const SUFFIX = 'nQ';
  const GROUP = 7;
  const STD = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const CUSTOM = '_-9876543210abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const table = new Map([...CUSTOM].map((ch, i) => [ch, STD[i]]));
  const s = String(input ?? '');
  if (!s.startsWith(PREFIX) || !s.endsWith(SUFFIX)) {
    throw new SourceError('PARSE_ERROR', 'baozimh: unknown chapter image format', { source: BAOZIMH.key });
  }
  const body = s.slice(PREFIX.length, s.length - SUFFIX.length);
  const payloadLen = body.length - MARKER1.length - MARKER2.length;
  if (payloadLen <= 0) throw new SourceError('PARSE_ERROR', 'baozimh: empty chapter image payload', { source: BAOZIMH.key });
  const aLen = Math.floor(payloadLen / 3);
  const bLen = Math.floor((payloadLen - aLen) / 2);
  const cLen = payloadLen - aLen - bLen;
  const part1 = body.slice(0, bLen);
  const marker1 = body.slice(bLen, bLen + MARKER1.length);
  const part2 = body.slice(bLen + MARKER1.length, bLen + MARKER1.length + cLen);
  const marker2 = body.slice(bLen + MARKER1.length + cLen, bLen + MARKER1.length + cLen + MARKER2.length);
  const part3 = body.slice(bLen + MARKER1.length + cLen + MARKER2.length);
  if (marker1 !== MARKER1 || marker2 !== MARKER2 || part3.length !== aLen) {
    throw new SourceError('PARSE_ERROR', 'baozimh: bad chapter image markers', { source: BAOZIMH.key });
  }
  const reordered = part3 + part1 + part2;
  let unzig = '';
  for (let i = 0, block = 0; i < reordered.length; i += GROUP, block++) {
    const chunk = reordered.slice(i, i + GROUP);
    unzig += block % 2 === 1 ? [...chunk].reverse().join('') : chunk;
  }
  let mapped = '';
  for (const ch of unzig) {
    const m = table.get(ch);
    if (!m) throw new SourceError('PARSE_ERROR', 'baozimh: bad chapter image char', { source: BAOZIMH.key });
    mapped += m;
  }
  const json = Buffer.from(mapped, 'base64url').toString('utf8');
  const arr = JSON.parse(json);
  return Array.isArray(arr) ? arr : [];
}

/** `/api/v2/chapter/getinfo` payload → page list */
export function parseBaozimhPages(payload) {
  const encoded = payload?.data?.info?.images?.images;
  if (typeof encoded !== 'string' || !encoded) {
    throw new SourceError('PARSE_ERROR', 'baozimh: images missing in GoDa payload', { source: BAOZIMH.key });
  }
  const rows = decodeBaozimhImages(encoded);
  const pages = rows
    .filter((it) => it && typeof it.url === 'string')
    .sort((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0))
    .map((it) => ({ url: it.url.startsWith('http') ? it.url : `https://c-nd2-1.6wm.top${it.url.startsWith('/') ? '' : '/'}${it.url}` }));
  if (pages.length === 0) throw new SourceError('PARSE_ERROR', 'baozimh: no pages decoded', { source: BAOZIMH.key });
  return pages;
}

function parseIso(s) {
  if (!s) return null;
  const t = Date.parse(String(s));
  return Number.isFinite(t) ? Math.floor(t / 1000) : null;
}

/**
 * @param {{ http?: ReturnType<typeof createHttpClient>, log?: (m: string) => void }} [opts]
 */
export function createBaozimhAdapter(opts = {}) {
  const log = opts.log ?? (() => {});
  const http = opts.http ?? createHttpClient({ source: BAOZIMH.key, log });
  const headers = { 'Accept-Language': 'zh-TW,zh;q=0.9,en;q=0.6' };

  async function listPage(path) {
    const html = await http.getText(`${BAOZIMH.home}${path.replace(/^\//, '')}`, { referer: BAOZIMH.home, headers });
    return parseBaozimhList(html).map((it) => ({
      ...it,
      externalId: it.externalKey,
      sourceUrl: `${BAOZIMH.home}manga/${it.externalKey}`,
    }));
  }

  async function listPopular(page = 1) {
    return listPage(page <= 1 ? 'hots' : `manga/page/${page}`);
  }
  async function listLatest(page = 1) {
    return listPage(`manga/page/${page}`);
  }

  async function search(q) {
    const query = clean(q).toLowerCase();
    if (!query) return [];
    const all = await listPage('hots');
    return all.filter((it) => it.title.toLowerCase().includes(query) || it.externalKey.includes(query));
  }

  async function fetchGoDa(mid) {
    const url = `${BAOZIMH.apiBase}/api/manga/get?mid=${encodeURIComponent(mid)}&mode=all`;
    return http.getJson(url, { referer: BAOZIMH.home, headers });
  }

  /** @param {string} slug */
  async function getTitle(slug) {
    const key = clean(slug);
    if (!/^[a-z0-9][a-z0-9-]{1,160}$/i.test(key)) {
      throw new SourceError('BAD_KEY', `baozimh: bad slug ${key}`, { source: BAOZIMH.key });
    }
    const html = await http.getText(`${BAOZIMH.home}manga/${key}`, { referer: BAOZIMH.home, headers });
    const meta = parseBaozimhDetail(html, key);
    const payload = await fetchGoDa(meta.mid);
    if (!payload || payload.code !== 200 || !payload.data) {
      throw new SourceError('API_ERROR', `baozimh: GoDa API failed for mid ${meta.mid}`, {
        source: BAOZIMH.key,
      });
    }
    const chapters = parseBaozimhChapters(payload, key);
    const apiData = payload.data;
    return {
      ...meta,
      externalId: clean(apiData.id || meta.mid),
      externalKey: clean(apiData.slug || key),
      title: clean(apiData.title || meta.title),
      description: clean(apiData.desc || meta.description),
      coverUrl: clean(apiData.cover || meta.coverUrl),
      statusLabel: meta.statusLabel,
      chapters,
      lastUpdatedAt: chapters.length ? Math.max(...chapters.map((c) => c.publishedAt ?? 0)) || null : null,
      latestChapter: chapters[chapters.length - 1]?.title ?? null,
    };
  }

  /**
   * 章節內頁（GoDa v2 chapter/getinfo；m=數字 mid、c=chapter id）
   * @param {{ externalId: string | number }} comic
   * @param {{ sourceChapterId: string | number }} chapter
   */
  async function getPages(comic, chapter) {
    const mid = clean(comic.externalId);
    const cid = clean(chapter.sourceChapterId);
    if (!/^\d+$/.test(mid) || !/^\d+$/.test(cid)) {
      throw new SourceError('BAD_KEY', `baozimh: bad mid/chapter ${mid}/${cid}`, { source: BAOZIMH.key });
    }
    const url = `${BAOZIMH.apiBase}/api/v2/chapter/getinfo?m=${mid}&c=${cid}`;
    const payload = await http.getJson(url, { referer: BAOZIMH.home, headers });
    if (!payload || payload.code !== 200) {
      throw new SourceError('API_ERROR', `baozimh: chapter images failed for ${mid}/${cid}`, { source: BAOZIMH.key });
    }
    const pages = parseBaozimhPages(payload);
    return { pages, expiresAt: null, refreshStrategy: 'refetch-chapter', sourceUrl: `${BAOZIMH.home}manga/${comic.externalKey}` };
  }

  async function healthCheck() {
    const start = Date.now();
    try {
      const r = await listPopular(1);
      return { ok: r.length > 0, latencyMs: Date.now() - start, checkedAt: Date.now() };
    } catch (err) {
      log(`baozimh healthCheck failed: ${err instanceof Error ? err.message : String(err)}`);
      return { ok: false, latencyMs: Date.now() - start, checkedAt: Date.now() };
    }
  }

  return {
    key: BAOZIMH.key,
    name: BAOZIMH.name,
    home: BAOZIMH.home,
    http,
    listPopular,
    listLatest,
    search,
    getTitle,
    getChapters: async (slug) => (await getTitle(slug)).chapters,
    getPages,
    healthCheck,
  };
}
