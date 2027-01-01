import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';

import TitleCard from '../components/TitleCard';
import { requestTitle, searchExternal, searchTitles, type ExternalSearchItem } from '../api';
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
  const [external, setExternal] = useState<ExternalSearchItem[]>([]);
  const [requested, setRequested] = useState<string>('');
  const [lastKeyword, setLastKeyword] = useState('');

  async function runSearch() {
    const keyword = q.trim();
    if (!keyword) return;
    setLoading(true);
    setError('');
    setSearched(true);
    setLastKeyword(keyword);
    setExternal([]);
    setRequested('');
    try {
      const list = await searchTitles(keyword);
      setItems(list);
      if (list.length === 0) {
        const ext = await searchExternal(keyword).catch(() => []);
        setExternal(ext);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setItems([]);
    } finally {
      setLoading(false);
    }
  }

  async function sendRequest(item?: ExternalSearchItem) {
    const key = item ? `${item.source}:${item.externalKey}` : 'keyword';
    try {
      await requestTitle({ keyword: lastKeyword, source: item?.source, externalKey: item?.externalKey });
      setRequested(key);
      Alert.alert('已提交要求收錄', item ? `已要求加入《${item.title}》，下個擴源排程會處理。` : `已要求收錄「${lastKeyword}」，下個擴源排程會自動搜尋來源站。`);
    } catch (err) {
      Alert.alert('提交失敗', err instanceof Error ? err.message : String(err));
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
            <View style={styles.emptyBox}>
              <Text style={styles.empty}>
                {searched ? '本地書庫搵唔到相關作品。' : '輸入關鍵字開始搜尋。'}
              </Text>
              {searched && lastKeyword ? (
                <>
                  {external.length > 0 ? (
                    <View style={{ gap: 8, marginTop: 12 }}>
                      <Text style={styles.extTitle}>來源站有相關作品（可要求收錄）：</Text>
                      {external.map((it) => {
                        const key = `${it.source}:${it.externalKey}`;
                        return (
                          <View key={key} style={styles.extRow}>
                            <View style={{ flex: 1 }}>
                              <Text style={styles.extName}>{it.title}</Text>
                              <Text style={styles.extMeta}>{it.source === 'copymanga' ? '拷貝漫畫' : '再漫畫'} · {it.author || '作者不詳'}{it.statusLabel ? ` · ${it.statusLabel}` : ''}</Text>
                            </View>
                            <Pressable onPress={() => void sendRequest(it)} style={[styles.reqBtn, requested === key && styles.reqBtnDone]}>
                              <Text style={styles.reqBtnText}>{requested === key ? '已提交' : '要求收錄'}</Text>
                            </Pressable>
                          </View>
                        );
                      })}
                    </View>
                  ) : (
                    <Pressable onPress={() => void sendRequest()} style={styles.reqBtnWide}>
                      <Text style={styles.reqBtnText}>{requested === 'keyword' ? '已提交要求收錄' : `要求收錄「${lastKeyword}」`}</Text>
                    </Pressable>
                  )}
                  {external.length > 0 && requested !== 'keyword' ? (
                    <Pressable onPress={() => void sendRequest()} style={styles.reqBtnWide}>
                      <Text style={styles.reqBtnText}>直接要求收錄「{lastKeyword}」</Text>
                    </Pressable>
                  ) : null}
                </>
              ) : null}
            </View>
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
  empty: { color: colors.muted, textAlign: 'center', marginTop: 24, paddingHorizontal: 8, lineHeight: 20 },
  emptyBox: { paddingHorizontal: 16, paddingTop: 12 },
  extTitle: { color: colors.acc2, fontSize: 12, fontWeight: '800' },
  extRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 14,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  extName: { color: colors.text, fontSize: 13, fontWeight: '800' },
  extMeta: { color: colors.muted, fontSize: 10, marginTop: 3 },
  reqBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: colors.acc,
  },
  reqBtnDone: { backgroundColor: 'rgba(255,255,255,0.1)' },
  reqBtnWide: {
    marginTop: 12,
    alignSelf: 'center',
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: 'rgba(255,90,54,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255,90,54,0.35)',
  },
  reqBtnText: { color: colors.white, fontSize: 11, fontWeight: '800' },
});
