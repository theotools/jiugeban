# 九格半 9½ — 中港台漫畫聚合閱讀站

> **一頁九格半，故事看不完。**
> Astro 5 靜態前台 + Cloudflare Pages Functions + D1 + R2 + GitHub Actions，按 JUHUI（劇匯）嘅零伺服器模式重寫；目標：一個人、每月 ≤ US$50、香港／台灣／內地同步。另有 `mobile/` Expo React Native App MVP。

**🌐 網址（2026-12-29 第七 slice 已部署）：<https://jiugeban.pages.dev>**
免費 Cloudflare Pages 試用；`jiugeban.com` 未註冊。D1 `jiugeban`（remote 已 apply 0001–0005＋sync-d1；210 部、55,109 章節版本、17,680 個站內可讀版本、601,221 條 page_cache、帳號／同步／Plus entitlement 表）；R2 `jiugeban-images`（image bytes cache；Komiic 72 張圖預熱）。Admin 用 Pages secret `ADMIN_TOKEN`（repo 外 `ADMIN_TOKEN.txt`）；Cloudflare Access 未設。
**第七 slice（2026-12-29）：** ①內容覆蓋：章節配對加中文數字／Chapter N 正規化＋後補去重（canonical 章節 51,734 → 47,824，alt 7,285）；crawl Zaimanhua 全 28 部 + 8comic 全 36 部（5,339 話），Mangabz／Manhuagui 有 L2 extractor 及樣本；可讀由 10,901 → **17,680 話（37.0%）**。②帳號：`/account` email+密碼登入／註冊、訪客本機資料合併上雲、書架／進度／每日 9½ 自動同步（D1 `user_*` 表）、Reader 進度即時上傳；Plus entitlement 骨架＋admin 手動開通（`/api/admin/plus`，未接真付款）。③Mobile App MVP：`mobile/` Expo SDK 58 + RN + TS，首頁／排行／搜尋／詳情／Native Reader／書架／每日 9½／帳號同步／離線下載／Push token 骨架；新增 `/api/mobile/*`。

---

## 而家做到咩（2026-12-28 第五 slice：自有產品化＋站內閱讀擴充＋新手／遊戲化）

