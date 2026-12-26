export type SourceKey = 'zaimanhua' | 'manhuagui';

export type ContentMode = 'L1' | 'L2' | 'L3';

export type TitleStatus = 'ongoing' | 'completed' | 'oneshot' | 'unknown';

export interface PageRef {
  /** 原站圖片 URL（可能帶簽名同過期時間） */
  url: string;
  w?: number;
  h?: number;
}

export interface Chapter {
  /** 本站穩定 key：`zmh-{comicId}-{chapterId}` */
  id: string;
  source: SourceKey;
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

export interface Title {
  /** 穩定 key：`{source}-{externalId}` */
  id: string;
  slug: string;
  source: SourceKey;
  sourceName: string;
  externalId: string;
  externalKey: string;
  /** 繁體顯示名 */
  title: string;
  /** 簡體原名 */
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
  syncedAt: number;
  hidden?: boolean;
}

export interface LibraryFile {
  generatedAt: number;
  source: string;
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
];
