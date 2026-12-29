/** 書架／閱讀進度／每日狀態：D1 持久化、合併與 sanitize */

export interface BookEntry {
  id: string;
  slug: string;
  title: string;
  titleHans: string;
  cover: string;
  author?: string;
  group?: string;
  latestChapter?: string;
  latestReadableId?: string;
  latestReadableTitle?: string;
  latestReadableOrd?: number;
  at: number;
}

export interface HistoryEntry extends BookEntry {
  chapterId: string;
  chapterTitle: string;
  chapterTitleHans: string;
  page: number;
  total: number;
  at: number;
}

export interface DailyState {
  lastCheckIn: string;
  streak: number;
  coins: number;
  lastSpin: string;
  totalSpins: number;
  tickets: number;
  skins: number;
  badges: number;
  rewardedChapters: string[];
}

export interface UserState {
  books: BookEntry[];
  history: HistoryEntry[];
  daily: DailyState;
}

export interface SyncBody {
  books?: unknown;
  history?: unknown;
  daily?: unknown;
  mode?: string;
}

const MAX_BOOKS = 200;
const MAX_HISTORY = 40;
const MAX_CHAPTERS = 500;
const str = (v: unknown, max = 500) => String(v ?? '').slice(0, max);

function num(v: unknown, fallback = 0): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(1_000_000_000_000, Math.floor(n)));
}

function dateStr(v: unknown): string {
  const s = str(v, 20);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
}

export function emptyDaily(): DailyState {
  return {
    lastCheckIn: '',
    streak: 0,
    coins: 0,
    lastSpin: '',
    totalSpins: 0,
    tickets: 0,
    skins: 0,
    badges: 0,
    rewardedChapters: [],
  };
}

export function sanitizeDaily(raw: unknown): DailyState {
  const d = emptyDaily();
  if (!raw || typeof raw !== 'object') return d;
  const r = raw as Record<string, unknown>;
  d.lastCheckIn = dateStr(r.lastCheckIn);
  d.streak = num(r.streak);
  d.coins = num(r.coins);
  d.lastSpin = dateStr(r.lastSpin);
  d.totalSpins = num(r.totalSpins);
  d.tickets = num(r.tickets);
  d.skins = num(r.skins);
  d.badges = num(r.badges);
  if (Array.isArray(r.rewardedChapters)) {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const v of r.rewardedChapters) {
      const id = str(v, 200);
      if (id && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
    d.rewardedChapters = out.slice(-MAX_CHAPTERS);
  }
  return d;
}

export function sanitizeBooks(raw: unknown): BookEntry[] {
  if (!Array.isArray(raw)) return [];
  const map = new Map<string, BookEntry>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const id = str(r.id, 200);
    const slug = str(r.slug, 200);
    if (!id || !slug) continue;
    const entry: BookEntry = {
      id,
      slug,
      title: str(r.title, 300),
      titleHans: str(r.titleHans ?? r.title, 300),
      cover: str(r.cover, 1000),
      author: str(r.author, 200),
      group: str(r.group ?? '追緊', 20) || '追緊',
      latestChapter: str(r.latestChapter, 300),
      latestReadableId: str(r.latestReadableId, 300),
      latestReadableTitle: str(r.latestReadableTitle, 300),
      latestReadableOrd: num(r.latestReadableOrd),
      at: num(r.at, Date.now()),
    };
    const prev = map.get(id);
    if (!prev || entry.at >= prev.at) map.set(id, entry);
  }
  return [...map.values()].sort((a, b) => b.at - a.at).slice(0, MAX_BOOKS);
}

