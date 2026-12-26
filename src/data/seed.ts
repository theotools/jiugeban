import type { Title } from './types';

/**
 * 未 sync 過嘅 fallback（`src/data/generated/library.json` 未有時用），
 * 確保 `npm run build` 唔會因為冇網絡而失敗。
 */
export const seedTitles: Title[] = [
  {
    id: 'zmh-0',
    slug: 'jiugeban-demo',
    source: 'zaimanhua',
    sourceName: '再漫畫',
    externalId: '0',
    externalKey: 'jiugeban-demo',
    title: '九格半',
    titleHans: '九格半',
    aliases: ['9½'],
    author: '示範',
    authorHans: '示范',
    status: 'ongoing',
    statusLabel: '連載中',
    tags: ['示範'],
    tagsHans: ['示范'],
    description: '一頁九格半，故事睇唔完。跑 `npm run sync` 抓真實作品資料。',
    descriptionHans: '一页九格半，故事看不完。跑 `npm run sync` 抓真实作品资料。',
    coverUrl: '',
    sourceUrl: 'https://www.zaimanhua.com/',
    mode: 'L1',
    hot: 1,
    lastUpdatedAt: null,
    latestChapter: null,
    chapters: [],
    lines: [],
    syncedAt: 0,
  },
];
