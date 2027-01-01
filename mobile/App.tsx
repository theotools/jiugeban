import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, SafeAreaView, StatusBar, StyleSheet, Text, View } from 'react-native';

import AgeGateModal from './src/components/AgeGateModal';
import BottomTab, { type TabKey } from './src/components/BottomTab';
import { getMe, postEvent, postProgress, syncState } from './src/api';
import AccountScreen from './src/screens/AccountScreen';
import CategoryScreen from './src/screens/CategoryScreen';
import DetailScreen from './src/screens/DetailScreen';
import FollowScreen from './src/screens/FollowScreen';
import HomeScreen from './src/screens/HomeScreen';
import RankScreen from './src/screens/RankScreen';
import ReaderScreen from './src/screens/ReaderScreen';
import SearchScreen from './src/screens/SearchScreen';
import UpdatesScreen from './src/screens/UpdatesScreen';
import WelfareScreen from './src/screens/WelfareScreen';
import {
  emptyState,
  loadAgeConsent,
  loadCachedUser,
  loadGuestState,
  loadRev,
  loadState,
  loadToken,
  saveAgeConsent,
  saveCachedUser,
  saveRev,
  saveState,
  saveToken,
} from './src/storage';
import { colors } from './src/theme';
import type { AccountUser, BookEntry, HistoryEntry, MobileState } from './src/types';

type Route =
  | { name: 'tabs' }
  | { name: 'detail'; slug: string }
  | { name: 'reader'; chapterId: string }
  | { name: 'search' }
  | { name: 'rank' }
  | { name: 'category'; tag?: string };

