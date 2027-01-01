import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';

interface Chapter {
  id: string;
  source?: string;
  pages?: unknown[];
  alt?: Chapter[];
}
interface Title {
  id: string;
  slug: string;
  chapters: Chapter[];
}
const lib = JSON.parse(readFileSync(path.join(process.cwd(), 'src', 'data', 'generated', 'library.json'), 'utf8')) as {
  titles: Title[];
};

test('Mobile catalog API：home / rank / search / detail / read（含 pending）', async ({ request }) => {
  const home = await request.get('/api/mobile/home?limit=5');
  expect(home.status()).toBe(200);
  const homeJson = (await home.json()) as { ok: boolean; titles: { id: string; slug: string; title: string }[] };
  expect(homeJson.ok).toBe(true);
  expect(homeJson.titles.length).toBe(5);
  expect(homeJson.titles[0]?.slug).toBeTruthy();

  const rank = await request.get('/api/mobile/rank?limit=3');
  expect(rank.status()).toBe(200);
  expect(((await rank.json()) as { titles: unknown[] }).titles.length).toBe(3);

  const search = await request.get('/api/mobile/search?q=' + encodeURIComponent('鬼滅'));
  expect(search.status()).toBe(200);
  const searchJson = (await search.json()) as { titles: { title: string; ageRating?: string }[] };
  expect(searchJson.titles.some((t) => t.title.includes('鬼滅'))).toBe(true);
  expect(searchJson.titles[0]?.ageRating).toMatch(/^(general|r15|r18)$/);

  const updates = await request.get('/api/mobile/updates?limit=5');
  expect(updates.status()).toBe(200);
  expect(((await updates.json()) as { titles: unknown[] }).titles.length).toBeGreaterThan(0);
  const tags = await request.get('/api/mobile/tags');
  expect(tags.status()).toBe(200);
  expect(((await tags.json()) as { tags: unknown[] }).tags.length).toBeGreaterThan(0);
  const browse = await request.get('/api/mobile/browse?tag=' + encodeURIComponent('冒險') + '&limit=5');
  expect(browse.status()).toBe(200);
  expect(((await browse.json()) as { titles: unknown[] }).titles.length).toBeGreaterThan(0);

  const ev = await request.post('/api/events', { data: { event: 'view', slug: 'copy-yiquanchaoren' } });
  expect(ev.status()).toBe(200);
  const trending = await request.get('/api/mobile/rank?sort=trending&limit=3');
  expect(trending.status()).toBe(200);
  expect(((await trending.json()) as { titles: unknown[] }).titles.length).toBe(3);
  const plans = await request.get('/api/billing/plans');
  expect(plans.status()).toBe(200);
  const plansJson = (await plans.json()) as { ok: boolean; plans: { id: string }[] };
  expect(plansJson.plans.map((p) => p.id)).toEqual(['monthly', 'yearly', 'lifetime']);

  const searchNaruto = await request.get('/api/mobile/search?q=' + encodeURIComponent('火影忍者'));
  expect(searchNaruto.status()).toBe(200);
  expect(((await searchNaruto.json()) as { titles: { title: string }[] }).titles.some((t) => t.title.includes('火影忍者'))).toBe(true);
  const req = await request.post('/api/title-request', { data: { keyword: '火影忍者' } });
  expect(req.status()).toBe(200);
  expect(((await req.json()) as { ok: boolean }).ok).toBe(true);
  const ext = await request.get('/api/search/external?q=');
  expect(ext.status()).toBe(200);

  // 揀一部有可讀章節嘅作品測 detail + read
  let picked: { title: Title; chapterId: string } | null = null;
  for (const t of lib.titles) {
    for (const c of t.chapters) {
      const variants = [c, ...(c.alt ?? [])];
      const read = variants.find((v) => Array.isArray(v.pages) && v.pages.length > 0);
      if (read) {
        picked = { title: t, chapterId: read.id };
        break;
      }
    }
    if (picked) break;
  }
  expect(picked).not.toBeNull();
  const detail = await request.get(`/api/mobile/manga/${picked!.title.slug}`);
  expect(detail.status()).toBe(200);
  const detailJson = (await detail.json()) as {
    ok: boolean;
    title: { slug: string; readableCount: number };
    chapters: { id: string; canonicalId: string; hasPages: boolean; variantCount: number }[];
    latestReadableChapter: { id: string } | null;
  };
  expect(detailJson.ok).toBe(true);
  expect(detailJson.chapters.length).toBeGreaterThan(0);
  expect(detailJson.chapters[0]?.hasPages).toBe(true);
  // 合併作品：canonical chapters 唔可以重複，而且只回傳 grouped canonical 數量
  const canonicalIds = detailJson.chapters.map((c) => c.canonicalId);
  expect(new Set(canonicalIds).size).toBe(canonicalIds.length);
  expect(detailJson.title.readableCount).toBe(detailJson.chapters.filter((c) => c.hasPages).length);
  expect(detailJson.latestReadableChapter?.id).toBeTruthy();

  // 一拳超人應該有多來源 alt 版本被 group 喺同一 canonical chapter
  const merged = await request.get('/api/mobile/manga/copy-yiquanchaoren');
  expect(merged.status()).toBe(200);
  const mergedJson = (await merged.json()) as {
    chapters: { canonicalId: string; variantCount: number }[];
  };
  expect(new Set(mergedJson.chapters.map((c) => c.canonicalId)).size).toBe(mergedJson.chapters.length);
  expect(mergedJson.chapters.some((c) => c.variantCount > 1)).toBe(true);

  const read = await request.get(`/api/mobile/read/${encodeURIComponent(picked!.chapterId)}`);
  expect(read.status()).toBe(200);
  const readJson = (await read.json()) as { ok: boolean; pending: boolean; pages: string[] };
  expect(readJson.ok).toBe(true);
  expect(readJson.pending).toBe(false);
  expect(readJson.pages.length).toBeGreaterThan(0);
  expect(readJson.pages[0]).toMatch(/^\/i\//);

  // 揀一個 pending 章節
  let pendingId = '';
  for (const t of lib.titles) {
    for (const c of t.chapters) {
      if (![c, ...(c.alt ?? [])].some((v) => Array.isArray(v.pages) && v.pages.length > 0)) {
        pendingId = c.id;
        break;
      }
    }
    if (pendingId) break;
  }
  expect(pendingId).toBeTruthy();
  const pending = await request.get(`/api/mobile/read/${encodeURIComponent(pendingId)}`);
  expect(pending.status()).toBe(200);
  const pendingJson = (await pending.json()) as { ok: boolean; pending: boolean; firstReadableId: string | null };
  expect(pendingJson.pending).toBe(true);
  expect(pendingJson.firstReadableId).toBeTruthy();
});

test('Mobile Bearer auth：註冊回傳 token，可用 Authorization header 取 state', async ({ request }) => {
  const email = `e2e_mobile_${Date.now()}_${Math.floor(Math.random() * 10000)}@example.com`;
  const reg = await request.post('/api/auth/register', { data: { email, password: 'mobile-password-123' } });
  expect(reg.status()).toBe(200);
  const regJson = (await reg.json()) as { ok: boolean; token: string };
  expect(regJson.token).toBeTruthy();

  const me = await request.get('/api/auth/me', { headers: { Authorization: `Bearer ${regJson.token}` } });
  expect(me.status()).toBe(200);
  expect(((await me.json()) as { user: { email: string } }).user.email).toBe(email);

  const state = await request.get('/api/me/state', { headers: { Authorization: `Bearer ${regJson.token}` } });
  expect(state.status()).toBe(200);
  expect(((await state.json()) as { ok: boolean }).ok).toBe(true);
});
