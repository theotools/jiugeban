/** 每日簽到、抽獎、閱讀成就（localStorage；跨裝置同步留待帳號系統） */

export interface DailyState {
  lastCheckIn: string;
  streak: number;
  coins: number;
  lastSpin: string;
  totalSpins: number;
  tickets: number;
  skins: number;
  badges: number;
  rewardedChapters: string[];
}

export interface SpinReward {
  id: string;
  label: string;
  icon: string;
  coins?: number;
  ticket?: number;
  skin?: number;
  badge?: number;
}

const DAILY_KEY = 'jgb_daily_v2';

export function dateKey(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function yesterdayKey(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return dateKey(d);
}

function defaults(): DailyState {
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

export function getDaily(): DailyState {
  try {
    const raw = localStorage.getItem(DAILY_KEY);
    if (!raw) return defaults();
    const parsed = JSON.parse(raw) as Partial<DailyState>;
    return {
      ...defaults(),
      ...parsed,
      rewardedChapters: Array.isArray(parsed.rewardedChapters) ? parsed.rewardedChapters.slice(-500) : [],
    };
  } catch {
    return defaults();
  }
}

function save(state: DailyState): void {
  try {
    localStorage.setItem(DAILY_KEY, JSON.stringify(state));
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new CustomEvent('jgb:daily'));
}

export function dailySummary(state = getDaily()) {
  const today = dateKey();
  return {
    state,
    level: Math.floor(state.rewardedChapters.length / 5) + 1,
    chaptersRead: state.rewardedChapters.length,
    checkedToday: state.lastCheckIn === today,
    spunToday: state.lastSpin === today,
  };
}

export function checkInDaily(): { already: boolean; streak: number; reward: number; state: DailyState } {
  const state = getDaily();
  const today = dateKey();
  if (state.lastCheckIn === today) {
    return { already: true, streak: state.streak, reward: 0, state };
  }
  state.streak = state.lastCheckIn === yesterdayKey() ? state.streak + 1 : 1;
  const reward = 10 + Math.min(state.streak, 7) * 2;
  state.coins += reward;
  state.lastCheckIn = today;
  save(state);
  return { already: false, streak: state.streak, reward, state };
}

const REWARDS: Array<SpinReward & { weight: number }> = [
  { id: 'c20', label: '20 金幣', icon: '🪙', coins: 20, weight: 34 },
  { id: 'c50', label: '50 金幣', icon: '💰', coins: 50, weight: 20 },
  { id: 'ticket', label: '免廣告券 ×1', icon: '🎫', ticket: 1, weight: 22 },
  { id: 'skin', label: '書籤皮膚 ×1', icon: '🎨', skin: 1, weight: 15 },
  { id: 'c100', label: '100 金幣', icon: '💎', coins: 100, weight: 7 },
  { id: 'badge', label: '稀有徽章 ×1', icon: '🏆', badge: 1, weight: 2 },
];

export function spinDaily(): { already: boolean; reward: SpinReward | null; state: DailyState } {
  const state = getDaily();
  const today = dateKey();
  if (state.lastSpin === today) return { already: true, reward: null, state };
  const total = REWARDS.reduce((n, r) => n + r.weight, 0);
  let roll = Math.random() * total;
  let picked = REWARDS[0]!;
  for (const r of REWARDS) {
    roll -= r.weight;
    if (roll <= 0) {
      picked = r;
      break;
    }
  }
  if (picked.coins) state.coins += picked.coins;
  if (picked.ticket) state.tickets += picked.ticket;
  if (picked.skin) state.skins += picked.skin;
  if (picked.badge) state.badges += picked.badge;
  state.lastSpin = today;
  state.totalSpins += 1;
  save(state);
  const { weight: _w, ...reward } = picked;
  return { already: false, reward, state };
}

/** 每章首次開啟獎勵（+5 金幣），同一章只獎一次 */
export function rewardChapter(chapterId: string): { awarded: boolean; coins: number; state: DailyState } {
  const state = getDaily();
  if (!chapterId || state.rewardedChapters.includes(chapterId)) return { awarded: false, coins: 0, state };
  state.rewardedChapters.push(chapterId);
  state.coins += 5;
  save(state);
  return { awarded: true, coins: 5, state };
}