| 功能 | 狀態 |
|---|---|
| 自有產品化 | ✅ 主流程移除原站／線路外部連結；所有章節點擊留喺站內 `/read/{id}`（未整理章節顯示品牌「章節整理中」頁）；作品頁只顯示「N 源已整合」唔列來源連結；新增「分享作品」 |
| 站內閱讀 L2 | ✅ **17,680 話**可站內閱讀（37.0%）＋動態 Reader Function（D1 `pages_json`＋R2 圖片快取）；copymanga Top 60、zaimanhua 全 28 部、8comic 全 36 部 page list 已抓；另外 Mangabz／Manhuagui／Baozimh／Manhuaren／Komiic 有 L2 樣本 |
| 動態 Reader | ✅ 移除 static `/read` 頁；Functions 直接由 D1＋R2 產生 Reader，crawler 新抓章節即時可讀、唔使 rebuild；支援進度／記錄／鍵盤切換／圖片重試 |
| 章節 crawler | ✅ `scripts/crawl-pages.mjs`（`npm run crawl:pages`）：copymanga／zaimanhua／mangabz／8comic／manhuagui；寫返 source JSON → library → sync-d1（`pages_json`）；`/i/` 加 D1 fallback |
| 章節 UX | ✅ 作品頁可讀章節優先、可睇「已可讀 X 話」、「只看可讀」filter；未整理章節顯示站內整理中頁 |
| Komiic 免登入 | ✅ Worker 用公開 GraphQL `imagesByChapterId`＋`getImageTicket`（img.komiic.com＋X-Image-Ticket）避開 `/api/image` 402；小章節 72 張圖已預熱 R2 |
| Komiic 免登入 | ✅ Worker 用公開 GraphQL `imagesByChapterId`＋`getImageTicket`（img.komiic.com＋X-Image-Ticket）避開 `/api/image` 402；小章節 72 張圖已預熱 R2；其餘 Komiic 章節留站內「整理中」唔跳登入頁 |
| 圖片代理 `/i/` | ✅ 新增 `baozimh`（GoDa 解碼）、`manhuaren`（R2 page list，Referer dm5api）、`komiic`（GraphQL ticket／R2 預熱）；全部 production 實測 200 HIT |
| 新手引導 | ✅ 首次到訪 3 步 modal：選題材 → 個人推薦 → 入作品；可略過、完成後 localStorage 不再彈 |
| 每日 9½／遊戲化 | ✅ 每日簽到＋老虎機抽獎（金幣／免廣告券／書籤皮膚／稀有徽章）、連續日數、閱讀等級；首次開章 +5 金幣、讀完提示；`/me` 顯示每日卡＋Plus 預告 |
| 視覺系統 | ✅ Hero 九宮格品牌動態、value strip、每日卡、Plus 卡、新手 modal、AdSlot 贊助樣式；loading/empty/error 沿用品牌 tokens |
| 來源 | ✅ **8 個**：拷貝漫畫（60）、Mangabz（40）、8comic（36）、再漫畫（28）、看漫畫 Manhuagui（12）、包子漫畫 Baozimh（14）、漫畫人 Manhuaren（24）、Komiic（24）→ 238 來源作品 → **210 部 canonical**（19 部多線路）；47,824 話正本／55,109 章節 id（7,285 alt） |
| 帳號／雲端同步 | ✅ `/account` email+密碼登入／註冊；`/api/auth/*`、`/api/me/state|sync|progress`；D1 `user_account/session/bookshelf/history/daily/push_token`；訪客可先用，登入合併本機資料；Plus `user_subscription/entitlement`＋admin 手動開通（真付款未接） |
| Mobile App MVP | ✅ `mobile/` Expo SDK 58 + React Native + TypeScript；`/api/mobile/*`；首頁／排行／搜尋／詳情／Native Reader／書架／離線下載／登入同步／Push token 骨架；`npx tsc --noEmit` 及 Android Metro bundle 通過（未真機人手驗、未上架、AdMob／真 Push 發送待接） |
| 後台／D1 | ✅ D1 runtime／admin／L0／takedown／Access JWT＋ADMIN_TOKEN 保護繼續運作；admin 加 crawl 進度＋Plus 手動開通；219 pages build |
| 測試 | ✅ `check` 0 errors/0 warnings/0 hints；`test:smoke` 19 項；`test:e2e` **12 項**（帳號 API／UI、mobile API／Bearer auth、admin L0、pending、8 源 L2、新手引導、每日抽獎、home/search/reader）；production 首頁／health／5 源 Reader 及 8 源 `/i/` 已抽查 200 |

**下一 slice 優先次序：**
1. 擴大 L2 覆蓋：Mangabz（9,928 話）／Manhuagui（5,839 話）／Baozimh／Manhuaren 批量 crawl queue；Media／CDN 穩定性觀測。
2. Mobile App：真機測試、EAS Build、AdMob 真實廣告位、Push 發送器、React Native 商店包。
3. 真會員：Stripe／RevenueCat 付款、Plus entitlement 真正生效於 Reader／App；Cloudflare Access、GitHub remote＋CI、正式域名 `jiugeban.com`。
4. 更多遊戲化：好友書架、排行榜、角色卡碎片、簽到日曆。

---

## 快速開始

需求：Node **>= 22.18**（大 build 建議 Node 22；本機 Node 26 建 238 頁冇問題）。