export function sanitizeHistory(raw: unknown): HistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  const map = new Map<string, HistoryEntry>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const chapterId = str(r.chapterId, 300);
    const id = str(r.id, 200);
    const slug = str(r.slug, 200);
    if (!chapterId || !id || !slug) continue;
    const entry: HistoryEntry = {
      id,
      slug,
      title: str(r.title, 300),
      titleHans: str(r.titleHans ?? r.title, 300),
      cover: str(r.cover, 1000),
      author: str(r.author, 200),
      chapterId,
      chapterTitle: str(r.chapterTitle, 300),
      chapterTitleHans: str(r.chapterTitleHans ?? r.chapterTitle, 300),
      page: Math.max(1, num(r.page, 1)),
      total: num(r.total),
      at: num(r.at, Date.now()),
    };
    const prev = map.get(chapterId);
    if (!prev || entry.at >= prev.at) map.set(chapterId, entry);
  }
  return [...map.values()].sort((a, b) => b.at - a.at).slice(0, MAX_HISTORY);
}

function maxByAt<T extends { at: number }>(a: T | undefined, b: T | undefined): T | undefined {
  if (!a) return b;
  if (!b) return a;
  return b.at > a.at ? b : a;
}

/** 合併 server + incoming；用嚟登入時合併訪客本機資料，避免覆蓋任何一邊 */
export function mergeState(server: UserState, incoming: UserState): UserState {
  const bookMap = new Map<string, BookEntry>();
  for (const b of server.books) bookMap.set(b.id, b);
  for (const b of incoming.books) bookMap.set(b.id, maxByAt(bookMap.get(b.id), b)!);

  const historyMap = new Map<string, HistoryEntry>();
  for (const h of server.history) historyMap.set(h.chapterId, h);
  for (const h of incoming.history) historyMap.set(h.chapterId, maxByAt(historyMap.get(h.chapterId), h)!);

  const s = server.daily;
  const i = incoming.daily;
  const laterCheck = i.lastCheckIn >= s.lastCheckIn ? i : s;
  const laterSpin = i.lastSpin >= s.lastSpin ? i : s;
  const rewards = new Set<string>([...s.rewardedChapters, ...i.rewardedChapters]);
  const daily: DailyState = {
    lastCheckIn: laterCheck.lastCheckIn,
    streak: laterCheck.streak,
    coins: Math.max(s.coins, i.coins),
    lastSpin: laterSpin.lastSpin,
    totalSpins: Math.max(s.totalSpins, i.totalSpins),
    tickets: Math.max(s.tickets, i.tickets),
    skins: Math.max(s.skins, i.skins),
    badges: Math.max(s.badges, i.badges),
    rewardedChapters: [...rewards].slice(-MAX_CHAPTERS),
  };

  return {
    books: [...bookMap.values()].sort((a, b) => b.at - a.at).slice(0, MAX_BOOKS),
    history: [...historyMap.values()].sort((a, b) => b.at - a.at).slice(0, MAX_HISTORY),
    daily,
  };
}

export function parseSyncBody(body: SyncBody | null): UserState {
  return {
    books: sanitizeBooks(body?.books),
    history: sanitizeHistory(body?.history),
    daily: sanitizeDaily(body?.daily),
  };
}

export async function readState(db: D1Database, userId: string): Promise<UserState> {
  const [bookRes, histRes, dailyRow] = await Promise.all([
    db
      .prepare('SELECT payload FROM user_bookshelf WHERE user_id = ? ORDER BY at DESC LIMIT ?')
      .bind(userId, MAX_BOOKS)
      .all<{ payload: string }>(),
    db
      .prepare('SELECT payload FROM user_history WHERE user_id = ? ORDER BY at DESC LIMIT ?')
      .bind(userId, MAX_HISTORY)
      .all<{ payload: string }>(),
    db.prepare('SELECT * FROM user_daily WHERE user_id = ? LIMIT 1').bind(userId).first<Record<string, unknown>>(),
  ]);

  const parseRows = <T>(rows: { payload: string }[] | undefined): T[] => {
    const out: T[] = [];
    for (const r of rows ?? []) {
      try {
        out.push(JSON.parse(r.payload) as T);
      } catch {
        /* ignore bad row */
      }
    }
    return out;
  };

  const books = sanitizeBooks(parseRows<BookEntry>(bookRes.results));
  const history = sanitizeHistory(parseRows<HistoryEntry>(histRes.results));
  const daily = dailyRow
    ? sanitizeDaily({
        lastCheckIn: dailyRow.last_check_in,
        streak: dailyRow.streak,
        coins: dailyRow.coins,
        lastSpin: dailyRow.last_spin,
        totalSpins: dailyRow.total_spins,
        tickets: dailyRow.tickets,
        skins: dailyRow.skins,
        badges: dailyRow.badges,
        rewardedChapters: (() => {
          try {
            return JSON.parse(String(dailyRow.rewarded_chapters ?? '[]'));
          } catch {
            return [];
          }
        })(),
      })
    : emptyDaily();
  return { books, history, daily };
}

