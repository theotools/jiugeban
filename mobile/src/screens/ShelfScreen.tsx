import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import CoverImage from '../components/CoverImage';
import { colors } from '../theme';
import type { MobileState } from '../types';

interface Props {
  state: MobileState;
  onOpenTitle: (slug: string) => void;
  onOpenChapter: (chapterId: string) => void;
  onRemoveBook: (id: string) => void;
  onClearHistory: () => void;
  onUpdateState: (next: MobileState) => void;
  onBrowse: () => void;
}

function dateKey(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function yesterdayKey(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return dateKey(d);
}

export default function ShelfScreen({
  state,
  onOpenTitle,
  onOpenChapter,
  onRemoveBook,
  onClearHistory,
  onUpdateState,
  onBrowse,
}: Props) {
  const today = dateKey();
  const checkedToday = state.daily.lastCheckIn === today;
  const spunToday = state.daily.lastSpin === today;
  const level = Math.floor(state.daily.rewardedChapters.length / 5) + 1;

  function checkIn() {
    if (checkedToday) return;
    const streak = state.daily.lastCheckIn === yesterdayKey() ? state.daily.streak + 1 : 1;
    const reward = 10 + Math.min(streak, 7) * 2;
    onUpdateState({
      ...state,
      daily: { ...state.daily, lastCheckIn: today, streak, coins: state.daily.coins + reward },
    });
    Alert.alert('簽到成功', `連續 ${streak} 日，金幣 +${reward}`);
  }

  function spin() {
    if (spunToday || !checkedToday) return;
    const rewards: { label: string; coins?: number; ticket?: number; skin?: number; badge?: number; weight: number }[] = [
      { label: '20 金幣', coins: 20, weight: 34 },
      { label: '50 金幣', coins: 50, weight: 20 },
      { label: '免廣告券 ×1', ticket: 1, weight: 22 },
      { label: '書籤皮膚 ×1', skin: 1, weight: 15 },
      { label: '100 金幣', coins: 100, weight: 7 },
      { label: '稀有徽章 ×1', badge: 1, weight: 2 },
    ];
    const total = rewards.reduce((n, r) => n + r.weight, 0);
    let roll = Math.random() * total;
    let picked = rewards[0]!;
    for (const r of rewards) {
      roll -= r.weight;
      if (roll <= 0) {
        picked = r;
        break;
      }
    }
    const reward = picked;
    onUpdateState({
      ...state,
      daily: {
        ...state.daily,
        lastSpin: today,
        totalSpins: state.daily.totalSpins + 1,
        coins: state.daily.coins + (reward.coins ?? 0),
        tickets: state.daily.tickets + (reward.ticket ?? 0),
        skins: state.daily.skins + (reward.skin ?? 0),
        badges: state.daily.badges + (reward.badge ?? 0),
      },
    });
    Alert.alert('九格半抽獎', `抽中：${reward.label}`);
  }

  return (
    <ScrollView style={styles.wrap} contentContainerStyle={styles.content}>
      <Text style={styles.title}>我的書架</Text>
      <Text style={styles.sub}>
        {state.books.length} 部收藏 · {state.history.length} 條閱讀紀錄 · 登入後跨裝置同步
      </Text>

      <View style={styles.daily}>
        <View style={{ flex: 1 }}>
          <Text style={styles.dailyKicker}>每日 9½</Text>
          <Text style={styles.dailyTitle}>連續 {state.daily.streak} 日 · {state.daily.coins} 金幣 · Lv.{level}</Text>
          <Text style={styles.dailySub}>{checkedToday ? '今日已簽到' : '簽到拎金幣，再轉一次九格半抽獎'}</Text>
        </View>
        <View style={styles.dailyBtns}>
          <Pressable onPress={checkIn} disabled={checkedToday} style={[styles.smallBtn, checkedToday && styles.disabled]}>
            <Text style={styles.smallBtnText}>{checkedToday ? '已簽到' : '簽到'}</Text>
          </Pressable>
          <Pressable onPress={spin} disabled={!checkedToday || spunToday} style={[styles.smallBtn, styles.smallBtnAcc, (!checkedToday || spunToday) && styles.disabled]}>
            <Text style={styles.smallBtnText}>{spunToday ? '已抽獎' : '抽一次'}</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.sectionHead}>
        <Text style={styles.sectionTitle}>我的收藏</Text>
      </View>
      {state.books.length === 0 ? (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyTitle}>書架空空如也</Text>
          <Text style={styles.emptyText}>去首頁或排行揀一套漫畫，加入書架就會出現喺度。</Text>
          <Pressable onPress={onBrowse} style={styles.linkBtn}>
            <Text style={styles.linkBtnText}>去逛逛</Text>
          </Pressable>
        </View>
      ) : (
        state.books
          .slice()
          .sort((a, b) => b.at - a.at)
          .map((b) => (
            <Pressable key={b.id} onPress={() => onOpenTitle(b.slug)} style={styles.row}>
              <CoverImage uri={b.cover} title={b.title} style={styles.thumb} />
              <View style={styles.info}>
                <Text style={styles.itemTitle} numberOfLines={2}>{b.title}</Text>
                <Text style={styles.itemMeta} numberOfLines={1}>
                  {b.author || '作者不詳'}{b.group ? ` · ${b.group}` : ''}
                </Text>
                {b.latestReadableTitle ? (
                  <Text style={styles.itemMeta} numberOfLines={1}>最新可讀：{b.latestReadableTitle}</Text>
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
          ))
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
        <View style={styles.emptyBox}>
          <Text style={styles.emptyTitle}>未有閱讀紀錄</Text>
          <Text style={styles.emptyText}>打開任何一章，會由上次位置繼續。</Text>
        </View>
      ) : (
        state.history
          .slice()
          .sort((a, b) => b.at - a.at)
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
  content: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 32 },
  title: { color: colors.text, fontSize: 24, fontWeight: '900', letterSpacing: 1 },
  sub: { color: colors.muted, fontSize: 12, marginTop: 6, marginBottom: 14 },
  daily: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(255,178,62,0.24)',
    backgroundColor: 'rgba(255,178,62,0.07)',
    marginBottom: 18,
  },
  dailyKicker: { color: colors.acc2, fontSize: 11, fontWeight: '800', letterSpacing: 1 },
  dailyTitle: { color: colors.text, fontSize: 14, fontWeight: '800', marginTop: 3 },
  dailySub: { color: colors.muted, fontSize: 11, marginTop: 2 },
  dailyBtns: { gap: 6 },
  smallBtn: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  smallBtnAcc: { backgroundColor: colors.acc },
  smallBtnText: { color: colors.white, fontSize: 11, fontWeight: '800' },
  disabled: { opacity: 0.45 },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
    marginBottom: 10,
  },
  sectionTitle: { color: colors.text, fontSize: 17, fontWeight: '800' },
  clear: { color: colors.muted, fontSize: 12 },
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
  itemTitle: { color: colors.text, fontSize: 14, fontWeight: '800' },
  itemMeta: { color: colors.muted, fontSize: 12, marginTop: 3 },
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
  progressTrack: { height: 4, backgroundColor: 'rgba(255,255,255,0.09)', borderRadius: 99, marginTop: 8, overflow: 'hidden' },
  progressFill: { height: 4, backgroundColor: colors.acc, borderRadius: 99 },
  progressText: { color: colors.muted2, fontSize: 10, marginTop: 4 },
  emptyBox: {
    padding: 20,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    alignItems: 'center',
    marginBottom: 16,
  },
  emptyTitle: { color: colors.text, fontWeight: '800', fontSize: 14 },
  emptyText: { color: colors.muted, fontSize: 12, textAlign: 'center', marginTop: 6, lineHeight: 18 },
  linkBtn: { marginTop: 12, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 999, backgroundColor: colors.acc },
  linkBtnText: { color: colors.white, fontWeight: '800', fontSize: 12 },
});