```bash
npm install
npm run dev                    # http://localhost:4321（astro dev 冇 Functions，閱讀器圖片直連原站）

# 八個來源分開 sync（全部會保留已抓 pages；再 build-library 合併）
npm run sync:zmh               # 再漫畫 → src/data/generated/sources/zaimanhua.json（約 50 秒）
npm run sync:copy -- --limit=60 --pages-titles=6 --chapters-per-title=2   # 拷貝（約 3.5 分鐘）
npm run sync:mbz -- --limit=40 --pages=5                                  # Mangabz L1（約 1 分鐘）
npm run sync:8c -- --limit=36 --pages=2                                   # 8comic L1（約 50 秒）
npm run sync:mhg -- --limit=12 --pages=1 --proxy=https://www-manhuagui-com.translate.goog/  # 看漫畫 L1（本地 DNS timeout 用 proxy）
npm run sync:bzm -- --limit=24 --pages=1                                  # 包子 L1（約 20 秒）
npm run sync:mhr -- --limit=24 --pages=2                                  # 漫畫人 L1（約 35 秒）
npm run sync:kmc -- --limit=24 --pages=1                                  # Komiic L1（約 50 秒）
npm run library                # sources/*.json → library.json（跨源合併）
npm run index                  # library.json → public/lib/idx（predev / prebuild 會自動跑）
npm run pages:upload           # 將所有 L2 章節 page list 上傳 R2（預設 --source=all）
npm run warm:images -- --source=komiic --chapters=...  # Komiic 圖片 bytes 預熱 R2（繞 Worker quota）
npm run sync:d1 -- --local     # library.json → 本機 D1（remote 省略 --local）
# 或者一次過：npm run sync   （8 源 + library + index；pages:upload／sync:d1 另外跑）

npm run crawl:test search "海贼王"             # 印 zaimanhua adapter 解析結果
npm run crawl:test title soushen1
npm run crawl:test pages soushen1 87931 199932

npm run check                  # astro check
npm run test:smoke             # 離線資料不變量 + 8 源 parser fixtures
npm run build                  # dist/
npm run preview                # 靜態預覽（圖片 /i/ 會 404；要測 Function 見下）
npx wrangler d1 migrations apply jiugeban --local
node scripts/sync-d1.mjs --local
npm run test:e2e               # Playwright（會自動開 wrangler pages dev + 本地 D1）
node scripts/monitor.mjs --base=https://jiugeban.pages.dev --limit=20  # production 只讀監控

# 測 Cloudflare Functions（圖片代理 + /api/health + D1 gate）：
npm run build
npx wrangler pages dev dist --port 8788
# → http://127.0.0.1:8788/api/health
# → http://127.0.0.1:8788/i/zaimanhua/zhuoguishi/67387/134293/0
```

想用 `astro preview` 睇有圖嘅 build：`PUBLIC_IMG_MODE=origin npm run build && npm run preview`（圖片直連原站，只作本機預覽）。

### 已驗證（本機，2026-12-28 第四 slice）

```text
npm run check       → 0 errors / 0 warnings / 1 hint
npm run build       → 238 page(s) built in ~7s
npm run test:smoke  → 15 項通過（210 部 canonical、55,759 章節 id、4,032 個 alt 線路、20 個站內版本）
npm run test:e2e    → 4 項通過（Playwright + wrangler pages dev + 本地 D1）
D1 本機實測：
  migrations 0001+0002 local apply ✅；sync-d1 --local → 210 部、51,727 章、559 page_cache rows
  L0 takedown → /manga/{slug} 410、search meta total -1、chunk 排除、R2 prefix 驗證空、restore 200
  L0 bump epoch → reader HTML /i/ URL 加 ?v={epoch}
  admin L0/hidden/epoch=9 再 sync-d1 → 值保留
monitor 唯讀 production 抽查 → /api/health 200、圖片 sample 4/4 OK
```

---

## 技術棧：JUHUI → 九格半

| 層 | 用咩 | 備註 |
|---|---|---|
| 前台 | Astro 5（`output: static`）+ `@astrojs/sitemap` | 同 JUHUI 一樣，頁面零 JS 都睇到 |
| 樣式 | `src/styles/global.css`（純 CSS 變數；深墨 + 暖紙 + 朱紅） | 無 Tailwind／UI library |
| 動態 | Cloudflare Pages Functions（`functions/**`） | `/i/*`（圖片代理）、`/api/health` |
| 資料庫 | Cloudflare D1（`migrations/`） | schema 已寫，runtime 下一 slice |
| 圖床 | Cloudflare R2（`IMAGES` binding） | 7 日 lifecycle；未設就 BYPASS 直接回源 |
| 搜尋 | 靜態 JSON 分塊索引 + `opencc-js` | `scripts/build-index.mjs` → `public/lib/idx/{hash}/search-N.json` |
| 排程 | GitHub Actions cron（`scripts/sync.mjs`） | 免 VPS／Redis；每域併發 1、1.2s ± 400ms |
| 後台保護（下一 slice） | Cloudflare Access JWT（`jose`，同 JUHUI `_auth.ts`） | 現時 `/admin` 係本機預覽 |
| 分析（計劃） | Cloudflare Web Analytics + 自家 `/track` + D1 `traffic_daily` | 同 JUHUI 解耦 beacon 模式 |

**由 JUHUI 搬過來嘅經驗：** 靜態優先、`import.meta.glob` 讀 generated JSON（冇檔都 build 到）、靜態分塊搜尋索引（路徑含 hash、meta no-store）、localStorage 優先、`withAuth` wrapper、`_headers` detach Cache-Control、Admin 用 Access、`AGENTS.md` 交接、smoke + Playwright。
**漫畫站唔同嘅位：** 原始碼唔係 macCMS API，係 HTML/API 混用；圖片有簽名 TTL，唔可以 permanent cache origin URL；首頁 build 只出熱門／收錄作品，章節頁只為已抓內頁嘅章節生成（避免撞 Pages 20,000 檔上限）。

