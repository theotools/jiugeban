import { expect, test } from '@playwright/test';

test('帳號 API：註冊 → 合併訪客狀態 → 進度上傳 → 登出／再登入 → Plus 手動開通', async ({ request }) => {
  const email = `e2e_${Date.now()}_${Math.floor(Math.random() * 10000)}@example.com`;
  const password = 'e2e-password-123';

  const reg = await request.post('/api/auth/register', { data: { email, password, displayName: 'E2E 讀者' } });
  expect(reg.status()).toBe(200);
  const regJson = (await reg.json()) as { ok: boolean; token?: string; user?: { email: string; id: string } };
  expect(regJson.ok).toBe(true);
  expect(regJson.user?.email).toBe(email);
  expect(regJson.user?.id).toMatch(/^u_/);
  expect(regJson.token).toBeTruthy();

  const me = await request.get('/api/auth/me');
  expect(me.ok()).toBeTruthy();
  expect(((await me.json()) as { user?: { email: string } }).user?.email).toBe(email);

  const now = Date.now();
  const sync = await request.post('/api/me/sync', {
    data: {
      mode: 'merge',
      books: [
        {
          id: 'copy-yiquanchaoren',
          slug: 'copy-yiquanchaoren',
          title: '一拳超人',
          titleHans: '一拳超人',
          cover: '',
          author: 'ONE／村田雄介',
          at: now,
        },
      ],
      history: [
        {
          id: 'copy-yiquanchaoren',
          slug: 'copy-yiquanchaoren',
          title: '一拳超人',
          titleHans: '一拳超人',
          cover: '',
          chapterId: 'copy-yiquanchaoren-ch1',
          chapterTitle: '第1話',
          chapterTitleHans: '第1话',
          page: 3,
          total: 20,
          at: now,
        },
      ],
      daily: { lastCheckIn: '2026-12-28', streak: 2, coins: 30, rewardedChapters: ['copy-yiquanchaoren-ch1'] },
    },
  });
  expect(sync.status()).toBe(200);
  const syncJson = (await sync.json()) as {
    ok: boolean;
    state: { books: unknown[]; history: { chapterId: string; page: number }[]; daily: { coins: number } };
  };
  expect(syncJson.ok).toBe(true);
  expect(syncJson.state.books.length).toBe(1);
  expect(syncJson.state.daily.coins).toBe(30);

  // Reader 單章進度 API
  const progress = await request.post('/api/me/progress', {
    data: {
      history: {
        id: 'copy-yiquanchaoren',
        slug: 'copy-yiquanchaoren',
        title: '一拳超人',
        titleHans: '一拳超人',
        cover: '',
        chapterId: 'copy-yiquanchaoren-ch1',
        chapterTitle: '第1話',
        chapterTitleHans: '第1话',
        page: 9,
        total: 20,
        at: now + 1000,
      },
    },
  });
  expect(progress.ok()).toBeTruthy();
  const state = (await (await request.get('/api/me/state')).json()) as {
    ok: boolean;
    state: { books: unknown[]; history: { chapterId: string; page: number }[] };
  };
  expect(state.ok).toBe(true);
  expect(state.state.history.find((h) => h.chapterId === 'copy-yiquanchaoren-ch1')?.page).toBe(9);

  // 登出後 API 要 401，再登入資料仍在
  await request.post('/api/auth/logout');
  const meOut = (await (await request.get('/api/auth/me')).json()) as { user: null };
  expect(meOut.user).toBeNull();
  expect((await request.get('/api/me/state')).status()).toBe(401);

  const login = await request.post('/api/auth/login', { data: { email, password } });
  expect(login.status()).toBe(200);
  const after = (await (await request.get('/api/me/state')).json()) as { state: { books: unknown[] } };
  expect(after.state.books.length).toBe(1);

  // Admin 手動開通 Plus（本機 dev 免 token）
  const plus = await request.post('/api/admin/plus', { data: { email, days: 30, note: 'e2e grant' } });
  expect(plus.status()).toBe(200);
  const plusJson = (await plus.json()) as { ok: boolean; plus: { active: boolean; until: number | null } };
  expect(plusJson.ok).toBe(true);
  expect(plusJson.plus.active).toBe(true);

  const mePlus = (await (await request.get('/api/auth/me')).json()) as { user: { plus: { active: boolean } } };
  expect(mePlus.user.plus.active).toBe(true);
});

test('帳號 UI：訪客書架 → 註冊 → 自動合併上雲 → 書架仍在', async ({ page }) => {
  const email = `e2e_ui_${Date.now()}_${Math.floor(Math.random() * 10000)}@example.com`;
  const password = 'e2e-password-123';

  await page.addInitScript(() => {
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
          at: Date.now(),
        },
      ]),
    );
  });

  await page.goto('/account/');
  await page.locator('#tabRegister').click();
  await page.locator('#authEmail').fill(email);
  await page.locator('#authPassword').fill(password);
  await page.locator('#authSubmit').click();
  await expect(page).toHaveURL(/\/me\/?$/);
  await expect(page.locator('.account-bar [data-account-email]').first()).toHaveText(email);
  await expect(page.locator('#booksGrid .me-item')).toHaveCount(1);
  await expect(page.locator('#booksGrid')).toContainText('一拳超人');

  // 登入後 server state 應該已收到合併嘅書架
  const state = await page.evaluate(async () => {
    const r = await fetch('/api/me/state', { credentials: 'same-origin' });
    return r.json();
  });
  expect((state as { state: { books: { id: string }[] } }).state.books.some((b) => b.id === 'copy-yiquanchaoren')).toBe(true);
});
