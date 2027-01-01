/** 次元漫畫 2cycomic adapter（HTML + JSON search API） */
export const CYCOMIC = {
  key: 'cycomic',
  name: '次元漫畫',
  home: 'https://2cycomic.com/',
  base: 'https://2cycomic.com',
};
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const HEADERS = { 'User-Agent': UA, Accept: 'text/html,*/*', 'Accept-Language': 'zh-CN,zh;q=0.9', Referer: `${CYCOMIC.base}/` };
const clean = (s) => String(s ?? '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const abs = (href) => {
  if (!href) return '';
  if (/^https?:/i.test(href)) return href.replace(/^http:/i, 'https:');
  if (href.startsWith('//')) return `https:${href}`;
  try { return new URL(href, `${CYCOMIC.base}/`).href; } catch { return href; }
};
async function getText(url, headers = {}) {
  const res = await fetch(url, { headers: { ...HEADERS, ...headers }, signal: AbortSignal.timeout(20000), redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

export function parseCycomicList(html) {
  const items = [];
  const seen = new Set();
  const re = /<a\b[^>]*href="([^"]*\/book\/(\d+)[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const id = m[2];
    if (seen.has(id)) continue;
    const inner = m[3];
    const imgTag = inner.match(/<img\b[^>]*>/i)?.[0] ?? '';
    const cover = abs(
      m[0].match(/\btitle="([^"]+)"/i) && false ? '' : imgTag.match(/\bdata-src="([^"]+)"/i)?.[1] || imgTag.match(/\bsrc="([^"]+)"/i)?.[1] || '',
    );
    let title = clean(m[0].match(/\btitle="([^"]+)"/i)?.[1] || inner) || id;
    title = title.replace(/,?\s*[^,]*漫画\s*$/, '').trim() || title;
    if (!title || /^(VIP|更新|排行|分类|完结)$/i.test(title)) continue;
    seen.add(id);
    items.push({ externalId: id, externalKey: id, title, coverUrl: cover, sourceUrl: `${CYCOMIC.base}/book/${id}/` });
  }
  return items;
}

export function parseCycomicDetail(html, id) {
  const title = clean(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || id);
  const coverUrl = abs(html.match(/property="og:image"\s+content="([^"]+)"/i)?.[1] || '');
  const author = clean(html.match(/property="og:novel:author"\s+content="([^"]+)"/i)?.[1] || '');
  const statusRaw = html.match(/状态：\s*&nbsp;<em[^>]*>([^<]+)<\/em>/)?.[1] ?? '';
  const statusLabel = clean(statusRaw);
  const tags = [...html.matchAll(/<ul[^>]*class="[^"]*tags[^"]*"[^>]*>([\s\S]*?)<\/ul>/gi)]
    .flatMap((x) => [...x[1].matchAll(/<a[^>]*>([\s\S]*?)<\/a>/gi)].map((a) => clean(a[1])))
    .filter(Boolean);
  const desc = clean(
    html.match(/id="js_comciDesc"[\s\S]*?class="[^"]*desc-content[^"]*"[^>]*>([\s\S]*?)<\/div>/i)?.[1] ||
      html.match(/class="[^"]*desc-content[^"]*"[^>]*>([\s\S]*?)<\/div>/i)?.[1] ||
      html.match(/property="og:description"\s+content="([^"]+)"/i)?.[1] ||
      '',
  );
  const chapters = [];
  const seen = new Set();
  const re = /href="([^"]*\/chapter\/\d+\/(\d+)\.html)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const cid = m[2];
    if (seen.has(cid)) continue;
    seen.add(cid);
    const name = clean(m[0].match(/\btitle="([^"]+)"/i)?.[1] || m[3] || cid);
    chapters.push({ sourceChapterId: cid, title: name, sourceUrl: abs(m[1]) });
  }
  return {
    title,
    coverUrl,
    author,
    status: /连载|連載/.test(statusLabel) ? 'ongoing' : /完结|完結/.test(statusLabel) ? 'completed' : 'unknown',
    statusLabel: toHantStatus(statusLabel),
    tags,
    description: desc,
    chapters: chapters.map((c, i) => ({ ...c, order: i + 1, publishedAt: null })),
    latestChapter: chapters[chapters.length - 1]?.title ?? null,
    lastUpdatedAt: null,
  };
}
function toHantStatus(s) {
  return String(s || '').replace(/连载/g, '連載').replace(/完结/g, '完結');
}