export async function replaceState(db: D1Database, userId: string, state: UserState): Promise<void> {
  const clean: UserState = {
    books: sanitizeBooks(state.books),
    history: sanitizeHistory(state.history),
    daily: sanitizeDaily(state.daily),
  };
  const stmts: D1PreparedStatement[] = [
    db.prepare('DELETE FROM user_bookshelf WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM user_history WHERE user_id = ?').bind(userId),
  ];
  for (const b of clean.books) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO user_bookshelf (user_id, title_id, slug, payload, at, updated_at)
           VALUES (?, ?, ?, ?, ?, unixepoch())`,
        )
        .bind(userId, b.id, b.slug, JSON.stringify(b), b.at),
    );
  }
  for (const h of clean.history) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO user_history (user_id, chapter_id, title_id, payload, page, total, at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, unixepoch())`,
        )
        .bind(userId, h.chapterId, h.id, JSON.stringify(h), h.page, h.total, h.at),
    );
  }
  const d = clean.daily;
  stmts.push(
    db
      .prepare(
        `INSERT INTO user_daily (user_id, last_check_in, streak, coins, last_spin, total_spins, tickets, skins, badges, rewarded_chapters, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, unixepoch())
         ON CONFLICT(user_id) DO UPDATE SET
           last_check_in = excluded.last_check_in, streak = excluded.streak, coins = excluded.coins,
           last_spin = excluded.last_spin, total_spins = excluded.total_spins, tickets = excluded.tickets,
           skins = excluded.skins, badges = excluded.badges, rewarded_chapters = excluded.rewarded_chapters,
           updated_at = unixepoch()`,
      )
      .bind(
        userId,
        d.lastCheckIn,
        d.streak,
        d.coins,
        d.lastSpin,
        d.totalSpins,
        d.tickets,
        d.skins,
        d.badges,
        JSON.stringify(d.rewardedChapters),
      ),
  );
  await db.batch(stmts);
}

export async function upsertProgress(db: D1Database, userId: string, raw: unknown): Promise<HistoryEntry | null> {
  const entries = sanitizeHistory([raw]);
  const h = entries[0];
  if (!h) return null;
  await db
    .prepare(
      `INSERT INTO user_history (user_id, chapter_id, title_id, payload, page, total, at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, unixepoch())
       ON CONFLICT(user_id, chapter_id) DO UPDATE SET
         title_id = excluded.title_id, payload = excluded.payload, page = excluded.page,
         total = excluded.total, at = excluded.at, updated_at = unixepoch()
       WHERE excluded.at >= user_history.at`,
    )
    .bind(userId, h.chapterId, h.id, JSON.stringify(h), h.page, h.total, h.at)
    .run();
  await db
    .prepare(
      `DELETE FROM user_history WHERE user_id = ? AND chapter_id NOT IN (
         SELECT chapter_id FROM user_history WHERE user_id = ? ORDER BY at DESC LIMIT ?
       )`,
    )
    .bind(userId, userId, MAX_HISTORY)
    .run()
    .catch(() => {});
  return h;
}
