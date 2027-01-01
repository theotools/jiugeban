import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

import type { DailyState, MobileState } from './types';

const STATE_KEY = 'jgb_mobile_state_v1';
const TOKEN_KEY = 'jgb_mobile_token';
const USER_KEY = 'jgb_mobile_user_v1';
const GUEST_KEY = 'jgb_mobile_guest_v1';
const REV_KEY = 'jgb_mobile_rev_v1';
const AGE_KEY = 'jgb_mobile_age_v1';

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

export async function loadGuestState(): Promise<MobileState | null> {
  try {
    const raw = await AsyncStorage.getItem(GUEST_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<MobileState>;
    return {
      books: Array.isArray(parsed.books) ? parsed.books : [],
      history: Array.isArray(parsed.history) ? parsed.history : [],
      daily: { ...emptyDaily(), ...(parsed.daily ?? {}) },
    };
  } catch {
    return null;
  }
}

export async function saveGuestState(state: MobileState): Promise<void> {
  try {
    await AsyncStorage.setItem(GUEST_KEY, JSON.stringify(state));
  } catch {
    /* ignore */
  }
}

export async function loadRev(): Promise<number> {
  try {
    const n = Number(await AsyncStorage.getItem(REV_KEY));
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  } catch {
    return 0;
  }
}

export async function saveRev(rev: number): Promise<void> {
  try {
    await AsyncStorage.setItem(REV_KEY, String(Math.max(0, Math.floor(rev))));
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

export type AgeConsent = 'ok' | 'no' | '';

export async function loadAgeConsent(): Promise<AgeConsent> {
  try {
    const v = await AsyncStorage.getItem(AGE_KEY);
    return v === 'ok' || v === 'no' ? v : '';
  } catch {
    return '';
  }
}

export async function saveAgeConsent(v: AgeConsent): Promise<void> {
  try {
    if (v) await AsyncStorage.setItem(AGE_KEY, v);
    else await AsyncStorage.removeItem(AGE_KEY);
  } catch {
    /* ignore */
  }
}
