import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';

import TitleCard from '../components/TitleCard';
import { browseTitles, getTags } from '../api';
import { colors } from '../theme';
import type { Title } from '../types';

interface Props {
  onOpen: (slug: string) => void;
  adultOk: boolean;
  initialTag?: string;
}

export default function CategoryScreen({ onOpen, adultOk, initialTag = '' }: Props) {
  const { width } = useWindowDimensions();
  const cardW = Math.floor((width - 32 - 16) / 3);
  const [tags, setTags] = useState<{ name: string; nameHans: string; count: number }[]>([]);
  const [tag, setTag] = useState(initialTag);
  const [sort, setSort] = useState<'hot' | 'updated' | 'readable'>('hot');
  const [items, setItems] = useState<Title[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    void getTags().then(setTags).catch(() => setTags([]));
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setItems(await browseTitles({ tag, sort, limit: 60 }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [tag, sort]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <View style={styles.wrap}>
      <View style={styles.head}>
        <Text style={styles.title}>分類題材</Text>
        <Text style={styles.sub}>按題材篩選作品；可配合熱門／最新更新／可讀數量排序。</Text>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        <Pressable onPress={() => setTag('')} style={[styles.chip, !tag && styles.chipOn]}>
          <Text style={[styles.chipText, !tag && styles.chipTextOn]}>全部</Text>
        </Pressable>
        {tags.map((t) => (
          <Pressable key={t.name} onPress={() => setTag(t.name)} style={[styles.chip, tag === t.name && styles.chipOn]}>
            <Text style={[styles.chipText, tag === t.name && styles.chipTextOn]}>{t.name} {t.count}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <View style={styles.sortRow}>
        {([
          ['hot', '熱門'],
          ['updated', '最新'],
          ['readable', '可讀最多'],
        ] as const).map(([key, label]) => (
          <Pressable key={key} onPress={() => setSort(key)} style={[styles.sortBtn, sort === key && styles.sortOn]}>
            <Text style={[styles.sortText, sort === key && styles.sortTextOn]}>{label}</Text>
          </Pressable>
        ))}
      </View>
      {error ? <Text style={styles.error}>載入失敗：{error}</Text> : null}
      {loading ? (
        <View style={styles.center}><ActivityIndicator color={colors.acc} /></View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(it) => it.id}
          numColumns={3}
          columnWrapperStyle={styles.row}
          contentContainerStyle={styles.content}
          ListEmptyComponent={<Text style={styles.empty}>此題材暫時未有作品。</Text>}
          renderItem={({ item }) => (
            <TitleCard
              item={item}
              width={cardW}
              onPress={() => onOpen(item.slug)}
              adultLocked={item.ageRating === 'r18' && !adultOk}
            />
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  head: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 4 },
  title: { color: colors.text, fontSize: 22, fontWeight: '900' },
  sub: { color: colors.muted, fontSize: 12, marginTop: 5, lineHeight: 18 },
  chips: { gap: 8, paddingHorizontal: 16, paddingVertical: 12 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line },
  chipOn: { backgroundColor: colors.acc, borderColor: colors.acc },
  chipText: { color: colors.muted, fontSize: 12, fontWeight: '700' },
  chipTextOn: { color: colors.white },
  sortRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingBottom: 10 },
  sortBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: colors.line },
  sortOn: { borderColor: 'rgba(255,90,54,0.5)', backgroundColor: 'rgba(255,90,54,0.12)' },
  sortText: { color: colors.muted, fontSize: 11, fontWeight: '700' },
  sortTextOn: { color: colors.acc2 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: 16, paddingBottom: 30 },
  row: { gap: 8, justifyContent: 'flex-start' },
  empty: { color: colors.muted, textAlign: 'center', marginTop: 30 },
  error: { color: colors.danger, fontSize: 12, paddingHorizontal: 16 },
});
