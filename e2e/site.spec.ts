import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';

interface Chapter {
  id: string;
  title: string;
  pages?: unknown[];
  alt?: Chapter[];
}
interface Title {
  id: string;
  slug: string;
  title: string;
  titleHans: string;
  mode: string;
  ageRating?: string;
  chapters: Chapter[];
}

const lib = JSON.parse(readFileSync(path.join(process.cwd(), 'src', 'data', 'generated', 'library.json'), 'utf8')) as {
  titles: Title[];
};

function firstReadable(): { title: Title; chapterId: string; pageCount: number } {
  for (const title of lib.titles) {
    for (const ch of title.chapters) {
      for (const v of [ch, ...(ch.alt ?? [])]) {
        if (Array.isArray(v.pages) && v.pages.length > 0) {
          return { title, chapterId: v.id, pageCount: v.pages.length };
        }
      }
    }
  }
  throw new Error('No readable chapter in library.json');
}

test('health + home + search', async ({ page, request }) => {
  const health = await request.get('/api/health');
  expect(health.ok()).toBeTruthy();
  const hjson = (await health.json()) as { ok?: boolean };
  expect(hjson.ok).toBe(true);

  await page.goto('/');
  await expect(page).toHaveTitle(/九格半/);
  await expect(page.locator('main')).toBeVisible();
  await expect(page.locator('a[href^="/manga/"]').first()).toBeVisible();

  await page.goto('/search?q=' + encodeURIComponent('鬼滅之刃'));
  await expect(page.locator('#results .card').first()).toBeVisible();
  await expect(page.locator('#searchStatus')).toContainText(/找到/);

  await page.goto('/search?q=' + encodeURIComponent('火影忍者'));
  await expect(page.locator('#results .card').first()).toContainText('火影忍者');
  await expect(page.locator('#searchStatus')).toContainText(/找到/);
});

test('manga detail + reader', async ({ page, request }) => {
  const t = lib.titles[0]!;
  const res = await request.get(`/manga/${t.slug}/`);
  expect(res.status()).toBe(200);
  const html = await res.text();
  expect(html).toContain(t.title);

  const { title, chapterId, pageCount } = firstReadable();
  await page.goto(`/read/${chapterId}/`);
  await expect(page.locator('.reader-head h1')).toContainText(title.title);
  const imgs = page.locator('#readerPages img');
  await expect(imgs).toHaveCount(pageCount);
  const firstSrc = await imgs.first().getAttribute('src');
  expect(firstSrc).toMatch(/^\/i\//);
});

test('18+ age gate：成人作品需確認滿 18 歲', async ({ page }) => {
  const adult = lib.titles.find((t) => t.ageRating === 'r18');
  expect(adult).toBeTruthy();
  await page.goto('/');
  await page.evaluate(() => localStorage.removeItem('jgb_age'));
  await page.goto(`/manga/${adult!.slug}/`);
  await expect(page.locator('.detail.adult-card')).toBeVisible();
  await expect(page.locator('.adult-pill').first()).toContainText('18+');
  await page.locator('a[data-adult-link]').first().click();
  await expect(page.locator('#ageGateModal')).toBeVisible();
  await page.locator('#ageGateUnder').click();
  await expect(page.locator('html')).toHaveAttribute('data-age', 'no');
  await page.locator('a[data-adult-link]').first().click();
  await expect(page.locator('#ageGateModal')).toBeVisible();
  await page.locator('#ageGateConfirm').click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('jgb_age'))).toBe('ok');
  if (page.url().includes('/read/')) {
    const gate = page.locator('#readerAgeGate');
    if ((await gate.count()) > 0) await expect(gate).toBeHidden();
  }
});
