import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

// 換網域就改呢度（或設 PUBLIC_SITE 環境變數）
const SITE = process.env.PUBLIC_SITE ?? 'https://jiugeban.com';

export default defineConfig({
  site: SITE,
  trailingSlash: 'ignore',
  build: { inlineStylesheets: 'auto' },
  integrations: [
    sitemap({
      // 冇 SEO 價值嘅頁唔入 sitemap
      filter: (page) =>
        !/\/(search|me|admin|dmca|about)(\/|$)/.test(page) &&
        !/\/read\//.test(page) &&
        !/\/404(\/|$)/.test(page),
      changefreq: 'daily',
      serialize: (item) => ({ ...item, url: item.url.replace(/\/$/, '') }),
    }),
  ],
});
