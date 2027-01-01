const KEY = 'jgb_age';

export type AgeConsent = 'ok' | 'no' | '';

export function getAgeConsent(): AgeConsent {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'ok' || v === 'no' ? v : '';
  } catch {
    return '';
  }
}

export function setAgeConsent(state: AgeConsent): void {
  try {
    if (state) localStorage.setItem(KEY, state);
    else localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
  document.documentElement.dataset.age = state;
}

let pendingHref = '';

function openModal(): void {
  const modal = document.getElementById('ageGateModal');
  if (!modal) return;
  modal.hidden = false;
  document.body.classList.add('age-gate-open');
}

function closeModal(): void {
  const modal = document.getElementById('ageGateModal');
  if (!modal) return;
  modal.hidden = true;
  document.body.classList.remove('age-gate-open');
}

export function initAgeGate(): void {
  document.documentElement.dataset.age = getAgeConsent();
  const modal = document.getElementById('ageGateModal');
  if (!modal) return;
  modal.addEventListener('click', (e) => {
    const target = e.target as HTMLElement | null;
    if (target && target.id === 'ageGateConfirm') {
      setAgeConsent('ok');
      closeModal();
      if (pendingHref) location.href = pendingHref;
    } else if (target && target.id === 'ageGateUnder') {
      setAgeConsent('no');
      closeModal();
    } else if (target === modal) {
      closeModal();
    }
  });
  document.addEventListener('click', (e) => {
    const target = e.target as Element | null;
    const link = target?.closest?.('a[data-adult-link]') as HTMLAnchorElement | null;
    if (!link) return;
    if (getAgeConsent() === 'ok') return;
    e.preventDefault();
    pendingHref = link.getAttribute('href') ?? link.href;
    openModal();
  });
}

/** 供其他頁面（例如設定）重新打開年齡確認 */
export function resetAgeConsent(): void {
  setAgeConsent('');
  pendingHref = '';
  openModal();
}
