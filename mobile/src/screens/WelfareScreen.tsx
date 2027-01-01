import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { colors } from '../theme';
import type { MobileState } from '../types';

interface Props {
  state: MobileState;
  onUpdateState: (next: MobileState) => void;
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

export default function WelfareScreen({ state, onUpdateState }: Props) {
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
      <View style={styles.banner}>
        <Text style={styles.bannerKicker}>九格半福利社</Text>
        <Text style={styles.bannerTitle}>每日簽到・能量幣・抽獎</Text>
        <Text style={styles.bannerSub}>免費任務換金幣與免廣告券；章節內不插廣告。</Text>
        <View style={styles.walletRow}>
          <View style={styles.walletItem}><Text style={styles.walletNum}>{state.daily.coins}</Text><Text style={styles.walletLabel}>金幣</Text></View>
          <View style={styles.walletItem}><Text style={styles.walletNum}>{state.daily.tickets}</Text><Text style={styles.walletLabel}>免廣告券</Text></View>
          <View style={styles.walletItem}><Text style={styles.walletNum}>{state.daily.streak}</Text><Text style={styles.walletLabel}>連續簽到</Text></View>
          <View style={styles.walletItem}><Text style={styles.walletNum}>Lv.{level}</Text><Text style={styles.walletLabel}>閱讀等級</Text></View>
        </View>
      </View>

      <Text style={styles.sectionTitle}>免費能量任務</Text>
      <View style={styles.taskGrid}>
        <Pressable onPress={checkIn} disabled={checkedToday} style={[styles.taskCard, styles.taskAcc, checkedToday && styles.disabled]}>
          <Text style={styles.taskTitle}>{checkedToday ? '今日已簽到' : '每日簽到'}</Text>
          <Text style={styles.taskSub}>連續簽到金幣增加</Text>
        </Pressable>
        <Pressable onPress={spin} disabled={!checkedToday || spunToday} style={[styles.taskCard, (!checkedToday || spunToday) && styles.disabled]}>
          <Text style={styles.taskTitle}>{spunToday ? '今日已抽獎' : '九格半抽獎'}</Text>
          <Text style={styles.taskSub}>先簽到，再抽一次</Text>
        </Pressable>
        <View style={[styles.taskCard, styles.taskSoft]}>
          <Text style={styles.taskTitle}>閱讀領獎</Text>
          <Text style={styles.taskSub}>已讀 {state.daily.rewardedChapters.length} 章 · 每章 +5 金幣</Text>
        </View>
        <Pressable
          onPress={() => {
            if (state.daily.coins < 100) {
              Alert.alert('金幣不足', '需要 100 金幣兌換 1 張免廣告券。');
              return;
            }
            onUpdateState({
              ...state,
              daily: { ...state.daily, coins: state.daily.coins - 100, tickets: state.daily.tickets + 1 },
            });
            Alert.alert('兌換成功', '已用 100 金幣兌換 1 張免廣告券。');
          }}
          style={[styles.taskCard, styles.taskSoft, state.daily.coins < 100 && styles.disabled]}
        >
          <Text style={styles.taskTitle}>金幣商店</Text>
          <Text style={styles.taskSub}>100 金幣 → 免廣告券 ×1</Text>
        </Pressable>
        <View style={[styles.taskCard, styles.taskSoft]}>
          <Text style={styles.taskTitle}>邀請好友</Text>
          <Text style={styles.taskSub}>即將推出</Text>
        </View>
      </View>

      <View style={styles.activityBanner}>
        <Text style={styles.activityKicker}>今日活動福利</Text>
        <Text style={styles.activityTitle}>新春簽到季</Text>
        <Text style={styles.activitySub}>連續簽到 7 日解鎖稀有徽章；Plus 會員免廣告（即將開放）。</Text>
      </View>

      <Text style={styles.sectionTitle}>打卡簽到</Text>
      <View style={styles.checkCard}>
        <Text style={styles.checkText}>{checkedToday ? '今日已打卡，聽日記得再嚟。' : `今日未簽到 · 連續 ${state.daily.streak} 日`}</Text>
        <Pressable onPress={checkIn} disabled={checkedToday} style={[styles.checkBtn, checkedToday && styles.disabled]}>
          <Text style={styles.checkBtnText}>{checkedToday ? '已簽到' : '立即簽到'}</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 34 },
  banner: {
    borderRadius: 22,
    padding: 18,
    backgroundColor: 'rgba(255,90,54,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255,90,54,0.34)',
  },
  bannerKicker: { color: colors.acc2, fontSize: 11, fontWeight: '900', letterSpacing: 1 },
  bannerTitle: { color: colors.text, fontSize: 22, fontWeight: '900', marginTop: 5 },
  bannerSub: { color: colors.muted, fontSize: 12, marginTop: 6, lineHeight: 18 },
  walletRow: { flexDirection: 'row', gap: 8, marginTop: 16 },
  walletItem: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 12, backgroundColor: 'rgba(11,11,14,0.28)' },
  walletNum: { color: colors.acc2, fontSize: 16, fontWeight: '900' },
  walletLabel: { color: colors.muted, fontSize: 9, marginTop: 2 },
  sectionTitle: { color: colors.text, fontSize: 17, fontWeight: '800', marginTop: 20, marginBottom: 10 },
  taskGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  taskCard: {
    width: '48%',
    padding: 14,
    borderRadius: 16,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    minHeight: 76,
  },
  taskAcc: { backgroundColor: 'rgba(255,90,54,0.16)', borderColor: 'rgba(255,90,54,0.35)' },
  taskSoft: { backgroundColor: 'rgba(255,255,255,0.04)' },
  taskTitle: { color: colors.text, fontSize: 14, fontWeight: '800' },
  taskSub: { color: colors.muted, fontSize: 10, marginTop: 5, lineHeight: 15 },
  disabled: { opacity: 0.45 },
  activityBanner: {
    marginTop: 18,
    borderRadius: 18,
    padding: 16,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  activityKicker: { color: colors.acc2, fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  activityTitle: { color: colors.text, fontSize: 18, fontWeight: '900', marginTop: 4 },
  activitySub: { color: colors.muted, fontSize: 12, marginTop: 6, lineHeight: 18 },
  checkCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    borderRadius: 16,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  checkText: { flex: 1, color: colors.muted, fontSize: 12 },
  checkBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: colors.acc },
  checkBtnText: { color: colors.white, fontSize: 12, fontWeight: '800' },
});