export default function App() {
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState<TabKey>('home');
  const [stack, setStack] = useState<Route[]>([{ name: 'tabs' }]);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AccountUser | null>(null);
  const [state, setState] = useState<MobileState>(emptyState());
  const [ageConsent, setAgeConsent] = useState<'ok' | 'no' | ''>('');
  const [ageGateVisible, setAgeGateVisible] = useState(false);

  const tokenRef = useRef<string | null>(null);
  const stateRef = useRef<MobileState>(emptyState());
  const stateRev = useRef(0);
  const syncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ageConsentRef = useRef<'ok' | 'no' | ''>('');
  const pendingAdultAction = useRef<(() => void) | null>(null);

  const flushState = useCallback((next: MobileState, push = true) => {
    stateRef.current = next;
    setState(next);
    void saveState(next);
    if (push && tokenRef.current) {
      if (syncTimer.current) clearTimeout(syncTimer.current);
      syncTimer.current = setTimeout(() => {
        const t = tokenRef.current;
        if (!t) return;
        void syncState(t, stateRef.current, 'replace', stateRev.current)
          .then((res) => {
            if (typeof res.rev === 'number') {
              stateRev.current = res.rev;
              void saveRev(res.rev);
            }
            if (res.conflict && res.state) {
              stateRef.current = res.state;
              setState(res.state);
              void saveState(res.state);
            }
            if (res.user) {
              setUser(res.user);
              void saveCachedUser(res.user);
            }
          })
          .catch(() => {});
      }, 900);
    }
  }, []);

  useEffect(() => {
    (async () => {
      const [savedState, savedToken, cachedUser, savedRev, savedAge] = await Promise.all([
        loadState(),
        loadToken(),
        loadCachedUser(),
        loadRev(),
        loadAgeConsent(),
      ]);
      stateRev.current = savedRev;
      stateRef.current = savedState;
      setState(savedState);
      ageConsentRef.current = savedAge;
      setAgeConsent(savedAge);
      if (savedToken) {
        tokenRef.current = savedToken;
        setToken(savedToken);
        if (cachedUser) setUser(cachedUser);
        try {
          const me = await getMe(savedToken);
          if (me) {
            setUser(me);
            void saveCachedUser(me);
            const merged = await syncState(savedToken, savedState, 'merge', stateRev.current);
            stateRef.current = merged.state;
            setState(merged.state);
            void saveState(merged.state);
            if (typeof merged.rev === 'number') {
              stateRev.current = merged.rev;
              void saveRev(merged.rev);
            }
            if (merged.user) {
              setUser(merged.user);
              void saveCachedUser(merged.user);
            }
          } else {
            tokenRef.current = null;
            setToken(null);
            setUser(null);
            stateRev.current = 0;
            await Promise.all([saveToken(null), saveCachedUser(null), saveRev(0)]);
          }
        } catch {
          // 離線：保留 cached token/user 同本機資料
        }
      }
      setReady(true);
    })();
  }, []);

  const openDetail = useCallback((slug: string) => {
    void postEvent('view', { slug });
    setStack((s) => [...s, { name: 'detail', slug }]);
  }, []);

  const openReader = useCallback((chapterId: string) => {
    void postEvent('read', { chapterId });
    setStack((s) => [...s, { name: 'reader', chapterId }]);
  }, []);

  const openSearch = useCallback(() => setStack((s) => [...s, { name: 'search' }]), []);
  const openRank = useCallback(() => setStack((s) => [...s, { name: 'rank' }]), []);
  const openCategory = useCallback((tag?: string) => setStack((s) => [...s, { name: 'category', tag }]), []);

  const goBack = useCallback(() => {
    setStack((s) => (s.length > 1 ? s.slice(0, -1) : s));
  }, []);

  const requireAdult = useCallback((action: () => void) => {
    if (ageConsentRef.current === 'ok') {
      action();
      return;
    }
    pendingAdultAction.current = action;
    setAgeGateVisible(true);
  }, []);

  const confirmAge = useCallback(() => {
    ageConsentRef.current = 'ok';
    setAgeConsent('ok');
    void saveAgeConsent('ok');
    setAgeGateVisible(false);
    const action = pendingAdultAction.current;
    pendingAdultAction.current = null;
    if (action) action();
  }, []);

  const underAge = useCallback(() => {
    ageConsentRef.current = 'no';
    setAgeConsent('no');
    void saveAgeConsent('no');
    setAgeGateVisible(false);
    pendingAdultAction.current = null;
  }, []);

  const reverifyAge = useCallback(() => {
    ageConsentRef.current = '';
    setAgeConsent('');
    void saveAgeConsent('');
    pendingAdultAction.current = null;
    setAgeGateVisible(true);
  }, []);

  const toggleBook = useCallback(
    (entry: Omit<BookEntry, 'at'>) => {
      const books = stateRef.current.books;
      const exists = books.some((b) => b.id === entry.id);
      const nextBooks = exists
        ? books.map((b) => (b.id === entry.id ? { ...entry, at: Date.now() } : b))
        : [{ ...entry, at: Date.now() }, ...books].slice(0, 200);
      flushState({ ...stateRef.current, books: nextBooks }, true);
    },
    [flushState],
  );

  const removeBook = useCallback(
    (id: string) => {
      flushState({ ...stateRef.current, books: stateRef.current.books.filter((b) => b.id !== id) }, true);
    },
    [flushState],
  );

  const clearHistory = useCallback(() => {
    flushState({ ...stateRef.current, history: [] }, true);
  }, [flushState]);

  const onProgress = useCallback(
    (entry: HistoryEntry) => {
      const history = [entry, ...stateRef.current.history.filter((h) => h.chapterId !== entry.chapterId)].slice(0, 40);
      flushState({ ...stateRef.current, history }, false);
      const t = tokenRef.current;
      if (t) {
        void postProgress(t, entry).then((res) => {
          if (res && typeof res.rev === 'number') {
            stateRev.current = res.rev;
            void saveRev(res.rev);
          }
        });
      }
    },
    [flushState],
  );

  const onAuth = useCallback(async (newToken: string, newUser: AccountUser, merged: MobileState, rev?: number) => {
    tokenRef.current = newToken;
    setToken(newToken);
    setUser(newUser);
    stateRef.current = merged;
    setState(merged);
    if (typeof rev === 'number') {
      stateRev.current = rev;
      await saveRev(rev);
    }
    await Promise.all([saveToken(newToken), saveCachedUser(newUser), saveState(merged)]);
  }, []);

  const onLogout = useCallback(() => {
    tokenRef.current = null;
    setToken(null);
    setUser(null);
    stateRev.current = 0;
    void Promise.all([saveToken(null), saveCachedUser(null), saveRev(0)]);
    void loadGuestState().then((guest) => {
      const next = guest ?? emptyState();
      stateRef.current = next;
      setState(next);
      void saveState(next);
    });
  }, []);

  const onStateApplied = useCallback((next: MobileState, nextUser?: AccountUser, rev?: number) => {
    stateRef.current = next;
    setState(next);
    void saveState(next);
    if (typeof rev === 'number') {
      stateRev.current = rev;
      void saveRev(rev);
    }
    if (nextUser) {
      setUser(nextUser);
      void saveCachedUser(nextUser);
    }
  }, []);

  if (!ready) {
    return (
      <SafeAreaView style={styles.root}>
        <StatusBar barStyle="light-content" />
        <View style={styles.loading}>
          <View style={styles.loadingMark}>
            <Text style={styles.loadingMarkText}>9½</Text>
          </View>
          <ActivityIndicator color={colors.acc} />
          <Text style={styles.loadingText}>九格半 9½</Text>
        </View>
      </SafeAreaView>
    );
  }

  const route = stack[stack.length - 1]!;
  const adultOk = ageConsent === 'ok';
  const routeTitle =
    route.name === 'detail'
      ? '作品詳情'
      : route.name === 'reader'
        ? '閱讀'
        : route.name === 'search'
          ? '搜尋'
          : route.name === 'rank'
            ? '排行榜'
            : '分類題材';

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar barStyle="light-content" />
      {route.name === 'tabs' ? (
        <View style={styles.flex}>
          <View style={styles.flex}>
            {tab === 'home' ? (
              <HomeScreen
                onOpen={openDetail}
                onOpenSearch={openSearch}
                onOpenRank={openRank}
                onOpenCategory={() => openCategory()}
                adultOk={adultOk}
                plusActive={Boolean(user?.plus?.active)}
              />
            ) : null}
            {tab === 'follow' ? (
              <FollowScreen
                state={state}
                onOpenTitle={openDetail}
                onOpenChapter={openReader}
                onRemoveBook={removeBook}
                onClearHistory={clearHistory}
                onBrowse={() => setTab('home')}
                onOpenWelfare={() => setTab('welfare')}
              />
            ) : null}
            {tab === 'welfare' ? (
              <WelfareScreen state={state} onUpdateState={(next) => flushState(next, true)} />
            ) : null}
            {tab === 'updates' ? <UpdatesScreen onOpen={openDetail} state={state} adultOk={adultOk} /> : null}
            {tab === 'account' ? (
              <AccountScreen
                token={token}
                user={user}
                state={state}
                onAuth={(t, u, s, rev) => void onAuth(t, u, s, rev)}
                onLogout={onLogout}
                onStateApplied={onStateApplied}
                ageConsent={ageConsent}
                onReverifyAge={reverifyAge}
              />
            ) : null}
          </View>
          <BottomTab active={tab} onChange={setTab} />
        </View>
      ) : (
        <View style={styles.flex}>
          <View style={styles.topBar}>
            <Pressable onPress={goBack} hitSlop={10} style={styles.backBtn}>
              <Text style={styles.backText}>‹ 返回</Text>
            </Pressable>
            <Text style={styles.topTitle}>{routeTitle}</Text>
            <View style={styles.topSpacer} />
          </View>
          {route.name === 'detail' ? (
            <DetailScreen
              slug={route.slug}
              state={state}
              onOpenChapter={openReader}
              onToggleBook={toggleBook}
              adultOk={adultOk}
              requireAdult={requireAdult}
            />
          ) : route.name === 'reader' ? (
            <ReaderScreen
              key={route.chapterId}
              chapterId={route.chapterId}
              initialPage={state.history.find((h) => h.chapterId === route.chapterId)?.page ?? 1}
              onOpenChapter={openReader}
              onProgress={onProgress}
              adultOk={adultOk}
              requireAdult={requireAdult}
            />
          ) : route.name === 'search' ? (
            <SearchScreen onOpen={openDetail} adultOk={adultOk} />
          ) : route.name === 'rank' ? (
            <RankScreen onOpen={openDetail} adultOk={adultOk} />
          ) : (
            <CategoryScreen onOpen={openDetail} adultOk={adultOk} initialTag={route.tag} />
          )}
        </View>
      )}
      <AgeGateModal visible={ageGateVisible} onConfirm={confirmAge} onUnder={underAge} onClose={() => setAgeGateVisible(false)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1, backgroundColor: colors.bg },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  loadingMark: {
    width: 58,
    height: 58,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,90,54,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255,90,54,0.3)',
  },
  loadingMarkText: { color: colors.acc2, fontWeight: '900', fontSize: 16 },
  loadingText: { color: colors.muted, fontSize: 13, letterSpacing: 2 },
  topBar: {
    height: 46,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
    backgroundColor: colors.bg,
  },
  backBtn: { paddingVertical: 6, paddingRight: 10, minWidth: 64 },
  backText: { color: colors.acc2, fontSize: 14, fontWeight: '700' },
  topTitle: { flex: 1, textAlign: 'center', color: colors.text, fontSize: 14, fontWeight: '800' },
  topSpacer: { minWidth: 64 },
});
