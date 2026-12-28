/**
 * 章節標題正規化／配對 key（build-library 與 smoke 共用）
 *
 * 目的：跨源合併時，同一話但標題格式唔同（「第1話」「第01话」「第一話」「Chapter 1」）
 * 都可以配對；同時分清正篇、卷、番外，避免將附錄誤配去正篇。
 */

import * as OpenCC from 'opencc-js';

const toHans = OpenCC.Converter({ from: 'tw', to: 'cn' });

const CN_DIGITS = {
  '〇': 0, '零': 0, '一': 1, '二': 2, '两': 2, '兩': 2, '三': 3, '四': 4,
  '五': 5, '六': 6, '七': 7, '八': 8, '九': 9,
};
const CN_UNITS = { '十': 10, '百': 100, '千': 1000, '万': 10000, '萬': 10000 };

/** 中文數字（一至九千九百九十九，支援「兩」「〇」「零」）→ number；唔啱就 null */
export function chineseToNumber(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  if (/^\d+(?:\.\d+)?$/.test(s)) return Number(s);
  if (/^[ivxlcdm]+$/i.test(s)) {
    const map = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 };
    let total = 0;
    let prev = 0;
    for (let i = s.length - 1; i >= 0; i--) {
      const v = map[s[i].toLowerCase()] ?? 0;
      if (v < prev) total -= v;
      else {
        total += v;
        prev = v;
      }
    }
    return total > 0 ? total : null;
  }
  let total = 0;
  let section = 0;
  let num = 0;
  let seen = false;
  for (const ch of s) {
    if (ch in CN_DIGITS) {
      num = CN_DIGITS[ch];
      seen = true;
    } else if (ch === '十') {
      section += (num || 1) * 10;
      num = 0;
      seen = true;
    } else if (ch in CN_UNITS) {
      const unit = CN_UNITS[ch];
      if (unit === 10000) {
        section = (section + num) * unit;
        total += section;
        section = 0;
      } else {
        section += (num || 1) * unit;
      }
      num = 0;
      seen = true;
    } else {
      return null;
    }
  }
  return seen ? total + section + num : null;
}

function normalizeNum(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return null;
  // 避免 1.0 → 1；保留小數章節（1.5）
  return String(Math.round(n * 1000) / 1000);
}

/**
 * 章節數字 key：
 *  - 正篇：第12話／第012话／第十二話／12話／Chapter 12／Ch.12 → num:12
 *  - 卷：第23卷／Vol.23 → vol:23
 *  - 番外：番外1／特別篇1／Special 1 → special:1
 */
export function chapterNumberKey(title) {
  const raw = String(title ?? '').normalize('NFKC').trim();
  if (!raw) return null;
  const hans = toHans(raw);
  const lower = hans.toLowerCase().replace(/\s+/g, ' ');

  // 卷（優先，唔好當係正篇數字）
  let m = lower.match(/(?:第\s*([0-9]+|[〇零一二两兩三四五六七八九十百千萬万]+)\s*卷|(?:vol(?:ume)?\.?|卷)\s*([0-9]+|[〇零一二两兩三四五六七八九十百千萬万]+))/);
  if (m) {
    const n = chineseToNumber(m[1] ?? m[2]);
    if (n !== null) return `vol:${normalizeNum(n)}`;
  }

  // 番外／特別篇
  m = lower.match(/(?:番外|特别篇|特別篇|特别篇|sp\.?|special|extra)\s*[-_:：第]?\s*([0-9]+|[〇零一二两兩三四五六七八九十百千萬万]+|[ivxlcdm]+)/);
  if (m) {
    const n = chineseToNumber(m[1]);
    if (n !== null) return `special:${normalizeNum(n)}`;
  }

  // 第 N 話／回／章／集／節／篇
  m = lower.match(/第\s*([0-9]+(?:\.[0-9]+)?|[〇零一二两兩三四五六七八九十百千萬万]+)\s*(?:话|話|回|章|集|节|節|篇|部|期)?/);
  if (m) {
    const n = chineseToNumber(m[1]);
    if (n !== null) return `num:${normalizeNum(n)}`;
  }

  // Chapter 12 / Ch.12 / Episode 12 / Ep 12
  m = lower.match(/(?:chapter|chap\.?|ch\.?|episode|ep\.?)\s*[-_:：]?\s*([0-9]+(?:\.[0-9]+)?|[ivxlcdm]+)/);
  if (m) {
    const n = chineseToNumber(m[1]);
    if (n !== null) return `num:${normalizeNum(n)}`;
  }

  // 開頭純數字：「12」「12話」「12.5」
  m = lower.match(/^([0-9]+(?:\.[0-9]+)?)\s*(?:话|話|回|章|集)?(?:\b|$)/);
  if (m) {
    const n = Number(m[1]);
    if (Number.isFinite(n)) return `num:${normalizeNum(n)}`;
  }
  return null;
}

/** 原有正規化：繁→簡、小寫、去標點空白、數字去 leading zero */
export function normChapterTitle(s) {
  return toHans(String(s ?? ''))
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '')
    .replace(/(\d+)/g, (m) => String(parseInt(m, 10)));
}
