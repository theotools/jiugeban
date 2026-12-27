# AGENTS.md — 九格半 9½ 交接筆記（寫畀 AI agent／新同事）

> 你接手嘅係「九格半」漫畫聚合閱讀站：**Astro 5 靜態前台 + Cloudflare Pages Functions + D1 + R2 + GitHub Actions**。
> 架構照 JUHUI（劇匯）項目經驗重寫；呢份文件係**現況**，唔係願景。改完嘢要跑最低門檻（見下）。
> 全站文案用**繁體書面語**（香港用戶都睇得明），一鍵 OpenCC 轉簡體；唔好加港式口語（嘅／喺／睇）落 UI，除非用戶要求。

---

## ⭐ 接手狀態（handoff 時睇呢段先）

**更新日期：2026-12-28（第三 slice：加入 8comic L1；已部署試用：https://jiugeban.pages.dev）**

已建立／已設定：Cloudflare Pages project `jiugeban`；D1 `jiugeban`（id `79af4ec7-25c1-4350-bed5-b6252d238760`，APAC，已 `migrations apply --remote`）；R2 `jiugeban-images`（lifecycle `img7d`：`img/` 7 日過期）。
**R2 內容：** 559 張 L2 圖已預熱（再漫畫 51 + 拷貝 508）；拷貝 12 個章節 page list 已上傳 `pages/copymanga/...`。
**未做：** `jiugeban.com` 未註冊（build 用 `PUBLIC_SITE=https://jiugeban.pages.dev`）；Cloudflare Access 未設；D1 runtime 未接；GitHub remote 未推；manhuagui 未接（我們網絡 timeout）。

```text
npm run check       → 0 errors / 0 warnings / 1 hint
npm run build       → 188 pages（約 5.0s；prebuild = build-library + build-index）
npm run test:smoke  → 9 項通過（160 部 canonical、27,553 章節 id、455 個 alt 線路、20 個站內版本）
production 實測      → /api/health 200；zaimanhua /i/ 200；copymanga /i/ 200（R2 page list → CDN；MISS 1.2–2s、HIT ~1s）
```

**真實資料（4 個來源）：**
- **拷貝漫畫**（API v3，total 57,095）：60 部、10,854 話；6 部 12 話 L2；主頁、排行榜、搜尋、詳情、章節、AES 內頁全通。
- **Mangabz**（繁中 L1）：40 部、9,928 話；章節外連 `mangabz.com/m{id}/`。
- **8comic 無限動漫**（繁中 L1）：36 部、5,339 話；章節外連 `articles.onemoreplace.tw/online/new-{comicId}.html?ch={ch}`。
- **再漫畫**（API，已接）：28 部、1,434 話；4 部 8 話 L2。
- `build-library.mjs` 保守合併 → 160 部 canonical；4 部跨源合併：一拳超人、入間同學入魔了、古見同學有交流障礙症、碧藍之海（拷貝 primary + Mangabz／8comic alt；455 個 alt 線路）。
- `src/data/generated/sources/*.json` 係各 source 原始資料；`src/data/generated/library.json` 係合併後 canonical（兩者都 commit）。

**已實測（唔使重做）：**
- zaimanhua：`crawl-test` search / title / pages 全通。
- copymanga：Node adapter 直打 API 成功（`getTitle('haizeiwang')` 407 話、`getPages` AES 解密）；production 瀏覽器閱讀器「魔都精兵的奴隸 第01話」61 頁正常載入、進度 p16/61、搜尋「我独自升级」→ 我獨自升級；「one punch man」→ 一拳超人（alias）。
- 合併作品「一拳超人」production 標題頁：線路 pill（拷貝本站 + Mangabz ↗）、882 章節、198 個「2 線路」badge；「入間同學入魔了」：拷貝＋8comic 線路、835 章節、89 個多線路 badge。
- 8comic adapter：Node 實測 `listPopular(1)` 48 部、`getTitle('17810')` 94 話、作者／狀態／題材／簡介 parse 正常。
- 繁簡切換、書架／進度 localStorage、`/me`、`/admin` 篩選（第一 slice 已驗）。