---

## 目錄

```text
manhua/
├─ astro.config.mjs            # site（PUBLIC_SITE）、sitemap filter
├─ wrangler.toml               # Pages project、D1、R2、環境變數
├─ migrations/0001_init.sql    # D1 schema v1
├─ public/
│  ├─ _routes.json             # 只將 /i/*、/api/* 交畀 Functions（唔好加 /*）
│  ├─ _headers                 # 安全 header + cache 規則
│  ├─ favicon.svg / icon-*.png / og-cover.png / manifest.webmanifest / robots.txt
│  └─ lib/idx/                 # 生成：搜尋索引（gitignore）
├─ scripts/
│  ├─ adapters/zaimanhua.mjs   # 再漫畫 adapter（search/getTitle/getChapters/getPages/healthCheck）
│  ├─ adapters/copymanga.mjs   # 拷貝 adapter（API v3 + AES-128-CBC；parseCopymangaChapter）
│  ├─ adapters/mangabz.mjs     # Mangabz adapter（L1；排行榜／搜尋／詳情／章節）
│  ├─ adapters/8comic.mjs      # 8comic adapter（L1；熱門榜／詳情／章節 → articles.onemoreplace.tw）
│  ├─ lib/http.mjs             # 每域排隊、1.2s ± 400ms、retry、403/驗證偵測、SourceError
│  ├─ sync.mjs                 # 再漫畫 discovery（rank/home/category）→ detail → pages → sources/zaimanhua.json
│  ├─ sync-copymanga.mjs       # 拷貝 discovery（popular + latest）→ detail → chapters → pages → sources/copymanga.json
│  ├─ sync-mangabz.mjs         # Mangabz discovery（列表）→ detail → chapters → sources/mangabz.json
│  ├─ sync-8comic.mjs          # 8comic discovery（熱門榜）→ detail → chapters → sources/8comic.json
│  ├─ build-library.mjs        # sources/*.json → canonical library.json（合併同作品、lines、alt 線路）
│  ├─ build-index.mjs          # library.json → 分塊搜尋索引
│  ├─ upload-pages.mjs         # L2 章節 page list → R2 pages/...（copymanga production Proxy 需要）
│  ├─ make-assets.mjs          # favicon.svg → icon / og PNG
│  ├─ crawl-test.mjs           # CLI debug
│  └─ smoke.mjs                # 離線測試
├─ functions/
│  ├─ i/[[path]].ts            # GET /i/:source/:key/:comicId/:chapterId/:idx
│  └─ api/health.ts
└─ src/
   ├─ data/
   │  ├─ types.ts              # Title / TitleLine / Chapter / ChapterBase / PageRef / SearchRow
   │  ├─ seed.ts               # 冇 generated 時 fallback
   │  ├─ library.ts            # import.meta.glob 載入 + helper（readerHref / pageImageSrc / variants / lines…）
   │  └─ generated/
   │     ├─ sources/*.json     # 生成：每 source 一份（zaimanhua / copymanga / mangabz；commit）
   │     └─ library.json       # 生成：合併後 canonical（commit）
   ├─ lib/
   │  ├─ site.ts               # 品牌、網域、email
   │  ├─ format.ts             # 日期、狀態、數字
   │  ├─ zh.ts                 # 繁簡切換（OpenCC 動態 import）
   │  └─ store.ts              # localStorage 書架／歷史／進度 + toast + book buttons
   ├─ layouts/Base.astro       # SEO head、Header/Footer/MobileDock、全域 script
   ├─ components/              # Logo, Cover, MangaCard, Header, Footer, MobileDock, AdSlot
   ├─ pages/
   │  ├─ index.astro           # 主頁
   │  ├─ manga/[slug].astro    # 作品頁
   │  ├─ read/[id].astro       # 閱讀器（只有已抓內頁嘅章節生成）
   │  ├─ search.astro / rank.astro / me.astro / admin.astro
   │  └─ dmca.astro / about.astro / 404.astro
   └─ styles/global.css
```

---

## 資料流

