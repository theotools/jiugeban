export type SourceKey = 'zaimanhua' | 'copymanga' | 'mangabz' | 'manhuagui' | 'manhuaren' | 'baozimh' | '8comic' | 'komiic' | 'dm5' | 'cycomic' | 'dongmanla' | 'ykmh';

export type ContentMode = 'L1' | 'L2' | 'L3';

export type TitleStatus = 'ongoing' | 'completed' | 'oneshot' | 'unknown';

export type AgeRating = 'general' | 'r15' | 'r18';

export interface PageRef {
  /** 原站圖片 URL（可能帶簽名同過期時間） */
  url: string;
  w?: number;
  h?: number;
}

/** 一條來源線路（某個 source 嘅某部作品） */
export interface TitleLine {
  id: string;
  source: SourceKey;
  sourceName: string;
  slug: string;
  externalKey: string;
  externalId: string;
  sourceUrl: string;
  mode: ContentMode;
  hot: number;
  lastUpdatedAt: number | null;
  latestChapter: string | null;
  chapterCount: number;
  internalChapterCount: number;
  coverUrl: string;
  author: string;
  isPrimary: boolean;
}

/** 章節基本資料（每一話都帶住自己來源嘅 context，方便多源線路） */
export interface ChapterBase {
  /** 本站穩定 key：`{source}-{comicId}-{chapterId}` */
  id: string;
  source: SourceKey;
  sourceName: string;
  /** 所屬來源作品 id／slug（線路） */
  sourceTitleId: string;
  sourceSlug: string;
  /** 圖片代理會用到：source + externalKey + externalId + sourceChapterId */
  sourceExternalKey: string;
  sourceExternalId: string;
  sourceChapterId: string;
  title: string;
  titleHans: string;
  order: number;
  publishedAt: number | null;
  /** 只有已抓取內頁（L2）先有 */
  pages?: PageRef[];
  /** 簽名過期時間（unix 秒）；null = 唔會過期 */
  expiresAt?: number | null;
  sourceUrl: string;
}

export interface Chapter extends ChapterBase {
  /** 同一話喺其他來源嘅版本（線路 2/3…） */
  alt?: ChapterBase[];
}

export interface Title {
  /** 穩定 key：canonical primary `{source}-{externalId}` */
  id: string;
  slug: string;
  /** primary line 嘅 source 資料（向後兼容） */
  source: SourceKey;
  sourceName: string;
  externalId: string;
  externalKey: string;
  /** 繁體顯示名 */
  title: string;
  /** 簡體名 */
  titleHans: string;
  aliases: string[];
  author: string;
  authorHans: string;
  status: TitleStatus;
  statusLabel: string;
  tags: string[];
  tagsHans: string[];
  description: string;
  descriptionHans: string;
  coverUrl: string;
  sourceUrl: string;
  mode: ContentMode;
  hot: number;
  lastUpdatedAt: number | null;
  latestChapter: string | null;
  chapters: Chapter[];
  /** 所有來源線路（primary 排第一） */
  lines: TitleLine[];
  syncedAt: number;
  hidden?: boolean;
  ageRating?: AgeRating;
}

export interface LibraryFile {
  generatedAt: number;
  source: string;
  sources?: string[];
  titles: Title[];
}

/** 搜尋索引每行：用 array 壓細 JSON */
export type SearchRow = [
  /** 0 id */ string,
  /** 1 slug */ string,
  /** 2 繁體名 */ string,
  /** 3 簡體名 */ string,
  /** 4 aliases */ string,
  /** 5 作者（繁） */ string,
  /** 6 作者（簡） */ string,
  /** 7 tags */ string,
  /** 8 status */ TitleStatus,
  /** 9 hot */ number,
  /** 10 cover */ string,
  /** 11 latest */ string,
  /** 12 拼音/slug 關鍵字 */ string,
  /** 13 可站內閱讀版本數 */ number,
  /** 14 年齡分級 general | r15 | r18 */ string,
];
