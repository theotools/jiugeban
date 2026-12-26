# AGENTS.md — 九格半 9½ 交接筆記（寫畀 AI agent／新同事）

> 你接手嘅係「九格半」漫畫聚合閱讀站：**Astro 5 靜態前台 + Cloudflare Pages Functions + D1 + R2 + GitHub Actions**。
> 架構照 JUHUI（劇匯）項目經驗重寫；呢份文件係**現況**，唔係願景。改完嘢要跑最低門檻（見下）。
> 全站文案用**繁體書面語**（香港用戶都睇得明），一鍵 OpenCC 轉簡體；唔好加港式口語（嘅／喺／睇）落 UI，除非用戶要求。

---

## ⭐ 接手狀態（handoff 時睇呢段先）

**更新日期：2026-12-26（第一 slice 完成，已部署試用：https://jiugeban.pages.dev）**

已建立／已設定：Cloudflare Pages project `jiugeban`；D1 `jiugeban`（id `79af4ec7-25c1-4350-bed5-b6252d238760`，APAC，已 `migrations apply --remote`）；R2 `jiugeban-images`（lifecycle `img7d`：`img/` 7 日過期）；51 張 L2 圖片已預熱入 R2。
**未做：** `jiugeban.com` 未註冊（build 用 `PUBLIC_SITE=https://jiugeban.pages.dev`）；Cloudflare Access 未設；D1 runtime 未接；GitHub remote 未推。

```text
npm run check       → 0 errors / 0 warnings / 2 hints
npm run build       → 44 pages（約 2.3s；prebuild 會自動產生搜尋索引）
npm run test:smoke  → 7 項通過（library.json 28 部、1,434 話、8 話有內頁）
wrangler pages dev  → /api/health 200；/i/... 圖片 200（第一次回源，第二次 R2 HIT）；壞 key 400
```

**真實資料（來自再漫畫）：** 28 部作品、1,434 話章節；熱門頭 4 部（捉鬼師／北地之龍／BOOKYDOKI／高崎和直原的故事）各抓頭 2 話內頁 → 8 話站內可讀。
`src/data/generated/library.json` 係 sync 產生、commit 入 repo；sync 會保留舊 pages（唔使每次重抓）。

**已實測（唔使重做）：**
- `node scripts/crawl-test.mjs search "海贼王"`、`title ...`、`pages ...` 全部通。
- 瀏覽器（production build via wrangler pages dev）：繁簡切換、搜尋繁簡／英文、閱讀器圖片經 `/i/` 載入、進度熄機再開回復到第 7 頁、收藏、`/me`、`/admin` 篩選同 localStorage override。
- 桌面 1280×900 版面（Edge headless 截圖）；手機 751px 版面（browser tool）。

**接落手最值得做（優先次序）：**
1. **D1 runtime 接線**：`sync --d1` 寫 D1；把作品／閱讀器改由 Function SSR 讀 D1；admin API（Cloudflare Access + `withAuth`）；L0 下架 → D1 hidden + epoch bump + R2 prefix delete + purge + crawl exclusion。
2. **看漫畫 manhuagui L1 adapter**（繁中章節索引；點入跳原站；L2 之後才做）。
3. **部署 Cloudflare**：填 `wrangler.toml` `database_id`、`ACCESS_TEAM`、`ALLOW_EMAILS`；建 R2 bucket；正式 build。
4. **CI／E2E／監控**：Playwright 補返（詳情頁、閱讀器、搜尋、admin）；圖片 403 率、sync 失敗 Telegram 通知。
5. 增長相關：sitemap 分片、IndexNow、分享次數、精選書單、上色 pilot（時間盒 2 日）。

---

## 0. 一分鐘版

```bash
npm install
npm run dev                 # astro dev（冇 Functions；圖片直連原站）
npm run sync                # 再漫畫 → src/data/generated/library.json
npm run crawl:test search "海贼王"
npm run check               # astro check
npm run test:smoke
npm run build               # dist/
npx wrangler pages dev dist --port 8788   # 測 /i/ 同 /api/（先 build）
```