export function parseCycomicImages(html) {
  const chunk =
    html.match(/id="img-box"([\s\S]*?)(?:id="js_footMenu"|class="read-footer|<\/body>)/i)?.[1] ||
    html.match(/<div[^>]*id="img-box"[^>]*>([\s\S]*?)<\/div>/i)?.[1] ||
    '';
  const source = chunk || html;
  const images = [];
  const seen = new Set();
  const re = /<img\b[^>]*>/gi;
  let m;
  while ((m = re.exec(source))) {
    let src = m[0].match(/\bdata-src="([^"]+)"/i)?.[1] || m[0].match(/\bsrc="([^"]+)"/i)?.[1] || '';
    if (!src || /\/static\/|cover\/co\d+|logo|banner/i.test(src)) continue;
    if (!/\.(?:jpe?g|png|webp)(?:\?|$)/i.test(src)) continue;
    while (src.includes('&amp;')) src = src.replace(/&amp;/g, '&');
    src = abs(src).replace(/^https:\/\/mkimg\.kakeno\.xyz\//i, 'https://pic.tomoya.xyz/');
    if (seen.has(src)) continue;
    seen.add(src);
    images.push({ url: src });
  }
  if (images.length === 0 && chunk) {
    // regex fallback
    const re2 = /(?:data-src|src)="([^"]+\.(?:jpe?g|png|webp)(?:\?[^"]*)?)"/gi;
    while ((m = re2.exec(chunk))) {
      let raw = m[1];
      while (raw.includes('&amp;')) raw = raw.replace(/&amp;/g, '&');
      const u = abs(raw).replace(/^https:\/\/mkimg\.kakeno\.xyz\//i, 'https://pic.tomoya.xyz/');
      if (/\/static\/|cover\/co\d+/i.test(u) || seen.has(u)) continue;
      seen.add(u);
      images.push({ url: u });
    }
  }
  return images;
}

export function createCycomicAdapter(opts = {}) {
  const log = opts.log ?? (() => {});
  async function search(q) {
    const keyword = clean(q);
    if (!keyword) return [];
    const res = await fetch(`${CYCOMIC.base}/api/front/index/search`, {
      method: 'POST',
      headers: { ...HEADERS, Accept: 'application/json, text/javascript, */*; q=0.01', 'Content-Type': 'application/x-www-form-urlencoded', 'X-Requested-With': 'XMLHttpRequest' },
      body: `key=${encodeURIComponent(keyword)}`,
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json().catch(() => null);
    const data = Array.isArray(json?.data) ? json.data : [];
    return data
      .map((it) => ({
        externalId: String(it.id ?? '').replace(/\D/g, ''),
        externalKey: String(it.id ?? '').replace(/\D/g, ''),
        title: clean(it.name || it.bname || it.title || ''),
        author: clean(it.author || ''),
        coverUrl: abs(it.cover || ''),
        statusLabel: clean(it.state || ''),
        sourceUrl: `${CYCOMIC.base}/book/${String(it.id ?? '').replace(/\D/g, '')}/`,
      }))
      .filter((x) => x.externalId && x.title);
  }
  async function listPopular(page = 1) {
    const url = page <= 1 ? `${CYCOMIC.base}/top/alldj.html` : `${CYCOMIC.base}/top/alldj/${page}.html`;
    return parseCycomicList(await getText(url));
  }
  async function listLatest(page = 1) {
    return parseCycomicList(await getText(`${CYCOMIC.base}/update/${page}.html`));
  }
  async function getTitle(key) {
    const id = String(key).replace(/\D/g, '');
    if (!id) throw new Error(`cycomic: bad id ${key}`);
    const html = await getText(`${CYCOMIC.base}/book/${id}/`);
    const d = parseCycomicDetail(html, id);
    return {
      externalId: id,
      externalKey: id,
      title: d.title,
      aliases: [],
      author: d.author,
      status: d.status,
      statusLabel: d.statusLabel,
      tags: d.tags,
      description: d.description,
      coverUrl: d.coverUrl,
      sourceUrl: `${CYCOMIC.base}/book/${id}/`,
      chapters: d.chapters,
      latestChapter: d.latestChapter,
      lastUpdatedAt: d.lastUpdatedAt,
    };
  }
  async function getPages(comic, chapter) {
    const id = String(comic.externalId ?? comic.externalKey ?? '').replace(/\D/g, '');
    const cid = String(chapter.sourceChapterId ?? '').replace(/\D/g, '');
    if (!id || !cid) throw new Error('cycomic: bad chapter');
    const html = await getText(`${CYCOMIC.base}/chapter/${id}/${cid}.html`, { Referer: `${CYCOMIC.base}/book/${id}/` });
    const pages = parseCycomicImages(html);
    if (pages.length === 0) throw new Error('cycomic: no images');
    return { pages, expiresAt: null, refreshStrategy: 'refetch-chapter', sourceUrl: `${CYCOMIC.base}/chapter/${id}/${cid}.html` };
  }
  async function healthCheck() {
    try {
      const r = await listPopular(1);
      return { ok: r.length > 0, checkedAt: Date.now() };
    } catch {
      return { ok: false, checkedAt: Date.now() };
    }
  }
  return { key: CYCOMIC.key, name: CYCOMIC.name, home: CYCOMIC.home, search, listPopular, listLatest, getTitle, getPages, healthCheck, log };
}
