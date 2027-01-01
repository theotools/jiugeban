/** 共用 D1／Pages Functions 型別同查詢（functions/_lib 唔會出 route） */

export interface AppEnv {
  DB?: D1Database;
  IMAGES?: R2Bucket;
  ASSETS?: Fetcher;
  ACCESS_TEAM?: string;
  ACCESS_AUD?: string;
  ALLOW_EMAILS?: string;
  ADMIN_TOKEN?: string;
  CF_ZONE_ID?: string;
  CF_API_TOKEN?: string;
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  PUBLIC_SITE?: string;
}

export interface TitleStateRow {
  id: string;
  slug: string;
  source: string;
  external_id: string;
  external_key: string;
  hidden: number;
  mode: string;
  epoch: number;
}

export async function getTitleBySlug(db: D1Database, slug: string): Promise<TitleStateRow | null> {
  return (
    (await db
      .prepare('SELECT id, slug, source, external_id, external_key, hidden, mode, epoch FROM title WHERE slug = ? LIMIT 1')
      .bind(slug)
      .first<TitleStateRow>()) ?? null
  );
}

export async function getTitleById(db: D1Database, id: string): Promise<TitleStateRow | null> {
  return (
    (await db
      .prepare('SELECT id, slug, source, external_id, external_key, hidden, mode, epoch FROM title WHERE id = ? LIMIT 1')
      .bind(id)
      .first<TitleStateRow>()) ?? null
  );
}

export interface ChapterStateRow {
  chapter_id: string;
  title_id: string;
  slug: string;
  title_hant: string;
  title_hans: string;
  author_hant: string;
  cover_url: string;
  chapter_title_hant: string;
  chapter_title_hans: string;
  ord: number;
  source: string;
  external_key: string;
  hidden: number;
  mode: string;
  epoch: number;
  chapter_source: string;
  chapter_source_key: string;
  chapter_source_id: string;
  chapter_source_lookup_id: string;
  pages_json: string;
  age_rating: string;
}

export async function getChapterTitleState(db: D1Database, chapterId: string): Promise<ChapterStateRow | null> {
  return (
    (await db
      .prepare(
        `SELECT c.id AS chapter_id, t.id AS title_id, t.slug AS slug, t.title_hant AS title_hant, t.title_hans AS title_hans,
                t.author_hant AS author_hant, t.cover_url AS cover_url, COALESCE(NULLIF(t.age_rating, ''), 'general') AS age_rating,
                c.title_hant AS chapter_title_hant, c.title_hans AS chapter_title_hans, c.ord AS ord,
                t.source AS source, t.external_key AS external_key, t.hidden AS hidden, t.mode AS mode, t.epoch AS epoch,
                COALESCE(NULLIF(c.source, ''), t.source) AS chapter_source,
                COALESCE(NULLIF(c.source_external_key, ''), t.external_key) AS chapter_source_key,
                COALESCE(NULLIF(c.source_external_id, ''), t.external_id) AS chapter_source_id,
                COALESCE(NULLIF(c.actual_source_chapter_id, ''), c.source_chapter_id) AS chapter_source_lookup_id,
                c.pages_json AS pages_json
         FROM chapter c JOIN title t ON t.id = c.title_id
         WHERE c.id = ? LIMIT 1`,
      )
      .bind(chapterId)
      .first<ChapterStateRow>()) ?? null
  );
}

export async function neighbourReadableChapters(
  db: D1Database,
  titleId: string,
  ord: number,
): Promise<{ prevId: string | null; nextId: string | null }> {
  const [prev, next] = await Promise.all([
    db
      .prepare('SELECT id FROM chapter WHERE title_id = ? AND has_pages = 1 AND ord < ? ORDER BY ord DESC LIMIT 1')
      .bind(titleId, ord)
      .first<{ id: string }>(),
    db
      .prepare('SELECT id FROM chapter WHERE title_id = ? AND has_pages = 1 AND ord > ? ORDER BY ord ASC LIMIT 1')
      .bind(titleId, ord)
      .first<{ id: string }>(),
  ]);
  return { prevId: prev?.id ?? null, nextId: next?.id ?? null };
}

export async function firstReadableChapterId(db: D1Database, titleId: string): Promise<string | null> {
  const row = await db
    .prepare('SELECT id FROM chapter WHERE title_id = ? AND has_pages = 1 ORDER BY ord ASC LIMIT 1')
    .bind(titleId)
    .first<{ id: string }>();
  return row?.id ?? null;
}

/** hidden=1 或 mode='L0' 都當下架（搜尋、runtime gate 用） */
export async function listHiddenTitleIds(db: D1Database): Promise<Set<string>> {
  const res = await db.prepare("SELECT id FROM title WHERE hidden = 1 OR mode = 'L0'").all<{ id: string }>();
  return new Set((res.results ?? []).map((r) => r.id));
}

export function jsonResponse(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...extra,
    },
  });
}

export function goneHtml(title: string): Response {
  const safe = title.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c] ?? c);
  return new Response(
    `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>作品已下架 | 九格半 9½</title><style>body{font-family:system-ui,sans-serif;background:#0b0b0e;color:#f4efe4;display:grid;place-items:center;min-height:100vh;margin:0;padding:24px;text-align:center}a{color:#ff5a36}</style></head><body><main><h1>此作品已下架</h1><p>${safe} 已按權利人要求暫停展示。</p><p><a href="/">返回九格半首頁</a></p></main></body></html>`,
    {
      status: 410,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'x-jgb-runtime': 'd1-gone',
      },
    },
  );
}
