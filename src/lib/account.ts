/**
 * 帳號／雲端同步 client helper（Web）
 * - 訪客照用 localStorage；登入後合併本機資料，之後每次變更自動推上 D1
 * - 開啟頁面時以 server state 為準（跨裝置同步）；Reader 進度由 reader 直接 POST /api/me/progress
 */

import { readBooks, readHistory } from './store';
import { getDaily } from './gamify';

export interface AccountPlus {
  active: boolean;
  plan: string;
  until: number | null;
  lifetime: boolean;
  source: string;
}

export interface AccountUser {
  id: string;
  email: string;
  displayName: string;
  createdAt: number;
  plus: AccountPlus;
}

export interface AccountState {
  books: ReturnType<typeof readBooks>;
  history: ReturnType<typeof readHistory>;
  daily: ReturnType<typeof getDaily>;
}

const USER_CACHE_KEY = 'jgb_account_user';
const GUEST_STATE_KEY = 'jgb_guest_state';
const ACCOUNT_REV_KEY = 'jgb_account_rev';
const BOOKS_KEY = 'jgb_books';
const HISTORY_KEY = 'jgb_history';
const DAILY_KEY = 'jgb_daily_v2';

let currentUser: AccountUser | null = null;
let applyingRemote = false;
let syncTimer: number | undefined;
let syncInFlight = false;
let queuedMode: 'replace' | 'merge' | null = null;
let initialized = false;
let lastSyncAt = 0;
let lastSyncError = '';
let stateRev = 0;

function readStoredRev(): number {
  try {
    const n = Number(localStorage.getItem(ACCOUNT_REV_KEY) ?? 0);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  } catch {
    return 0;
  }
}

function writeStoredRev(rev: number): void {
  stateRev = Number.isFinite(rev) && rev > 0 ? Math.floor(rev) : 0;
  try {
    localStorage.setItem(ACCOUNT_REV_KEY, String(stateRev));
  } catch {
    /* ignore */
  }
}

/** 登入前保留訪客狀態；登出時還原，避免上一個帳號資料污染下一個帳號 */
function captureGuestSnapshot(): void {
  try {
    const saved = { ...stateSnapshot(), at: Date.now() };
    localStorage.setItem(GUEST_STATE_KEY, JSON.stringify(saved));
  } catch {
    /* ignore */
  }
}

function restoreGuestSnapshot(): void {
  applyingRemote = true;
  try {
    const raw = localStorage.getItem(GUEST_STATE_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<AccountState>;
      if (Array.isArray(saved.books)) localStorage.setItem(BOOKS_KEY, JSON.stringify(saved.books));
      else localStorage.removeItem(BOOKS_KEY);
      if (Array.isArray(saved.history)) localStorage.setItem(HISTORY_KEY, JSON.stringify(saved.history));
      else localStorage.removeItem(HISTORY_KEY);
      if (saved.daily && typeof saved.daily === 'object') localStorage.setItem(DAILY_KEY, JSON.stringify(saved.daily));
      else localStorage.removeItem(DAILY_KEY);
    } else {
      localStorage.removeItem(BOOKS_KEY);
      localStorage.removeItem(HISTORY_KEY);
      localStorage.removeItem(DAILY_KEY);
    }
    window.dispatchEvent(new CustomEvent('jgb:books'));
    window.dispatchEvent(new CustomEvent('jgb:history'));
    window.dispatchEvent(new CustomEvent('jgb:daily'));
  } catch {
    /* ignore */
  } finally {
    applyingRemote = false;
  }
}

function readCachedUser(): AccountUser | null {
  try {
    const raw = localStorage.getItem(USER_CACHE_KEY);
    if (!raw) return null;
    const u = JSON.parse(raw) as AccountUser;
    return u && typeof u.email === 'string' ? u : null;
  } catch {
    return null;
  }
}

function cacheUser(user: AccountUser | null): void {
  try {
    if (user) localStorage.setItem(USER_CACHE_KEY, JSON.stringify(user));
    else localStorage.removeItem(USER_CACHE_KEY);
  } catch {
    /* ignore */
  }
}

export function getAccountUser(): AccountUser | null {
  return currentUser;
}

export function isLoggedIn(): boolean {
  return Boolean(currentUser);
}

export function getLastSyncInfo(): { at: number; error: string } {
  return { at: lastSyncAt, error: lastSyncError };
}

function stateSnapshot(): AccountState {
  return { books: readBooks(), history: readHistory(), daily: getDaily() };
}

