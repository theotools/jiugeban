import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';

import CoverImage from '../components/CoverImage';
import { getTitleDetail } from '../api';
import { colors } from '../theme';
import type { BookEntry, Chapter, MobileState, Title } from '../types';

interface Props {
  slug: string;
  state: MobileState;
  onOpenChapter: (chapterId: string) => void;
  onToggleBook: (entry: Omit<BookEntry, 'at'>) => void;
  adultOk: boolean;
  requireAdult: (action: () => void) => void;
}

export default function DetailScreen({ slug, state, onOpenChapter, onToggleBook, adultOk, requireAdult }: Props) {
  const [title, setTitle] = useState<Title | null>(null);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [latestReadable, setLatestReadable] = useState<Chapter | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [readableOnly, setReadableOnly] = useState(false);
  const [group, setGroup] = useState<'追緊' | '養肥' | '完結'>('追緊');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await getTitleDetail(slug);
      setTitle(data.title);
      setChapters(data.chapters);
      setLatestReadable(data.latestReadableChapter ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.acc} />
        <Text style={styles.muted}>載入作品資料…</Text>
      </View>
    );
  }
  if (error || !title) {
    return (
      <View style={styles.center}>
        <Text style={styles.error}>載入失敗：{error || '作品不存在'}</Text>
        <Pressable onPress={() => void load()} style={styles.retryBtn}>
          <Text style={styles.retryText}>重試</Text>
        </Pressable>
      </View>
    );
  }

  const booked = state.books.some((b) => b.id === title.id);
  const visible = readableOnly ? chapters.filter((c) => c.hasPages) : chapters;
  const readableCount = chapters.filter((c) => c.hasPages).length;
  const isAdult = title.ageRating === 'r18';
  const gateOpenChapter = (chapterId: string) => {
    if (isAdult && !adultOk) requireAdult(() => onOpenChapter(chapterId));
    else onOpenChapter(chapterId);
  };

  return (
    <FlatList
      style={styles.wrap}
      data={visible}
      keyExtractor={(c) => c.id}
      contentContainerStyle={styles.content}
      ListHeaderComponent={
        <View>
          <View style={styles.top}>
            <CoverImage uri={title.cover} title={title.title} style={{ width: 118, height: 164 }} />
            <View style={styles.topInfo}>
              <View style={styles.titleRow}>
                <Text style={styles.title}>{title.title}</Text>
                {isAdult ? <Text style={styles.adultBadge}>18+</Text> : title.ageRating === 'r15' ? <Text style={[styles.adultBadge, styles.r15Badge]}>15+</Text> : null}
              </View>
              <Text style={styles.author}>{title.author || '作者不詳'}</Text>
              <Text style={styles.meta}>
                {title.statusLabel || title.status} · {title.chapterCount} 話 · 可讀 {readableCount} 話
              </Text>
              <Text style={styles.meta}>
                {title.lines.length > 1 ? `跨源整合：${title.lines.length} 個來源已合併` : `${title.lines[0]?.sourceName ?? title.source} 線路`}
              </Text>
              <View style={styles.bookActions}>
                <Pressable
                  onPress={() =>
                    onToggleBook({
                      id: title.id,
                      slug: title.slug,
                      title: title.title,
                      titleHans: title.titleHans,
                      cover: title.cover,
                      author: title.author,
                      group,
                      latestChapter: title.latestChapter,
                      latestReadableId: latestReadable?.id ?? '',
                      latestReadableTitle: latestReadable?.title ?? '',
                      latestReadableOrd: latestReadable?.ord ?? 0,
                    })
                  }
                  style={[styles.bookBtn, booked && styles.bookBtnOn]}
                >
                  <Text style={styles.bookBtnText}>{booked ? '更新追漫設定' : '加入書架'}</Text>
                </Pressable>
                {latestReadable ? (
                  <Pressable onPress={() => gateOpenChapter(latestReadable.id)} style={styles.readBtn}>
                    <Text style={styles.readBtnText}>最新可讀</Text>
                  </Pressable>
                ) : null}
              </View>
              <View style={styles.groupRow}>
                {(['追緊', '養肥', '完結'] as const).map((g) => (
                  <Pressable key={g} onPress={() => setGroup(g)} style={[styles.groupChip, group === g && styles.groupChipOn]}>
                    <Text style={[styles.groupChipText, group === g && styles.groupChipTextOn]}>{g}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          </View>

          {isAdult ? (
            <View style={styles.adultNotice}>
              <Text style={styles.adultNoticeTitle}>18 禁提示</Text>
              <Text style={styles.adultNoticeText}>本作品含成人內容，請確認已年滿 18 歲（首次觀看會要求確認）。</Text>
            </View>
          ) : null}

          {title.tags.length > 0 ? (
            <View style={styles.tags}>
              {title.tags.slice(0, 8).map((tag) => (
                <View key={tag} style={styles.tag}>
                  <Text style={styles.tagText}>{tag}</Text>
                </View>
              ))}
            </View>
          ) : null}

          {title.description ? (
            <Text style={styles.desc} numberOfLines={6}>
              {title.description}
            </Text>
          ) : null}

          <View style={styles.chapterHead}>
            <View style={{ flex: 1 }}>
              <Text style={styles.sectionTitle}>章節目錄</Text>
              <Text style={styles.sectionSub}>共 {chapters.length} 話 · 已可讀 {readableCount} 話</Text>
            </View>
            <Pressable onPress={() => setReadableOnly((v) => !v)} style={[styles.filter, readableOnly && styles.filterOn]}>
              <Text style={[styles.filterText, readableOnly && styles.filterTextOn]}>只看可讀</Text>
            </Pressable>
          </View>
        </View>
      }
      renderItem={({ item }) => (
        <Pressable onPress={() => gateOpenChapter(item.id)} style={styles.chapterRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.chapterTitle} numberOfLines={2}>{item.title}</Text>
            <Text style={styles.chapterMeta}>
              {item.hasPages ? `${item.pageCount} 頁 · 站內可讀` : '章節整理中 · 站內等候'}
            </Text>
          </View>
          <View style={[styles.badge, item.hasPages ? styles.badgeOn : styles.badgeOff]}>
            <Text style={[styles.badgeText, item.hasPages ? styles.badgeTextOn : styles.badgeTextOff]}>
              {item.hasPages ? '可讀' : '整理中'}
            </Text>
          </View>
        </Pressable>
      )}
      ListEmptyComponent={
        <View style={styles.emptyBox}>
          <Text style={styles.emptyTitle}>{readableOnly ? '未有已整理章節' : '暫未章節資料'}</Text>
          <Text style={styles.emptyText}>
            {readableOnly ? '取消「只看可讀」可以看到全部章節；未整理章節會顯示站內整理中頁。' : '請稍後再試。'}
          </Text>
        </View>
      }
    />
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 32 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 24 },
  muted: { color: colors.muted, fontSize: 13 },
  error: { color: colors.danger, fontSize: 13, textAlign: 'center' },
  retryBtn: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 999, backgroundColor: colors.acc },
  retryText: { color: colors.white, fontWeight: '800' },
  top: { flexDirection: 'row', gap: 14 },
  topInfo: { flex: 1, minWidth: 0 },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  title: { color: colors.text, fontSize: 21, fontWeight: '900', lineHeight: 28, flexShrink: 1 },
  adultBadge: {
    color: '#fff',
    fontSize: 10,
    fontWeight: '900',
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: '#ff3b30',
    overflow: 'hidden',
    marginTop: 4,
  },
  r15Badge: { backgroundColor: colors.acc2, color: '#1b1408' },
  bookActions: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', alignItems: 'center' },
  readBtn: {
    marginTop: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: 'rgba(255,178,62,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255,178,62,0.3)',
  },
  readBtnText: { color: colors.acc2, fontSize: 12, fontWeight: '800' },
  groupRow: { flexDirection: 'row', gap: 6, marginTop: 10 },
  groupChip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line },
  groupChipOn: { backgroundColor: 'rgba(255,90,54,0.18)', borderColor: 'rgba(255,90,54,0.45)' },
  groupChipText: { color: colors.muted, fontSize: 11, fontWeight: '700' },
  groupChipTextOn: { color: colors.acc2 },
  adultNotice: {
    marginTop: 14,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255,90,54,0.35)',
    backgroundColor: 'rgba(255,90,54,0.1)',
  },
  adultNoticeTitle: { color: colors.acc2, fontSize: 12, fontWeight: '800' },
  adultNoticeText: { color: colors.muted, fontSize: 11, marginTop: 3, lineHeight: 17 },
  author: { color: colors.muted, fontSize: 12, marginTop: 4 },
  meta: { color: colors.muted2, fontSize: 11, marginTop: 4, lineHeight: 16 },
  bookBtn: {
    marginTop: 10,
    alignSelf: 'flex-start',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: colors.acc,
  },
  bookBtnOn: { backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 1, borderColor: colors.line },
  bookBtnText: { color: colors.white, fontSize: 12, fontWeight: '800' },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 14 },
  tag: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.06)' },
  tagText: { color: colors.muted, fontSize: 11 },
  desc: { color: colors.muted, fontSize: 12, lineHeight: 20, marginTop: 14 },
  chapterHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 22,
    marginBottom: 10,
  },
  sectionTitle: { color: colors.text, fontSize: 18, fontWeight: '800' },
  sectionSub: { color: colors.muted, fontSize: 12, marginTop: 3 },
  filter: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  filterOn: { backgroundColor: 'rgba(255,90,54,0.16)', borderColor: 'rgba(255,90,54,0.4)' },
  filterText: { color: colors.muted, fontSize: 12, fontWeight: '700' },
  filterTextOn: { color: colors.acc2 },
  chapterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 14,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    marginBottom: 8,
  },
  chapterTitle: { color: colors.text, fontSize: 14, fontWeight: '600' },
  chapterMeta: { color: colors.muted2, fontSize: 11, marginTop: 3 },
  badge: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999, borderWidth: 1 },
  badgeOn: { backgroundColor: 'rgba(91,209,139,0.12)', borderColor: 'rgba(91,209,139,0.3)' },
  badgeOff: { backgroundColor: 'rgba(255,255,255,0.04)', borderColor: colors.line },
  badgeText: { fontSize: 10, fontWeight: '800' },
  badgeTextOn: { color: colors.ok },
  badgeTextOff: { color: colors.muted2 },
  emptyBox: { padding: 22, alignItems: 'center', borderRadius: 18, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface },
  emptyTitle: { color: colors.text, fontWeight: '800' },
  emptyText: { color: colors.muted, fontSize: 12, textAlign: 'center', lineHeight: 19, marginTop: 6 },
});