- Node **>= 22.18**；本機 Node 26 建 44 頁正常；如果 build 到幾千頁 OOM，用 `npx node@22 node_modules/astro/astro.js build`。
- 冇 `.env` 都跑得；R2 冇 binding 時 `/i/` 直接回源（BYPASS）。
- 改完最低門檻：`npm run check && npm run test:smoke && npm run build`。
- 改完 sync／adapter 一定要跑一次真 sync（或 `crawl:test`），再 build。

---

## 1. 目錄／檔案責任

| 想改 | 改邊度 |
|---|---|
| 品牌、網域、email | `src/lib/site.ts`（另外 `astro.config.mjs` 個 `PUBLIC_SITE`、`public/robots.txt`、`wrangler.toml`） |
| 主色／版面 | `src/styles/global.css` `:root` 變數（`--acc` 朱紅、`--paper` 暖紙、`--bg` 深墨） |
| Header／手機 Dock | `src/components/Header.astro`、`MobileDock.astro` |
| 卡片／封面 | `src/components/MangaCard.astro`、`Cover.astro` |
| SEO head | `src/layouts/Base.astro`；每頁 JSON-LD 喺各自 page |
| Adapter | `scripts/adapters/zaimanhua.mjs`、HTTP 共用 `scripts/lib/http.mjs` |
| Sync 流程 | `scripts/sync.mjs` |
| 搜尋索引 | `scripts/build-index.mjs`（→ `public/lib/idx/`） |
| 書架／進度 | `src/lib/store.ts`（localStorage keys：`jgb_books`、`jgb_history`、`jgb_lang`） |
| 圖片代理 | `functions/i/[[path]].ts` |
| D1 schema | `migrations/0001_init.sql`（已寫未接 runtime） |
| Admin | `src/pages/admin.astro`（現時 localStorage 預覽） |

---

## 2. 資料流（睇錯就會改錯地方）

```text
再漫畫 API ──sync.mjs──▶ src/data/generated/library.json ──build-index.mjs──▶ public/lib/idx/{hash}/search-N.json + meta.json
                                   │
                                   ▼ import.meta.glob（src/data/library.ts；冇檔就用 seed.ts）
                              Astro 靜態頁（首頁、/rank、/manga/[slug]、/read/[id]）
                                   │
讀者瀏覽器 ── localStorage（store.ts）── 書架／進度
         └── /i/zaimanhua/{key}/{comicId}/{chapterId}/{idx}（production）──▶ Pages Function ──▶ R2 hit 即出 / miss 回源 → 寫 R2
```

- `Title` / `Chapter` / `PageRef` / `SearchRow` 型別喺 `src/data/types.ts`；`library.ts` 嘅 `pageImageSrc`：dev 或 `PUBLIC_IMG_MODE=origin` 用原站 URL，production 用 `/i/...`。
- **只有 `chapter.pages.length > 0` 嘅章節先有 `/read/[id]` 靜態頁**；其餘章節直接外連 `sourceUrl`（L1）。`readerChapters` 只包含有 pages 嘅章節。
- 章節 `id` = `${title.id}-${sourceChapterId}`（e.g. `zmh-67387-134293`）；`title.id` = `zmh-${comicId}`；`slug` = `comic_py`。
- 搜尋索引行格式（`SearchRow`）：`[id, slug, titleHant, titleHans, aliases, authorHant, authorHans, tags, status, hot, cover, latest, keys]`；改格式要兩邊（`library.ts searchRows()`、`build-index.mjs`、`search.astro`）一齊改。
- 搜尋 meta 一定要 `cache: 'no-store'`、`_headers` 要 detach（見下）。

---

## 3. 再漫畫 adapter 實測情報（2026-12-26）

