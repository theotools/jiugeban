/**
 * 本地書架／閱讀進度（localStorage 優先，唔使登入）。
 * 之後接帳號同步時，只需要將呢兩個 array 上傳去 D1 就得。
 */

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

const BOOKS_KEY = 'jgb_books';
const HISTORY_KEY = 'jgb_history';
const MAX_BOOKS = 200;
const MAX_HISTORY = 40;

function read<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function write<T>(key: string, value: T[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full / private mode — 唔影響閱讀 */
  }
}

export function readBooks(): BookEntry[] {
  return read<BookEntry>(BOOKS_KEY).sort((a, b) => b.at - a.at);
}

export function isBooked(id: string): boolean {
  return read<BookEntry>(BOOKS_KEY).some((b) => b.id === id);
}

/** 回傳 true = 已加入，false = 已移除 */
export function toggleBook(entry: Omit<BookEntry, 'at'>): boolean {
  const list = read<BookEntry>(BOOKS_KEY);
  const idx = list.findIndex((b) => b.id === entry.id);
  let added: boolean;
  if (idx >= 0) {
    list.splice(idx, 1);
    added = false;
  } else {
    list.unshift({ group: '追緊', ...entry, at: Date.now() });
    added = true;
  }
  write(BOOKS_KEY, list.slice(0, MAX_BOOKS));
  window.dispatchEvent(new CustomEvent('jgb:books'));
  return added;
}

export function removeBook(id: string): void {
  write(
    BOOKS_KEY,
    read<BookEntry>(BOOKS_KEY).filter((b) => b.id !== id),
  );
  window.dispatchEvent(new CustomEvent('jgb:books'));
}

export function clearBooks(): void {
  write(BOOKS_KEY, []);
  window.dispatchEvent(new CustomEvent('jgb:books'));
}

export function updateBookGroup(id: string, group: string): void {
  const list = read<BookEntry>(BOOKS_KEY);
  const item = list.find((b) => b.id === id);
  if (!item) return;
  item.group = group;
  item.at = Date.now();
  write(BOOKS_KEY, list);
  window.dispatchEvent(new CustomEvent('jgb:books'));
}

export function readHistory(): HistoryEntry[] {
  return read<HistoryEntry>(HISTORY_KEY).sort((a, b) => b.at - a.at);
}

export function recordHistory(entry: Omit<HistoryEntry, 'at'>): void {
  const list = read<HistoryEntry>(HISTORY_KEY).filter((h) => h.id !== entry.id);
  list.unshift({ ...entry, at: Date.now() });
  write(HISTORY_KEY, list.slice(0, MAX_HISTORY));
  window.dispatchEvent(new CustomEvent('jgb:history'));
}

export function updateHistoryProgress(id: string, page: number, total: number): void {
  const list = read<HistoryEntry>(HISTORY_KEY);
  const item = list.find((h) => h.chapterId === id);
  if (!item) return;
  item.page = page;
  item.total = total;
  item.at = Date.now();
  write(HISTORY_KEY, list);
}

export function clearHistory(): void {
  write(HISTORY_KEY, []);
  window.dispatchEvent(new CustomEvent('jgb:history'));
}

/** 由 DOM 元素 data-* 拎書架資料（btn[data-book-toggle]） */
export function bookEntryFromElement(el: HTMLElement): Omit<BookEntry, 'at'> | null {
  const d = el.dataset;
  if (!d.id || !d.slug) return null;
  return {
    id: d.id,
    slug: d.slug,
    title: d.title ?? '',
    titleHans: d.titleHans ?? d.title ?? '',
    cover: d.cover ?? '',
    author: d.author ?? '',
  };
}

export function syncBookButtons(): void {
  document.querySelectorAll<HTMLElement>('[data-book-toggle]').forEach((el) => {
    const booked = el.dataset.id ? isBooked(el.dataset.id) : false;
    el.classList.toggle('is-on', booked);
    el.setAttribute('aria-pressed', booked ? 'true' : 'false');
    const label = el.querySelector<HTMLElement>('[data-book-label]');
    if (label) label.textContent = booked ? '已加入書架' : '加入書架';
  });
}

export function initBookButtons(): void {
  syncBookButtons();
  document.addEventListener('click', (e) => {
    const target = e.target as HTMLElement | null;
    const btn = target?.closest<HTMLElement>('[data-book-toggle]');
    if (!btn) return;
    e.preventDefault();
    const entry = bookEntryFromElement(btn);
    if (!entry) return;
    const added = toggleBook(entry);
    syncBookButtons();
    window.dispatchEvent(new CustomEvent('jgb:toast', { detail: added ? '已加入書架' : '已從書架移除' }));
  });
}

/** 顯示一個小 toast（唔使等 page script） */
export function initToast(): void {
  let el = document.getElementById('jgbToast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'jgbToast';
    el.className = 'toast';
    el.setAttribute('role', 'status');
    document.body.appendChild(el);
  }
  let timer: number | undefined;
  window.addEventListener('jgb:toast', (e) => {
    const msg = (e as CustomEvent<string>).detail;
    if (!el || !msg) return;
    el.textContent = msg;
    el.classList.add('show');
    window.clearTimeout(timer);
    timer = window.setTimeout(() => el?.classList.remove('show'), 1800);
  });
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 產生繁簡兩版本標題 span（用於 JS 動態 render） */
export function titleHtml(title: string, titleHans: string): string {
  return `<span class="hant-only">${escapeHtml(title)}</span><span class="hans-only">${escapeHtml(titleHans || title)}</span>`;
}
