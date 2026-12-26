import { seedTitles } from './seed';
import type { Chapter, LibraryFile, SearchRow, Title } from './types';
import { SITE } from '../lib/site';

/**
 * 好似 JUHUI 咁用 import.meta.glob 讀 generated/*.json：
 * 檔案唔存在都唔會 build 失敗。sync 完之後 library.json 會取代 seed。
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
  chapter: Chapter;
  title: Title;
  index: number;
}

/** 只有已抓取內頁（pages.length > 0）嘅章節先有本站閱讀器 */
export function readerHref(title: Title, chapter: Chapter): string {
  if (chapter.pages && chapter.pages.length > 0) return `/read/${chapter.id}`;
  return chapter.sourceUrl;
}

export function isInternalReader(chapter: Chapter): boolean {
  return Boolean(chapter.pages && chapter.pages.length > 0);
}

/** 圖片代理 URL（production）；dev 或 PUBLIC_IMG_MODE=origin 時直接連原站 */
export function pageImageSrc(title: Title, chapter: Chapter, idx: number): string {
  const mode = import.meta.env.PUBLIC_IMG_MODE;
  if (import.meta.env.DEV || mode === 'origin') {
    const u = chapter.pages?.[idx]?.url;
    if (u) return u;
  }
  return `/i/${title.source}/${title.externalKey}/${title.externalId}/${chapter.sourceChapterId}/${idx}`;
}

const readerIndex = new Map<string, ReaderChapter>();
for (const title of titles) {
  title.chapters.forEach((chapter, index) => {
    if (chapter.pages && chapter.pages.length > 0) {
      readerIndex.set(chapter.id, { chapter, title, index });
    }
  });
}

export const readerChapters = [...readerIndex.values()];

export function getReaderChapter(id: string): ReaderChapter | undefined {
  return readerIndex.get(id);
}

/** 搵閱讀器入面嘅上一話／下一話（只限有 pages 嘅連續章節） */
export function readerNeighbours(rc: ReaderChapter): {
  prev?: ReaderChapter;
  next?: ReaderChapter;
} {
  const chapters = rc.title.chapters;
  let prev: ReaderChapter | undefined;
  let next: ReaderChapter | undefined;
  for (let i = rc.index - 1; i >= 0; i--) {
    const c = chapters[i]!;
    if (readerIndex.has(c.id)) {
      prev = readerIndex.get(c.id);
      break;
    }
  }
  for (let i = rc.index + 1; i < chapters.length; i++) {
    const c = chapters[i]!;
    if (readerIndex.has(c.id)) {
      next = readerIndex.get(c.id);
      break;
    }
  }
  return { prev, next };
}

export interface RecentUpdate {
  title: Title;
  chapter: Chapter;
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
  ]);
}

export function absoluteUrl(path: string): string {
  return new URL(path, SITE.url).toString();
}
