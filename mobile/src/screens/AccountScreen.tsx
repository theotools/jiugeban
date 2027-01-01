import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as Notifications from 'expo-notifications';

import {
  EAS_PROJECT_ID,
  loginAccount,
  logoutAccount,
  postPushToken,
  registerAccount,
  syncState,
} from '../api';
import { listOfflineChapters, type OfflineChapter } from '../offline';
import { saveGuestState } from '../storage';
import { colors } from '../theme';
import type { AccountUser, MobileState } from '../types';

interface Props {
  token: string | null;
  user: AccountUser | null;
  state: MobileState;
  onAuth: (token: string, user: AccountUser, state: MobileState, rev?: number) => void;
  onLogout: () => void;
  onStateApplied: (state: MobileState, user?: AccountUser, rev?: number) => void;
  ageConsent: 'ok' | 'no' | '';
  onReverifyAge: () => void;
}

function formatPlus(user: AccountUser | null): string {
  if (!user) return '';
  if (!user.plus?.active) return '免費版';
  if (user.plus.lifetime) return '9½ Plus · 永久';
  if (user.plus.until) {
    try {
      return `9½ Plus · 至 ${new Date(user.plus.until * 1000).toLocaleDateString('zh-HK')}`;
    } catch {
      return '9½ Plus';
    }
  }
  return '9½ Plus';
}