| 用途 | Endpoint | 備註 |
|---|---|---|
| 搜尋 | `GET https://v4api.zaimanhua.com/app/v1/search/index?keyword={q}&source=0&page=1&size=20` | 免登入；主題日漫關鍵字排序唔一定第一 |
| 詳情＋章節 | `GET https://v4api.zaimanhua.com/api/v1/comic1/comic/detail?comic_py={slug}` | header `Platform: pc`；`data.comicInfo.chapterList[].data[]` |
| 章節內頁 | `GET https://www.zaimanhua.com/view/{comicPy}/{comicId}/{chapterId}` | HTML 內 `window.__NUXT__`：`page_url:["https:\u002F\u002Fimages...?...&t=..."]` |
| 圖片 | `https://images.zaimanhua.com/img/chapterpic%2F...jpg?sign=...&t=...` | 無 Referer 都 200；照帶 Referer + Chrome UA；保留 `%2F` |
| Discovery | `/rank`、首頁、`/category/...html` | 抽 `/info/{slug}.html` 或 `/details/{name}/{slug}.html` 嘅 slug |

- 每域排隊、併發 1、間隔 1200ms ± 400ms；`v4api.zaimanhua.com` 同 `www.zaimanhua.com` 分開 host 計。
- 403 → `SourceError('HTTP_403')`，唔 retry；429/5xx/網絡 → 指數退避最多 3 次；HTML 含「验证/人机」→ `BLOCKED`，退避 10 分鐘（見 `http.mjs`；如果 sync 卡住 10 分鐘，可能係呢個）。
- 章節 `chapter_order` 由 1 到 N；detail 回傳係倒序（最新先），adapter 已 sort 升序。
- `page_url` 解析：`html.match(/page_url:\s*(\[[^\]]*\])/s)` → `JSON.parse(m[1])`；`expiresAt` 由第一個 URL 嘅 `t` 拎。
- 手冊 v1.0 話 `/search?keyword=` 同 `chapterInfo` 喺 NUXT 係舊版；而家係 API 化 + chapter 頁 NUXT。詳見 README。

---

## 4. 必踩嘅坑（JUHUI 經驗 + 本項目新增）

### 4.1 Cloudflare Pages

- `public/_routes.json` **必須係純 JSON，唔可以有 `#` 註解**（放咗註解會 `Could not validate _routes.json ... SyntaxError`）。只 include `["/i","/i/*","/api/*"]`；**唔好加 `/*`**（成個靜態站會經 Function，慢又燒額度）；規則唔可以重疊。
- Function 檔案路徑 = URL 路徑；catch-all 要資料夾 + `[[path]].ts`（`functions/i/[[path]].ts` 中 `/i` 同 `/i/...`）。`functions/i.ts` 只中 `/i`。
- `astro dev` 唔跑 Functions → 本機 dev 閱讀器直接用原站 URL（`pageImageSrc` 判斷 `import.meta.env.DEV`）。
- 靜態 build 嘅閱讀器圖片係 `/i/...`；要測 Function 一定要 build 完再 `wrangler pages dev dist`（唔係 `astro preview`）。
- `_headers` 後蓋前；重複 header 會 comma-merge。要覆寫 Cache-Control 用 `! Cache-Control` detach（見 `public/_headers`）。
- `wrangler.toml` `database_id` 已填真 `jiugeban` D1 id；改 D1／R2 綁定前先 `wrangler d1 list` / `wrangler r2 bucket list` 對一次。部署指令（試用期）：`$env:PUBLIC_SITE='https://jiugeban.pages.dev'; npm run build; npx wrangler pages deploy dist --project-name=jiugeban --branch=main`。
- `throw new Response()` 喺 Pages Functions 唔會自動變 response；將來寫 admin API 一定要包 `withAuth`（參考 JUHUI `functions/api/admin/_auth.ts`，需要 `jose`）。

### 4.2 繁簡／文字

