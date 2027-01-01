/** R2 prefix delete + verify + optional Cloudflare zone cache purge */

import type { AppEnv } from '../../_lib/d1';

export interface PurgeLine {
  source: string;
  externalKey: string;
}

export interface PurgeResult {
  prefixes: string[];
  keysDeleted: number;
  remaining: number;
  r2Verified: boolean;
  cfPurge: 'ok' | 'skipped' | 'failed';
  cfError?: string;
}

async function listAllKeys(bucket: R2Bucket, prefix: string): Promise<string[]> {
  const keys: string[] = [];
  let cursor: string | undefined;
  for (let guard = 0; guard < 200; guard++) {
    const res = await bucket.list({ prefix, cursor, limit: 1000 });
    for (const obj of res.objects ?? []) keys.push(obj.key);
    if (!res.truncated || !res.cursor) break;
    cursor = res.cursor;
  }
  return keys;
}

export async function purgeTitleAssets(
  env: AppEnv,
  lines: PurgeLine[],
  titleId: string,
): Promise<PurgeResult> {
  const prefixes = [
    ...new Set(lines.flatMap((l) => [`img/${l.source}/${l.externalKey}/`, `l3/${l.source}/${l.externalKey}/`])),
  ];
  const bucket = env.IMAGES;
  let keysDeleted = 0;
  if (bucket) {
    for (const prefix of prefixes) {
      // 最多兩輪：list → delete → 再 list 驗證
      for (let round = 0; round < 2; round++) {
        const keys = await listAllKeys(bucket, prefix);
        if (keys.length === 0) break;
        for (let i = 0; i < keys.length; i += 500) {
          const batch = keys.slice(i, i + 500);
          await bucket.delete(batch.length === 1 ? batch[0]! : batch);
          keysDeleted += batch.length;
        }
      }
    }
  }
  let remaining = 0;
  if (bucket) {
    for (const prefix of prefixes) remaining += (await listAllKeys(bucket, prefix)).length;
  }
  const r2Verified = remaining === 0;

  let cfPurge: PurgeResult['cfPurge'] = 'skipped';
  let cfError: string | undefined;
  const zone = (env.CF_ZONE_ID ?? '').trim();
  const token = (env.CF_API_TOKEN ?? '').trim();
  if (zone && token && r2Verified) {
    try {
      const res = await fetch(`https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(zone)}/purge_cache`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ purge_everything: true }),
      });
      const data = (await res.json()) as { success?: boolean; errors?: unknown };
      if (res.ok && data.success) cfPurge = 'ok';
      else {
        cfPurge = 'failed';
        cfError = JSON.stringify(data.errors ?? res.status);
      }
    } catch (err) {
      cfPurge = 'failed';
      cfError = err instanceof Error ? err.message : String(err);
    }
  }
  if (!bucket) console.warn('[purge] IMAGES binding missing; treated as R2 verified', titleId);
  return { prefixes, keysDeleted, remaining, r2Verified, cfPurge, ...(cfError ? { cfError } : {}) };
}
