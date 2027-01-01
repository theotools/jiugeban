import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';

import TitleCard from '../components/TitleCard';
import { getRank } from '../api';
import { colors } from '../theme';
import type { Title } from '../types';

interface Props {
  onOpen: (slug: string) => void;
  adultOk: boolean;
}

const SORTS: { key: 'hot' | 'updated' | 'readable' | 'trending'; label: string; sub: string }[] = [
  { key: 'hot', label: '人氣榜', sub: '按九格半收錄熱度排序' },
  { key: 'trending', label: '飆升榜', sub: '按過去 7 日真實閱讀／點擊變化（冇數據時回退人氣）' },
  { key: 'updated', label: '更新榜', sub: '最近有更新／新收錄作品' },
  { key: 'readable', label: '可讀榜', sub: '站內已整理章節最多' },
];

export default function RankScreen({ onOpen, adultOk }: Props) {
  const { width } = useWindowDimensions();
  const cardW = Math.floor((width - 32 - 16) / 3);
  const [sort, setSort] = useState<'hot' | 'updated' | 'readable' | 'trending'>('hot');
  const [items, setItems] = useState<Title[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setError('');
      setItems(await getRank(50, sort));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [sort]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  if (loading) {
    return <View style={styles.center}><ActivityIndicator color={colors.acc} /></View>;
  }

  const active = SORTS.find((s) => s.key === sort)!;

  return (
    <FlatList
      data={items}
      keyExtractor={(it) => it.id}
      numColumns={3}
      columnWrapperStyle={styles.row}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load(); }} tintColor={colors.acc} />}
      ListHeaderComponent={
        <View style={styles.head}>
          <Text style={styles.title}>排行榜</Text>
          <View style={styles.tabs}>
            {SORTS.map((s) => (
              <Pressable key={s.key} onPress={() => setSort(s.key)} style={[styles.tab, sort === s.key && styles.tabOn]}>
                <Text style={[styles.tabText, sort === s.key && styles.tabTextOn]}>{s.label}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.sub}>{active.sub}；章節可讀數量隨整理進度增加。</Text>
          {error ? <Text style={styles.error}>載入失敗：{error}</Text> : null}
        </View>
      }
      renderItem={({ item, index }) => (
        <TitleCard
          item={item}
          width={cardW}
          rank={index + 1}
          onPress={() => onOpen(item.slug)}
          adultLocked={item.ageRating === 'r18' && !adultOk}
        />
      )}
      ListEmptyComponent={<Text style={styles.empty}>暫時未有排行資料。</Text>}
    />
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: 16, paddingBottom: 28 },
  row: { gap: 8, justifyContent: 'flex-start' },
  head: { paddingTop: 14, paddingBottom: 12 },
  title: { color: colors.text, fontSize: 24, fontWeight: '900', letterSpacing: 1 },
  tabs: { flexDirection: 'row', gap: 8, marginTop: 12 },
  tab: { flex: 1, paddingVertical: 8, borderRadius: 999, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, alignItems: 'center' },
  tabOn: { backgroundColor: colors.acc, borderColor: colors.acc },
  tabText: { color: colors.muted, fontSize: 12, fontWeight: '700' },
  tabTextOn: { color: colors.white },
  sub: { color: colors.muted, fontSize: 12, lineHeight: 19, marginTop: 10 },
  error: { color: colors.danger, fontSize: 12, marginTop: 8 },
  empty: { color: colors.muted, textAlign: 'center', marginTop: 30 },
});