- 作品名一律出兩個 span：`<span class="hant-only">…</span><span class="hans-only">…</span>`，外層加 `data-no-i18n`，由 CSS 切換。**唔好**畀 OpenCC 動態轉作品名（會同 CSS 打架／重複轉換）。
- UI 文案係靜態繁體；`src/lib/zh.ts` 會 walk text nodes 轉做簡體（`data-no-i18n`、`script/style/code/pre/textarea/[contenteditable]` 會跳過）。JS 動態產生嘅文字（例如搜尋狀態、錯誤框）唔會自動轉；要自己跟 `getLang()` 出兩套字（見 `search.astro` 嘅 `L(tw, cn)`）。
- `initLang()` 會綁 `#langBtn`；reader 頁自己都有 `#langBtn`（因為 Base 個 header 喺 reader 頁隱藏）。Base 嘅 script 喺每頁都會執行 `initLang()`，所以 reader 頁面按鈕都 work。
- 標題／作者／描述只存繁＋簡兩套（`title`/`titleHans`、`author`/`authorHans`、`description`/`descriptionHans`）；`latestChapter` 只存繁（暫時夠用）。
- `usingRealData`：library.ts 用 `import.meta.glob('./generated/library.json', { eager: true, import: 'default' })`，冇檔自動 fallback seed。

### 4.3 閱讀器（store 教訓）

- `HistoryEntry.id` 係 **title id**（`zmh-67387`），`HistoryEntry.chapterId` 係 **chapter id**（`zmh-67387-134293`）。`updateHistoryProgress(id, …)` 同 `readHistory().find(...)` 一定要用 `chapterId` 對！之前用咗 `h.id`，搞到進度永遠卡第 1 頁（已修，見 store.ts）。
- 進度儲存有 trailing timer（800ms）＋ `pagehide`／`visibilitychange`；快速滾動停低都唔會漏。
- 重開同一章會自動 scroll 返上次頁（`requestAnimationFrame` + 暫時 `scrollBehavior:auto`），再 toast。改動時保持呢個行為。
- 讀者圖片失敗：第一次自動加 `?retry=timestamp` 重試；第二次顯示錯誤框（重試／前往原站）。`/i/` proxy 回源失敗回 502 + `Retry-After`。
- 閱讀器頁 `<article class="reader-main">` 唔好成塊 `data-no-i18n`；只喺標題 span 外面加，否則簡體模式啲按鈕唔會轉。

### 4.4 圖片代理 `/i/`

- 路由 5 段：`/i/zaimanhua/{key}/{comicId}/{chapterId}/{idx}`；validation：source 只准 `zaimanhua`、key `[a-zA-Z0-9_-]{1,80}`、id 純數字、idx 0–500。host 白名單只准 `*.zaimanhua.com`（防 SSRF）。
- R2 key：`img/{source}/{key}/{comicId}/{chapterId}/{idx}-{epoch}.webp`（內容可能係 JPEG；content-type 由 R2 httpMetadata 記住；唔好靠 key 副檔名）。`v` query 或 `env.IMG_EPOCH` 改 epoch。
- `page_url` 簽名 TTL 短：R2 存 **bytes**，唔可以存 origin URL 當永久；cache miss 才回源抓 chapter 拎新 URL。
- 本機 wrangler pages dev 第一次 840ms、第二次 24ms（R2 HIT）；回傳 header `X-JGB-Cache: HIT|MISS|BYPASS`。
- 未做：並發限制、403 rate metrics、WebP 轉檔、R2 lifecycle 自動設定、DMCA purge endpoint（下一步）。

### 4.5 Build／檢查

- `npm run check` 有時會報 `HTMLSelectElement` generic `closest<HTMLSelectElement>` 同 workers-types 衝突 → 用 `as HTMLSelectElement | null`，唔好傳 generic。
- `public/lib/idx/` 係生成檔（gitignore）；`predev`/`prebuild` 會自動跑 `build-index.mjs`。如果改咗 library.json 但冇重新 index，搜尋結果會同頁面唔同步。
- 加新 page 記得 `astro.config.mjs` 個 sitemap filter（search/me/admin/dmca 唔入 sitemap；`/read/*` 都唔入）。
- `scripts/smoke.mjs` 嘅 `test()` 係 async（記得 `await test(...)`）。
- Playwright 未裝；如果要加，用 `npx playwright install chromium`，唔好一次過貼超過 3 張截圖入對話。

