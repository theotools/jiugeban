import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { getUpdates } from '../api';
import { colors } from '../theme';
import type { MobileState, Title } from '../types';

interface Props {
  onOpen: (slug: string) => void;
  state: MobileState;
  adultOk: boolean;
}

function relTime(ts: number | null): string {
  if (!ts) return '最近更新';
  const diff = Math.max(0, Date.now() - ts * 1000);
  const h = Math.floor(diff / 3600000);
  if (h < 1) return '剛剛更新';
  if (h < 24) return `${h} 小時前`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d} 日前`;
  return new Date(ts * 1000).toLocaleDateString('zh-HK');
}

export default function UpdatesScreen({ onOpen, state, adultOk }: Props) {
  const [items, setItems] = useState<Title[]>([]);
  const [onlyFollow, setOnlyFollow] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setError('');
      setItems(await getUpdates(60));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const bookIds = new Set(state.books.map((b) => b.id));
  const visible = onlyFollow ? items.filter((it) => bookIds.has(it.id)) : items;

  if (loading) {
    return <View style={styles.center}><ActivityIndicator color={colors.acc} /></View>;
  }

  return (
    <FlatList
      data={visible}
      keyExtractor={(it) => it.id}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load(); }} tintColor={colors.acc} />}
      ListHeaderComponent={
        <View>
          <Text style={styles.title}>更新</Text>
          <Text style={styles.sub}>最新更新作品時間線；可只看已追漫作品。</Text>
          <View style={styles.filterRow}>
            <Pressable onPress={() => setOnlyFollow(false)} style={[styles.chip, !onlyFollow && styles.chipOn]}>
              <Text style={[styles.chipText, !onlyFollow && styles.chipTextOn]}>全部更新</Text>
            </Pressable>
            <Pressable onPress={() => setOnlyFollow(true)} style={[styles.chip, onlyFollow && styles.chipOn]}>
              <Text style={[styles.chipText, onlyFollow && styles.chipTextOn]}>只看追漫</Text>
            </Pressable>
          </View>
          {error ? <Text style={styles.error}>載入失敗：{error}</Text> : null}
        </View>
      }
      renderItem={({ item }) => (
        <Pressable onPress={() => onOpen(item.slug)} style={styles.row}>
          <View style={styles.thumbWrap}>
            {item.cover && item.ageRating === 'r18' && !adultOk ? (
              <View style={styles.lockedCover}><Text style={styles.lockedText}>18+</Text></View>
            ) : null}
            {item.cover ? <Image source={{ uri: item.cover }} style={styles.thumb} resizeMode="cover" /> : <View style={styles.thumb} />}
            {item.ageRating === 'r18' ? (
              <View style={styles.adultBadge}><Text style={styles.adultText}>18+</Text></View>
            ) : null}
          </View>
          <View style={styles.info}>
            <Text style={styles.itemTitle} numberOfLines={1}>{item.title}</Text>
            <Text style={styles.itemMeta} numberOfLines={1}>
              {item.latestChapter ? `最新：${item.latestChapter}` : item.statusLabel || '漫畫'} · {relTime(item.lastUpdatedAt)}
            </Text>
            <View style={styles.tagRow}>
              {item.tags.slice(0, 3).map((tg) => (
                <Text key={tg} style={styles.tag}>{tg}</Text>
              ))}
            </View>
          </View>
          <Text style={styles.arrow}>›</Text>
        </Pressable>
      )}
      ListEmptyComponent={<Text style={styles.empty}>{onlyFollow ? '尚未追蹤作品，去推薦頁加入書架。' : '暫時未有更新資料。'}</Text>}
    />
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 30 },
  title: { color: colors.text, fontSize: 22, fontWeight: '900' },
  sub: { color: colors.muted, fontSize: 12, marginTop: 5 },
  filterRow: { flexDirection: 'row', gap: 8, marginTop: 12, marginBottom: 10 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line },
  chipOn: { backgroundColor: colors.acc, borderColor: colors.acc },
  chipText: { color: colors.muted, fontSize: 12, fontWeight: '700' },
  chipTextOn: { color: colors.white },
  error: { color: colors.danger, fontSize: 12, marginBottom: 8 },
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
  thumbWrap: { width: 50, height: 68 },
  thumb: { width: 50, height: 68, borderRadius: 10, backgroundColor: colors.surface2 },
  lockedCover: {
    position: 'absolute',
    inset: 0,
    zIndex: 2,
    borderRadius: 10,
    backgroundColor: 'rgba(11,11,14,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lockedText: { color: colors.white, fontSize: 11, fontWeight: '800' },
  adultBadge: {
    position: 'absolute',
    right: -4,
    top: -4,
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: '#ff3b30',
    zIndex: 3,
  },
  adultText: { color: '#fff', fontSize: 8, fontWeight: '900' },
  info: { flex: 1, minWidth: 0 },
  itemTitle: { color: colors.text, fontSize: 14, fontWeight: '800' },
  itemMeta: { color: colors.muted, fontSize: 11, marginTop: 4 },
  tagRow: { flexDirection: 'row', gap: 5, marginTop: 6, flexWrap: 'wrap' },
  tag: { color: colors.muted2, fontSize: 9, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.06)' },
  arrow: { color: colors.muted2, fontSize: 18, paddingHorizontal: 4 },
  empty: { color: colors.muted, textAlign: 'center', marginTop: 40 },
});