export default function AccountScreen({ token, user, state, onAuth, onLogout, onStateApplied, ageConsent, onReverifyAge }: Props) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [offlineList, setOfflineList] = useState<OfflineChapter[]>([]);

  useEffect(() => {
    void listOfflineChapters()
      .then(setOfflineList)
      .catch(() => setOfflineList([]));
  }, [token]);

  async function submitAuth() {
    const mail = email.trim();
    if (!mail || password.length < 8) {
      setError('請輸入有效 email 同最少 8 位密碼');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await saveGuestState(state);
      const auth = mode === 'register' ? await registerAccount(mail, password, displayName.trim()) : await loginAccount(mail, password);
      const merged = await syncState(auth.token, state, 'merge');
      onAuth(auth.token, merged.user ?? auth.user, merged.state, merged.rev);
      Alert.alert(mode === 'register' ? '帳號已建立' : '登入成功', '本機書架、進度與金幣已同雲端合併。');
      setPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleMergeSync() {
    if (!token) return;
    setBusy(true);
    try {
      const res = await syncState(token, state, 'merge');
      onStateApplied(res.state, res.user, res.rev);
      Alert.alert('同步完成', '已合併本機與雲端資料。');
    } catch (err) {
      Alert.alert('同步失敗', err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleOverwriteCloud() {
    if (!token) return;
    setBusy(true);
    try {
      const res = await syncState(token, state, 'replace');
      onStateApplied(res.state, res.user, res.rev);
      Alert.alert('已上傳', '已用目前裝置狀態覆寫雲端。');
    } catch (err) {
      Alert.alert('上傳失敗', err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleLogout() {
    if (!token) return;
    setBusy(true);
    await logoutAccount(token);
    setBusy(false);
    onLogout();
    Alert.alert('已登出', '本機資料會保留為訪客資料。');
  }

  async function setupPush() {
    if (!token) return;
    try {
      const current = await Notifications.getPermissionsAsync();
      let granted = current.granted;
      if (!granted) {
        const req = await Notifications.requestPermissionsAsync();
        granted = req.granted;
      }
      if (!granted) {
        Alert.alert('未開啟通知', '請到系統設定開啟九格半通知權限。');
        return;
      }
      if (!EAS_PROJECT_ID) {
        Alert.alert('Push 追更待設定', '請在 mobile/app.json 的 extra.eas.projectId 填入 EAS project ID，再重新試用 Push 登記。');
        return;
      }
      const pushToken = await Notifications.getExpoPushTokenAsync({ projectId: EAS_PROJECT_ID });
      await postPushToken(token, pushToken.data, Platform.OS);
      Alert.alert('Push 已登記', '有更新時可以推送通知（實際發送會由後端 sync/monitor 接上）。');
    } catch (err) {
      Alert.alert('Push 登記失敗', err instanceof Error ? err.message : String(err));
    }
  }

  if (!token || !user) {
    return (
      <ScrollView style={styles.wrap} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>帳號</Text>
        <Text style={styles.sub}>訪客可以照常閱讀；登入後書架、進度、金幣與每日簽到跨裝置同步，亦是日後 Plus 會員與 Push 追更的入口。</Text>

        <View style={styles.card}>
          <View style={styles.tabs}>
            <Pressable onPress={() => { setMode('login'); setError(''); }} style={[styles.tab, mode === 'login' && styles.tabOn]}>
              <Text style={[styles.tabText, mode === 'login' && styles.tabTextOn]}>登入</Text>
            </Pressable>
            <Pressable onPress={() => { setMode('register'); setError(''); }} style={[styles.tab, mode === 'register' && styles.tabOn]}>
              <Text style={[styles.tabText, mode === 'register' && styles.tabTextOn]}>建立帳號</Text>
            </Pressable>
          </View>

          <Text style={styles.label}>Email</Text>
          <TextInput
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            placeholderTextColor={colors.muted2}
            style={styles.input}
            autoCapitalize="none"
            keyboardType="email-address"
            autoComplete="email"
          />

          {mode === 'register' ? (
            <>
              <Text style={styles.label}>顯示名稱（可選）</Text>
              <TextInput
                value={displayName}
                onChangeText={setDisplayName}
                placeholder="例如：九格半讀者"
                placeholderTextColor={colors.muted2}
                style={styles.input}
                maxLength={60}
              />
            </>
          ) : null}

          <Text style={styles.label}>密碼</Text>
          <TextInput
            value={password}
            onChangeText={setPassword}
            placeholder="最少 8 個字元"
            placeholderTextColor={colors.muted2}
            style={styles.input}
            secureTextEntry
            autoCapitalize="none"
          />

          {error ? <Text style={styles.error}>{error}</Text> : null}

          <Pressable onPress={() => void submitAuth()} disabled={busy} style={[styles.primaryBtn, busy && styles.disabled]}>
            {busy ? <ActivityIndicator color={colors.white} size="small" /> : null}
            <Text style={styles.primaryText}>{mode === 'register' ? '建立帳號並合併本機資料' : '登入'}</Text>
          </Pressable>
          <Text style={styles.hint}>
            {mode === 'register'
              ? '會自動將這個裝置目前的書架、閱讀進度與金幣合併到新帳號。'
              : '會自動將本機資料同雲端合併，較新的紀錄為準。'}
          </Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>為什麼用九格半帳號？</Text>
          <Text style={styles.bullet}>· 手機、平板、電腦共用書架與上次閱讀頁</Text>
          <Text style={styles.bullet}>· 每日 9½ 金幣、連續日數跟住帳號走</Text>
          <Text style={styles.bullet}>· Plus entitlement 與日後 App 會員共用同一帳號</Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>18+ 成人內容設定</Text>
          <Text style={styles.hint}>
            目前狀態：{ageConsent === 'ok' ? '已確認滿 18 歲' : ageConsent === 'no' ? '未滿 18 歲（成人內容已鎖）' : '未驗證'}
          </Text>
          <Pressable onPress={onReverifyAge} style={styles.ghostBtn}>
            <Text style={styles.ghostText}>{ageConsent === 'ok' ? '重新驗證年齡' : '驗證是否已滿 18 歲'}</Text>
          </Pressable>
        </View>
      </ScrollView>
    );
  }

  return (
    <ScrollView style={styles.wrap} contentContainerStyle={styles.content}>
      <Text style={styles.title}>我的帳號</Text>
      <Text style={styles.sub}>已登入 · 資料自動同步到九格半雲端</Text>

      <View style={styles.card}>
        <View style={styles.userRow}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>9½</Text>
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.email}>{user.email}</Text>
            <Text style={styles.meta}>{user.displayName ? `${user.displayName} · ` : ''}{formatPlus(user)}</Text>
          </View>
          {user.plus?.active ? (
            <View style={styles.plusBadge}>
              <Text style={styles.plusBadgeText}>PLUS</Text>
            </View>
          ) : null}
        </View>

        <View style={styles.statRow}>
          <View style={styles.stat}>
            <Text style={styles.statNum}>{state.books.length}</Text>
            <Text style={styles.statLabel}>書架</Text>
          </View>
          <View style={styles.stat}>
            <Text style={styles.statNum}>{state.history.length}</Text>
            <Text style={styles.statLabel}>閱讀紀錄</Text>
          </View>
          <View style={styles.stat}>
            <Text style={styles.statNum}>{state.daily.coins}</Text>
            <Text style={styles.statLabel}>金幣</Text>
          </View>
          <View style={styles.stat}>
            <Text style={styles.statNum}>{state.daily.streak}</Text>
            <Text style={styles.statLabel}>連續簽到</Text>
          </View>
        </View>

        <View style={styles.actions}>
          <Pressable onPress={() => void handleMergeSync()} disabled={busy} style={[styles.primaryBtn, busy && styles.disabled]}>
            <Text style={styles.primaryText}>合併同步</Text>
          </Pressable>
          <Pressable onPress={() => void handleOverwriteCloud()} disabled={busy} style={styles.ghostBtn}>
            <Text style={styles.ghostText}>本機覆寫雲端</Text>
          </Pressable>
          <Pressable onPress={() => void handleLogout()} disabled={busy} style={styles.ghostBtn}>
            <Text style={styles.ghostText}>登出</Text>
          </Pressable>
        </View>
        <Text style={styles.hint}>「合併同步」會保留兩邊較新的書架／進度；「本機覆寫雲端」適合確定這部裝置是最新版本時使用。</Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>9½ Plus 會員</Text>
        <Text style={styles.hint}>
          {user.plus?.active ? `${formatPlus(user)} · 特權已生效` : '免費版 · 可升級 Plus 享無廣告、高清、離線與跨裝置權益（付款即將開放）。'}
        </Text>
        <Text style={styles.bullet}>· 月費 HK$28 ｜ 年費 HK$228 ｜ 永久 HK$498</Text>
        <Text style={styles.bullet}>· 無廣告閱讀（章節內不插廣告）</Text>
        <Text style={styles.bullet}>· 高清圖片／優先整理熱門章節</Text>
        <Text style={styles.bullet}>· 跨裝置同步與更多主題；可於網頁版 /account 開通</Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>18+ 成人內容設定</Text>
        <Text style={styles.hint}>
          目前狀態：{ageConsent === 'ok' ? '已確認滿 18 歲' : ageConsent === 'no' ? '未滿 18 歲（成人內容已鎖）' : '未驗證'}
        </Text>
        <Pressable onPress={onReverifyAge} style={styles.ghostBtn}>
          <Text style={styles.ghostText}>{ageConsent === 'ok' ? '重新驗證年齡' : '驗證是否已滿 18 歲'}</Text>
        </Pressable>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Push 追更通知</Text>
        <Text style={styles.hint}>登記 Expo push token；實際新話推送會由後端 sync／monitor 接上。</Text>
        <Pressable onPress={() => void setupPush()} style={styles.ghostBtn}>
          <Text style={styles.ghostText}>開啟通知並登記</Text>
        </Pressable>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>離線下載</Text>
        {offlineList.length === 0 ? (
          <Text style={styles.hint}>尚未下載任何章節；在 Reader 按「下載本章」即可離線閱讀。</Text>
        ) : (
          offlineList.slice(0, 8).map((c) => (
            <Text key={c.chapterId} style={styles.bullet}>
              · {c.title} · {c.chapterTitle}（{c.localPages.length} 頁）
            </Text>
          ))
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 34 },
  title: { color: colors.text, fontSize: 24, fontWeight: '900', letterSpacing: 1 },
  sub: { color: colors.muted, fontSize: 12, lineHeight: 19, marginTop: 6, marginBottom: 14 },
  card: {
    padding: 16,
    borderRadius: 20,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    marginBottom: 14,
  },
  cardTitle: { color: colors.text, fontSize: 15, fontWeight: '800', marginBottom: 8 },
  tabs: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  tab: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: 'rgba(255,255,255,0.03)',
  },
  tabOn: { backgroundColor: 'rgba(255,90,54,0.16)', borderColor: 'rgba(255,90,54,0.4)' },
  tabText: { color: colors.muted, fontSize: 12, fontWeight: '700' },
  tabTextOn: { color: colors.acc2 },
  label: { color: colors.muted, fontSize: 12, marginTop: 10, marginBottom: 6 },
  input: {
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: 'rgba(0,0,0,0.22)',
    color: colors.text,
    paddingHorizontal: 12,
    fontSize: 14,
  },
  error: { color: colors.danger, fontSize: 12, marginTop: 10 },
  primaryBtn: {
    marginTop: 14,
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 999,
    backgroundColor: colors.acc,
  },
  primaryText: { color: colors.white, fontSize: 13, fontWeight: '800' },
  ghostBtn: {
    marginTop: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: colors.line,
  },
  ghostText: { color: colors.text, fontSize: 13, fontWeight: '700' },
  disabled: { opacity: 0.55 },
  hint: { color: colors.muted2, fontSize: 11, lineHeight: 17, marginTop: 8 },
  bullet: { color: colors.muted, fontSize: 12, lineHeight: 20 },
  userRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,90,54,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255,90,54,0.28)',
  },
  avatarText: { color: colors.acc2, fontWeight: '900', fontSize: 12 },
  email: { color: colors.text, fontSize: 15, fontWeight: '800' },
  meta: { color: colors.muted, fontSize: 12, marginTop: 3 },
  plusBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999, backgroundColor: 'rgba(255,178,62,0.15)', borderWidth: 1, borderColor: 'rgba(255,178,62,0.3)' },
  plusBadgeText: { color: colors.acc2, fontSize: 10, fontWeight: '800' },
  statRow: { flexDirection: 'row', gap: 8, marginTop: 16 },
  stat: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.035)',
    borderWidth: 1,
    borderColor: colors.line,
  },
  statNum: { color: colors.text, fontSize: 16, fontWeight: '900' },
  statLabel: { color: colors.muted2, fontSize: 10, marginTop: 2 },
  actions: { marginTop: 4 },
});