```text
① GitHub Actions（每 6 小時）/ 本機 npm run sync
     → sync.mjs / sync-copymanga.mjs / sync-mangabz.mjs / sync-8comic.mjs
       → src/data/generated/sources/{zaimanhua,copymanga,mangabz,8comic}.json（commit；會保留已抓 pages）
     → build-library.mjs
       → 跨源合併（正規化標題/別名 + 作者）→ canonical titles + lines[] + 章節 alt[]
       → src/data/generated/library.json（commit）
     → build-index.mjs → public/lib/idx/meta.json + {hash}/search-N.json
     → （拷貝 L2）upload-pages.mjs → R2 pages/copymanga/{key}/{comicUuid}/{chapterUuid}.json

② npm run build（Astro）
     → 首頁 / 排行 / 所有 canonical 作品頁（靜態，SEO HTML）
     → 只有 pages.length > 0 嘅章節（含 alt）先出 /read/[id]；其餘章節係 L1 外連
     → sitemap

③ 讀者
     作品頁 → 線路 pill；章節（站內：/read/...；原站：L1 外連；多線路章節有 badge）
     閱讀器 → 圖片 src = /i/{source}/{sourceExternalKey}/{sourceExternalId}/{chapterSourceId}/{idx}（production）
     圖片代理 → 驗證路徑 → R2 hit 即出 → 未 hit：
       zaimanhua：回源抓 chapter 頁抽 page_url（帶 t 簽名）→ 抓圖
       copymanga：讀 R2 page list → 抓 CDN 圖（Worker 直接 fetch 漫畫站會收 "error" 5 bytes）
     書架／進度／偏好 → localStorage（jgb_books / jgb_history / jgb_lang）
```

### 三層 mode（L0–L3）

| 層 | 行為 | 現況 |
|---|---|---|
| **L0** | 完全下架：作品頁 410、搜尋移除、R2／CF purge、crawler 不再收錄 | admin 預覽有 flag；runtime 下一 slice |
| **L1** | 只存 metadata + 章節索引；點入跳原站（預設） | ✅ 所有作品預設；Mangabz 40 部、8comic 36 部全 L1；拷貝其餘章節 L1 |
| **L2** | 圖片經 `/i/` proxy，R2 快取 bytes；每頁回源時重新解簽名／讀 page list | ✅ 再漫畫 4 部 8 話 + 拷貝 6 部 12 話（508 張圖已預熱 R2） |
| **L3** | 下載永久存檔 | 未做（上線先唔好做） |

### 再漫畫 adapter 實測（比手冊 v1.0 更新）

- 站已改成 API 化（免登入、免 cookie、免 Playwright）：
  - 搜尋：`GET https://v4api.zaimanhua.com/app/v1/search/index?keyword={q}&source=0&page=1&size=20` → `data.list[]`（`comic_py`、`title`、`alias_name`、`hot_hits`、`status`、`last_update_chapter_name`…）
  - 詳情＋章節：`GET https://v4api.zaimanhua.com/api/v1/comic1/comic/detail?comic_py={slug}`（帶 `Platform: pc`）→ `data.comicInfo.chapterList[].data[]`，已經有 `chapter_id / chapter_title / chapter_order / updatetime`
  - 章節內頁：`GET https://www.zaimanhua.com/view/{comicPy}/{comicId}/{chapterId}` → HTML 內 `window.__NUXT__` 有 `page_url:["https:\u002F\u002Fimages...?...&t=..."]`；`JSON.parse` 前保留原字串（`\u002F` 由 JSON 解析），唔好把 `%2F` 還原
- `t=` 係簽名 expiry unix 秒；實測有效期短（抓取後數十分鐘至數小時內），所以**唔可以**把 origin URL 當永久；production 由 `/i/` 每次 R2 miss 重新抓 chapter 拎新簽名。
- 圖片 `images.zaimanhua.com` 實測：帶 Referer、無 Referer、錯 Referer 都 200（但照帶 `Referer: https://www.zaimanhua.com/` + 正常 Chrome UA 最穩）。
- 搜尋 API 對熱門日漫關鍵字未必排第一（例如「海贼王」top 1 係劇場版）；discovery 用 `/rank` + 首頁 + 分類頁，唔靠單一 keyword search。
- 預設 sync 大約 43 個 request／48 秒（`limit=28`）；加量請預留時間。

### 拷貝漫畫 adapter 實測（2026-12-26／27）

