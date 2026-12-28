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
  chapters: Chapter[];
}
const lib = JSON.parse(readFileSync(path.join(process.cwd(), 'src', 'data', 'generated', 'library.json'), 'utf8')) as {
  titles: Title[];
};

test('未整理章節留在站內（整理中頁，唔跳來源站）', async ({ request }) => {
  let pendingId = '';
  for (const t of lib.titles) {
    for (const c of t.chapters) {
      const variants = [c, ...(c.alt ?? [])];
      if (!variants.some((v) => Array.isArray(v.pages) && v.pages.length > 0)) {
        pendingId = c.id;
        break;
      }
    }
    if (pendingId) break;
  }
  expect(pendingId).toBeTruthy();
  const res = await request.get(`/read/${pendingId}/`);
  expect(res.status()).toBe(200);
  expect(res.headers()['x-jgb-runtime']).toContain('chapter-pending');
  expect(await res.text()).toContain('章節整理中');
});

test('八來源 L2 章節有站內 Reader（含新 L2 extractor）', async ({ request }) => {
  for (const source of ['copymanga', 'zaimanhua', 'mangabz', '8comic', 'manhuagui', 'baozimh', 'manhuaren', 'komiic']) {
    let found = '';
    for (const t of lib.titles) {
      for (const c of t.chapters) {
        for (const v of [c, ...(c.alt ?? [])]) {
          if (v.source === source && Array.isArray(v.pages) && v.pages.length > 0) {
            found = v.id;
            break;
          }
        }
        if (found) break;
      }
      if (found) break;
    }
    expect(found, `${source} 應有 L2 章節`).toBeTruthy();
    const res = await request.get(`/read/${found}/`);
    expect(res.status()).toBe(200);
    expect(res.headers()['x-jgb-runtime'] ?? '').not.toContain('chapter-pending');
    expect(await res.text()).toContain('reader-pages');

    // 站內連結用冇結尾斜線嘅 /read/{id}；一定要出正常 Reader，唔可以跌落 pending
    const noSlash = await request.get(`/read/${found}`);
    expect(noSlash.status()).toBe(200);
    expect(noSlash.headers()['x-jgb-runtime'] ?? '').not.toContain('chapter-pending');
    expect(await noSlash.text()).toContain('reader-pages');
  }
});

test('新手引導：選題材 → 推薦 → 關閉後唔再彈', async ({ page }) => {
  await page.goto('/');
  const onboard = page.locator('#jgbOnboard');
  await expect(onboard).toBeVisible();
  await expect(page.locator('.onboard-step[data-step="0"]')).toBeVisible();
  await page.locator('#onboardNext').click();
  await expect(page.locator('.onboard-step[data-step="1"]')).toBeVisible();
  await page.locator('#onboardTags .chip').first().click();
  await page.locator('#onboardShow').click();
  await expect(page.locator('.onboard-step[data-step="2"]')).toBeVisible();
  await page.locator('#onboardDone').click();
  await expect(onboard).toBeHidden();
  await page.reload();
  await expect(page.locator('#jgbOnboard')).toBeHidden();
});

test('每日 9½：簽到＋抽獎一次，金幣與連續日數更新', async ({ page }) => {
  await page.goto('/me/');
  const btn = page.locator('#dailySpinBtn');
  await expect(btn).toBeEnabled();
  await btn.click();
  await expect(page.locator('#slotResult')).toContainText('中咗', { timeout: 5000 });
  await expect(page.locator('#dailyStreak')).toHaveText('1');
  await expect(btn).toBeDisabled();
  const coins = Number(await page.locator('#dailyCoins').textContent());
  expect(coins).toBeGreaterThan(0);
});
