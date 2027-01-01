/** GET /api/admin/titles — D1 作品列表（連章節數、狀態）；PATCH — 改 mode / hidden（寫 audit_log） */

import type { AppEnv } from '../../_lib/d1';
import { jsonResponse } from '../../_lib/d1';
import { withAuth } from './_auth';

interface TitleApiRow {
  id: string;
  slug: string;
  title_hant: string;
  title_hans: string;
  author_hant: string;
  source: string;
  external_id: string;
  external_key: string;
  mode: string;
  hidden: number;
  epoch: number;
  age_rating: string;
  age_rating_source: string;
  hot: number;
  latest_chapter_hant: string | null;
  chapter_count: number;
  internal_chapters: number;
}

const SELECT_TITLES = `SELECT t.id, t.slug, t.title_hant, t.title_hans, t.author_hant, t.source, t.external_id, t.external_key,
  t.mode, t.hidden, t.epoch, t.age_rating, t.age_rating_source, t.hot, t.latest_chapter_hant, t.internal_chapters,
  (SELECT COUNT(*) FROM chapter c WHERE c.title_id = t.id AND c.is_alt = 0) AS chapter_count
  FROM title t`;

export const onRequestGet: PagesFunction<AppEnv> = async ({ request, env }) =>
  withAuth(request, env, async () => {
    const db = env.DB;
    if (!db) return jsonResponse({ ok: false, error: 'DB binding missing' }, 503);
    const res = await db.prepare(`${SELECT_TITLES} ORDER BY t.hot DESC, t.id ASC`).all<TitleApiRow>();
    const takedowns = await db
      .prepare(
        `SELECT k.id, k.title_id, t.title_hant AS title, k.scope, k.claimant, k.contact, k.note, k.evidence, k.state,
                k.received_at, k.acted_at, k.purge_verified_at
         FROM takedown k LEFT JOIN title t ON t.id = k.title_id
         ORDER BY k.id DESC LIMIT 200`,
      )
      .all();
    const audit = await db
      .prepare('SELECT id, actor, action, target, payload, created_at FROM audit_log ORDER BY id DESC LIMIT 100')
      .all();
    const crawlRuns = await db
      .prepare('SELECT id, source, status, started_at, finished_at, stats, error FROM crawl_run ORDER BY id DESC LIMIT 12')
      .all();
    const crawlJobs = await db
      .prepare('SELECT status, COUNT(*) AS count FROM crawl_job GROUP BY status')
      .all<{ status: string; count: number }>();
    const sourceHealth = await db
      .prepare('SELECT source, last_ok_at, last_fail_at, success_count, fail_count, last_error, updated_at FROM source_health ORDER BY source')
      .all()
      .catch(() => ({ results: [] }));
    return jsonResponse({
      ok: true,
      titles: res.results ?? [],
      takedowns: takedowns.results ?? [],
      audit: audit.results ?? [],
      crawlRuns: crawlRuns.results ?? [],
      crawlJobs: crawlJobs.results ?? [],
      sourceHealth: sourceHealth.results ?? [],
    });
  });

export const onRequestPatch: PagesFunction<AppEnv> = async ({ request, env }) =>
  withAuth(request, env, async (ctx) => {
    const db = env.DB;
    if (!db) return jsonResponse({ ok: false, error: 'DB binding missing' }, 503);
    const body = (await request.json().catch(() => null)) as {
      id?: string;
      mode?: string;
      hidden?: boolean;
      ageRating?: string;
    } | null;
    const id = String(body?.id ?? '').trim();
    if (!id) return jsonResponse({ ok: false, error: 'id required' }, 400);
    const before = await db.prepare('SELECT id, mode, hidden, epoch, age_rating, age_rating_source FROM title WHERE id = ?').bind(id).first<{
      id: string;
      mode: string;
      hidden: number;
      epoch: number;
      age_rating: string;
      age_rating_source: string;
    }>();
    if (!before) return jsonResponse({ ok: false, error: 'title not found' }, 404);

    const mode = body?.mode ?? before.mode;
    if (!['L0', 'L1', 'L2', 'L3'].includes(mode)) return jsonResponse({ ok: false, error: 'bad mode' }, 400);
    const hidden = body?.hidden !== undefined ? (body.hidden ? 1 : 0) : mode === 'L0' ? 1 : 0;
    const epoch = before.mode !== 'L0' && mode === 'L0' ? Number(before.epoch ?? 1) + 1 : Number(before.epoch ?? 1);
    const ageRating = body?.ageRating !== undefined ? String(body.ageRating) : before.age_rating;
    if (!['general', 'r15', 'r18'].includes(ageRating)) return jsonResponse({ ok: false, error: 'bad ageRating' }, 400);
    const ageSource = body?.ageRating !== undefined ? 'manual' : before.age_rating_source;

    await db
      .prepare('UPDATE title SET mode = ?, hidden = ?, epoch = ?, age_rating = ?, age_rating_source = ?, updated_at = unixepoch() WHERE id = ?')
      .bind(mode, hidden, epoch, ageRating, ageSource, id)
      .run();
    await db
      .prepare("INSERT INTO audit_log (actor, action, target, payload) VALUES (?, ?, ?, ?)")
      .bind(
        ctx.actor,
        body?.ageRating !== undefined ? 'title.rating' : 'title.mode',
        id,
        JSON.stringify({
          from: { mode: before.mode, hidden: before.hidden, epoch: before.epoch, ageRating: before.age_rating },
          to: { mode, hidden, epoch, ageRating },
        }),
      )
      .run();
    return jsonResponse({ ok: true, id, mode, hidden, epoch, ageRating, ageSource });
  });
