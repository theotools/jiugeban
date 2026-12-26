/**
 * 繁簡切換：預設繁體（zh-Hant），一鍵轉簡體（zh-Hans）。
 * UI 文案：用 OpenCC 轉換文字節點；作品名：由 CSS .hant-only / .hans-only 控制。
 */

export type Lang = 'tw' | 'cn';

const STORAGE_KEY = 'jgb_lang';
const originals = new WeakMap<Text, string>();

let converter: ((text: string) => string) | null = null;

async function ensureConverter(): Promise<(text: string) => string> {
  if (converter) return converter;
  const OpenCC = await import('opencc-js');
  const toHans = OpenCC.Converter({ from: 'tw', to: 'cn' });
  converter = (text: string) => toHans(text);
  return converter;
}

export function getLang(): Lang {
  const attr = document.documentElement.dataset.lang;
  if (attr === 'cn' || attr === 'tw') return attr;
  try {
    return localStorage.getItem(STORAGE_KEY) === 'cn' ? 'cn' : 'tw';
  } catch {
    return 'tw';
  }
}

const SKIP_SELECTOR = 'script,style,noscript,code,pre,textarea,[data-no-i18n],[contenteditable]';

function collectTextNodes(root: Node): Text[] {
  const out: Text[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent || !node.nodeValue?.trim()) return NodeFilter.FILTER_REJECT;
      if (parent.closest(SKIP_SELECTOR)) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  let n: Node | null;
  while ((n = walker.nextNode())) out.push(n as Text);
  return out;
}

export async function applyLang(lang: Lang, persist = true): Promise<void> {
  document.documentElement.dataset.lang = lang;
  document.documentElement.lang = lang === 'cn' ? 'zh-Hans' : 'zh-Hant';
  if (persist) {
    try {
      localStorage.setItem(STORAGE_KEY, lang);
    } catch {
      /* ignore */
    }
  }

  if (lang === 'tw') {
    for (const node of collectTextNodes(document.body)) {
      const orig = originals.get(node);
      if (orig !== undefined) node.nodeValue = orig;
    }
  } else {
    const toHans = await ensureConverter();
    for (const node of collectTextNodes(document.body)) {
      const value = node.nodeValue ?? '';
      let orig = originals.get(node);
      if (orig === undefined) {
        orig = value;
        originals.set(node, orig);
      }
      node.nodeValue = toHans(orig);
    }
  }

  // input placeholder（登入/搜尋框提示）
  document.querySelectorAll<HTMLInputElement>('input[placeholder]').forEach((input) => {
    const orig = input.dataset.origPlaceholder ?? input.placeholder;
    input.dataset.origPlaceholder = orig;
    input.placeholder = lang === 'cn' && converter ? converter(orig) : orig;
  });

  const btn = document.getElementById('langBtn');
  if (btn) {
    btn.textContent = lang === 'cn' ? '简' : '繁';
    btn.setAttribute('aria-label', lang === 'cn' ? '切換至繁體中文' : '切換至簡體中文');
    btn.setAttribute('title', lang === 'cn' ? '切換至繁體' : '切換至簡體');
  }

  window.dispatchEvent(new CustomEvent('jgb:lang', { detail: { lang } }));
}

export function initLang(): void {
  const lang = getLang();
  const btn = document.getElementById('langBtn');
  if (btn) {
    btn.addEventListener('click', () => {
      const next: Lang = getLang() === 'cn' ? 'tw' : 'cn';
      void applyLang(next);
    });
  }
  // 初始如果係簡體，等 converter load 完先轉 UI 文案
  if (lang === 'cn') {
    void applyLang('cn', false);
  } else {
    document.documentElement.lang = 'zh-Hant';
  }
  // 其他頁面 script 可以 call window.__jgbApplyLang?.(lang)
}
