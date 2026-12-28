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
import { getRank } from '../api';
import { colors } from '../theme';
import type { Title } from '../types';

interface Props {
  onOpen: (slug: string) => void;
}

export default function RankScreen({ onOpen }: Props) {
  const { width } = useWindowDimensions();
  const cardW = Math.floor((width - 32 - 12) / 2);
  const [items, setItems] = useState<Title[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setError('');
      setItems(await getRank(50));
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
        <View style={styles.head}>
          <Text style={styles.title}>熱度排行</Text>
          <Text style={styles.sub}>按九格半收錄熱度排序；章節可讀數量會隨整理進度增加。</Text>
          {error ? <Text style={styles.error}>載入失敗：{error}</Text> : null}
        </View>
      }
      renderItem={({ item, index }) => (
        <TitleCard item={item} width={cardW} rank={index + 1} onPress={() => onOpen(item.slug)} />
      )}
      ListEmptyComponent={<Text style={styles.empty}>暫時未有排行資料。</Text>}
    />
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: 16, paddingBottom: 28 },
  row: { gap: 12, justifyContent: 'space-between' },
  head: { paddingTop: 16, paddingBottom: 14 },
  title: { color: colors.text, fontSize: 24, fontWeight: '900', letterSpacing: 1 },
  sub: { color: colors.muted, fontSize: 12, lineHeight: 19, marginTop: 6 },
  error: { color: colors.danger, fontSize: 12, marginTop: 8 },
  empty: { color: colors.muted, textAlign: 'center', marginTop: 30 },
});
