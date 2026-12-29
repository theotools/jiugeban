import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, SafeAreaView, StatusBar, StyleSheet, Text, View } from 'react-native';

import BottomTab, { type TabKey } from './src/components/BottomTab';
import { getMe, postProgress, syncState } from './src/api';
import AccountScreen from './src/screens/AccountScreen';
import DetailScreen from './src/screens/DetailScreen';
import HomeScreen from './src/screens/HomeScreen';
import RankScreen from './src/screens/RankScreen';
import ReaderScreen from './src/screens/ReaderScreen';
import SearchScreen from './src/screens/SearchScreen';
import ShelfScreen from './src/screens/ShelfScreen';
import {
  emptyState,
  loadCachedUser,
  loadGuestState,
  loadRev,
  loadState,
  loadToken,
  saveCachedUser,
  saveRev,
  saveState,
  saveToken,
} from './src/storage';
import { colors } from './src/theme';
import type { AccountUser, BookEntry, HistoryEntry, MobileState } from './src/types';

type Route = { name: 'tabs' } | { name: 'detail'; slug: string } | { name: 'reader'; chapterId: string };

export default function App() {
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState<TabKey>('home');
  const [stack, setStack] = useState<Route[]>([{ name: 'tabs' }]);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AccountUser | null>(null);
  const [state, setState] = useState<MobileState>(emptyState());

  const tokenRef = useRef<string | null>(null);
  const stateRef = useRef<MobileState>(emptyState());
  const stateRev = useRef(0);
  const syncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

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
      const [savedState, savedToken, cachedUser, savedRev] = await Promise.all([
        loadState(),
        loadToken(),
        loadCachedUser(),
        loadRev(),
      ]);
      stateRev.current = savedRev;
      stateRef.current = savedState;
      setState(savedState);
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
    setStack((s) => [...s, { name: 'detail', slug }]);
  }, []);

  const openReader = useCallback((chapterId: string) => {
    setStack((s) => [...s, { name: 'reader', chapterId }]);
  }, []);

  const goBack = useCallback(() => {
    setStack((s) => (s.length > 1 ? s.slice(0, -1) : s));
  }, []);

  const toggleBook = useCallback(
    (entry: Omit<BookEntry, 'at'>) => {
      const books = stateRef.current.books;
      const exists = books.some((b) => b.id === entry.id);
      const nextBooks = exists
        ? books.filter((b) => b.id !== entry.id)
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

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar barStyle="light-content" />
      {route.name === 'tabs' ? (
        <View style={styles.flex}>
          <View style={styles.flex}>
            {tab === 'home' ? <HomeScreen onOpen={openDetail} /> : null}
            {tab === 'rank' ? <RankScreen onOpen={openDetail} /> : null}
            {tab === 'search' ? <SearchScreen onOpen={openDetail} /> : null}
            {tab === 'shelf' ? (
              <ShelfScreen
                state={state}
                onOpenTitle={openDetail}
                onOpenChapter={openReader}
                onRemoveBook={removeBook}
                onClearHistory={clearHistory}
                onUpdateState={(next) => flushState(next, true)}
                onBrowse={() => setTab('home')}
              />
            ) : null}
            {tab === 'account' ? (
              <AccountScreen
                token={token}
                user={user}
                state={state}
                onAuth={(t, u, s, rev) => void onAuth(t, u, s, rev)}
                onLogout={onLogout}
                onStateApplied={onStateApplied}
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
            <Text style={styles.topTitle}>{route.name === 'detail' ? '作品詳情' : '閱讀'}</Text>
            <View style={styles.topSpacer} />
          </View>
          {route.name === 'detail' ? (
            <DetailScreen slug={route.slug} state={state} onOpenChapter={openReader} onToggleBook={toggleBook} />
          ) : (
            <ReaderScreen
              key={route.chapterId}
              chapterId={route.chapterId}
              initialPage={state.history.find((h) => h.chapterId === route.chapterId)?.page ?? 1}
              onOpenChapter={openReader}
              onProgress={onProgress}
            />
          )}
        </View>
      )}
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
