/**
 * POST /api/admin/takedown — L0 下架（即時）
 * body: { titleId, claimant?, contact?, note?, evidence?, scope? }
 *
 * 流程：title mode='L0', hidden=1, epoch+1 → takedown(acting) → R2 prefix delete+verify；
 *      有 CF_ZONE_ID/CF_API_TOKEN 就 purge cache → takedown(state='done', purge_verified_at)。
 */

import type { AppEnv } from '../../_lib/d1';
import { jsonResponse } from '../../_lib/d1';
import { withAuth } from './_auth';
import { purgeTitleAssets, type PurgeLine } from './_purge';

export const onRequestPost: PagesFunction<AppEnv> = async ({ request, env }) =>
  withAuth(request, env, async (ctx) => {
    const db = env.DB;
    if (!db) return jsonResponse({ ok: false, error: 'DB binding missing' }, 503);
    const body = (await request.json().catch(() => null)) as
      | { titleId?: string; claimant?: string; contact?: string; note?: string; evidence?: string; scope?: string }
      | null;
    const titleId = String(body?.titleId ?? '').trim();
    if (!titleId) return jsonResponse({ ok: false, error: 'titleId required' }, 400);
    const scope = body?.scope && ['L0', 'L1', 'L2', 'L3', 'page'].includes(body.scope) ? body.scope : 'L0';

    const title = await db
      .prepare('SELECT id, slug, source, external_id, external_key, mode, hidden, epoch, lines_json FROM title WHERE id = ?')
      .bind(titleId)
      .first<{
        id: string;
        slug: string;
        source: string;
        external_id: string;
        external_key: string;
        mode: string;
        hidden: number;
        epoch: number;
        lines_json: string;
      }>();
    if (!title) return jsonResponse({ ok: false, error: 'title not found' }, 404);

    const now = Math.floor(Date.now() / 1000);
    const nextEpoch = Number(title.epoch ?? 1) + 1;
    let lines: PurgeLine[] = [{ source: title.source, externalKey: title.external_key }];
    try {
      const parsed = JSON.parse(title.lines_json || '[]') as Array<{ source?: string; externalKey?: string }>;
      const fromLines = parsed
        .filter((l) => l && typeof l.source === 'string' && typeof l.externalKey === 'string')
        .map((l) => ({ source: l.source!, externalKey: l.externalKey! }));
      if (fromLines.length) lines = fromLines;
    } catch {
      /* keep primary */
    }

    const td = await db
      .prepare(
        `INSERT INTO takedown (title_id, scope, claimant, contact, note, evidence, state, received_at, deadline_at, acted_at)
         VALUES (?, ?, ?, ?, ?, ?, 'acting', ?, ?, ?)`,
      )
      .bind(
        titleId,
        scope,
        String(body?.claimant ?? '').slice(0, 300),
        String(body?.contact ?? '').slice(0, 300),
        String(body?.note ?? '').slice(0, 2000),
        String(body?.evidence ?? '').slice(0, 2000),
        now,
        now + 48 * 3600,
        now,
      )
      .run();
    const takedownId = Number(td.meta?.last_row_id ?? 0);

    await db
      .prepare("UPDATE title SET mode = 'L0', hidden = 1, epoch = ?, updated_at = unixepoch() WHERE id = ?")
      .bind(nextEpoch, titleId)
      .run();
    await db
      .prepare("INSERT INTO audit_log (actor, action, target, payload) VALUES (?, 'takedown.create', ?, ?)")
      .bind(
        ctx.actor,
        titleId,
        JSON.stringify({ takedownId, scope, claimant: body?.claimant ?? '', fromMode: title.mode, epoch: nextEpoch }),
      )
      .run();

    let purge;
    try {
      purge = await purgeTitleAssets(env, lines, titleId);
    } catch (err) {
      purge = {
        prefixes: [],
        keysDeleted: 0,
        remaining: -1,
        r2Verified: false,
        cfPurge: 'failed' as const,
        cfError: err instanceof Error ? err.message : String(err),
      };
    }

    const purgeVerifiedAt = purge.r2Verified ? Math.floor(Date.now() / 1000) : null;
    await db
      .prepare("UPDATE takedown SET state = ?, purge_verified_at = ? WHERE id = ?")
      .bind(purge.r2Verified ? 'done' : 'acting', purgeVerifiedAt, takedownId)
      .run();
    await db
      .prepare("INSERT INTO audit_log (actor, action, target, payload) VALUES (?, 'cache.purge', ?, ?)")
      .bind(ctx.actor, titleId, JSON.stringify({ takedownId, ...purge }))
      .run();

    return jsonResponse({
      ok: true,
      takedownId,
      titleId,
      slug: title.slug,
      mode: 'L0',
      hidden: 1,
      epoch: nextEpoch,
      purge,
      purgeVerifiedAt,
      state: purge.r2Verified ? 'done' : 'acting',
    });
  });
