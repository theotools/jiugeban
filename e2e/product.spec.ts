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

test('追漫主場：分組、續讀、更新提示與分組更改', async ({ page }) => {
  await page.addInitScript(() => {
    const now = Date.now();
    localStorage.setItem(
      'jgb_books',
      JSON.stringify([
        {
          id: 'copy-yiquanchaoren',
          slug: 'copy-yiquanchaoren',
          title: '一拳超人',
          titleHans: '一拳超人',
          cover: '',
          author: 'ONE／村田雄介',
          group: '追緊',
          at: now,
        },
        {
          id: 'copy-woduzishenji',
          slug: 'copy-woduzishenji',
          title: '我獨自升級',
          titleHans: '我独自升级',
          cover: '',
          author: '',
          group: '養肥',
          at: now + 1,
        },
      ]),
    );
    localStorage.setItem(
      'jgb_history',
      JSON.stringify([
        {
          id: 'copy-yiquanchaoren',
          slug: 'copy-yiquanchaoren',
          title: '一拳超人',
          titleHans: '一拳超人',
          cover: '',
          chapterId: 'copy-yiquanchaoren-1',
          chapterTitle: '第1話',
          chapterTitleHans: '第1话',
          page: 3,
          total: 20,
          at: now,
        },
      ]),
    );
  });
  await page.goto('/follow/');
  await expect(page.locator('#followList .follow-card')).toHaveCount(1);
  await expect(page.locator('#followList')).toContainText('一拳超人');
  await expect(page.locator('#followSummary')).toContainText('追緊 1 部');
  await page.locator('#followChips [data-filter="all"]').click();
  await expect(page.locator('#followList .follow-card')).toHaveCount(2);
  const firstSelect = page.locator('#followList .follow-card[data-id="copy-yiquanchaoren"] select[data-group]');
  await firstSelect.selectOption('養肥');
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('jgb_books') || '[]') as { id: string; group?: string }[]);
  expect(stored.find((b) => b.id === 'copy-yiquanchaoren')?.group).toBe('養肥');
});

test('Reader 2.0：單頁模式／背景設定持久化 + 第九格半反應', async ({ page }) => {
  let chapterId = '';
  for (const t of lib.titles) {
    for (const c of t.chapters) {
      const hit = [c, ...(c.alt ?? [])].find((v) => Array.isArray(v.pages) && v.pages.length > 1);
      if (hit) {
        chapterId = hit.id;
        break;
      }
    }
    if (chapterId) break;
  }
  expect(chapterId).toBeTruthy();
  await page.goto(`/read/${chapterId}`);
  await expect(page.locator('#readerModeBtn')).toBeVisible();
  await expect(page.locator('#readerBgBtn')).toBeVisible();
  await expect(page.locator('#readerAutoBtn')).toBeVisible();
  await expect(page.locator('#readerSpeedBtn')).toBeVisible();
  await expect(page.locator('#readerInteract')).toBeVisible();
  await page.locator('#readerAutoBtn').click();
  await expect(page.locator('#readerAutoBtn')).toContainText('停止');
  await expect(page.locator('#readerAutoFab')).toBeVisible();
  await page.locator('#readerAutoFab').click();
  await expect(page.locator('#readerAutoBtn')).toContainText('開始');
  await expect(page.locator('#readerAutoFab')).toBeHidden();

  await page.locator('#readerModeBtn').click();
  await expect(page.locator('body')).toHaveClass(/mode-single/);
  await expect(page.locator('#singleCount')).toContainText(`/`);
  await page.locator('#readerBgBtn').click();
  const bg = await page.locator('body').getAttribute('data-reader-bg');
  expect(bg).toBe('sepia');
  await page.reload();
  await expect(page.locator('body')).toHaveClass(/mode-single/);
  await expect(page.locator('body')).toHaveAttribute('data-reader-bg', 'sepia');

  const reaction = page.locator('#reactionRow .reaction-btn').first();
  await expect(reaction).toBeVisible();
  const before = Number(await reaction.locator('b').textContent());
  await reaction.click();
  await expect.poll(async () => Number(await reaction.locator('b').textContent()), { timeout: 8000 }).toBeGreaterThan(before);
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
