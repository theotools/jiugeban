/** GET /api/admin/takedowns — takedown log（D1） */

import type { AppEnv } from '../../_lib/d1';
import { jsonResponse } from '../../_lib/d1';
import { withAuth } from './_auth';

export const onRequestGet: PagesFunction<AppEnv> = async ({ request, env }) =>
  withAuth(request, env, async () => {
    const db = env.DB;
    if (!db) return jsonResponse({ ok: false, error: 'DB binding missing' }, 503);
    const res = await db
      .prepare(
        `SELECT k.id, k.title_id, t.title_hant AS title, k.scope, k.claimant, k.contact, k.note, k.evidence, k.state,
                k.received_at, k.acted_at, k.purge_verified_at
         FROM takedown k LEFT JOIN title t ON t.id = k.title_id
         ORDER BY k.id DESC LIMIT 500`,
      )
      .all();
    return jsonResponse({ ok: true, takedowns: res.results ?? [] });
  });
