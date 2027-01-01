import { seedTitles } from './seed';
import type { Chapter, ChapterBase, LibraryFile, SearchRow, Title } from './types';
import { SITE } from '../lib/site';

/**
 * 好似 JUHUI 咁用 import.meta.glob 讀 generated/*.json：
 * 檔案唔存在都唔會 build 失敗。build-library 完之後 library.json 會取代 seed。
 */
const modules = import.meta.glob<LibraryFile>('./generated/library.json', {
  eager: true,
  import: 'default',
});

const generated = Object.values(modules)[0];
const usingGenerated = Boolean(generated && Array.isArray(generated.titles) && generated.titles.length > 0);

export const library: LibraryFile = usingGenerated && generated
  ? generated
  : { generatedAt: 0, source: 'seed', titles: seedTitles };

export const usingRealData = usingGenerated;

export const titles: Title[] = [...library.titles]
  .filter((t) => !t.hidden)
  .sort((a, b) => b.hot - a.hot);

export const titleBySlug = new Map(titles.map((t) => [t.slug, t]));
export const titleById = new Map(titles.map((t) => [t.id, t]));

export interface ReaderChapter {
  chapter: ChapterBase;
  title: Title;
  /** 同一話喺各來源嘅版本（線路），包括自己 */
  variants: ChapterBase[];
}

export function isReadable(c: ChapterBase | Chapter | undefined | null): boolean {
  return Boolean(c && c.pages && c.pages.length > 0);
}

/** 章節一律留喺本站 reader（未整理章節會顯示站內「整理中」頁，唔跳去來源站） */
export function readerHref(chapter: ChapterBase): string {
  return `/read/${chapter.id}`;
}

/** 一章有多條線路時，揀第一條有內頁嘅（自己優先） */
export function bestReaderChapter(chapter: Chapter): ChapterBase {
  if (isReadable(chapter)) return chapter;
  const alt = (chapter.alt ?? []).find((a) => isReadable(a));
  return alt ?? chapter;
}

export function chapterVariants(chapter: Chapter): ChapterBase[] {
  return [chapter, ...(chapter.alt ?? [])];
}

/** 圖片代理 URL（production）；dev 或 PUBLIC_IMG_MODE=origin 時直接連原站 */
export function pageImageSrc(chapter: ChapterBase, idx: number): string {
  const mode = import.meta.env.PUBLIC_IMG_MODE;
  if (import.meta.env.DEV || mode === 'origin') {
    const u = chapter.pages?.[idx]?.url;
    if (u) return u;
  }
  return `/i/${chapter.source}/${chapter.sourceExternalKey}/${chapter.sourceExternalId}/${chapter.sourceChapterId}/${idx}`;
}

/** 所有可站內閱讀嘅章節（包括其他線路） */
export function internalChapterCount(title: Title): number {
  let n = 0;
  for (const c of title.chapters) {
    if (isReadable(c)) n += 1;
    for (const a of c.alt ?? []) if (isReadable(a)) n += 1;
  }
  return n;
}

export function firstReadableChapter(title: Title): ChapterBase | undefined {
  for (const c of title.chapters) {
    const best = bestReaderChapter(c);
    if (isReadable(best)) return best;
  }
  return undefined;
}

export function totalReadablePages(title: Title): number {
  let n = 0;
  for (const c of title.chapters) {
    for (const v of chapterVariants(c)) if (isReadable(v)) n += v.pages?.length ?? 0;
  }
  return n;
}

const readerIndex = new Map<string, ReaderChapter>();
/** 每條線路自己嘅章節序列（用嚟計上一話／下一話） */
const lineReaders = new Map<string, ReaderChapter[]>();

for (const title of titles) {
  for (const chapter of title.chapters) {
    const variants = chapterVariants(chapter);
    for (const v of variants) {
      if (!isReadable(v)) continue;
      const ref: ReaderChapter = { chapter: v, title, variants };
      readerIndex.set(v.id, ref);
      const key = `${title.id}|${v.source}`;
      const bucket = lineReaders.get(key);
      if (bucket) bucket.push(ref);
      else lineReaders.set(key, [ref]);
    }
  }
}
for (const bucket of lineReaders.values()) bucket.sort((a, b) => a.chapter.order - b.chapter.order || (a.chapter.publishedAt ?? 0) - (b.chapter.publishedAt ?? 0));

export const readerChapters = [...readerIndex.values()];

export function getReaderChapter(id: string): ReaderChapter | undefined {
  return readerIndex.get(id);
}

/** 搵閱讀器入面嘅上一話／下一話（只限同一線路、有 pages 嘅章節） */
export function readerNeighbours(rc: ReaderChapter): {
  prev?: ReaderChapter;
  next?: ReaderChapter;
} {
  const bucket = lineReaders.get(`${rc.title.id}|${rc.chapter.source}`) ?? [];
  const i = bucket.findIndex((r) => r.chapter.id === rc.chapter.id);
  if (i < 0) return {};
  return { prev: bucket[i - 1], next: bucket[i + 1] };
}

export interface RecentUpdate {
  title: Title;
  chapter: ChapterBase;
}

export function latestChapters(limit = 12): RecentUpdate[] {
  const rows: RecentUpdate[] = [];
  for (const title of titles) {
    for (const chapter of title.chapters) {
      if (chapter.publishedAt) rows.push({ title, chapter });
    }
  }
  rows.sort((a, b) => (b.chapter.publishedAt ?? 0) - (a.chapter.publishedAt ?? 0));
  return rows.slice(0, limit);
}

export function allTags(): { name: string; nameHans: string; count: number }[] {
  const map = new Map<string, { name: string; nameHans: string; count: number }>();
  for (const t of titles) {
    t.tags.forEach((tag, i) => {
      const entry = map.get(tag) ?? { name: tag, nameHans: t.tagsHans[i] ?? tag, count: 0 };
      entry.count += 1;
      map.set(tag, entry);
    });
  }
  return [...map.values()].sort((a, b) => b.count - a.count);
}

export function searchRows(): SearchRow[] {
  return titles.map((t) => [
    t.id,
    t.slug,
    t.title,
    t.titleHans,
    t.aliases.join(' '),
    t.author,
    t.authorHans,
    [...t.tags, ...t.tagsHans].join(' '),
    t.status,
    t.hot,
    t.coverUrl,
    t.latestChapter ?? '',
    `${t.externalKey} ${t.slug} ${t.id}`,
    internalChapterCount(t),
    t.ageRating ?? 'general',
  ]);
}

export function absoluteUrl(path: string): string {
  return new URL(path, SITE.url).toString();
}
