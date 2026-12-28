import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

import type { DailyState, MobileState } from './types';

const STATE_KEY = 'jgb_mobile_state_v1';
const TOKEN_KEY = 'jgb_mobile_token';
const USER_KEY = 'jgb_mobile_user_v1';

export function emptyDaily(): DailyState {
  return {
    lastCheckIn: '',
    streak: 0,
    coins: 0,
    lastSpin: '',
    totalSpins: 0,
    tickets: 0,
    skins: 0,
    badges: 0,
    rewardedChapters: [],
  };
}

export function emptyState(): MobileState {
  return { books: [], history: [], daily: emptyDaily() };
}

export async function loadState(): Promise<MobileState> {
  try {
    const raw = await AsyncStorage.getItem(STATE_KEY);
    if (!raw) return emptyState();
    const parsed = JSON.parse(raw) as Partial<MobileState>;
    return {
      books: Array.isArray(parsed.books) ? parsed.books : [],
      history: Array.isArray(parsed.history) ? parsed.history : [],
      daily: { ...emptyDaily(), ...(parsed.daily ?? {}) },
    };
  } catch {
    return emptyState();
  }
}

export async function saveState(state: MobileState): Promise<void> {
  try {
    await AsyncStorage.setItem(STATE_KEY, JSON.stringify(state));
  } catch {
    /* ignore */
  }
}

export async function loadCachedUser(): Promise<import('./types').AccountUser | null> {
  try {
    const raw = await AsyncStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as import('./types').AccountUser) : null;
  } catch {
    return null;
  }
}

export async function saveCachedUser(user: import('./types').AccountUser | null): Promise<void> {
  try {
    if (user) await AsyncStorage.setItem(USER_KEY, JSON.stringify(user));
    else await AsyncStorage.removeItem(USER_KEY);
  } catch {
    /* ignore */
  }
}

export async function loadToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(TOKEN_KEY);
  } catch {
    try {
      return await AsyncStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  }
}

export async function saveToken(token: string | null): Promise<void> {
  try {
    if (token) await SecureStore.setItemAsync(TOKEN_KEY, token);
    else await SecureStore.deleteItemAsync(TOKEN_KEY);
  } catch {
    try {
      if (token) await AsyncStorage.setItem(TOKEN_KEY, token);
      else await AsyncStorage.removeItem(TOKEN_KEY);
    } catch {
      /* ignore */
    }
  }
}
