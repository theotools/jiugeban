#!/usr/bin/env node
/** 生成 PWA icons + OG cover（用 sharp 將 SVG 轉 PNG） */
import sharp from 'sharp';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUB = path.join(ROOT, 'public');

const iconSvg = await readFile(path.join(PUB, 'favicon.svg'), 'utf8');
await sharp(Buffer.from(iconSvg)).resize(192, 192).png().toFile(path.join(PUB, 'icon-192.png'));
await sharp(Buffer.from(iconSvg)).resize(512, 512).png().toFile(path.join(PUB, 'icon-512.png'));

const ogSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <radialGradient id="g1" cx="85%" cy="0%" r="70%"><stop offset="0" stop-color="#ff5a36" stop-opacity=".34"/><stop offset="1" stop-color="#ff5a36" stop-opacity="0"/></radialGradient>
    <radialGradient id="g2" cx="0%" cy="100%" r="70%"><stop offset="0" stop-color="#ffb23e" stop-opacity=".18"/><stop offset="1" stop-color="#ffb23e" stop-opacity="0"/></radialGradient>
    <linearGradient id="acc" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffb23e"/><stop offset="1" stop-color="#ff5a36"/></linearGradient>
    <pattern id="grid" width="86" height="86" patternUnits="userSpaceOnUse"><path d="M86 0H0V86" fill="none" stroke="#ffffff" stroke-opacity=".07" stroke-width="2"/></pattern>
  </defs>
  <rect width="1200" height="630" fill="#0b0b0e"/>
  <rect width="1200" height="630" fill="url(#grid)" opacity=".55"/>
  <rect width="1200" height="630" fill="url(#g1)"/>
  <rect width="1200" height="630" fill="url(#g2)"/>

  <!-- 9½ logo -->
  <g transform="translate(92 118) scale(4.6)" fill="none" stroke="#f4efe4" stroke-width="1.8">
    <rect x="2" y="2" width="10" height="10" rx="2"/><rect x="15" y="2" width="10" height="10" rx="2"/><rect x="28" y="2" width="10" height="10" rx="2"/>
    <rect x="2" y="15" width="10" height="10" rx="2"/><rect x="15" y="15" width="10" height="10" rx="2"/><rect x="28" y="15" width="10" height="10" rx="2"/>
    <rect x="2" y="28" width="10" height="10" rx="2"/><rect x="15" y="28" width="10" height="10" rx="2"/><rect x="28" y="28" width="10" height="10" rx="2"/>
    <rect x="2" y="2" width="10" height="10" rx="2" fill="#ff5a36" stroke="none"/>
    <rect x="15" y="15" width="10" height="10" rx="2" fill="#ffb23e" stroke="none"/>
    <rect x="28" y="28" width="10" height="10" rx="2" fill="#ff5a36" stroke="none"/>
    <path d="M28 2h5v10h-5z" fill="#f4efe4" stroke="none" opacity=".85"/>
    <rect x="28" y="2" width="10" height="10" rx="2"/>
  </g>

  <text x="330" y="282" font-family="Microsoft JhengHei, Noto Sans HK, sans-serif" font-size="120" font-weight="800" fill="#f4efe4" letter-spacing="6">九格半</text>
  <rect x="736" y="186" width="164" height="74" rx="37" fill="url(#acc)"/>
  <text x="818" y="241" text-anchor="middle" font-family="Georgia, serif" font-size="52" font-weight="700" fill="#1a0d08">9½</text>
  <text x="334" y="368" font-family="Microsoft JhengHei, Noto Sans HK, sans-serif" font-size="44" fill="#e9e4da" letter-spacing="3">一頁九格半，故事睇唔完。</text>
  <text x="334" y="438" font-family="Microsoft JhengHei, Noto Sans HK, sans-serif" font-size="28" fill="#a7a3b3">繁簡互通搜尋 · 統一書架 · 進度記錄 · 手機優先</text>
  <text x="92" y="566" font-family="Georgia, serif" font-size="30" fill="#777386" letter-spacing="2">jiugeban.com</text>
  <text x="1108" y="566" text-anchor="end" font-family="Microsoft JhengHei, Noto Sans HK, sans-serif" font-size="26" fill="#777386">中港台漫畫聚合閱讀</text>
</svg>`;
await sharp(Buffer.from(ogSvg)).png().toFile(path.join(PUB, 'og-cover.png'));
console.log('[assets] icon-192.png, icon-512.png, og-cover.png generated');
