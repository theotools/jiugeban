import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import CoverImage from '../components/CoverImage';
import { colors } from '../theme';
import type { MobileState } from '../types';

interface Props {
  state: MobileState;
  onOpenTitle: (slug: string) => void;
  onOpenChapter: (chapterId: string) => void;
  onRemoveBook: (id: string) => void;
  onClearHistory: () => void;
  onBrowse: () => void;
  onOpenWelfare: () => void;
}

const FILTERS = ['全部', '追緊', '養肥', '完結'];

export default function FollowScreen({
  state,
  onOpenTitle,
  onOpenChapter,
  onRemoveBook,
  onClearHistory,
  onBrowse,
  onOpenWelfare,
}: Props) {
  const [filter, setFilter] = useState('全部');

  const updatedBooks = useMemo(() => {
    const readSet = new Set(state.history.map((h) => h.chapterId));
    return state.books.filter((b) => b.latestReadableId && !readSet.has(b.latestReadableId));
  }, [state.books, state.history]);

  const visibleBooks = state.books
    .slice()
    .sort((a, b) => b.at - a.at)
    .filter((b) => filter === '全部' || (b.group || '追緊') === filter);

  return (
    <ScrollView style={styles.wrap} contentContainerStyle={styles.content}>
      <View style={styles.headRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>追漫主場</Text>
          <Text style={styles.sub}>自訂分組、追蹤最新可讀章節；登入後跨裝置同步。</Text>
        </View>
        <Pressable onPress={onOpenWelfare} style={styles.welfareBtn}>
          <Text style={styles.welfareBtnText}>福利社</Text>
        </Pressable>
      </View>

      <View style={styles.statsRow}>
        <View style={styles.statCard}>
          <Text style={styles.statNum}>{state.books.length}</Text>
          <Text style={styles.statLabel}>追漫作品</Text>
        </View>
        <View style={styles.statCard}>
          <Text style={styles.statNum}>{updatedBooks.length}</Text>
          <Text style={styles.statLabel}>有可讀更新</Text>
        </View>
        <View style={styles.statCard}>
          <Text style={styles.statNum}>{state.history.length}</Text>
          <Text style={styles.statLabel}>閱讀紀錄</Text>
        </View>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
        {FILTERS.map((f) => (
          <Pressable key={f} onPress={() => setFilter(f)} style={[styles.filter, filter === f && styles.filterOn]}>
            <Text style={[styles.filterText, filter === f && styles.filterTextOn]}>{f}</Text>
          </Pressable>
        ))}
      </ScrollView>

      {state.books.length === 0 ? (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyTitle}>書架空空如也</Text>
          <Text style={styles.emptyText}>去推薦頁揀一套漫畫，加入書架後就會喺度追更。</Text>
          <Pressable onPress={onBrowse} style={styles.linkBtn}>
            <Text style={styles.linkBtnText}>去逛逛</Text>
          </Pressable>
        </View>
      ) : visibleBooks.length === 0 ? (
        <Text style={styles.emptyHint}>呢個分組暫時未有作品；可於作品詳情改分組。</Text>
      ) : (
        visibleBooks.map((b) => {
          const hasUpdate = updatedBooks.some((u) => u.id === b.id);
          return (
            <Pressable key={b.id} onPress={() => onOpenTitle(b.slug)} style={styles.row}>
              <CoverImage uri={b.cover} title={b.title} style={styles.thumb} />
              <View style={styles.info}>
                <View style={styles.titleLine}>
                  <Text style={styles.itemTitle} numberOfLines={1}>{b.title}</Text>
                  {hasUpdate ? <Text style={styles.updateBadge}>更新</Text> : null}
                </View>
                <Text style={styles.itemMeta} numberOfLines={1}>
                  {b.author || '作者不詳'} · {b.group || '追緊'}
                </Text>
                {b.latestReadableTitle ? (
                  <Text style={styles.itemMeta} numberOfLines={1}>最新可讀：{b.latestReadableTitle}</Text>
                ) : b.latestChapter ? (
                  <Text style={styles.itemMeta} numberOfLines={1}>最新：{b.latestChapter}</Text>
                ) : null}
              </View>
              {b.latestReadableId ? (
                <Pressable onPress={() => onOpenChapter(b.latestReadableId!)} style={styles.latestBtn}>
                  <Text style={styles.latestBtnText}>最新</Text>
                </Pressable>
              ) : null}
              <Pressable onPress={() => onRemoveBook(b.id)} hitSlop={10} style={styles.removeBtn}>
                <Text style={styles.removeText}>✕</Text>
              </Pressable>
            </Pressable>
          );
        })
      )}

      <View style={styles.sectionHead}>
        <Text style={styles.sectionTitle}>最近閱讀</Text>
        {state.history.length > 0 ? (
          <Pressable onPress={onClearHistory}>
            <Text style={styles.clear}>清除紀錄</Text>
          </Pressable>
        ) : null}
      </View>
      {state.history.length === 0 ? (
        <Text style={styles.emptyHint}>未有閱讀紀錄；打開任何一章，會由上次位置繼續。</Text>
      ) : (
        state.history
          .slice()
          .sort((a, b) => b.at - a.at)
          .slice(0, 12)
          .map((h) => {
            const pct = h.total > 0 ? Math.min(100, Math.round((h.page / h.total) * 100)) : 0;
            return (
              <Pressable key={h.chapterId} onPress={() => onOpenChapter(h.chapterId)} style={styles.row}>
                <CoverImage uri={h.cover} title={h.title} style={styles.thumb} />
                <View style={styles.info}>
                  <Text style={styles.itemTitle} numberOfLines={1}>{h.title}</Text>
                  <Text style={styles.itemMeta} numberOfLines={1}>{h.chapterTitle}</Text>
                  <View style={styles.progressTrack}>
                    <View style={[styles.progressFill, { width: `${pct}%` }]} />
                  </View>
                  <Text style={styles.progressText}>{h.page}/{h.total || '?'} 頁 · {pct}%</Text>
                </View>
              </Pressable>
            );
          })
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 34 },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { color: colors.text, fontSize: 24, fontWeight: '900', letterSpacing: 1 },
  sub: { color: colors.muted, fontSize: 12, marginTop: 5, lineHeight: 18 },
  welfareBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: 'rgba(255,90,54,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255,90,54,0.3)',
  },
  welfareBtnText: { color: colors.acc2, fontSize: 11, fontWeight: '800' },
  statsRow: { flexDirection: 'row', gap: 8, marginTop: 14 },
  statCard: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
  },
  statNum: { color: colors.acc2, fontSize: 18, fontWeight: '900' },
  statLabel: { color: colors.muted, fontSize: 10, marginTop: 2 },
  filters: { gap: 8, paddingVertical: 14 },
  filter: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line },
  filterOn: { backgroundColor: colors.acc, borderColor: colors.acc },
  filterText: { color: colors.muted, fontSize: 12, fontWeight: '700' },
  filterTextOn: { color: colors.white },
  emptyBox: {
    padding: 20,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    alignItems: 'center',
  },
  emptyTitle: { color: colors.text, fontSize: 15, fontWeight: '800' },
  emptyText: { color: colors.muted, fontSize: 12, marginTop: 6, textAlign: 'center', lineHeight: 18 },
  emptyHint: { color: colors.muted, fontSize: 12, paddingVertical: 14 },
  linkBtn: { marginTop: 12, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 999, backgroundColor: colors.acc },
  linkBtnText: { color: colors.white, fontSize: 12, fontWeight: '800' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    marginBottom: 10,
  },
  thumb: { width: 54, height: 74 },
  info: { flex: 1, minWidth: 0 },
  titleLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  itemTitle: { color: colors.text, fontSize: 14, fontWeight: '800', flexShrink: 1 },
  updateBadge: {
    color: '#fff',
    fontSize: 9,
    fontWeight: '800',
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 5,
    backgroundColor: colors.acc,
    overflow: 'hidden',
  },
  itemMeta: { color: colors.muted, fontSize: 11, marginTop: 3 },
  removeBtn: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
  removeText: { color: colors.muted2, fontSize: 15 },
  latestBtn: {
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(255,178,62,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255,178,62,0.3)',
  },
  latestBtnText: { color: colors.acc2, fontSize: 10, fontWeight: '800' },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10, marginBottom: 10 },
  sectionTitle: { color: colors.text, fontSize: 17, fontWeight: '800' },
  clear: { color: colors.muted, fontSize: 12 },
  progressTrack: { height: 4, backgroundColor: 'rgba(255,255,255,0.09)', borderRadius: 99, marginTop: 8, overflow: 'hidden' },
  progressFill: { height: 4, backgroundColor: colors.acc, borderRadius: 99 },
  progressText: { color: colors.muted2, fontSize: 10, marginTop: 4 },
});
