import type { TitleStatus } from '../data/types';

export function formatDate(unixSec: number | null | undefined, withTime = false): string {
  if (!unixSec) return '—';
  const d = new Date(unixSec * 1000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  if (!withTime) return `${y}-${m}-${day}`;
  return `${y}-${m}-${day} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function relativeTime(unixSec: number | null | undefined, now = Date.now()): string {
  if (!unixSec) return '—';
  const diff = Math.max(0, Math.floor(now / 1000) - unixSec);
  if (diff < 60) return '剛剛';
  if (diff < 3600) return `${Math.floor(diff / 60)} 分鐘前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小時前`;
  if (diff < 86400 * 30) return `${Math.floor(diff / 86400)} 日前`;
  return formatDate(unixSec);
}

export function compactNumber(n: number): string {
  if (n >= 10000) return `${(n / 10000).toFixed(n >= 100000 ? 0 : 1)} 萬`;
  return String(n);
}

export function statusLabel(status: TitleStatus): string {
  switch (status) {
    case 'ongoing':
      return '連載中';
    case 'completed':
      return '已完結';
    case 'oneshot':
      return '短篇';
    default:
      return '未知';
  }
}

export function statusLabelHans(status: TitleStatus): string {
  switch (status) {
    case 'ongoing':
      return '连载中';
    case 'completed':
      return '已完结';
    case 'oneshot':
      return '短篇';
    default:
      return '未知';
  }
}
