/**
 * /api/chapter/interact — 第九格半：章節表情反應＋短評
 * GET  ?chapterId=... → { reactions, comments, me }
 * POST { chapterId, action: 'react' | 'comment', emoji?, body?, spoiler? }
 */

import type { AppEnv } from '../../_lib/d1';
import { jsonResponse } from '../../_lib/d1';
import { getAuth } from '../../_lib/auth';

const EMOJIS = ['🔥', '😭', '😂', '❤️', '👏', '😱'];

interface ChapterRef {
  title_id: string;
}

export const onRequestGet: PagesFunction<AppEnv> = async ({ request, env }) => {
  const db = env.DB;
  if (!db) return jsonResponse({ ok: false, error: 'DB binding missing' }, 503);
  const url = new URL(request.url);
  const chapterId = (url.searchParams.get('chapterId') ?? '').trim().slice(0, 300);
  if (!chapterId) return jsonResponse({ ok: false, error: 'chapterId required' }, 400);
  const [reactions, comments, auth] = await Promise.all([
    db.prepare('SELECT emoji, count FROM chapter_reaction WHERE chapter_id = ? ORDER BY count DESC').bind(chapterId).all<{ emoji: string; count: number }>(),
    db
      .prepare(
        `SELECT id, display_name, body, spoiler, created_at FROM chapter_comment
         WHERE chapter_id = ? AND status = 'visible' ORDER BY id DESC LIMIT 50`,
      )
      .bind(chapterId)
      .all<{ id: number; display_name: string; body: string; spoiler: number; created_at: number }>(),
    getAuth(request, env).catch(() => null),
  ]);
  const counts = new Map((reactions.results ?? []).map((r) => [r.emoji, Number(r.count ?? 0)]));
  return jsonResponse({
    ok: true,
    chapterId,
    emojis: EMOJIS,
    reactions: EMOJIS.map((emoji) => ({ emoji, count: counts.get(emoji) ?? 0 })),
    comments: (comments.results ?? []).map((c) => ({
      id: c.id,
      displayName: c.display_name || '讀者',
      body: c.body,
      spoiler: Number(c.spoiler ?? 0) === 1,
      createdAt: c.created_at,
    })),
    me: auth ? { name: auth.user.display_name || auth.user.email.split('@')[0] || '讀者' } : null,
  });
};

export const onRequestPost: PagesFunction<AppEnv> = async ({ request, env }) => {
  const db = env.DB;
  if (!db) return jsonResponse({ ok: false, error: 'DB binding missing' }, 503);
  const body = (await request.json().catch(() => null)) as
    | { chapterId?: string; action?: string; emoji?: string; body?: string; spoiler?: boolean }
    | null;
  const chapterId = String(body?.chapterId ?? '').trim().slice(0, 300);
  const action = String(body?.action ?? '');
  if (!chapterId) return jsonResponse({ ok: false, error: 'chapterId required' }, 400);
  const chapter = await db.prepare('SELECT title_id FROM chapter WHERE id = ? LIMIT 1').bind(chapterId).first<ChapterRef>();
  if (!chapter) return jsonResponse({ ok: false, error: 'chapter not found' }, 404);

  if (action === 'react') {
    const emoji = String(body?.emoji ?? '').trim();
    if (!EMOJIS.includes(emoji)) return jsonResponse({ ok: false, error: 'bad emoji' }, 400);
    await db
      .prepare(
        `INSERT INTO chapter_reaction (chapter_id, title_id, emoji, count, updated_at)
         VALUES (?, ?, ?, 1, unixepoch())
         ON CONFLICT(chapter_id, emoji) DO UPDATE SET count = count + 1, updated_at = unixepoch()`,
      )
      .bind(chapterId, chapter.title_id, emoji)
      .run();
    const reactions = await db
      .prepare('SELECT emoji, count FROM chapter_reaction WHERE chapter_id = ?')
      .bind(chapterId)
      .all<{ emoji: string; count: number }>();
    const counts = new Map((reactions.results ?? []).map((r) => [r.emoji, Number(r.count ?? 0)]));
    return jsonResponse({ ok: true, reactions: EMOJIS.map((e) => ({ emoji: e, count: counts.get(e) ?? 0 })) });
  }

  if (action === 'comment') {
    const auth = await getAuth(request, env);
    if (!auth) return jsonResponse({ ok: false, error: '請先登入再留言' }, 401);
    const text = String(body?.body ?? '').replace(/\s+/g, ' ').trim().slice(0, 500);
    if (!text) return jsonResponse({ ok: false, error: '留言不可空白' }, 400);
    const spoiler = body?.spoiler ? 1 : 0;
    const displayName = (auth.user.display_name || auth.user.email.split('@')[0] || '讀者').slice(0, 40);
    const res = await db
      .prepare(
        `INSERT INTO chapter_comment (chapter_id, title_id, user_id, display_name, body, spoiler)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .bind(chapterId, chapter.title_id, auth.user.id, displayName, text, spoiler)
      .run();
    const id = Number(res.meta?.last_row_id ?? 0);
    return jsonResponse({
      ok: true,
      comment: { id, displayName, body: text, spoiler: Boolean(spoiler), createdAt: Math.floor(Date.now() / 1000) },
    });
  }

  return jsonResponse({ ok: false, error: 'bad action' }, 400);
};
