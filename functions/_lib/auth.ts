/** 用戶帳號／session／Plus entitlement 共用 helper（Pages Functions 用） */

import type { AppEnv } from './d1';

export const SESSION_COOKIE = 'jgb_session';
export const SESSION_TTL_SECONDS = 30 * 24 * 3600;

export interface UserRow {
  id: string;
  email: string;
  display_name: string;
  password_hash: string;
  state_rev: number;
  created_at: number;
  updated_at: number;
}

export interface PlusInfo {
  active: boolean;
  plan: string;
  until: number | null;
  lifetime: boolean;
  source: string;
}

export interface AuthContext {
  user: UserRow;
  tokenHash: string;
  token: string;
  plus: PlusInfo;
}

export interface PublicUser {
  id: string;
  email: string;
  displayName: string;
  createdAt: number;
  plus: PlusInfo;
}

function bytesToB64url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function b64urlToBytes(s: string): Uint8Array {
  const pad = '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function newToken(bytes = 32): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return bytesToB64url(arr);
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function newUserId(): string {
  return `u_${newToken(12)}`;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password) as unknown as BufferSource,
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const iterations = 100_000;
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as unknown as BufferSource, iterations, hash: 'SHA-256' },
    key,
    256,
  );
  return `pbkdf2$${iterations}$${bytesToB64url(salt)}$${bytesToB64url(new Uint8Array(bits))}`;
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  try {
    const [scheme, iterRaw, saltRaw, hashRaw] = String(stored ?? '').split('$');
    if (scheme !== 'pbkdf2' || !saltRaw || !hashRaw) return false;
    const iterations = Number(iterRaw);
    if (!Number.isFinite(iterations) || iterations < 10_000 || iterations > 1_000_000) return false;
    const salt = b64urlToBytes(saltRaw);
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(password) as unknown as BufferSource,
      'PBKDF2',
      false,
      ['deriveBits'],
    );
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: salt as unknown as BufferSource, iterations, hash: 'SHA-256' },
      key,
      256,
    );
    return timingSafeEqualBytes(new Uint8Array(bits), b64urlToBytes(hashRaw));
  } catch {
    return false;
  }
}

export function normalizeEmail(raw: unknown): string {
  return String(raw ?? '').trim().toLowerCase();
}

export function validEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

export function readCookie(request: Request, name: string): string {
  const raw = request.headers.get('cookie') ?? '';
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return '';
}

export function bearerToken(request: Request): string {
  const auth = request.headers.get('authorization') ?? '';
  const m = auth.match(/^Bearer\s+(.+)$/i);
  return m ? m[1]!.trim() : '';
}

export function sessionTokenFromRequest(request: Request): string {
  return bearerToken(request) || readCookie(request, SESSION_COOKIE);
}

export function sessionCookie(token: string, request: Request): string {
  const host = new URL(request.url).hostname;
  const secure = host === 'localhost' || host === '127.0.0.1' || host === '[::1]' ? '' : '; Secure';
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}${secure}`;
}

export function clearSessionCookie(request: Request): string {
  const host = new URL(request.url).hostname;
  const secure = host === 'localhost' || host === '127.0.0.1' || host === '[::1]' ? '' : '; Secure';
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

export async function createSession(db: D1Database, userId: string, request: Request): Promise<{ token: string; tokenHash: string; expiresAt: number }> {
  const token = newToken(32);
  const tokenHash = await sha256Hex(token);
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + SESSION_TTL_SECONDS;
  await db
    .prepare('INSERT INTO user_session (token_hash, user_id, expires_at, user_agent) VALUES (?, ?, ?, ?)')
    .bind(tokenHash, userId, expiresAt, (request.headers.get('user-agent') ?? '').slice(0, 200))
    .run();
  // 順手清走過期 session（唔阻主流程）
  await db.prepare('DELETE FROM user_session WHERE expires_at < ?').bind(now).run().catch(() => {});
  return { token, tokenHash, expiresAt };
}

export async function getPlus(db: D1Database, userId: string): Promise<PlusInfo> {
  try {
    const now = Math.floor(Date.now() / 1000);
    const row = await db
      .prepare(
        `SELECT feature, active_until, source FROM user_entitlement
         WHERE user_id = ? AND feature = 'plus' AND (active_until IS NULL OR active_until > ?)
         LIMIT 1`,
      )
      .bind(userId, now)
      .first<{ feature: string; active_until: number | null; source: string }>();
    if (!row) return { active: false, plan: 'free', until: null, lifetime: false, source: '' };
    const lifetime = row.active_until === null;
    return { active: true, plan: 'plus', until: lifetime ? null : row.active_until, lifetime, source: row.source ?? '' };
  } catch {
    return { active: false, plan: 'free', until: null, lifetime: false, source: '' };
  }
}

export async function getAuth(request: Request, env: AppEnv): Promise<AuthContext | null> {
  const db = env.DB;
  const token = sessionTokenFromRequest(request);
  if (!db || !token) return null;
  const tokenHash = await sha256Hex(token);
  const now = Math.floor(Date.now() / 1000);
  const row = await db
    .prepare(
      `SELECT u.id, u.email, u.display_name, u.password_hash, u.state_rev, u.created_at, u.updated_at
       FROM user_session s JOIN user_account u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ? LIMIT 1`,
    )
    .bind(tokenHash, now)
    .first<UserRow>();
  if (!row) return null;
  return { user: row, tokenHash, token, plus: await getPlus(db, row.id) };
}

export function publicUser(user: UserRow, plus: PlusInfo): PublicUser {
  return {
    id: user.id,
    email: user.email,
    displayName: user.display_name || '',
    createdAt: user.created_at,
    plus,
  };
}

export function unauthorized(): Response {
  return new Response(JSON.stringify({ ok: false, error: '請先登入' }), {
    status: 401,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}