- API base：`https://api.copy4000.com/api/v3`；headers `platform: 1`、`version: 2026.10.16`、手機 UA、Referer `https://www.mangacopy.com/`。冇 platform/version 會回空 list。
- 排行榜：`GET /comics?ordering=-popular|-datetime_updated&limit=&offset=`（實測 total 57,095）；搜尋：`GET /search/comic?platform=1&q=&limit=&offset=`；詳情：`GET /comic2/{path_word}?platform=1`；章節：`GET /comic/{path_word}/group/{group}/chapters?limit=500&offset=`（每組最多 500，要 paginate）。
- 章節內頁：desktop 頁 `https://www.mangacopy.com/comic/{path_word}/chapter/{chapter_uuid}` 有 `var cct = '...'`（16 byte AES-128 key）同 `var contentKey = '...'`（前 16 字元 = IV ASCII；其餘 hex = AES-128-CBC PKCS#7 ciphertext）→ 解密 → JSON `[{url}]`。圖片喺 `sh.mangafunb.fun` 等 CDN，免 Referer 都 200。
- 域名叫法成日轉：Keiyoushi 認 `mangacopy.com`、`copy4000.com`、`copy5000.com`、`copy20.com`、`copymanga.fun`；網上另見 `2026copy.com`、`copy3000.com`、`mangacopy.cn`。API host 用 `api.copy4000.com` 而家通。
- ⚠️ **Cloudflare Worker 直接 fetch `www.mangacopy.com`（任何鏡像）會收到 5 bytes `"error"`**（本地 Node／瀏覽器正常）。所以 production `/i/copymanga` 要先讀 R2 page list（`pages/copymanga/{key}/{comicUuid}/{chapterUuid}.json`，由 `npm run pages:upload` 上傳）；R2 冇 page list 先回源（會 fail）。CDN 圖本身 Worker fetch 正常。
- 頁數：`chapter.size` 只作選 L2 預覽參考（有時同實際解密出嘅頁數差 1）；實際 pages 以解密結果為準。

### Mangabz adapter 實測（L1）

- 排行榜 `https://mangabz.com/manga-list-p{page}/`（每頁 12 部）；詳情 `/{slug}bz/`（例：`/73bz/`）；章節 `href="/m{chapterId}/"`，`order` 用 chapter id 遞增（開始閱讀 = 最細 id）。
- 詳情 HTML 有 `detail-info-title`、`detail-info-cover`、`detail-info-tip`（作者／狀態／題材）、`detail-info-content`（簡介）、`#chapterlistload`（章節 + `（NP）` 頁數）。
- 只做 L1（所有章節外連原站）；`/search?title=…` 有時回唔到目標作品（我們探測「鬼滅之刃」回雜項），discovery 用排行榜列表較穩。封面直連 `cover.mangabz.com`。

### 8comic adapter 實測（L1，2026-12-28）

- 榜單：`https://www.8comic.com/comic/h-{page}.html`（熱門連載，每頁 48 部）、`/comic/u-{page}.html`（最新）；卡片 `article.cu-card[data-update-id]`、`a.cu-title`、`img[data-cc-src]`（封面 `/pics/0/{id}.jpg` → 加 `https://www.8comic.com`）。
- 詳情：`/html/{comicId}.html`；標題 `li.h2`、封面 `.item-cover img`、作者 `.item-info-author`、狀態 `.item-info-status`、題材 `.comic-topic-tags a`、簡介 `li.item_info_detail`；章節 `#chapters a` 嘅 `onclick="cview('{comicId}-{ch}.html',…)"`。
- L1 章節連結用 `https://articles.onemoreplace.tw/online/new-{comicId}.html?ch={ch}`（8comic 站內 `cview()` 預設都係跳呢度；`comicview.js` 有寫）。
- 全部 L1、冇 L2；封面直連 8comic。宣傳注意：8comic 站內有 Cloudflare email-decode 等 script，但詳情 HTML 直接可 parse。

---

## 部署（Cloudflare Pages）