function applyRemoteState(state: Partial<AccountState>): void {
  applyingRemote = true;
  try {
    if (Array.isArray(state.books)) localStorage.setItem(BOOKS_KEY, JSON.stringify(state.books));
    if (Array.isArray(state.history)) localStorage.setItem(HISTORY_KEY, JSON.stringify(state.history));
    if (state.daily && typeof state.daily === 'object') localStorage.setItem(DAILY_KEY, JSON.stringify(state.daily));
    window.dispatchEvent(new CustomEvent('jgb:books'));
    window.dispatchEvent(new CustomEvent('jgb:history'));
    window.dispatchEvent(new CustomEvent('jgb:daily'));
  } catch {
    /* ignore */
  } finally {
    applyingRemote = false;
  }
}

function formatPlus(user: AccountUser | null): string {
  if (!user) return '';
  if (!user.plus?.active) return '免費版';
  if (user.plus.lifetime) return '9½ Plus · 永久';
  if (user.plus.until) {
    try {
      return `9½ Plus · 至 ${new Date(user.plus.until * 1000).toLocaleDateString('zh-HK')}`;
    } catch {
      return '9½ Plus';
    }
  }
  return '9½ Plus';
}

function updateAccountUI(): void {
  const user = currentUser;
  const headerLink = document.getElementById('headerAccountLink');
  if (headerLink) headerLink.textContent = user ? '帳號' : '登入';
  document.querySelectorAll<HTMLElement>('[data-account-email]').forEach((el) => {
    el.textContent = user ? user.email : '訪客模式';
  });
  document.querySelectorAll<HTMLElement>('[data-account-status]').forEach((el) => {
    if (user) {
      const syncText = lastSyncError
        ? `同步失敗：${lastSyncError}`
        : lastSyncAt
          ? `已同步 · ${new Date(lastSyncAt).toLocaleTimeString('zh-HK', { hour12: false })}`
          : '登入後會自動同步書架、進度與每日狀態';
      el.textContent = `已登入 · ${formatPlus(user)} · ${syncText}`;
    } else {
      el.textContent = '免登入可用；登入後書架、進度、金幣跨裝置同步';
    }
  });
  document.querySelectorAll<HTMLElement>('[data-account-plus]').forEach((el) => {
    el.hidden = !user?.plus?.active;
    if (user?.plus?.active) el.textContent = formatPlus(user);
  });
  document.querySelectorAll<HTMLElement>('[data-plus-promo-active]').forEach((el) => {
    el.hidden = !user?.plus?.active;
  });
  document.querySelectorAll<HTMLElement>('[data-plus-promo-upcoming]').forEach((el) => {
    el.hidden = Boolean(user?.plus?.active);
  });
  document.querySelectorAll<HTMLElement>('[data-logged-in-only]').forEach((el) => {
    el.hidden = !user;
  });
  document.querySelectorAll<HTMLElement>('[data-logged-out-only]').forEach((el) => {
    el.hidden = Boolean(user);
  });
}

async function readJson(res: Response): Promise<Record<string, unknown>> {
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

async function pullState(): Promise<void> {
  if (!currentUser) return;
  try {
    const res = await fetch('/api/me/state', { credentials: 'same-origin', cache: 'no-store' });
    if (res.status === 401) {
      currentUser = null;
      cacheUser(null);
      writeStoredRev(0);
      restoreGuestSnapshot();
      updateAccountUI();
      return;
    }
    if (!res.ok) return;
    const data = await readJson(res);
    if (data.ok && typeof data.rev === 'number') writeStoredRev(data.rev);
    if (data.ok && data.state) applyRemoteState(data.state as Partial<AccountState>);
  } catch {
    /* 離線時保留本機資料 */
  }
}

async function pushState(mode: 'replace' | 'merge' = 'replace'): Promise<void> {
  if (!currentUser) return;
  if (syncInFlight) {
    queuedMode = mode;
    return;
  }
  syncInFlight = true;
  lastSyncError = '';
  try {
    const res = await fetch('/api/me/sync', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...stateSnapshot(), mode, rev: stateRev }),
    });
    if (res.status === 401) {
      currentUser = null;
      cacheUser(null);
      lastSyncError = '登入已過期';
      writeStoredRev(0);
      restoreGuestSnapshot();
      updateAccountUI();
      return;
    }
    const data = await readJson(res);
    if (!res.ok || !data.ok) throw new Error(String(data.error || `HTTP ${res.status}`));
    if (data.user) {
      currentUser = data.user as AccountUser;
      cacheUser(currentUser);
    }
    if (typeof data.rev === 'number') writeStoredRev(data.rev);
    if ((mode === 'merge' || data.conflict) && data.state) applyRemoteState(data.state as Partial<AccountState>);
    lastSyncAt = Date.now();
  } catch (err) {
    lastSyncError = err instanceof Error ? err.message : String(err);
  } finally {
    syncInFlight = false;
    updateAccountUI();
    if (queuedMode) {
      const next = queuedMode;
      queuedMode = null;
      schedulePush(next);
    }
  }
}

