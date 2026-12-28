import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';

import { assetUrl } from './api';
import type { ReaderData } from './types';

const OFFLINE_KEY = 'jgb_mobile_offline_v1';

export interface OfflineChapter extends ReaderData {
  localPages: string[];
  downloadedAt: number;
}

type OfflineMap = Record<string, OfflineChapter>;

async function readMap(): Promise<OfflineMap> {
  try {
    const raw = await AsyncStorage.getItem(OFFLINE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as OfflineMap;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

async function writeMap(map: OfflineMap): Promise<void> {
  try {
    await AsyncStorage.setItem(OFFLINE_KEY, JSON.stringify(map));
  } catch {
    /* ignore */
  }
}

export async function getOfflineChapter(chapterId: string): Promise<OfflineChapter | null> {
  const map = await readMap();
  const item = map[chapterId];
  if (!item || !Array.isArray(item.localPages) || item.localPages.length === 0) return null;
  for (const uri of item.localPages.slice(0, 2)) {
    try {
      const info = await FileSystem.getInfoAsync(uri);
      if (!info.exists) return null;
    } catch {
      return null;
    }
  }
  return item;
}

export async function listOfflineChapters(): Promise<OfflineChapter[]> {
  const map = await readMap();
  return Object.values(map).sort((a, b) => b.downloadedAt - a.downloadedAt);
}

export async function downloadChapter(
  data: ReaderData,
  onProgress?: (done: number, total: number) => void,
): Promise<OfflineChapter> {
  if (!data.pages.length) throw new Error('本章未有圖片可下載');
  const baseDir = `${FileSystem.documentDirectory ?? FileSystem.cacheDirectory ?? ''}jgb-offline/${encodeURIComponent(data.chapterId)}/`;
  await FileSystem.makeDirectoryAsync(baseDir, { intermediates: true }).catch(() => {});
  const localPages: string[] = [];
  for (let i = 0; i < data.pages.length; i++) {
    const src = assetUrl(data.pages[i]!);
    const dest = `${baseDir}${String(i).padStart(4, '0')}.jpg`;
    const info = await FileSystem.getInfoAsync(dest).catch(() => ({ exists: false } as { exists: boolean }));
    if (!info.exists) {
      const res = await FileSystem.downloadAsync(src, dest);
      if (res.status && res.status >= 400) throw new Error(`第 ${i + 1} 頁下載失敗（${res.status}）`);
    }
    localPages.push(dest);
    onProgress?.(i + 1, data.pages.length);
  }
  const offline: OfflineChapter = {
    ...data,
    pages: data.pages,
    localPages,
    downloadedAt: Date.now(),
  };
  const map = await readMap();
  map[data.chapterId] = offline;
  await writeMap(map);
  return offline;
}

export async function removeOfflineChapter(chapterId: string): Promise<void> {
  const map = await readMap();
  const item = map[chapterId];
  if (!item) return;
  const dir = `${FileSystem.documentDirectory ?? FileSystem.cacheDirectory ?? ''}jgb-offline/${encodeURIComponent(chapterId)}/`;
  await FileSystem.deleteAsync(dir, { idempotent: true }).catch(() => {});
  delete map[chapterId];
  await writeMap(map);
}
