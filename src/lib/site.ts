export const SITE = {
  name: '九格半',
  nameEn: 'JiuGeBan',
  mark: '9½',
  tagline: '一頁九格半，故事看不完。',
  description:
    '九格半（9½）是面向香港、台灣與內地的漫畫聚合閱讀站：繁簡互通搜尋、統一書架、進度記錄、手機優先，還有跨站線路。',
  url: (import.meta.env.PUBLIC_SITE as string | undefined) ?? 'https://jiugeban.pages.dev',
  email: 'hello@jiugeban.com',
  dmcaEmail: 'dmca@jiugeban.com',
  // 未開嘅話先留空；開咗 TG 頻道再填
  telegram: '',
  telegramHandle: 'jiugeban_com',
} as const;

export const NAV = [
  { href: '/', label: '首頁', icon: 'home' },
  { href: '/rank', label: '排行', icon: 'rank' },
  { href: '/search', label: '搜尋', icon: 'search' },
  { href: '/me', label: '書架', icon: 'book' },
] as const;
