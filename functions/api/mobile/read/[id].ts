/** GET /api/mobile/read/:id — 手機 App native Reader JSON（頁圖經 /i/；pending 回 pending:true） */

import type { AppEnv } from '../../../_lib/d1';
import { jsonResponse } from '../../../_lib/d1';
import { getChapterTitleState, firstReadableChapterId, neighbourReadableChapters } from '../../../_lib/d1';
import { parsePageUrls, MOBILE_CORS } from '../../../_lib/catalog';

export const onRequestGet: PagesFunction<AppEnv> = async ({ env, params }) => {
  const db = env.DB;
  if (!db) return jsonResponse({ ok: false, error: 'DB binding missing' }, 503, MOBILE_CORS);
  const raw = params.id as string | string[] | undefined;
  const id = (Array.isArray(raw) ? raw.join('/') : String(raw ?? '')).replace(/\/+$/, '');
  if (!id) return jsonResponse({ ok: false, error: 'id required' }, 400, MOBILE_CORS);
  const st = await getChapterTitleState(db, id);
  if (!st) return jsonResponse({ ok: false, error: 'chapter not found' }, 404, MOBILE_CORS);
  if (st.hidden === 1 || st.mode === 'L0') return jsonResponse({ ok: false, error: 'gone', gone: true }, 410, MOBILE_CORS);
  const epoch = Number(st.epoch ?? 1) || 1;
  const pagesOrigin = parsePageUrls(st.pages_json);
  const base = {
    titleId: st.title_id,
    slug: st.slug,
    title: st.title_hant,
    titleHans: st.title_hans,
    author: st.author_hant,
    cover: st.cover_url,
    chapterId: st.chapter_id,
    chapterTitle: st.chapter_title_hant,
    chapterTitleHans: st.chapter_title_hans,
    ord: Number(st.ord ?? 0),
    ageRating: st.age_rating === 'r18' ? 'r18' : st.age_rating === 'r15' ? 'r15' : 'general',
  };
  if (pagesOrigin.length === 0) {
    let readableId: string | null = null;
    try {
      readableId = await firstReadableChapterId(db, st.title_id);
    } catch {
      /* ignore */
    }
    return jsonResponse({ ok: true, pending: true, ...base, pages: [], firstReadableId: readableId }, 200, MOBILE_CORS);
  }
  let neighbours = { prevId: null as string | null, nextId: null as string | null };
  try {
    neighbours = await neighbourReadableChapters(db, st.title_id, Number(st.ord ?? 0));
  } catch {
    /* ignore */
  }
  const prefix = `/i/${encodeURIComponent(st.chapter_source)}/${encodeURIComponent(st.chapter_source_key)}/${encodeURIComponent(st.chapter_source_id)}/${encodeURIComponent(st.chapter_source_lookup_id)}`;
  const pages = pagesOrigin.map((_, i) => `${prefix}/${i}?v=${epoch}`);
  return jsonResponse(
    {
      ok: true,
      pending: false,
      ...base,
      pages,
      total: pages.length,
      prevId: neighbours.prevId,
      nextId: neighbours.nextId,
    },
    200,
    MOBILE_CORS,
  );
};
