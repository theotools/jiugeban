import Constants from 'expo-constants';

import type { AccountUser, MobileState, ReaderData, SyncResponse, Title, TitleDetail } from './types';

const extra = (Constants.expoConfig?.extra ?? {}) as {
  apiBase?: string;
  eas?: { projectId?: string };
};

export const API_BASE = (
  process.env.EXPO_PUBLIC_API_BASE ||
  extra.apiBase ||
  'https://jiugeban.pages.dev'
).replace(/\/+$/, '');

export const EAS_PROJECT_ID = process.env.EXPO_PUBLIC_EAS_PROJECT_ID || extra.eas?.projectId || '';

export function assetUrl(path: string): string {
  if (/^(https?:|file:)/.test(path)) return path;
  return `${API_BASE}${path.startsWith('/') ? '' : '/'}${path}`;
}

interface ApiOptions {
  method?: string;
  body?: unknown;
  token?: string | null;
}

export async function api<T>(path: string, opts: ApiOptions = {}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    const res = await fetch(`${API_BASE}${path}`, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => ({}))) as T & { ok?: boolean; error?: string };
    if (!res.ok || data.ok === false) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

export async function getHome(limit = 60): Promise<Title[]> {
  const data = await api<{ titles: Title[] }>(`/api/mobile/home?limit=${limit}`);
  return data.titles;
}

export async function getRank(limit = 50, sort: 'hot' | 'updated' | 'readable' | 'trending' = 'hot'): Promise<Title[]> {
  const data = await api<{ titles: Title[] }>(`/api/mobile/rank?limit=${limit}&sort=${encodeURIComponent(sort)}`);
  return data.titles;
}

export async function postEvent(event: 'view' | 'read' | 'shelf' | 'search', payload: { titleId?: string; slug?: string; chapterId?: string }): Promise<void> {
  await api('/api/events', { method: 'POST', body: { event, ...payload } }).catch(() => {});
}

export async function getUpdates(limit = 50): Promise<Title[]> {
  const data = await api<{ titles: Title[] }>(`/api/mobile/updates?limit=${limit}`);
  return data.titles;
}

export async function browseTitles(opts: { tag?: string; q?: string; sort?: 'hot' | 'updated' | 'readable'; limit?: number } = {}): Promise<Title[]> {
  const params = new URLSearchParams();
  if (opts.tag) params.set('tag', opts.tag);
  if (opts.q) params.set('q', opts.q);
  if (opts.sort) params.set('sort', opts.sort);
  params.set('limit', String(opts.limit ?? 40));
  const data = await api<{ titles: Title[] }>(`/api/mobile/browse?${params.toString()}`);
  return data.titles;
}

export async function getTags(): Promise<{ name: string; nameHans: string; count: number }[]> {
  const data = await api<{ tags: { name: string; nameHans: string; count: number }[] }>('/api/mobile/tags');
  return data.tags;
}

export async function searchTitles(q: string): Promise<Title[]> {
  const data = await api<{ titles: Title[] }>(`/api/mobile/search?q=${encodeURIComponent(q)}`);
  return data.titles;
}

export interface ExternalSearchItem {
  source: string;
  externalKey: string;
  title: string;
  author: string;
  cover: string;
  statusLabel: string;
}

export async function searchExternal(q: string): Promise<ExternalSearchItem[]> {
  const data = await api<{ items: ExternalSearchItem[] }>(`/api/search/external?q=${encodeURIComponent(q)}`);
  return data.items;
}

export async function requestTitle(payload: { keyword?: string; source?: string; externalKey?: string }): Promise<void> {
  await api('/api/title-request', { method: 'POST', body: payload });
}

export async function getTitleDetail(slug: string): Promise<TitleDetail> {
  return api<TitleDetail>(`/api/mobile/manga/${encodeURIComponent(slug)}`);
}

export async function getReader(chapterId: string): Promise<ReaderData> {
  return api<ReaderData>(`/api/mobile/read/${encodeURIComponent(chapterId)}`);
}

export async function getMe(token: string): Promise<AccountUser | null> {
  const data = await api<{ user: AccountUser | null }>('/api/auth/me', { token });
  return data.user;
}

export async function registerAccount(
  email: string,
  password: string,
  displayName: string,
): Promise<{ user: AccountUser; token: string }> {
  return api<{ user: AccountUser; token: string }>('/api/auth/register', {
    method: 'POST',
    body: { email, password, displayName },
  });
}

export async function loginAccount(email: string, password: string): Promise<{ user: AccountUser; token: string }> {
  return api<{ user: AccountUser; token: string }>('/api/auth/login', {
    method: 'POST',
    body: { email, password },
  });
}

export async function logoutAccount(token: string): Promise<void> {
  await api('/api/auth/logout', { method: 'POST', token }).catch(() => {});
}

export async function syncState(
  token: string,
  state: MobileState,
  mode: 'replace' | 'merge' = 'replace',
  rev?: number,
): Promise<SyncResponse> {
  return api<SyncResponse>('/api/me/sync', {
    method: 'POST',
    token,
    body: { ...state, mode, ...(rev !== undefined ? { rev } : {}) },
  });
}

export async function postProgress(token: string, history: unknown): Promise<{ rev?: number } | null> {
  try {
    return await api<{ rev?: number }>('/api/me/progress', { method: 'POST', token, body: { history } });
  } catch {
    return null;
  }
}

export async function postPushToken(token: string, pushToken: string, platform: string): Promise<void> {
  await api('/api/me/push-token', { method: 'POST', token, body: { token: pushToken, platform } });
}
