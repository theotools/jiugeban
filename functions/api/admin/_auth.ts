/**
 * Admin API 保護（Cloudflare Access JWT + 本機 dev / ADMIN_TOKEN fallback）
 *
 * 設定（wrangler.toml vars / secrets）：
 *   ACCESS_TEAM  = Cloudflare Zero Trust team name（例：myteam）
 *   ACCESS_AUD   = Access application AUD（建議設定；有設就驗 aud）
 *   ALLOW_EMAILS = 允許 email，逗號分隔
 *   ADMIN_TOKEN  = 非 Access 環境（API / 本機）用 x-admin-token
 *
 * 本機（localhost / 127.0.0.1）冇設任何 auth 時許可，方便 wrangler pages dev。
 * 正式環境如果 ACCESS_TEAM 同 ADMIN_TOKEN 都空，會回 503，唔會無保護開放。
 */

import type { AppEnv } from '../../_lib/d1';
import { jsonResponse } from '../../_lib/d1';

interface AccessJwtPayload {
  email?: string;
  aud?: string | string[];
  iss?: string;
  exp?: number;
  iat?: number;
  kid?: string;
}

interface Jwk extends JsonWebKey {
  kid?: string;
}

const jwksCache = new Map<string, { keys: Jwk[]; at: number }>();

function b64urlToBytes(s: string): Uint8Array {
  const pad = '='.repeat((4 - (s.length % 4)) % 4);
  const b64 = (s + pad).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function b64urlJson<T>(s: string): T {
  const bytes = b64urlToBytes(s);
  return JSON.parse(new TextDecoder().decode(bytes)) as T;
}

async function verifyAccessJwt(token: string, team: string, aud: string | undefined): Promise<AccessJwtPayload | null> {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const header = b64urlJson<{ alg?: string; kid?: string }>(parts[0]!);
    if (header.alg !== 'RS256') return null;
    const payload = b64urlJson<AccessJwtPayload>(parts[1]!);
    const now = Math.floor(Date.now() / 1000);
    if (payload.exp && payload.exp < now - 30) return null;
    const expectedIss = `https://${team}.cloudflareaccess.com`;
    if (payload.iss && payload.iss !== expectedIss) return null;
    if (aud) {
      const auds = Array.isArray(payload.aud) ? payload.aud : payload.aud ? [payload.aud] : [];
      if (!auds.includes(aud)) return null;
    }

    const cached = jwksCache.get(team);
    let keys = cached && Date.now() - cached.at < 3600_000 ? cached.keys : [];
    if (keys.length === 0) {
      const res = await fetch(`${expectedIss}/cdn-cgi/access/certs`);
      if (!res.ok) return null;
      const data = (await res.json()) as { keys?: Jwk[] };
      keys = Array.isArray(data.keys) ? data.keys : [];
      jwksCache.set(team, { keys, at: Date.now() });
    }
    const jwk = keys.find((k) => !header.kid || k.kid === header.kid) ?? keys[0];
    if (!jwk) return null;
    const key = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    const data = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    const sig = b64urlToBytes(parts[2]!);
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sig as unknown as BufferSource, data as unknown as BufferSource);
    return ok ? payload : null;
  } catch (err) {
    console.warn('[auth] access jwt verify failed', err);
    return null;
  }
}

export interface AdminContext {
  actor: string;
  mode: 'access' | 'token' | 'dev';
}

export async function authenticate(request: Request, env: AppEnv): Promise<{ ok: true; ctx: AdminContext } | { ok: false; res: Response }> {
  const host = new URL(request.url).hostname;
  const team = (env.ACCESS_TEAM ?? '').trim();
  const allowEmails = (env.ALLOW_EMAILS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  if (team) {
    const token = request.headers.get('Cf-Access-Jwt-Assertion') ?? '';
    if (!token) return { ok: false, res: jsonResponse({ ok: false, error: 'missing CF Access JWT' }, 401) };
    const payload = await verifyAccessJwt(token, team, (env.ACCESS_AUD ?? '').trim() || undefined);
    if (!payload) return { ok: false, res: jsonResponse({ ok: false, error: 'invalid CF Access JWT' }, 401) };
    const email = (payload.email ?? '').trim().toLowerCase();
    if (allowEmails.length > 0 && !allowEmails.includes(email)) {
      return { ok: false, res: jsonResponse({ ok: false, error: 'email not allowed', email }, 403) };
    }
    return { ok: true, ctx: { actor: email || 'access', mode: 'access' } };
  }

  const adminToken = (env.ADMIN_TOKEN ?? '').trim();
  if (adminToken) {
    const provided = request.headers.get('x-admin-token') ?? '';
    if (provided !== adminToken) return { ok: false, res: jsonResponse({ ok: false, error: 'bad admin token' }, 401) };
    return { ok: true, ctx: { actor: 'admin-token', mode: 'token' } };
  }

  if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]') {
    return { ok: true, ctx: { actor: 'dev@local', mode: 'dev' } };
  }
  return { ok: false, res: jsonResponse({ ok: false, error: 'admin auth not configured (set ACCESS_TEAM or ADMIN_TOKEN)' }, 503) };
}

export async function withAuth(
  request: Request,
  env: AppEnv,
  handler: (ctx: AdminContext) => Promise<Response>,
): Promise<Response> {
  const auth = await authenticate(request, env);
  if (!auth.ok) return auth.res;
  try {
    return await handler(auth.ctx);
  } catch (err) {
    console.error('[admin] handler failed', err);
    return jsonResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }, 500);
  }
}