1. **網域**：`jiugeban.com` 用 Cloudflare Registrar（約 US$10.4/年）。`wrangler.toml` 同 `src/lib/site.ts` 已預設 `https://jiugeban.com`。
2. **登入 Wrangler**：`npx wrangler login`。
3. **D1**：`npm run db:create` → 複製 `database_id` 填入 `wrangler.toml`；`npm run db:migrate:remote`（本機可 `npm run db:migrate:local`）。
4. **R2**：建立 bucket `jiugeban-images`（同 `wrangler.toml` 一致）；建議 lifecycle 7 日；如常改 `IMG_EPOCH` 做快取版本。
5. **Build & 部署**：`npm run build && npm run deploy`（`wrangler pages deploy dist --project-name=jiugeban`）。
6. **Pages 設定**：綁定自訂網域 `jiugeban.com`（未買；而家試用 `jiugeban.pages.dev`，build 時設 `PUBLIC_SITE=https://jiugeban.pages.dev`）；設環境變數 `ACCESS_TEAM`、`ALLOW_EMAILS`（admin 用，下一 slice 接 Access 時必須）；`PUBLIC_SITE` 係 build-time env。
7. **GitHub**：推上 repo；`.github/workflows/` 已備 `ci.yml`、`sync.yml`、`deploy.yml`。deploy 需要 repo secrets：`CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`。

> ✅ `wrangler.toml` 個 `database_id` 已填（`jiugeban` D1，APAC）；R2 bucket `jiugeban-images` 已建立並設 `img/` 前綴 7 日過期。

---

## 預算（≤ US$50）

| 項目 | 方案 | 成本 |
|---|---|---|
| 網域 | Cloudflare Registrar `.com` | ≈US$10.4/年（≈$0.9/月） |
| 前台／Functions | Cloudflare Pages（免費） | $0；Function > 10 萬 req/日 → Workers Paid $5/月 |
| 資料庫 | D1 免費額度（5GB、500 萬 read/日、10 萬 write/日） | $0 |
| 圖床 | R2 10GB 免費 + 零 egress | $0；超額約 $0.015/GB-月 |
| 搜尋 | 靜態 JSON 分塊 | $0 |
| 排程／CI | GitHub Actions（private 2,000 分鐘/月） | $0 |
| 上色 pilot（可選） | 一次性上限 | $10–20 |
| **合計** | | 上線 $1–6/月；有流量後 $10–20/月 |

---

## 已知限制（誠實清單）

- D1 只係 schema，未接 runtime；`/admin` 操作存 localStorage，唔會真係令 production 頁面下架。
- 來源：拷貝漫畫（60 部／10,854 話，12 話 L2）、Mangabz（40 部／9,928 話，全 L1）、8comic（36 部／5,339 話，全 L1，章節外連 `articles.onemoreplace.tw`）、再漫畫（28 部／1,434 話，8 話 L2）；未接看漫畫（manhuagui，我們網絡 timeout 未通）／漫畫人／包子。
- 跨源合併好保守：4 部合併（一拳超人／入間同學入魔了／古見同學／碧藍之海）；章節標題格式差異大時會 append 未配對章節（例：一拳超人 882 章節、入間 835 章節）；未做中文數字章節正規化（第一話 vs 第1話）同人工 override。
- 8comic L1 章節外連 `articles.onemoreplace.tw/online/new-{comicId}.html?ch={ch}`（8comic 站內 cview 預設跳去呢度）；詳情頁封面／作者／狀態／題材／簡介有用到，但未做 L2 圖（要 unpack JS）。
- 拷貝漫畫 L2 只覆蓋已抓 pages 嘅章節；Worker 直接 fetch 漫畫站會收 "error"，所以 cache miss 要先有 R2 page list（`npm run pages:upload`）；新章節／新 L2 章節未上傳 page list 會 502。
- Mangabz 只有 L1（章節連結跳原站）；封面直連 `cover.mangabz.com`，未鏡像去 R2。
- 首頁「探索作品」最多顯示 60 部；未有完整目錄分頁／分類頁。
- 未做帳號同步、PWA 離線、廣告、真實 analytics、上色。
- 圖片代理冇全域 rate limit、冇 403 率 metrics、冇 circuit breaker；成功後冇轉 WebP（原樣 cache，content-type 照跟）；copymanga 圖片每張約 200–750KB，R2 用量比再漫畫大。
- sync 嘅 discovery 靠 HTML 頁面／列表；失敗會跳過該頁；建議 GitHub Actions 加失敗通知同自動 `pages:upload`。
- 未做 Playwright E2E（本 slice 用 smoke + 手動瀏覽器實測）。
- 版面／文案用**繁體書面語**（唔用港式口語），一鍵轉簡體；如要改返港式口語，只改 UI 字串即可。
- 版權：本站非法律意見；DMCA 流程見 `/dmca`，正式上線前搵香港 IP 律師睇一次。
