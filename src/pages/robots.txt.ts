import type { APIRoute } from 'astro';
import { SITE } from '../lib/site';

/** 動態 robots.txt：跟 build 時嘅 PUBLIC_SITE（pages.dev 試用期用 pages.dev，買咗 domain 就自動轉） */
export const GET: APIRoute = () => {
  const body = [
    'User-agent: *',
    'Allow: /',
    'Disallow: /search',
    'Disallow: /me',
    'Disallow: /admin',
    'Disallow: /api/',
    '',
    `Sitemap: ${SITE.url}/sitemap-index.xml`,
    '',
  ].join('\n');
  return new Response(body, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
