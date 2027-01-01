/** 動漫啦 dongman.la adapter（HTML） */
export const DONGMANLA = {
  key: 'dongmanla',
  name: '動漫啦',
  home: 'https://www.dongman.la/',
  base: 'https://www.dongman.la',
};
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const HEADERS = { 'User-Agent': UA, Accept: 'text/html,*/*', 'Accept-Language': 'zh-CN,zh;q=0.9' };
const clean = (s) => String(s ?? '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const abs = (href) => {
  if (!href) return '';
  if (/^https?:/i.test(href)) return href.replace(/^http:/i, 'https:');
  if (href.startsWith('//')) return `https:${href}`;
  try { return new URL(href, `${DONGMANLA.base}/`).href; } catch { return href; }
};
async function getText(url, headers = {}) {
  const res = await fetch(url, { headers: { ...HEADERS, ...headers }, signal: AbortSignal.timeout(20000), redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

export function parseDongmanlaList(html) {
  const items = [];
  const seen = new Set();
  const re = /<li\b[^>]*>[\s\S]*?<a\b[^>]*href="([^"]*\/manhua\/detail\/(\d+)\/?)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?<\/li>/gi;
  let m;
  while ((m = re.exec(html))) {
    const id = m[2];
    if (seen.has(id)) continue;
    const block = m[0];
    const inner = m[3];
    const imgTag = block.match(/<img\b[^>]*>/i)?.[0] ?? '';
    const cover = abs(imgTag.match(/\bdata-src="([^"]+)"/i)?.[1] || imgTag.match(/\bsrc="([^"]+)"/i)?.[1] || '');
    const title = clean(inner) || clean(imgTag.match(/\balt="([^"]+)"/i)?.[1] || '') || id;
    if (!title) continue;
    seen.add(id);
    items.push({ externalId: id, externalKey: id, title, coverUrl: cover, sourceUrl: `${DONGMANLA.base}/manhua/detail/${id}/` });
  }
  if (items.length === 0) {
    // fallback plain anchors
    const re2 = /<a\b[^>]*href="([^"]*\/manhua\/detail\/(\d+)\/?)"[^>]*>([\s\S]*?)<\/a>/gi;
    while ((m = re2.exec(html))) {
      const id = m[2];
      if (seen.has(id)) continue;
      const title = clean(m[3]) || id;
      seen.add(id);
      items.push({ externalId: id, externalKey: id, title, coverUrl: '', sourceUrl: `${DONGMANLA.base}/manhua/detail/${id}/` });
    }
  }
  return items;
}

export function parseDongmanlaDetail(html, id) {
  const titleRaw = clean(html.match(/class="cy_title"[^>]*>[\s\S]*?<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || id);
  const title = titleRaw.replace(/漫画封面$/g, '').trim() || titleRaw;
  const cover = abs(
    html.match(/class="cy_info_cover"[^>]*>[\s\S]*?<img[^>]*?(?:data-src|src)="([^"]+)"/i)?.[1] ||
      html.match(/property="og:image"\s+content="([^"]+)"/i)?.[1] ||
      '',
  );
  const description = clean(html.match(/class="[^"]*cy_desc[^"]*"[^>]*>([\s\S]*?)<\/div>/i)?.[1] || html.match(/class="[^"]*desc[^"]*"[^>]*>([\s\S]*?)<\/div>/i)?.[1] || '');
  const chapters = [];
  const seen = new Set();
  const re = /href="([^"]*\/manhua\/chapter\/\d+\/(\d+)\/?)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const cid = m[2];
    if (seen.has(cid)) continue;
    seen.add(cid);
    const name = clean(m[3]) || cid;
    chapters.push({ sourceChapterId: cid, title: name, sourceUrl: abs(m[1]) });
  }
  chapters.reverse();
  return {
    title,
    coverUrl: cover,
    description,
    chapters: chapters.map((c, i) => ({ ...c, order: i + 1, publishedAt: null })),
    latestChapter: chapters[chapters.length - 1]?.title ?? null,
    lastUpdatedAt: null,
  };
}

export function parseDongmanlaImages(html) {
  const seen = new Set();
  const urls = [];
  const re = /https:\/\/img\.dongman\.la\/[^\s"'<>]+/gi;
  let m;
  while ((m = re.exec(html))) {
    const u = m[0].replace(/&amp;/g, '&');
    if (seen.has(u)) continue;
    seen.add(u);
    urls.push(u);
  }
  urls.sort();
  return urls.map((url) => ({ url }));
}

export function createDongmanlaAdapter(opts = {}) {
  const log = opts.log ?? (() => {});
  async function search(q, page = 1) {
    const html = await getText(`${DONGMANLA.base}/manhua/so/${encodeURIComponent(clean(q))}/${page}.html`);
    return parseDongmanlaList(html);
  }
  async function listPopular(page = 1) {
    const html = await getText(`${DONGMANLA.base}/manhua/serial/${page}.html`);
    return parseDongmanlaList(html);
  }
  async function getTitle(key) {
    const id = String(key).replace(/\D/g, '');
    if (!id) throw new Error(`dongmanla: bad id ${key}`);
    const d = parseDongmanlaDetail(await getText(`${DONGMANLA.base}/manhua/detail/${id}/`), id);
    return {
      externalId: id,
      externalKey: id,
      title: d.title,
      aliases: [],
      author: '',
      statusLabel: '',
      tags: [],
      description: d.description,
      coverUrl: d.coverUrl,
      sourceUrl: `${DONGMANLA.base}/manhua/detail/${id}/`,
      chapters: d.chapters,
      latestChapter: d.latestChapter,
      lastUpdatedAt: d.lastUpdatedAt,
    };
  }
  async function getPages(comic, chapter) {
    const id = String(comic.externalId ?? comic.externalKey ?? '').replace(/\D/g, '');
    const cid = String(chapter.sourceChapterId ?? '').replace(/\D/g, '');
    if (!id || !cid) throw new Error('dongmanla: bad chapter');
    const html = await getText(`${DONGMANLA.base}/manhua/chapter/${id}/${cid}/`, { Referer: `${DONGMANLA.base}/manhua/detail/${id}/` });
    const pages = parseDongmanlaImages(html);
    if (pages.length === 0) throw new Error('dongmanla: no images');
    return { pages, expiresAt: null, refreshStrategy: 'refetch-chapter', sourceUrl: `${DONGMANLA.base}/manhua/chapter/${id}/${cid}/` };
  }
  async function healthCheck() {
    try {
      const r = await listPopular(1);
      return { ok: r.length > 0, checkedAt: Date.now() };
    } catch {
      return { ok: false, checkedAt: Date.now() };
    }
  }
  return { key: DONGMANLA.key, name: DONGMANLA.name, home: DONGMANLA.home, search, listPopular, getTitle, getPages, healthCheck, log };
}