---

## 5. 下一步設計（畀接手嘅你）

### 5.1 D1 runtime（下一個 slice 嘅骨架）

1. `scripts/sync.mjs` 加 `--d1`：用 `wrangler d1 execute jiugeban --remote --file=...` 或者 D1 REST API 寫 `source/title/chapter`；`pages` upsert 去 `chapter.has_pages/page_count/expires_at` 同 `page_cache`。
2. `functions/manga/[slug].ts`、`functions/read/[id].ts`：Function SSR 由 D1 讀；或者保留靜態熱門、長尾用 Function（同 JUHUI `functions/watch/[slug].ts` 靜態 shell + replace `<main>` 模式）。
3. Admin API：`functions/api/admin/_auth.ts`（抄 JUHUI `withAuth`）、`titles.ts`（GET list / PATCH mode）、`takedown.ts`（POST → set `hidden=1, mode='L0', epoch=epoch+1`、insert takedown + audit_log、`waitUntil` 刪 R2 prefix `img/zaimanhua/{key}/`、purge CF cache、觸發 deploy hook）；admin 頁改為 fetch API，失敗 fallback localStorage。
4. Crawler 排除：sync 讀 D1 或 library hidden／takedown flag，唔好自動升返 L2。
5. Takedown 完成標準：5 分鐘內作品頁 410、搜尋唔見、R2 前綴清空、`purge_verified_at` 寫入。

### 5.2 看漫畫 adapter（L1）

- `https://www.manhuagui.com/comic/{comicId}/`、`/comic/{comicId}/{chapterId}.html`、`tw.manhuagui.com` 繁中 metadata；先只抓 title + chapter list，L1 外連；每域 1.2s；Playwright 只喺必要時用。
- 注意 `m.manhuagui.com` 唔同結構；slug 會變，key 只用 `comicId + chapterId`。

### 5.3 部署檢查表

- [ ] 註冊 `jiugeban.com`（Cloudflare Registrar）＋ lock 社交 handle（TG 用 `@jiugeban_com` 等，`@jiugeban` 已有人用）
- [ ] CNIPA 第 9／41／42 類、香港 IPD、台灣 TIPO 商標檢索
- [ ] `wrangler login` → `npm run db:create` → 填 `database_id` → `db:migrate:remote`
- [ ] 建 R2 bucket `jiugeban-images` + 7 日 lifecycle
- [ ] 設 `ACCESS_TEAM`、`ALLOW_EMAILS`；Cloudflare Access 保護 `/admin`（正式版）
- [ ] `npm run build && npm run deploy`
- [ ] 綁自訂網域；用大陸／港／台節點測速；sitemap 提交 Google、Bing、Baidu
- [ ] 由 production IP 跑一次 `crawl:test`（data center IP 可能同屋企 IP 唔同）
- [ ] Telegram 頻道 + 新話通知（sync script 可加 bot push）

---

## 6. 設計／文案慣例

- 品牌：**九格半 9½**；tagline：一頁九格半，故事看不完。
- 顏色：`--acc #ff5a36`（朱紅）、`--acc-2 #ffb23e`（琥珀）、`--paper #f4efe4`、`--bg #0b0b0e`。標題 font `--font-display`（宋／襯線）；正文 system sans。
- 卡片封面 3:4、grid 最小 154px（mobile 118px）；手機底部 dock 4 格（首頁／排行／搜尋／書架）。
- 文案：繁體書面語；「話」唔用「章」講漫畫章節（跟用戶習慣：第 X 話）；廣告位 placeholder 用 `.ad-slot`／`AdSlot.astro`（`home-mid`、`reader-top`、`reader-mid`、`reader-bottom`）。
- 唔好做（上線前）：L3 全存、全站上色、帳號系統、VIP、原生 App、ICP／大陸主機、Postgres／Meilisearch／Redis／Fastify／VPS。
