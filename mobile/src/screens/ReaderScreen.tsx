import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';

import { assetUrl, getReader } from '../api';
import { downloadChapter, getOfflineChapter } from '../offline';
import { colors } from '../theme';
import type { HistoryEntry, ReaderData } from '../types';

interface Props {
  chapterId: string;
  initialPage?: number;
  onOpenChapter: (chapterId: string) => void;
  onProgress: (entry: HistoryEntry) => void;
  adultOk: boolean;
  requireAdult: (action: () => void) => void;
}

interface PageItemProps {
  uri: string;
  width: number;
  height: number;
}

function PageImage({ uri, width, height }: PageItemProps) {
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const src = attempt === 0 ? uri : `${uri}${uri.includes('?') ? '&' : '?'}retry=${attempt}-${Date.now()}`;
  if (failed && attempt >= 2) {
    return (
      <View style={[styles.pageErr, { width, height: Math.min(height, 260) }]}>
        <Text style={styles.pageErrText}>圖片載入失敗</Text>
        <Pressable
          onPress={() => {
            setFailed(false);
            setAttempt((a) => a + 1);
          }}
          style={styles.retryBtn}
        >
          <Text style={styles.retryText}>重試</Text>
        </Pressable>
      </View>
    );
  }
  return (
    <Image
      source={{ uri: src }}
      style={{ width, height }}
      resizeMode="contain"
      onError={() => {
        if (attempt < 2) setAttempt((a) => a + 1);
        else setFailed(true);
      }}
      onLoad={() => setFailed(false)}
    />
  );
}

