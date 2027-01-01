import { useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';

import TitleCard from '../components/TitleCard';
import { searchTitles } from '../api';
import { colors } from '../theme';
import type { Title } from '../types';

interface Props {
  onOpen: (slug: string) => void;
  adultOk: boolean;
}

export default function SearchScreen({ onOpen, adultOk }: Props) {
  const { width } = useWindowDimensions();
  const cardW = Math.floor((width - 32 - 12) / 2);
  const [q, setQ] = useState('');
  const [items, setItems] = useState<Title[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState('');

  async function runSearch() {
    const keyword = q.trim();
    if (!keyword) return;
    setLoading(true);
    setError('');
    setSearched(true);
    try {
      setItems(await searchTitles(keyword));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setItems([]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <View style={styles.wrap}>
      <View style={styles.head}>
        <Text style={styles.title}>搜尋漫畫</Text>
        <Text style={styles.sub}>支援繁體／簡體作品名、作者與別名。</Text>
        <View style={styles.searchRow}>
          <TextInput
            value={q}
            onChangeText={setQ}
            onSubmitEditing={() => void runSearch()}
            placeholder="例如：鬼滅之刃、ONE、海賊王"
            placeholderTextColor={colors.muted2}
            style={styles.input}
            returnKeyType="search"
            autoCapitalize="none"
          />
          <Pressable onPress={() => void runSearch()} style={styles.btn}>
            <Text style={styles.btnText}>搜尋</Text>
          </Pressable>
        </View>
        {error ? <Text style={styles.error}>搜尋失敗：{error}</Text> : null}
      </View>
      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.acc} />
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(it) => it.id}
          numColumns={2}
          columnWrapperStyle={styles.row}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            <Text style={styles.empty}>
              {searched ? '搵唔到相關作品，試下其他關鍵字或簡體字。' : '輸入關鍵字開始搜尋。'}
            </Text>
          }
          renderItem={({ item }) => (
            <TitleCard item={item} width={cardW} onPress={() => onOpen(item.slug)} adultLocked={item.ageRating === 'r18' && !adultOk} />
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  head: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 8 },
  title: { color: colors.text, fontSize: 24, fontWeight: '900', letterSpacing: 1 },
  sub: { color: colors.muted, fontSize: 12, marginTop: 6 },
  searchRow: { flexDirection: 'row', gap: 8, marginTop: 14 },
  input: {
    flex: 1,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    color: colors.text,
    paddingHorizontal: 14,
    fontSize: 14,
  },
  btn: {
    height: 44,
    paddingHorizontal: 18,
    borderRadius: 14,
    backgroundColor: colors.acc,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnText: { color: colors.white, fontWeight: '800', fontSize: 14 },
  error: { color: colors.danger, fontSize: 12, marginTop: 8 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: 16, paddingBottom: 28 },
  row: { gap: 12, justifyContent: 'space-between' },
  empty: { color: colors.muted, textAlign: 'center', marginTop: 36, paddingHorizontal: 24, lineHeight: 20 },
});
