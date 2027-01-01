export interface PlusInfo {
  active: boolean;
  plan: string;
  until: number | null;
  lifetime: boolean;
  source: string;
}

export interface AccountUser {
  id: string;
  email: string;
  displayName: string;
  createdAt: number;
  plus: PlusInfo;
}

export interface Title {
  id: string;
  slug: string;
  source: string;
  title: string;
  titleHans: string;
  author: string;
  authorHans: string;
  status: string;
  statusLabel: string;
  tags: string[];
  tagsHans: string[];
  description: string;
  descriptionHans: string;
  cover: string;
  mode: string;
  hot: number;
  latestChapter: string;
  lastUpdatedAt: number | null;
  readableCount: number;
  chapterCount: number;
  lines: { source: string; sourceName: string }[];
  ageRating: 'general' | 'r15' | 'r18';
}

export interface Chapter {
  id: string;
  title: string;
  titleHans: string;
  ord: number;
  pageCount: number;
  hasPages: boolean;
  source: string;
}

export interface TitleDetail {
  title: Title;
  chapters: Chapter[];
  latestReadableChapter?: Chapter | null;
}

export interface ReaderData {
  ok: boolean;
  pending: boolean;
  titleId: string;
  slug: string;
  title: string;
  titleHans: string;
  author: string;
  cover: string;
  chapterId: string;
  chapterTitle: string;
  chapterTitleHans: string;
  ord: number;
  ageRating?: 'general' | 'r15' | 'r18';
  pages: string[];
  total?: number;
  prevId?: string | null;
  nextId?: string | null;
  firstReadableId?: string | null;
}

export interface BookEntry {
  id: string;
  slug: string;
  title: string;
  titleHans: string;
  cover: string;
  author?: string;
  group?: string;
  latestChapter?: string;
  latestReadableId?: string;
  latestReadableTitle?: string;
  latestReadableOrd?: number;
  at: number;
}

export interface HistoryEntry extends BookEntry {
  chapterId: string;
  chapterTitle: string;
  chapterTitleHans: string;
  page: number;
  total: number;
  at: number;
}

export interface DailyState {
  lastCheckIn: string;
  streak: number;
  coins: number;
  lastSpin: string;
  totalSpins: number;
  tickets: number;
  skins: number;
  badges: number;
  rewardedChapters: string[];
}

export interface MobileState {
  books: BookEntry[];
  history: HistoryEntry[];
  daily: DailyState;
}

export interface SyncResponse {
  ok: boolean;
  user: AccountUser;
  state: MobileState;
  rev?: number;
  conflict?: boolean;
}