function schedulePush(mode: 'replace' | 'merge' = 'replace'): void {
  if (!currentUser || applyingRemote) return;
  window.clearTimeout(syncTimer);
  syncTimer = window.setTimeout(() => {
    syncTimer = undefined;
    void pushState(mode);
  }, 900);
}

/** 登入／註冊後：將訪客本機資料同 server 合併（server merge），再覆寫本機 */
export async function mergeLocalWithServer(): Promise<boolean> {
  if (!currentUser) return false;
  try {
    const res = await fetch('/api/me/sync', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...stateSnapshot(), mode: 'merge', rev: stateRev }),
    });
    const data = await readJson(res);
    if (!res.ok || !data.ok) throw new Error(String(data.error || `HTTP ${res.status}`));
    if (data.user) {
      currentUser = data.user as AccountUser;
      cacheUser(currentUser);
    }
    if (typeof data.rev === 'number') writeStoredRev(data.rev);
    if (data.state) applyRemoteState(data.state as Partial<AccountState>);
    lastSyncAt = Date.now();
    lastSyncError = '';
    updateAccountUI();
    return true;
  } catch (err) {
    lastSyncError = err instanceof Error ? err.message : String(err);
    updateAccountUI();
    return false;
  }
}

export async function refreshAccount(pull = true): Promise<AccountUser | null> {
  try {
    const res = await fetch('/api/auth/me', { credentials: 'same-origin', cache: 'no-store' });
    const hadUser = Boolean(currentUser || readCachedUser());
    if (!res.ok) {
      currentUser = null;
      cacheUser(null);
      if (hadUser) {
        writeStoredRev(0);
        restoreGuestSnapshot();
      }
      updateAccountUI();
      return null;
    }
    const data = await readJson(res);
    currentUser = (data.user as AccountUser | null) ?? null;
    cacheUser(currentUser);
    if (!currentUser && hadUser) {
      writeStoredRev(0);
      restoreGuestSnapshot();
    }
    updateAccountUI();
    if (currentUser && pull) await pullState();
    return currentUser;
  } catch {
    currentUser = readCachedUser();
    updateAccountUI();
    return currentUser;
  }
}

export interface AuthResult {
  ok: boolean;
  error?: string;
  user?: AccountUser;
}

export async function registerAccount(email: string, password: string, displayName = ''): Promise<AuthResult> {
  try {
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, displayName }),
    });
    const data = await readJson(res);
    if (!res.ok || !data.ok) return { ok: false, error: String(data.error || `HTTP ${res.status}`) };
    if (!currentUser) captureGuestSnapshot();
    currentUser = data.user as AccountUser;
    cacheUser(currentUser);
    const merged = await mergeLocalWithServer();
    return { ok: merged, error: merged ? undefined : lastSyncError || '同步失敗', user: currentUser };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function loginAccount(email: string, password: string): Promise<AuthResult> {
  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const data = await readJson(res);
    if (!res.ok || !data.ok) return { ok: false, error: String(data.error || `HTTP ${res.status}`) };
    if (!currentUser) captureGuestSnapshot();
    currentUser = data.user as AccountUser;
    cacheUser(currentUser);
    const merged = await mergeLocalWithServer();
    return { ok: merged, error: merged ? undefined : lastSyncError || '同步失敗', user: currentUser };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function logoutAccount(): Promise<void> {
  try {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
  } catch {
    /* ignore */
  }
  window.clearTimeout(syncTimer);
  syncTimer = undefined;
  currentUser = null;
  lastSyncAt = 0;
  lastSyncError = '';
  writeStoredRev(0);
  cacheUser(null);
  restoreGuestSnapshot();
  updateAccountUI();
}

export async function syncAccountNow(mode: 'replace' | 'merge' = 'replace'): Promise<boolean> {
  if (!currentUser) return false;
  window.clearTimeout(syncTimer);
  if (mode === 'merge') return mergeLocalWithServer();
  await pushState('replace');
  return !lastSyncError;
}

export function initAccount(): void {
  if (initialized) return;
  initialized = true;
  currentUser = readCachedUser();
  updateAccountUI();

  window.addEventListener('jgb:books', () => schedulePush('replace'));
  window.addEventListener('jgb:history', () => schedulePush('replace'));
  window.addEventListener('jgb:daily', () => schedulePush('replace'));

  // 關頁前有未送出的變更：用 sendBeacon（cookie 會跟住送）
  const flushBeacon = () => {
    if (!currentUser || !syncTimer) return;
    window.clearTimeout(syncTimer);
    syncTimer = undefined;
    try {
      const blob = new Blob([JSON.stringify({ ...stateSnapshot(), mode: 'replace', rev: stateRev })], { type: 'application/json' });
      navigator.sendBeacon('/api/me/sync', blob);
    } catch {
      /* ignore */
    }
  };
  window.addEventListener('pagehide', flushBeacon);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushBeacon();
  });

  stateRev = readStoredRev();
  void refreshAccount(true);
}
