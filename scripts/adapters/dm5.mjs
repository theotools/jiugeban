/**
 * 動漫屋 DM5 mobile adapter（HTML + packed JS 圖片清單）
 * 站點：https://m.dm5.com
 */
export const DM5 = {
  key: 'dm5',
  name: '動漫屋 DM5',
  home: 'https://m.dm5.com/',
  base: 'https://m.dm5.com',
};

const UA = 'Mozilla/5.0 (Linux; Android 12; Pixel 5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';
const HEADERS = { 'User-Agent': UA, Accept: 'text/html,*/*', 'Accept-Language': 'zh-CN,zh;q=0.9' };
const clean = (s) => String(s ?? '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

async function getText(url, headers = {}, tries = 2) {
  let lastErr;
  for (let a = 0; a < tries; a += 1) {
    try {
      const res = await fetch(url, { headers: { ...HEADERS, ...headers }, signal: AbortSignal.timeout(20000), redirect: 'follow' });
      if (res.status === 403 || res.status === 404) throw Object.assign(new Error(`HTTP ${res.status}`), { fatal: true });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (err) {
      lastErr = err;
      if (err?.fatal || a === tries - 1) break;
      await new Promise((r) => setTimeout(r, 500 * (a + 1)));
    }
  }
  throw lastErr ?? new Error('fetch failed');
}

function abs(href) {
  if (!href) return '';
  if (/^https?:/i.test(href)) return href.replace(/^http:/i, 'https:');
  if (href.startsWith('//')) return `https:${href}`;
  try {
    return new URL(href, `${DM5.base}/`).href.replace(/^http:/i, 'https:');
  } catch {
    return href;
  }
}

export function parseDm5List(html) {
  const items = [];
  const seen = new Set();
  const re = /<a\b[^>]*href="([^"]*\/manhua-[^"/?#]+[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const href = m[1];
    const slugMatch = href.match(/\/(manhua-[^"/?#]+)/i);
    if (!slugMatch) continue;
    const slug = slugMatch[1].replace(/\/+$/, '');
    if (seen.has(slug)) continue;
    const inner = m[2];
    const tAttr = m[0].match(/\btitle="([^"]+)"/i)?.[1] ?? '';
    const imgTag = inner.match(/<img\b[^>]*>/i)?.[0] ?? '';
    const cover = abs(imgTag.match(/\bdata-src="([^"]+)"/i)?.[1] || imgTag.match(/\bsrc="([^"]+)"/i)?.[1] || '');
    let title = clean(tAttr || inner);
    if (!title || title.length < 2) continue;
    title = title.replace(/漫画$/, '').trim();
    seen.add(slug);
    items.push({ externalId: slug, externalKey: slug, title, coverUrl: cover, sourceUrl: abs(href) });
  }
  return items;
}

export function parseDm5Detail(html, key) {
  const title = clean(
    html.match(/class="[^"]*detail-info-title[^"]*"[^>]*>([\s\S]*?)<\/[a-z0-9]+>/i)?.[1] ||
      html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ||
      html.match(/<title>([\s\S]*?)<\/title>/i)?.[1]?.replace(/漫画.*$/, '') ||
      key,
  );
  const coverRaw =
    html.match(/class="[^"]*detail-info-cover[^"]*"[^>]*src="([^"]+)"/i)?.[1] ||
    html.match(/property="og:image"\s+content="([^"]+)"/i)?.[1] ||
    '';
  const author = clean(html.match(/class="[^"]*detail-info-author[^"]*"[^>]*>([\s\S]*?)<\//i)?.[1] || '');
  const statusLabel = clean(html.match(/class="[^"]*detail-info-status[^"]*"[^>]*>([\s\S]*?)<\//i)?.[1] || '');
  const desc = clean(
    html.match(/class="[^"]*detail-info-content[^"]*"[^>]*>([\s\S]*?)<\/div>/i)?.[1] ||
      html.match(/class="[^"]*detail-desc[^"]*"[^>]*>([\s\S]*?)<\/div>/i)?.[1] ||
      '',
  );
  const chapters = [];
  const seen = new Set();
  const re = /<a\b[^>]*href="([^"]*?\/m(\d+)\/?)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const cid = m[2];
    if (seen.has(cid)) continue;
    seen.add(cid);
    const name = clean(m[0].match(/\btitle="([^"]+)"/i)?.[1] || m[3] || cid);
    chapters.push({ sourceChapterId: cid, title: name, sourceUrl: `${DM5.base}/m${cid}/` });
  }
  chapters.reverse();
  return {
    title,
    coverUrl: abs(coverRaw),
    author,
    statusLabel,
    description: desc,
    tags: [],
    chapters: chapters.map((c, i) => ({ ...c, order: i + 1, publishedAt: null })),
    latestChapter: chapters[chapters.length - 1]?.title ?? null,
    lastUpdatedAt: null,
  };
}

export function parseDm5Images(html) {
  let m = html.match(/>eval\(([\s\S]*?)\)\s*<\/script>/);
  if (!m) m = html.match(/eval\((function\(p,a,c,k,e,d\)\{[\s\S]*?\})\)/);
  if (!m) throw new Error('dm5 packer not found');
  const fn = new Function(`
    var newImgs;
    var jseval = (${m[1]});
    eval(jseval);
    return newImgs;
  `);
  const imgs = fn();
  if (!Array.isArray(imgs) || imgs.length === 0) throw new Error('dm5 newImgs empty');
  return imgs.filter((u) => typeof u === 'string' && /^https?:\/\//i.test(u)).map((url) => ({ url: url.replace(/^http:/i, 'https:') }));
}

export function createDm5Adapter(opts = {}) {
  const log = opts.log ?? (() => {});
  async function search(q) {
    const html = await getText(`${DM5.base}/search?title=${encodeURIComponent(clean(q))}&language=1&page=1`);
    return parseDm5List(html);
  }
  async function listPopular(page = 1) {
    const url = page <= 1 ? `${DM5.base}/` : `${DM5.base}/update/?page=${page}`;
    const html = await getText(url);
    return parseDm5List(html);
  }
  async function getTitle(key) {
    const id = clean(key);
    if (!/^[a-z0-9-]{3,120}$/i.test(id)) throw new Error(`dm5: bad key ${id}`);
    const slug = id.startsWith('manhua-') ? id : `manhua-${id}`;
    const html = await getText(`${DM5.base}/${slug}/`);
    const d = parseDm5Detail(html, slug);
    return {
      externalId: slug,
      externalKey: slug,
      title: d.title,
      aliases: [],
      author: d.author,
      statusLabel: d.statusLabel,
      tags: d.tags,
      description: d.description,
      coverUrl: d.coverUrl,
      sourceUrl: `${DM5.base}/${slug}/`,
      chapters: d.chapters,
      latestChapter: d.latestChapter,
      lastUpdatedAt: d.lastUpdatedAt,
    };
  }
  async function getPages(comic, chapter) {
    const cid = clean(chapter.sourceChapterId);
    if (!/^\d{1,12}$/.test(cid)) throw new Error(`dm5: bad chapter ${cid}`);
    const html = await getText(`${DM5.base}/m${cid}/`, { Referer: `${DM5.base}/${clean(comic.externalKey || comic.externalId || '')}/` });
    return { pages: parseDm5Images(html), expiresAt: null, refreshStrategy: 'refetch-chapter', sourceUrl: `${DM5.base}/m${cid}/` };
  }
  async function healthCheck() {
    try {
      const r = await search('火影');
      return { ok: r.length > 0, checkedAt: Date.now() };
    } catch {
      return { ok: false, checkedAt: Date.now() };
    }
  }
  return { key: DM5.key, name: DM5.name, home: DM5.home, search, listPopular, getTitle, getPages, healthCheck, log };
}