**接落手最值得做（優先次序）：**
1. **看漫畫 manhuagui L1 adapter**（繁中；我們網絡 timeout，先試 `mhgui.com`／不同出口；L1 metadata + 章節外連）。
2. **下一個深源**：漫畫人（App API gsn md5）或 8comic（繁中）或 包子（App/GoDa API）；再做漫蛙（韓漫）、Komiic、DM5/1kkk。
3. **D1 runtime 接線**：`sync --d1` 寫 D1；作品／閱讀器改 Function SSR；admin API（Access + `withAuth`）；L0 → D1 hidden + epoch bump + R2 prefix delete + purge + crawl exclusion。
4. **CI／E2E／監控**：Playwright；`sync` 後自動 `pages:upload`；圖片 403 率、sync 失敗 Telegram 通知。
5. 增長：sitemap 分片、IndexNow、分享、精選書單、上色 pilot（時間盒 2 日）。

---

## 0. 一分鐘版

```bash
npm install
npm run dev                 # astro dev（冇 Functions；圖片直連原站）
npm run sync                # zmh + copy + mbz + build-library + build-index（約 5 分鐘）
npm run sync:copy -- --limit=6 --pages-titles=2   # 細量拷貝 sync（快）
npm run library             # sources/*.json → canonical library.json
npm run index               # library.json → public/lib/idx
npm run pages:upload        # L2 page list → R2（copymanga production Proxy 必需；要 wrangler login）
npm run crawl:test search "海贼王"   # zaimanhua CLI debug
npm run check               # astro check
npm run test:smoke
npm run build               # dist/
npx wrangler pages dev dist --port 8788   # 測 /i/ 同 /api/（先 build）
```

- Node **>= 22.18**；本機 Node 26 建 153 頁正常（約 4 秒）；如果 build 到幾千頁 OOM，用 `npx node@22 node_modules/astro/astro.js build`。
- 冇 `.env` 都跑得；R2 冇 binding 時 `/i/` 直接回源（BYPASS）。copymanga 回源喺 Worker 會 fail（見 §4.6），production 一定要 R2 page list。
- 改完最低門檻：`npm run check && npm run index && npm run test:smoke && npm run build`。
- 改完 sync／adapter 一定要跑一次真 sync（或細量 sync），再 `npm run library && npm run index && npm run build`。
- 部署（試用期）：`$env:PUBLIC_SITE='https://jiugeban.pages.dev'; npm run build; npx wrangler pages deploy dist --project-name=jiugeban --branch=main`。

---

## 1. 目錄／檔案責任

| 想改 | 改邊度 |
|---|---|
| 品牌、網域、email | `src/lib/site.ts`（另外 `astro.config.mjs` 個 `PUBLIC_SITE`、`public/robots.txt`、`wrangler.toml`） |
| 主色／版面 | `src/styles/global.css` `:root` 變數（`--acc` 朱紅、`--paper` 暖紙、`--bg` 深墨） |
| Header／手機 Dock | `src/components/Header.astro`、`MobileDock.astro` |
| 卡片／封面 | `src/components/MangaCard.astro`、`Cover.astro` |
| SEO head | `src/layouts/Base.astro`；每頁 JSON-LD 喺各自 page |
| Adapter | `scripts/adapters/{zaimanhua,copymanga,mangabz}.mjs`、HTTP 共用 `scripts/lib/http.mjs` |
| Sync 流程 | `scripts/sync.mjs`（再漫畫）、`sync-copymanga.mjs`、`sync-mangabz.mjs` |
| 跨源合併 | `scripts/build-library.mjs`（保守：標題/別名 + 作者；寧願唔合唔好錯合） |
| 搜尋索引 | `scripts/build-index.mjs`（→ `public/lib/idx/`） |
| L2 page list 上傳 | `scripts/upload-pages.mjs`（→ R2 `pages/{source}/...`） |
| 書架／進度 | `src/lib/store.ts`（localStorage keys：`jgb_books`、`jgb_history`、`jgb_lang`） |
| 圖片代理 | `functions/i/[[path]].ts` |
| D1 schema | `migrations/0001_init.sql`（已寫未接 runtime） |
| Admin | `src/pages/admin.astro`（現時 localStorage 預覽） |