export default function ReaderScreen({ chapterId, initialPage = 1, onOpenChapter, onProgress, adultOk, requireAdult }: Props) {
  const { width } = useWindowDimensions();
  const pageHeight = Math.round(width * 1.42);
  const [reader, setReader] = useState<ReaderData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(false);
  const [downloading, setDownloading] = useState<{ done: number; total: number } | null>(null);
  const [pageIndex, setPageIndex] = useState(Math.max(0, initialPage - 1));
  const [mode, setMode] = useState<'vertical' | 'single'>('vertical');
  const [bg, setBg] = useState<'dark' | 'sepia' | 'black'>('dark');
  const [autoPlay, setAutoPlay] = useState(false);
  const [autoSpeed, setAutoSpeed] = useState(1);
  const [autoNext, setAutoNext] = useState(true);
  const listRef = useRef<FlatList<string>>(null);
  const progressRef = useRef(onProgress);
  progressRef.current = onProgress;

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    setReader(null);
    setOffline(false);
    setPageIndex(Math.max(0, initialPage - 1));
    try {
      const local = await getOfflineChapter(chapterId);
      if (local) {
        setReader({ ...local, pages: local.localPages });
        setOffline(true);
        setLoading(false);
        return;
      }
      const data = await getReader(chapterId);
      setReader(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [chapterId, initialPage]);

  useEffect(() => {
    void load();
  }, [load]);

  const pages = reader?.pages ?? [];
  const viewabilityConfig = useRef({ itemVisiblePercentThreshold: 45 }).current;
  const onViewableItemsChanged = useRef((info: { viewableItems: { index?: number | null }[] }) => {
    const first = info.viewableItems[0];
    if (first && typeof first.index === 'number') setPageIndex(first.index);
  }).current;

  useEffect(() => {
    if (!reader || reader.pending) return;
    const urls = offline ? pages : pages.map((p) => assetUrl(p));
    for (let i = 1; i <= 2; i += 1) {
      const next = urls[pageIndex + i];
      if (next) void Image.prefetch(next).catch(() => {});
    }
  }, [reader, pages, pageIndex, offline]);

  useEffect(() => {
    if (!autoPlay || !reader || reader.pending || pages.length === 0) return;
    const delay = Math.max(1200, Math.round(5000 / autoSpeed));
    const timer = setTimeout(() => {
      if (pageIndex < pages.length - 1) {
        const next = pageIndex + 1;
        setPageIndex(next);
        if (mode === 'vertical') {
          listRef.current?.scrollToIndex({ index: next, animated: true });
        }
      } else if (autoNext && reader.nextId) {
        onOpenChapter(reader.nextId);
      } else {
        setAutoPlay(false);
      }
    }, delay);
    return () => clearTimeout(timer);
  }, [autoPlay, autoSpeed, autoNext, pageIndex, pages.length, mode, reader, offline, onOpenChapter]);

  useEffect(() => {
    if (!reader || reader.pending || pages.length === 0) return;
    const page = Math.min(pages.length, Math.max(1, pageIndex + 1));
    const entry: HistoryEntry = {
      id: reader.titleId,
      slug: reader.slug,
      title: reader.title,
      titleHans: reader.titleHans,
      cover: reader.cover || '',
      author: reader.author || '',
      chapterId: reader.chapterId,
      chapterTitle: reader.chapterTitle,
      chapterTitleHans: reader.chapterTitleHans,
      page,
      total: pages.length,
      at: Date.now(),
    };
    progressRef.current(entry);
  }, [reader, pageIndex, pages.length]);

  async function handleDownload() {
    if (!reader || reader.pending || downloading) return;
    if (offline) {
      Alert.alert('已離線', '本章已下載到本機，沒有網絡都可以閱讀。');
      return;
    }
    try {
      setDownloading({ done: 0, total: reader.pages.length });
      const local = await downloadChapter(reader, (done, total) => setDownloading({ done, total }));
      setReader({ ...local, pages: local.localPages });
      setOffline(true);
      setDownloading(null);
      Alert.alert('下載完成', `本章 ${local.localPages.length} 頁已儲存到本機。`);
    } catch (err) {
      setDownloading(null);
      Alert.alert('下載失敗', err instanceof Error ? err.message : String(err));
    }
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.acc} />
        <Text style={styles.muted}>正在準備章節…</Text>
      </View>
    );
  }
  if (error || !reader) {
    return (
      <View style={styles.center}>
        <Text style={styles.error}>載入失敗：{error || '章節不存在'}</Text>
        <Pressable onPress={() => void load()} style={styles.retryBtn}>
          <Text style={styles.retryText}>重試</Text>
        </Pressable>
      </View>
    );
  }

  if (reader.pending) {
    return (
      <View style={styles.center}>
        <View style={styles.pendingCard}>
          <Text style={styles.pendingKicker}>章節整理中</Text>
          <Text style={styles.pendingTitle}>{reader.chapterTitle}</Text>
          <Text style={styles.pendingText}>《{reader.title}》這一話的圖片仍在整理，很快就會在站內開放。</Text>
          {reader.firstReadableId ? (
            <Pressable onPress={() => onOpenChapter(reader.firstReadableId!)} style={styles.primaryBtn}>
              <Text style={styles.primaryText}>先讀站內已整理章節</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    );
  }

  if (reader.ageRating === 'r18' && !adultOk) {
    return (
      <View style={styles.center}>
        <View style={styles.pendingCard}>
          <View style={styles.adultCircle}><Text style={styles.adultCircleText}>18+</Text></View>
          <Text style={styles.pendingTitle}>{reader.title}</Text>
          <Text style={styles.pendingText}>本作品含 18 禁／成人內容。請先確認你已年滿 18 歲。</Text>
          <Pressable onPress={() => requireAdult(() => {})} style={styles.primaryBtn}>
            <Text style={styles.primaryText}>確認已滿 18 歲</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  const sourcePages = offline ? pages : pages.map((p) => assetUrl(p));
  const bgColor = bg === 'sepia' ? '#f2e8d5' : bg === 'black' ? '#000' : colors.bg;
  const currentPage = Math.min(sourcePages.length, Math.max(0, pageIndex));

  return (
    <View style={[styles.wrap, { backgroundColor: bgColor }]}>
      <View style={styles.topBar}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.title} numberOfLines={1}>{reader.title}</Text>
          <Text style={styles.sub} numberOfLines={1}>
            {reader.chapterTitle} · {pages.length} 頁{offline ? ' · 離線' : ''}
          </Text>
        </View>
        <Pressable onPress={() => setMode((m) => (m === 'vertical' ? 'single' : 'vertical'))} style={styles.dlBtn}>
          <Text style={styles.dlText}>{mode === 'vertical' ? '單頁' : '直向'}</Text>
        </Pressable>
        <Pressable onPress={() => setBg((b) => (b === 'dark' ? 'sepia' : b === 'sepia' ? 'black' : 'dark'))} style={styles.dlBtn}>
          <Text style={styles.dlText}>{bg === 'dark' ? '深墨' : bg === 'sepia' ? '暖紙' : '純黑'}</Text>
        </Pressable>
        <Pressable onPress={() => void handleDownload()} disabled={Boolean(downloading)} style={styles.dlBtn}>
          <Text style={styles.dlText}>
            {downloading ? `${downloading.done}/${downloading.total}` : offline ? '已離線' : '下載本章'}
          </Text>
        </Pressable>
      </View>

      {!reader.pending ? (
        <View style={styles.autoBar}>
          <Pressable onPress={() => setAutoPlay((v) => !v)} style={[styles.autoBtn, autoPlay && styles.autoBtnOn]}>
            <Text style={styles.autoBtnText}>{autoPlay ? '⏸ 暫停自動' : '▶ 自動播放'}</Text>
          </Pressable>
          <Pressable onPress={() => setAutoSpeed((s) => (s >= 3 ? 0.5 : s === 0.5 ? 1 : s === 1 ? 1.5 : s === 1.5 ? 2 : 3))} style={styles.autoBtn}>
            <Text style={styles.autoBtnText}>速度 {autoSpeed}x</Text>
          </Pressable>
          <Pressable onPress={() => setAutoNext((v) => !v)} style={[styles.autoBtn, autoNext && styles.autoBtnOn]}>
            <Text style={styles.autoBtnText}>自動下一話：{autoNext ? '開' : '關'}</Text>
          </Pressable>
        </View>
      ) : null}

      {mode === 'single' ? (
        <View style={[styles.singleWrap, { backgroundColor: bgColor }]}>
          <View style={styles.singleImageWrap}>
            {sourcePages[currentPage] ? <PageImage uri={sourcePages[currentPage]!} width={width} height={pageHeight} /> : null}
          </View>
          <View style={styles.singleBar}>
            <Pressable onPress={() => setPageIndex((i) => Math.max(0, i - 1))} disabled={currentPage <= 0} style={[styles.navBtn, currentPage <= 0 && styles.disabled]}>
              <Text style={styles.navText}>‹ 上一頁</Text>
            </Pressable>
            <Text style={styles.singleCount}>{currentPage + 1} / {sourcePages.length}</Text>
            <Pressable
              onPress={() => {
                if (currentPage >= sourcePages.length - 1) {
                  if (reader.nextId) onOpenChapter(reader.nextId);
                } else setPageIndex((i) => Math.min(sourcePages.length - 1, i + 1));
              }}
              style={styles.navBtn}
            >
              <Text style={styles.navText}>{currentPage >= sourcePages.length - 1 ? '下一話 ›' : '下一頁 ›'}</Text>
            </Pressable>
          </View>
          <View style={styles.footerBtns}>
            {reader.prevId ? (
              <Pressable onPress={() => onOpenChapter(reader.prevId!)} style={styles.navBtn}>
                <Text style={styles.navText}>← 上一話</Text>
              </Pressable>
            ) : null}
            {reader.nextId ? (
              <Pressable onPress={() => onOpenChapter(reader.nextId!)} style={[styles.navBtn, styles.navBtnAcc]}>
                <Text style={styles.navText}>下一話 →</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : (
      <FlatList
        ref={listRef}
        onScrollBeginDrag={() => { if (autoPlay) setAutoPlay(false); }}
        data={sourcePages}
        keyExtractor={(_, idx) => `${reader.chapterId}-${idx}`}
        initialScrollIndex={Math.max(0, Math.min(sourcePages.length - 1, initialPage - 1))}
        getItemLayout={(_, index) => ({ length: pageHeight, offset: pageHeight * index, index })}
        onViewableItemsChanged={onViewableItemsChanged}
        viewabilityConfig={viewabilityConfig}
        windowSize={5}
        initialNumToRender={2}
        maxToRenderPerBatch={3}
        removeClippedSubviews
        renderItem={({ item }) => <PageImage uri={item} width={width} height={pageHeight} />}
        ListFooterComponent={
          <View style={styles.footer}>
            <View style={styles.footerBtns}>
              {reader.prevId ? (
                <Pressable onPress={() => onOpenChapter(reader.prevId!)} style={styles.navBtn}>
                  <Text style={styles.navText}>← 上一話</Text>
                </Pressable>
              ) : null}
              {reader.nextId ? (
                <Pressable onPress={() => onOpenChapter(reader.nextId!)} style={[styles.navBtn, styles.navBtnAcc]}>
                  <Text style={styles.navText}>下一話 →</Text>
                </Pressable>
              ) : null}
            </View>
            <Text style={styles.footerNote}>九格半 9½ · 站內閱讀</Text>
          </View>
        }
      />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  muted: { color: colors.muted, fontSize: 13 },
  error: { color: colors.danger, fontSize: 13, textAlign: 'center' },
  retryBtn: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 999, backgroundColor: colors.acc },
  retryText: { color: colors.white, fontWeight: '800', fontSize: 12 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
    backgroundColor: colors.bg,
  },
  title: { color: colors.text, fontSize: 14, fontWeight: '800' },
  sub: { color: colors.muted, fontSize: 11, marginTop: 2 },
  dlBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: 'rgba(255,178,62,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255,178,62,0.26)',
  },
  dlText: { color: colors.acc2, fontSize: 11, fontWeight: '800' },
  pageErr: {
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  pageErrText: { color: colors.muted, fontSize: 12 },
  footer: { paddingVertical: 26, paddingHorizontal: 16, alignItems: 'center', gap: 14 },
  footerBtns: { flexDirection: 'row', gap: 10, flexWrap: 'wrap', justifyContent: 'center' },
  navBtn: {
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: colors.line,
  },
  navBtnAcc: { backgroundColor: colors.acc, borderColor: colors.acc },
  navText: { color: colors.text, fontWeight: '700', fontSize: 13 },
  footerNote: { color: colors.muted2, fontSize: 11 },
  pendingCard: {
    width: '100%',
    maxWidth: 460,
    padding: 24,
    borderRadius: 22,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
  },
  pendingKicker: {
    color: colors.acc2,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(255,90,54,0.14)',
    overflow: 'hidden',
  },
  pendingTitle: { color: colors.text, fontSize: 19, fontWeight: '900', marginTop: 14, textAlign: 'center' },
  pendingText: { color: colors.muted, fontSize: 13, lineHeight: 21, marginTop: 8, textAlign: 'center' },
  adultCircle: {
    width: 56,
    height: 56,
    borderRadius: 15,
    backgroundColor: '#ff3b30',
    alignItems: 'center',
    justifyContent: 'center',
  },
  adultCircleText: { color: '#fff', fontSize: 18, fontWeight: '900' },
  autoBar: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: 12, paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: colors.line },
  autoBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line },
  autoBtnOn: { backgroundColor: 'rgba(255,90,54,0.16)', borderColor: 'rgba(255,90,54,0.4)' },
  autoBtnText: { color: colors.text, fontSize: 11, fontWeight: '700' },
  singleWrap: { flex: 1, alignItems: 'center', paddingTop: 10, paddingBottom: 20 },
  singleImageWrap: { flex: 1, justifyContent: 'center' },
  singleBar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10 },
  singleCount: { color: colors.muted, fontSize: 12, fontWeight: '700' },
  disabled: { opacity: 0.4 },
  primaryBtn: {
    marginTop: 18,
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 999,
    backgroundColor: colors.acc,
  },
  primaryText: { color: colors.white, fontWeight: '800', fontSize: 13 },
});
