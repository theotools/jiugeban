import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';

interface Title {
  id: string;
  slug: string;
  title: string;
  mode: string;
}

const lib = JSON.parse(readFileSync(path.join(process.cwd(), 'src', 'data', 'generated', 'library.json'), 'utf8')) as {
  titles: Title[];
};

test('L0 mode bump epoch injects ?v= into reader HTML', async ({ request }) => {
  let picked: { title: Title; chapterId: string } | null = null;
  for (const t of lib.titles.filter((x) => x.mode === 'L2')) {
    for (const ch of t.chapters) {
      for (const v of [ch, ...(ch.alt ?? [])]) {
        if (Array.isArray(v.pages) && v.pages.length > 0) {
          picked = { title: t, chapterId: v.id };
          break;
        }
      }
      if (picked) break;
    }
    if (picked) break;
  }
  expect(picked).not.toBeNull();
  const { title, chapterId } = picked!;
  const before = await request.get(`/read/${chapterId}/`);
  expect(before.status()).toBe(200);

  const down = await request.patch('/api/admin/titles', { data: { id: title.id, mode: 'L0' } });
  expect(down.ok()).toBeTruthy();
  const downJson = (await down.json()) as { ok: boolean; epoch: number };
  expect(downJson.epoch).toBeGreaterThan(1);
  expect((await request.get(`/read/${chapterId}/`)).status()).toBe(410);

  const up = await request.patch('/api/admin/titles', { data: { id: title.id, mode: title.mode } });
  expect(up.ok()).toBeTruthy();
  const after = await request.get(`/read/${chapterId}/`);
  expect(after.status()).toBe(200);
  expect(await after.text()).toContain(`?v=${downJson.epoch}`);
});

test('admin D1 L0 takedown → 410 + hidden from search → restore', async ({ page, request }) => {
  const target = lib.titles.find((t) => !t.mode.startsWith('L2')) ?? lib.titles[0]!;

  const meta0 = (await (await request.get('/lib/idx/meta.json')).json()) as { total: number; hash: string; chunks: number };
  expect(meta0.total).toBeGreaterThan(0);

  await page.goto('/admin/');
  await expect(page.locator('#adminBackend')).toContainText('D1 已接線', { timeout: 20_000 });
  await page.locator('#adminSearch').fill(target.slug);
  const row = page.locator(`tr[data-id="${target.id}"]`);
  await expect(row).toBeVisible();

  let dialogNo = 0;
  page.on('dialog', async (d) => {
    dialogNo += 1;
    await d.accept(dialogNo === 1 ? 'E2E 測試权利人' : 'playwright takedown');
  });
  const takedownRes = page.waitForResponse((r) => r.url().includes('/api/admin/takedown') && r.request().method() === 'POST');
  await row.locator('[data-takedown]').click();
  const tr = await takedownRes;
  expect(tr.status()).toBe(200);
  const trJson = (await tr.json()) as { ok: boolean; purge?: { r2Verified?: boolean } };
  expect(trJson.ok).toBe(true);
  expect(trJson.purge?.r2Verified).toBe(true);

  await expect.poll(async () => (await request.get(`/manga/${target.slug}/`)).status(), { timeout: 10_000 }).toBe(410);
  const meta1 = (await (await request.get('/lib/idx/meta.json')).json()) as { total: number; hash: string; chunks: number };
  expect(meta1.total).toBe(meta0.total - 1);
  const rows = (await (await request.get(`/lib/idx/${meta1.hash}/search-0.json`)).json()) as unknown[][];
  expect(rows.some((r) => r[0] === target.id)).toBe(false);

  const restore = await request.patch('/api/admin/titles', { data: { id: target.id, mode: target.mode } });
  expect(restore.ok()).toBeTruthy();
  await expect.poll(async () => (await request.get(`/manga/${target.slug}/`)).status(), { timeout: 10_000 }).toBe(200);
  const meta2 = (await (await request.get('/lib/idx/meta.json')).json()) as { total: number };
  expect(meta2.total).toBe(meta0.total);
});
