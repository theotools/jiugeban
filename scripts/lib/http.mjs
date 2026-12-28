/**
 * 共用 HTTP 客戶端：每域併發 1、間隔 1200ms ± 400ms 抖動、指數退避 3 次、403/驗證偵測。
 * 所有 adapter 共用，adapter 只負責資料、唔負責寫 DB。
 */

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export class SourceError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {{ source?: string, status?: number, url?: string, retryable?: boolean, cause?: unknown }} [meta]
   */
  constructor(code, message, meta = {}) {
    super(message);
    this.name = 'SourceError';
    this.code = code;
    this.source = meta.source ?? 'unknown';
    this.status = meta.status;
    this.url = meta.url;
    this.retryable = meta.retryable ?? false;
    if (meta.cause) this.cause = meta.cause;
  }
}

/** @param {number} ms */
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function createHttpClient({
  source = 'unknown',
  minDelayMs = 1200,
  jitterMs = 400,
  retries = 3,
  timeoutMs = 25000,
  log = () => {},
} = {}) {
  /** @type {Map<string, Promise<void>>} */
  const chains = new Map();
  /** @type {Map<string, number>} */
  const lastStart = new Map();
  const stats = { requests: 0, retries: 0, errors: 0, byHost: /** @type {Record<string, number>} */ ({}) };

  /**
   * 同一 host 排隊；兩次 request 開始時間相隔 minDelay ± jitter。
   * @template T
   * @param {string} host
   * @param {() => Promise<T>} fn
   * @returns {Promise<T>}
   */
  async function schedule(host, fn) {
    const prev = chains.get(host) ?? Promise.resolve();
    /** @type {() => void} */
    let release = () => {};
    const gate = new Promise((resolve) => {
      release = () => resolve();
    });
    const tail = prev.then(() => gate);
    chains.set(host, tail);
    await prev;
    try {
      const prevStart = lastStart.get(host) ?? 0;
      const gap = minDelayMs + (Math.random() * 2 - 1) * jitterMs;
      const wait = Math.max(0, prevStart + gap - Date.now());
      if (wait > 0) await sleep(wait);
      lastStart.set(host, Date.now());
      return await fn();
    } finally {
      release();
    }
  }

  /**
   * @param {string} url
   * @param {{ referer?: string, headers?: Record<string, string>, accept?: string, retries?: number, method?: string, body?: string }} [opts]
   * @returns {Promise<{ res: Response, text: string }>}
   */
  async function request(url, opts = {}) {
    const u = new URL(url);
    const host = u.host;
    const accept = opts.accept ?? 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8';
    const maxRetries = opts.retries ?? retries;
    const method = opts.method ?? 'GET';

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const res = await schedule(host, () => {
          stats.requests += 1;
          stats.byHost[host] = (stats.byHost[host] ?? 0) + 1;
          return fetch(url, {
            method,
            ...(opts.body !== undefined ? { body: opts.body } : {}),
            redirect: 'follow',
            signal: AbortSignal.timeout(timeoutMs),
            headers: {
              'User-Agent': UA,
              Accept: accept,
              'Accept-Language': 'zh-TW,zh;q=0.9,en;q=0.6',
              Referer: opts.referer ?? `${u.protocol}//${u.host}/`,
              ...(opts.headers ?? {}),
            },
          });
        });
        if (res.status === 403 || res.status === 401) {
          throw new SourceError('HTTP_403', `${source}: ${res.status} ${url}`, {
            source,
            status: res.status,
            url,
            retryable: false,
          });
        }
        if (res.status === 404 || res.status === 410) {
          throw new SourceError('HTTP_404', `${source}: ${res.status} ${url}`, {
            source,
            status: res.status,
            url,
            retryable: false,
          });
        }
        if (res.status === 429 || res.status >= 500) {
          throw new SourceError('HTTP_RETRYABLE', `${source}: ${res.status} ${url}`, {
            source,
            status: res.status,
            url,
            retryable: true,
          });
        }
        if (!res.ok) {
          throw new SourceError('HTTP_ERROR', `${source}: ${res.status} ${url}`, {
            source,
            status: res.status,
            url,
            retryable: false,
          });
        }
        const text = await res.text();
        if (/人机验证|安全验证|请输入验证码|验证码/.test(text) && !/page_url/.test(text)) {
          throw new SourceError('BLOCKED', `${source}: anti-bot/verification page (${url})`, {
            source,
            url,
            retryable: true,
          });
        }
        return { res, text };
      } catch (err) {
        const e =
          err instanceof SourceError
            ? err
            : new SourceError('NETWORK', `${source}: ${err instanceof Error ? err.message : String(err)}`, {
                source,
                url,
                retryable: true,
                cause: err,
              });
        if (!e.retryable || attempt >= maxRetries) {
          stats.errors += 1;
          throw e;
        }
        stats.retries += 1;
        const backoff = e.code === 'BLOCKED' ? 10 * 60 * 1000 : 1500 * 2 ** attempt;
        log(`  ↻ ${e.code} ${url} — 退避 ${Math.round(backoff / 1000)}s（第 ${attempt + 1}/${maxRetries} 次）`);
        // 簡短 backoff：300ms 級，唔好阻住 sync；人機頁先用 10 分鐘
        await sleep(backoff > 60000 ? backoff : Math.min(backoff, 1500 * 2 ** attempt));
      }
    }
    // unreachable
    throw new SourceError('UNKNOWN', `${source}: exhausted retries ${url}`, { source, url });
  }

  return {
    stats,
    /**
     * @param {string} url
     * @param {{ referer?: string, headers?: Record<string, string>, retries?: number }} [opts]
     */
    async getText(url, opts = {}) {
      const { text } = await request(url, opts);
      return text;
    },
    /**
     * @param {string} url
     * @param {string} body
     * @param {{ referer?: string, headers?: Record<string, string>, retries?: number }} [opts]
     */
    async postText(url, body, opts = {}) {
      const { text } = await request(url, {
        ...opts,
        method: 'POST',
        body,
        headers: { 'Content-Type': 'application/json', ...(opts.headers ?? {}) },
      });
      return text;
    },
    /**
     * @param {string} url
     * @param {unknown} body
     * @param {{ referer?: string, headers?: Record<string, string>, retries?: number }} [opts]
     */
    async postJson(url, body, opts = {}) {
      const text = await this.postText(url, typeof body === 'string' ? body : JSON.stringify(body), {
        ...opts,
        headers: { Accept: 'application/json, text/plain, */*', ...(opts.headers ?? {}) },
      });
      try {
        return JSON.parse(text);
      } catch (err) {
        throw new SourceError('BAD_JSON', `${source}: invalid JSON from ${url}`, { source, url, cause: err });
      }
    },
    /**
     * @param {string} url
     * @param {{ referer?: string, headers?: Record<string, string>, retries?: number }} [opts]
     */
    async getJson(url, opts = {}) {
      const { res, text } = await request(url, {
        ...opts,
        accept: 'application/json, text/plain, */*',
        headers: { Accept: 'application/json, text/plain, */*', ...(opts.headers ?? {}) },
      });
      try {
        return JSON.parse(text);
      } catch (err) {
        throw new SourceError('BAD_JSON', `${source}: invalid JSON from ${url}`, {
          source,
          url,
          status: res.status,
          cause: err,
        });
      }
    },
  };
}