---

## 2. 資料流（睇錯就會改錯地方）

```text
各 source sync（zaimanhua / copymanga / mangabz）
  → src/data/generated/sources/{source}.json  （raw per-source Title[]，chapter 未有 source context）
  → build-library.mjs（跨源對齊；enrich lines/alt/source context）
  → src/data/generated/library.json           （canonical Title[]：lines[]、chapters[] + alt[]）
  → build-index.mjs → public/lib/idx/{hash}/search-N.json + meta.json
  → （copymanga L2）upload-pages.mjs → R2 pages/copymanga/{key}/{comicUuid}/{chapterUuid}.json
  → Astro 靜態頁（首頁、/rank、/manga/[slug]、/read/[id]）
  → 讀者 localStorage（store.ts）；/i/{source}/... → R2 圖／R2 page list → CDN／原站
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

### 4.6 多源／拷貝／Mangabz（2026-12-27 新增）

- **拷貝 API**：`api.copy4000.com/api/v3`，headers 一定要有 `platform: 1` + `version: 2026.10.16`（+ 手機 UA）；章節頁要 desktop UA。`contentKey` 前 16 字元係 IV，其餘 hex 用 **AES-128-CBC（PKCS#7，標準 padding）** 解 → JSON `[{url}]`。Node `createDecipheriv` 同 Worker `crypto.subtle.decrypt` 都直接解到（唔好學 Keiyoushi 用 no-padding，佢個 utility 另計）。
- **Worker 回源陷阱**：由 Cloudflare Pages Function fetch `www.mangacopy.com`／鏡像（任何 copyXXXX.com）嘅 chapter 頁，會收到 **5 bytes `"error"`**（本地 Node／curl 正常）；所以 `/i/copymanga` 先用 R2 `pages/copymanga/{key}/{comicUuid}/{chapterUuid}.json`；R2 冇 page list 先行 `resolvePages()`（會 fail → 502）。`npm run pages:upload` 要喺 sync 完之後跑（`wrangler login`）。CDN 圖（`sh.mangafunb.fun`）Worker fetch 正常。加新 L2 章節記得重新上傳 page list。
- **R2 lifecycle `img/` 7 日**：只影響 `img/...` 圖；`pages/...` 唔會過期。圖片 cache hit 時 `X-JGB-Cache: HIT`。
- **`meta.json()` 要小心**：R2ObjectBody 有 `.json()`；Worker 1101 多數係 TypeError（例如 `const bucket` 未 declare 就用）——改完 function 要 `npm run check` 先 deploy。
- **合併器**：`build-library.mjs` 只會喺「標題/別名正規化相同 + 作者有重疊（或其中一邊冇作者）」先合；作者會拆 `、,，/&` 同空白。章節配對靠 `normChap`（正規化 + 數字去 leading zero）；配唔到就 append 去尾，所以合併作品章節可能多過 primary。`--dir=... --out=...` 可以攞 temp fixture 試合併，唔好喺 sources dir 入面放 output（會被當來源讀）。
- **`SourceKey`** 要同 `ALLOWED_SOURCES`（smoke）、`SOURCE_PRIORITY`（build-library）、footer/about 文案同步；加新源時四處都要改。
- **Mangabz**：詳情／封面 selector 見 `scripts/adapters/mangabz.mjs`；章節 `order` = m id；`/search?title=` 唔可靠（discovery 用 `/manga-list-pN/`）；全部 L1，冇 proxy。
- **8comic**：詳情 selector 見 `adapters/8comic.mjs`；章節 `onclick="cview('{comicId}-{ch}.html',…)"`，L1 外連 `articles.onemoreplace.tw/online/new-{comicId}.html?ch={ch}`；全部 L1。
- **Copymanga 封面**：直連 CDN（`sh.mangafunb.fun` 等）；如果之後搞封面鏡像，記得 cover URL 要換 R2/代理。
- **首頁「探索作品」**：最多顯示 60 部（titles sorted by hot）；拷貝熱度高，會佔據前排；如要「平衡各源」，要喺 index.astro 做 source quota。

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
