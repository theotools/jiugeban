import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';

import AdBanner from '../components/AdBanner';
import TitleCard from '../components/TitleCard';
import { browseTitles, getHome } from '../api';
import { colors } from '../theme';
import type { Title } from '../types';

interface Props {
  onOpen: (slug: string) => void;
  onOpenSearch: () => void;
  onOpenRank: () => void;
  onOpenCategory: () => void;
  adultOk: boolean;
  plusActive: boolean;
}

const CHIPS: { label: string; tag?: string }[] = [
  { label: '推薦' },
  { label: '冒險', tag: '冒險' },
  { label: '戀愛', tag: '愛情' },
  { label: '校園', tag: '校園' },
  { label: '奇幻', tag: '奇幻' },
];

export default function HomeScreen({ onOpen, onOpenSearch, onOpenRank, onOpenCategory, adultOk, plusActive }: Props) {
  const { width } = useWindowDimensions();
  const cardW = Math.floor((width - 32 - 16) / 3);
  const [items, setItems] = useState<Title[]>([]);
  const [hero, setHero] = useState<Title | null>(null);
  const [activeTag, setActiveTag] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (tag: string) => {
    try {
      setError('');
      if (tag) {
        const list = await browseTitles({ tag, sort: 'hot', limit: 60 });
        setItems(list);
      } else {
        const list = await getHome(60);
        setItems(list);
        setHero(list[0] ?? null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load(activeTag);
  }, [load, activeTag]);

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.acc} />
        <Text style={styles.muted}>正在整理書庫…</Text>
      </View>
    );
  }

  const gridItems = activeTag ? items : items.slice(1);

  return (
    <FlatList
      data={gridItems}
      keyExtractor={(it) => it.id}
      numColumns={3}
      columnWrapperStyle={styles.row}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load(activeTag); }} tintColor={colors.acc} />}
      ListHeaderComponent={
        <View>
          <View style={styles.topRow}>
            <View style={styles.logoMark}>
              <Text style={styles.logoText}>9½</Text>
            </View>
            <Pressable onPress={onOpenSearch} style={styles.searchBar}>
              <Text style={styles.searchIcon}>🔍</Text>
              <Text style={styles.searchPlaceholder}>搜尋作品、作者、題材…</Text>
            </Pressable>
            <Pressable onPress={onOpenRank} style={styles.iconBtn}>
              <Text style={styles.iconText}>榜</Text>
            </Pressable>
          </View>

          <View style={styles.quickRow}>
            <Pressable onPress={onOpenCategory} style={styles.quickChip}>
              <Text style={styles.quickText}>分類題材</Text>
            </Pressable>
            <Pressable onPress={onOpenRank} style={styles.quickChip}>
              <Text style={styles.quickText}>排行榜</Text>
            </Pressable>
            <Pressable onPress={onOpenSearch} style={styles.quickChip}>
              <Text style={styles.quickText}>搜尋</Text>
            </Pressable>
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            {CHIPS.map((c) => {
              const on = (c.tag ?? '') === activeTag;
              return (
                <Pressable
                  key={c.label}
                  onPress={() => setActiveTag(c.tag ?? '')}
                  style={[styles.chip, on && styles.chipOn]}
                >
                  <Text style={[styles.chipText, on && styles.chipTextOn]}>{c.label}</Text>
                </Pressable>
              );
            })}
            <Pressable onPress={onOpenCategory} style={styles.chip}>
              <Text style={styles.chipText}>全部分類 ›</Text>
            </Pressable>
          </ScrollView>

          {!activeTag && hero ? (
            <Pressable onPress={() => onOpen(hero.slug)} style={styles.hero}>
              <View style={styles.heroCoverWrap}>
                <TitleHeroCover title={hero} adultLocked={hero.ageRating === 'r18' && !adultOk} />
              </View>
              <View style={styles.heroInfo}>
                <Text style={styles.heroKicker}>本週主打 · 熱門第 1</Text>
                <Text style={styles.heroTitle} numberOfLines={2}>{hero.title}</Text>
                <Text style={styles.heroDesc} numberOfLines={3}>{hero.description || '人氣漫畫站內直讀。'}</Text>
                <View style={styles.heroTags}>
                  <Text style={styles.heroTag}>{hero.statusLabel || '漫畫'}</Text>
                  {hero.readableCount > 0 ? <Text style={styles.heroTag}>{hero.readableCount} 話可讀</Text> : null}
                  {hero.ageRating === 'r18' ? <Text style={[styles.heroTag, styles.adultTag]}>18+</Text> : null}
                </View>
              </View>
            </Pressable>
          ) : null}

          {error ? <Text style={styles.error}>載入失敗：{error}（下拉重試）</Text> : null}
          <View style={styles.sectionHead}>
            <Text style={styles.sectionTitle}>{activeTag ? `${activeTag}作品` : '全站熱門'}</Text>
            <Pressable onPress={activeTag ? () => setActiveTag('') : onOpenRank}>
              <Text style={styles.moreText}>{activeTag ? '返回推薦' : '更多 ›'}</Text>
            </Pressable>
          </View>
        </View>
      }
      renderItem={({ item }) => (
        <TitleCard
          item={item}
          width={cardW}
          onPress={() => onOpen(item.slug)}
          adultLocked={item.ageRating === 'r18' && !adultOk}
        />
      )}
      ListFooterComponent={<AdBanner plusActive={plusActive} />}
      ListEmptyComponent={<Text style={styles.empty}>暫時未能載入作品，請檢查網絡後重試。</Text>}
    />
  );
}

