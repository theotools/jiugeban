/** Mobile App／JSON API 共用作品查詢（只讀 D1，跟 hidden／L0 gate） */

export interface CatalogTitleRow {
  id: string;
  slug: string;
  source: string;
  title_hant: string;
  title_hans: string;
  author_hant: string;
  author_hans: string;
  status: string;
  status_label: string;
  tags_hant: string;
  tags_hans: string;
  description_hant: string;
  description_hans: string;
  cover_url: string;
  mode: string;
  hot: number;
  latest_chapter_hant: string | null;
  last_updated_at: number | null;
  internal_chapters: number;
  lines_json: string;
  chapter_count?: number;
  age_rating?: string;
}

function parseArray(raw: unknown): string[] {
  try {
    const v = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function parseLines(raw: unknown): { source: string; sourceName: string }[] {
  try {
    const arr = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((l) => l && typeof l === 'object' && typeof (l as { source?: unknown }).source === 'string')
      .map((l) => {
        const o = l as { source: string; sourceName?: string };
        return { source: o.source, sourceName: o.sourceName ?? o.source };
      });
  } catch {
    return [];
  }
}

export interface CatalogTitle {
  id: string;
  slug: string;
  source: string;
  title: string;
  titleHans: string;
  author: string;
  authorHans: string;
  status: string;
  statusLabel: string;
  tags: string[];
  tagsHans: string[];
  description: string;
  descriptionHans: string;
  cover: string;
  mode: string;
  hot: number;
  latestChapter: string;
  lastUpdatedAt: number | null;
  readableCount: number;
  chapterCount: number;
  lines: { source: string; sourceName: string }[];
  ageRating: 'general' | 'r15' | 'r18';
}

export function mapCatalogTitle(r: CatalogTitleRow): CatalogTitle {
  return {
    id: r.id,
    slug: r.slug,
    source: r.source,
    title: r.title_hant,
    titleHans: r.title_hans || r.title_hant,
    author: r.author_hant || '',
    authorHans: r.author_hans || r.author_hant || '',
    status: r.status || 'unknown',
    statusLabel: r.status_label || '',
    tags: parseArray(r.tags_hant),
    tagsHans: parseArray(r.tags_hans),
    description: r.description_hant || '',
    descriptionHans: r.description_hans || r.description_hant || '',
    cover: r.cover_url || '',
    mode: r.mode,
    hot: Number(r.hot ?? 0),
    latestChapter: r.latest_chapter_hant || '',
    lastUpdatedAt: r.last_updated_at ?? null,
    readableCount: Number(r.internal_chapters ?? 0),
    chapterCount: Number(r.chapter_count ?? 0),
    lines: parseLines(r.lines_json),
    ageRating: r.age_rating === 'r18' ? 'r18' : r.age_rating === 'r15' ? 'r15' : 'general',
  };
}

const SELECT_TITLE = `
  SELECT t.id, t.slug, t.source, t.title_hant, t.title_hans, t.author_hant, t.author_hans,
         t.status, t.status_label, t.tags_hant, t.tags_hans, t.description_hant, t.description_hans,
         t.cover_url, t.mode, t.hot, t.latest_chapter_hant, t.last_updated_at, t.internal_chapters, t.lines_json,
         COALESCE(NULLIF(t.age_rating, ''), 'general') AS age_rating,
         (SELECT COUNT(*) FROM chapter c WHERE c.title_id = t.id) AS chapter_count
  FROM title t
  WHERE t.hidden = 0 AND t.mode != 'L0'
`;

function clampLimit(raw: unknown, fallback = 30, max = 100): number {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.min(max, Math.floor(n)) : fallback;
}

export async function listCatalogTitles(
  db: D1Database,
  opts: { limit?: unknown; offset?: unknown; q?: string; tag?: string; sort?: string } = {},
): Promise<CatalogTitle[]> {
  const limit = clampLimit(opts.limit, 30, 60);
  const offsetRaw = Number(opts.offset ?? 0);
  const offset = Number.isFinite(offsetRaw) && offsetRaw > 0 ? Math.floor(offsetRaw) : 0;
  const q = String(opts.q ?? '').trim();
  const tag = String(opts.tag ?? '').trim();
  const sort =
    opts.sort === 'updated'
      ? 't.last_updated_at DESC, t.hot DESC, t.id ASC'
      : opts.sort === 'readable'
        ? 't.internal_chapters DESC, t.hot DESC, t.id ASC'
        : 't.hot DESC, t.id ASC';
  const filters: string[] = [];
  const binds: unknown[] = [];
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    filters.push(
      `(t.title_hant LIKE ? ESCAPE '\\' OR t.title_hans LIKE ? ESCAPE '\\'
        OR t.author_hant LIKE ? ESCAPE '\\' OR t.author_hans LIKE ? ESCAPE '\\' OR t.aliases LIKE ? ESCAPE '\\')`,
    );
    binds.push(like, like, like, like, like);
  }
  if (tag) {
    const tagLike = `%${tag.replace(/[\\%_]/g, '\\$&')}%`;
    filters.push(`(t.tags_hant LIKE ? ESCAPE '\\' OR t.tags_hans LIKE ? ESCAPE '\\')`);
    binds.push(tagLike, tagLike);
  }
  const where = filters.length ? ` AND ${filters.join(' AND ')}` : '';
  const res = await db
    .prepare(`${SELECT_TITLE}${where} ORDER BY ${sort} LIMIT ? OFFSET ?`)
    .bind(...binds, limit, offset)
    .all<CatalogTitleRow>();
  return (res.results ?? []).map(mapCatalogTitle);
}

export async function listTrendingTitles(db: D1Database, limitRaw: unknown, offsetRaw?: unknown): Promise<CatalogTitle[]> {
  const limit = clampLimit(limitRaw, 50, 60);
  const offsetRawN = Number(offsetRaw ?? 0);
  const offset = Number.isFinite(offsetRawN) && offsetRawN > 0 ? Math.floor(offsetRawN) : 0;
  let ids: string[] = [];
  try {
    const ev = await db
      .prepare(
        `SELECT title_id, COUNT(*) AS score FROM title_event
         WHERE created_at >= unixepoch() - 7 * 86400 AND title_id != ''
         GROUP BY title_id ORDER BY score DESC, MAX(created_at) DESC LIMIT ? OFFSET ?`,
      )
      .bind(limit, offset)
      .all<{ title_id: string }>();
    ids = (ev.results ?? []).map((r) => r.title_id);
  } catch {
    ids = [];
  }
  if (ids.length === 0) return listCatalogTitles(db, { limit, offset, sort: 'hot' });
  const placeholders = ids.map(() => '?').join(', ');
  const res = await db
    .prepare(`${SELECT_TITLE} AND t.id IN (${placeholders})`)
    .bind(...ids)
    .all<CatalogTitleRow>();
  const byId = new Map((res.results ?? []).map((r) => [r.id, mapCatalogTitle(r)]));
  const out = ids.map((id) => byId.get(id)).filter((t): t is CatalogTitle => Boolean(t));
  if (out.length < limit) {
    // 少過 limit 時用熱門榜補齊，令飆升榜仍然有足夠推薦
    const hot = await listCatalogTitles(db, { limit, offset: 0, sort: 'hot' });
    const seen = new Set(out.map((t) => t.id));
    for (const t of hot) {
      if (out.length >= limit) break;
      if (!seen.has(t.id)) {
        out.push(t);
        seen.add(t.id);
      }
    }
  }
  return out;
}

export interface CatalogChapter {
  id: string;
  canonicalId: string;
  title: string;
  titleHans: string;
  ord: number;
  pageCount: number;
  hasPages: boolean;
  source: string;
  variantCount: number;
}

export async function getCatalogTitleDetail(
  db: D1Database,
  slug: string,
): Promise<{ title: CatalogTitle; chapters: CatalogChapter[]; latestReadableChapter: CatalogChapter | null } | null> {
  const row = await db
    .prepare(`${SELECT_TITLE} AND t.slug = ? LIMIT 1`)
    .bind(slug)
    .first<CatalogTitleRow>();
  if (!row) return null;
  const chaptersRes = await db
    .prepare(
      `SELECT id, title_hant, title_hans, ord, page_count, has_pages, is_alt,
              COALESCE(NULLIF(canonical_chapter_id, ''), id) AS group_id,
              COALESCE(NULLIF(source, ''), ?) AS source
       FROM chapter WHERE title_id = ? ORDER BY ord ASC, id ASC`,
    )
    .bind(row.source, row.id)
    .all<{
      id: string;
      title_hant: string;
      title_hans: string;
      ord: number;
      page_count: number;
      has_pages: number;
      is_alt: number;
      group_id: string;
      source: string;
    }>();

  // 將 canonical row + alt 版本 group 成同一話；揀最佳可讀 variant 做 reader target
  const groups = new Map<string, NonNullable<typeof chaptersRes.results>>();
  for (const r of chaptersRes.results ?? []) {
    const list = groups.get(r.group_id);
    if (list) list.push(r);
    else groups.set(r.group_id, [r]);
  }
  const chapters: CatalogChapter[] = [];
  for (const [canonicalId, list] of groups) {
    const canonical = list.find((r) => Number(r.is_alt ?? 0) === 0) ?? list[0]!;
    const readable = list.filter((r) => Number(r.has_pages ?? 0) === 1);
    const best =
      readable.find((r) => Number(r.is_alt ?? 0) === 0) ??
      readable.slice().sort((a, b) => Number(b.page_count ?? 0) - Number(a.page_count ?? 0))[0] ??
      canonical;
    chapters.push({
      id: best.id,
      canonicalId,
      title: canonical.title_hant,
      titleHans: canonical.title_hans || canonical.title_hant,
      ord: Number(canonical.ord ?? 0),
      pageCount: Number(best.page_count ?? 0),
      hasPages: Number(best.has_pages ?? 0) === 1,
      source: best.source,
      variantCount: list.length,
    });
  }
  chapters.sort((a, b) => Number(b.hasPages) - Number(a.hasPages) || a.ord - b.ord || a.canonicalId.localeCompare(b.canonicalId));
  const latestReadableChapter = chapters.filter((c) => c.hasPages).sort((a, b) => b.ord - a.ord)[0] ?? null;
  const title: CatalogTitle = {
    ...mapCatalogTitle(row),
    chapterCount: chapters.length,
    readableCount: chapters.filter((c) => c.hasPages).length,
  };
  return { title, chapters, latestReadableChapter };
}

export function parsePageUrls(raw: unknown): string[] {
  try {
    const arr = typeof raw === 'string' ? JSON.parse(raw || '[]') : raw;
    if (!Array.isArray(arr)) return [];
    return arr.filter((u): u is string => typeof u === 'string' && /^https?:\/\//.test(u));
  } catch {
    return [];
  }
}

export const MOBILE_CORS = { 'access-control-allow-origin': '*' };
