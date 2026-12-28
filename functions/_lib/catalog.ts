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
  };
}

const SELECT_TITLE = `
  SELECT t.id, t.slug, t.source, t.title_hant, t.title_hans, t.author_hant, t.author_hans,
         t.status, t.status_label, t.tags_hant, t.tags_hans, t.description_hant, t.description_hans,
         t.cover_url, t.mode, t.hot, t.latest_chapter_hant, t.last_updated_at, t.internal_chapters, t.lines_json,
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
  opts: { limit?: unknown; offset?: unknown; q?: string } = {},
): Promise<CatalogTitle[]> {
  const limit = clampLimit(opts.limit, 30, 60);
  const offsetRaw = Number(opts.offset ?? 0);
  const offset = Number.isFinite(offsetRaw) && offsetRaw > 0 ? Math.floor(offsetRaw) : 0;
  const q = String(opts.q ?? '').trim();
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    const res = await db
      .prepare(
        `${SELECT_TITLE} AND (t.title_hant LIKE ? ESCAPE '\\' OR t.title_hans LIKE ? ESCAPE '\\'
          OR t.author_hant LIKE ? ESCAPE '\\' OR t.author_hans LIKE ? ESCAPE '\\' OR t.aliases LIKE ? ESCAPE '\\')
         ORDER BY t.hot DESC, t.id ASC LIMIT ? OFFSET ?`,
      )
      .bind(like, like, like, like, like, limit, offset)
      .all<CatalogTitleRow>();
    return (res.results ?? []).map(mapCatalogTitle);
  }
  const res = await db
    .prepare(`${SELECT_TITLE} ORDER BY t.hot DESC, t.id ASC LIMIT ? OFFSET ?`)
    .bind(limit, offset)
    .all<CatalogTitleRow>();
  return (res.results ?? []).map(mapCatalogTitle);
}

export interface CatalogChapter {
  id: string;
  title: string;
  titleHans: string;
  ord: number;
  pageCount: number;
  hasPages: boolean;
  source: string;
}

export async function getCatalogTitleDetail(db: D1Database, slug: string): Promise<{ title: CatalogTitle; chapters: CatalogChapter[] } | null> {
  const row = await db
    .prepare(`${SELECT_TITLE} AND t.slug = ? LIMIT 1`)
    .bind(slug)
    .first<CatalogTitleRow>();
  if (!row) return null;
  const chaptersRes = await db
    .prepare(
      `SELECT id, title_hant, title_hans, ord, page_count, has_pages, COALESCE(NULLIF(source, ''), ?) AS source
       FROM chapter WHERE title_id = ? ORDER BY has_pages DESC, ord ASC, id ASC`,
    )
    .bind(row.source, row.id)
    .all<{
      id: string;
      title_hant: string;
      title_hans: string;
      ord: number;
      page_count: number;
      has_pages: number;
      source: string;
    }>();
  const chapters: CatalogChapter[] = (chaptersRes.results ?? []).map((c) => ({
    id: c.id,
    title: c.title_hant,
    titleHans: c.title_hans || c.title_hant,
    ord: Number(c.ord ?? 0),
    pageCount: Number(c.page_count ?? 0),
    hasPages: Number(c.has_pages ?? 0) === 1,
    source: c.source,
  }));
  return { title: mapCatalogTitle(row), chapters };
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