function TitleHeroCover({ title, adultLocked }: { title: Title; adultLocked: boolean }) {
  return (
    <View style={styles.heroCover}>
      {title.cover ? <Image source={{ uri: title.cover }} style={styles.heroImg} resizeMode="cover" /> : null}
      {adultLocked ? (
        <View style={styles.heroLock}>
          <Text style={styles.heroLockText}>18+ 點擊確認</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  muted: { color: colors.muted, fontSize: 13 },
  content: { paddingHorizontal: 16, paddingBottom: 30 },
  row: { gap: 8, justifyContent: 'flex-start' },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 12 },
  logoMark: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: 'rgba(255,90,54,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255,90,54,0.32)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoText: { color: colors.acc2, fontWeight: '900', fontSize: 12 },
  searchBar: {
    flex: 1,
    height: 38,
    borderRadius: 999,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    gap: 6,
  },
  searchIcon: { fontSize: 13 },
  searchPlaceholder: { color: colors.muted2, fontSize: 12 },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 999,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconText: { color: colors.acc2, fontSize: 13, fontWeight: '900' },
  quickRow: { flexDirection: 'row', gap: 8, marginTop: 12 },
  quickChip: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
  },
  quickText: { color: colors.text, fontSize: 11, fontWeight: '700' },
  chips: { gap: 8, paddingVertical: 12 },
  chip: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  chipOn: { backgroundColor: colors.acc, borderColor: colors.acc },
  chipText: { color: colors.muted, fontSize: 12, fontWeight: '700' },
  chipTextOn: { color: colors.white },
  hero: {
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    marginTop: 2,
    marginBottom: 16,
  },
  heroCoverWrap: { width: '100%', height: 190 },
  heroCover: { flex: 1, backgroundColor: colors.surface2 },
  heroImg: { width: '100%', height: '100%' },
  heroLock: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(11,11,14,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroLockText: { color: colors.white, fontSize: 13, fontWeight: '800' },
  heroInfo: { padding: 14 },
  heroKicker: { color: colors.acc2, fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  heroTitle: { color: colors.text, fontSize: 20, fontWeight: '900', marginTop: 4 },
  heroDesc: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 6 },
  heroTags: { flexDirection: 'row', gap: 6, marginTop: 10, flexWrap: 'wrap' },
  heroTag: {
    color: colors.muted,
    fontSize: 10,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.07)',
    overflow: 'hidden',
  },
  adultTag: { backgroundColor: '#ff3b30', color: '#fff', fontWeight: '800' },
  error: { color: colors.danger, fontSize: 12, marginTop: 8 },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    marginTop: 2,
  },
  sectionTitle: { color: colors.text, fontSize: 17, fontWeight: '800' },
  moreText: { color: colors.muted, fontSize: 12 },
  empty: { color: colors.muted, textAlign: 'center', marginTop: 30, paddingHorizontal: 24 },
});
