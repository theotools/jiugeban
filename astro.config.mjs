import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

// 換網域就改呢度（或設 PUBLIC_SITE 環境變數）；jiugeban.com 未買前先用 pages.dev
const SITE = process.env.PUBLIC_SITE ?? 'https://jiugeban.pages.dev';

export default defineConfig({
  site: SITE,
  trailingSlash: 'ignore',
  build: { inlineStylesheets: 'auto' },
  integrations: [
    sitemap({
      // 冇 SEO 價值嘅頁唔入 sitemap
      filter: (page) =>
        !/\/(search|me|follow|admin|dmca|about)(\/|$)/.test(page) &&
        !/\/read\//.test(page) &&
        !/\/404(\/|$)/.test(page),
      changefreq: 'daily',
      serialize: (item) => ({ ...item, url: item.url.replace(/\/$/, '') }),
    }),
  ],
});
