import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';

import TitleCard from '../components/TitleCard';
import { getHome } from '../api';
import { colors } from '../theme';
import type { Title } from '../types';

interface Props {
  onOpen: (slug: string) => void;
}

export default function HomeScreen({ onOpen }: Props) {
  const { width } = useWindowDimensions();
  const cardW = Math.floor((width - 32 - 12) / 2);
  const [items, setItems] = useState<Title[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setError('');
      const list = await getHome(30);
      setItems(list);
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

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.acc} />
        <Text style={styles.muted}>正在整理書庫…</Text>
      </View>
    );
  }

  return (
    <FlatList
      data={items}
      keyExtractor={(it) => it.id}
      numColumns={2}
      columnWrapperStyle={styles.row}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load(); }} tintColor={colors.acc} />}
      ListHeaderComponent={
        <View style={styles.hero}>
          <View style={styles.brandRow}>
            <View style={styles.logoMark}>
              <Text style={styles.logoText}>9½</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.brand}>九格半</Text>
              <Text style={styles.tagline}>一頁九格半，故事看不完。</Text>
            </View>
          </View>
          <Text style={styles.heroSub}>聚合 8 個來源、跨源整合章節；可讀章節直接站內閱讀，未整理章節都會留在九格半。</Text>
          {error ? <Text style={styles.error}>載入失敗：{error}（下拉重試）</Text> : null}
          <Text style={styles.sectionTitle}>熱門探索</Text>
        </View>
      }
      renderItem={({ item }) => <TitleCard item={item} width={cardW} onPress={() => onOpen(item.slug)} />}
      ListEmptyComponent={<Text style={styles.empty}>暫時未能載入作品，請檢查網絡後重試。</Text>}
    />
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  muted: { color: colors.muted, fontSize: 13 },
  content: { paddingHorizontal: 16, paddingBottom: 28 },
  row: { gap: 12, justifyContent: 'space-between' },
  hero: { paddingTop: 16, paddingBottom: 4 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  logoMark: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: 'rgba(255,90,54,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255,90,54,0.32)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoText: { color: colors.acc2, fontWeight: '900', fontSize: 14 },
  brand: { color: colors.text, fontSize: 26, fontWeight: '900', letterSpacing: 2 },
  tagline: { color: colors.muted, fontSize: 12, marginTop: 2 },
  heroSub: { color: colors.muted, fontSize: 12, lineHeight: 19, marginTop: 12 },
  error: { color: colors.danger, fontSize: 12, marginTop: 8 },
  sectionTitle: { color: colors.text, fontSize: 17, fontWeight: '800', marginTop: 18, marginBottom: 12 },
  empty: { color: colors.muted, textAlign: 'center', marginTop: 30, paddingHorizontal: 24 },
});
