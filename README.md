# 九格半 9½ — 中港台漫畫聚合閱讀站

> **一頁九格半，故事看不完。**
> Astro 5 靜態前台 + Cloudflare Pages Functions + D1 + R2 + GitHub Actions，按 JUHUI（劇匯）嘅零伺服器模式重寫；目標：一個人、每月 ≤ US$50、香港／台灣／內地同步。

**🌐 試用網址（2026-12-26 已部署）：<https://jiugeban.pages.dev>**
免費 Cloudflare Pages 試用；`jiugeban.com` 未註冊。已建 D1 `jiugeban`（APAC，已跑 migration）、R2 `jiugeban-images`（7 日 lifecycle，頭 4 部作品 8 話共 51 張圖已預熱入 R2）。Admin 目前仍係本機預覽。

---

## 而家做到咩（2026-12-26 第一 slice）

| 功能 | 狀態 |
|---|---|
| 再漫畫（zaimanhua）真實資料同步 | ✅ 28 部作品、1,434 話章節；4 部熱門作品共 8 話有內頁可站內閱讀 |
| 首頁 | ✅ 主打 Hero、繼續閱讀、數據條、人氣排行、最新更新、題材篩選 |
| 作品頁 `/manga/[slug]` | ✅ 封面、作者、狀態、標籤、簡介、章節目錄（可切換新舊排序）、相關作品、JSON-LD |
| 閱讀器 `/read/[id]` | ✅ 垂直捲動、lazy load、預載、進度條、自動記住頁數並回復位置、鍵盤 ← →、收藏、圖片失敗重試 |
| 搜尋 `/search` | ✅ 靜態分塊索引、OpenCC 繁簡互通、別名／作者／拼音 slug、狀態篩選、URL query 同步 |
| 書架 `/me` | ✅ 免登入 localStorage；收藏、最近閱讀、進度百分比、清除紀錄 |
| 繁簡切換 | ✅ 全站 UI 文字 + 作品名（`.hant-only` / `.hans-only`）、持久化、搜尋與閱讀頁跟隨 |
| 後台 `/admin` | 🟡 MVP 預覽：作品表、模式切換、L0 下架、takedown log、CSV 匯出（存 localStorage；D1 接線係下一 slice） |
| DMCA / About / 404 / SEO | ✅ `/dmca`、`/about`、`/404`、robots、sitemap、canonical、OG、JSON-LD、IndexNow 準備中 |
| 圖片代理 `/i/...` | ✅ Pages Function：白名單驗證、回源重抓簽名、R2 快取（wrangler pages dev 實測 HIT/MISS）、邊緣 cache header |
| D1 schema | ✅ `migrations/0001_init.sql`（source/title/chapter/page_cache/takedown/audit_log/crawl_run）；runtime 未接 |
| 測試 | ✅ `npm run check` 0 errors；`npm run test:smoke` 7 項；`npm run build` 44 頁 |

**下一 slice 優先次序：**
1. 接 D1：`sync --d1` 寫入 → `/manga`、`/read` 改用 Function SSR 讀 D1 → admin API（Cloudflare Access + `withAuth`）→ L0 下架真正即時生效（D1 hidden + epoch bump + R2 prefix delete + deploy hook）。
2. 看漫畫（manhuagui）L1 adapter（繁中章節索引，點入跳原站）。
3. 正式部署 Cloudflare Pages + 填 `wrangler.toml` + 由 production IP 重跑一次 `crawl:test`。
4. CI／E2E／圖片 403 監控／Telegram 通知。

---

## 快速開始

需求：Node **>= 22.18**（大 build 建議 Node 22；本機 Node 26 建 44 頁冇問題）。

```bash
npm install
npm run dev                    # http://localhost:4321（astro dev 冇 Functions，閱讀器圖片直連原站）

npm run sync                   # 抓再漫畫 → src/data/generated/library.json（約 50 秒）
npm run sync -- --limit=12 --pages-titles=2   # 細量 sync
npm run crawl:test search "海贼王"             # 印 adapter 解析結果
npm run crawl:test title soushen1
npm run crawl:test pages soushen1 87931 199932

npm run index                  # 重新產生 public/lib/idx（predev / prebuild 會自動跑）
npm run check                  # astro check
npm run test:smoke             # 離線資料不變量 + parser fixture
npm run build                  # dist/
npm run preview                # 靜態預覽（圖片 /i/ 會 404；要測 Function 見下）

# 測 Cloudflare Functions（圖片代理 + /api/health）：
npm run build
npx wrangler pages dev dist --port 8788
# → http://127.0.0.1:8788/api/health
# → http://127.0.0.1:8788/i/zaimanhua/zhuoguishi/67387/134293/0
```

想用 `astro preview` 睇有圖嘅 build：`PUBLIC_IMG_MODE=origin npm run build && npm run preview`（圖片直連原站，只作本機預覽）。

### 已驗證（本機）

```text
npm run check       → 0 errors / 0 warnings / 2 hints
npm run build       → 44 page(s) built in ~2.3s
npm run test:smoke  → 7 項通過（28 部、1,434 話、8 話有內頁）
wrangler pages dev  → /api/health 200；/i/zaimanhua/zhuoguishi/67387/134293/0 第一次 200 image/jpeg（回源），第二次 24ms（R2 HIT）；壞 key 400
瀏覽器實測（手機 751px）：繁簡切換、搜尋「捉鬼师」「捉鬼師」「booky」、閱讀器載入／進度／回復位置／收藏、詳情頁收藏與章節排序、/me、/admin 篩選
桌面 1280×900：Edge headless 截圖正常（header 搜尋、Hero、rail、grid）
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
│  ├─ adapters/zaimanhua.mjs   # zaimanhua adapter（search/getTitle/getChapters/getPages/healthCheck）
│  ├─ lib/http.mjs             # 每域排隊、1.2s ± 400ms、retry、403/驗證偵測、SourceError
│  ├─ sync.mjs                 # discovery（rank/home/category）→ detail → pages → library.json
│  ├─ build-index.mjs          # library.json → 分塊搜尋索引
│  ├─ make-assets.mjs          # favicon.svg → icon / og PNG
│  ├─ crawl-test.mjs           # CLI debug
│  └─ smoke.mjs                # 離線測試
├─ functions/
│  ├─ i/[[path]].ts            # GET /i/:source/:key/:comicId/:chapterId/:idx
│  └─ api/health.ts
└─ src/
   ├─ data/
   │  ├─ types.ts              # Title / Chapter / PageRef / SearchRow
   │  ├─ seed.ts               # 冇 generated 時 fallback
   │  ├─ library.ts            # import.meta.glob 載入 + helper（readerHref / latestChapters / …）
   │  └─ generated/library.json# 生成：真實資料（commit；sync 會更新）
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
     → scripts/sync.mjs
         discovery：抓 /rank、首頁、分類頁 HTML 抽 comic_py
         detail：GET v4api.zaimanhua.com/api/v1/comic1/comic/detail?comic_py=...
         pages（只限熱門頭 4 部 × 頭 2 話）：GET www.zaimanhua.com/view/{py}/{comicId}/{chapterId}
     → src/data/generated/library.json（commit；sync 會保留已抓 pages）
     → scripts/build-index.mjs → public/lib/idx/meta.json + {hash}/search-N.json

② npm run build（Astro）
     → 首頁 / 排行 / 所有作品頁（靜態，SEO HTML）
     → 只有 pages.length > 0 嘅章節先出 /read/[id]；其餘章節係 L1 外連
     → sitemap

③ 讀者
     作品頁 → 章節（站內：/read/...；原站：L1 外連）
     閱讀器 → 圖片 src = /i/zaimanhua/{key}/{comicId}/{chapterId}/{idx}（production）
     圖片代理 → 驗證路徑 → R2 hit 即出 → miss 回源抓 chapter 頁抽 page_url → 抓圖 → 寫 R2 → 回傳
     書架／進度 → localStorage（jgb_books / jgb_history）
```

### 三層 mode（L0–L3）

| 層 | 行為 | 現況 |
|---|---|---|
| **L0** | 完全下架：作品頁 410、搜尋移除、R2／CF purge、crawler 不再收錄 | admin 預覽有 flag；runtime 下一 slice |
| **L1** | 只存 metadata + 章節索引；點入跳原站（預設） | ✅ 所有作品預設；只有已抓內頁嘅章節例外 |
| **L2** | 圖片經 `/i/` proxy，R2 快取 bytes；每頁回源時重新解簽名 | ✅ 4 部作品 8 話 |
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
- 作品資料只來自再漫畫；未接看漫畫／其他源；「多線路」資料模型未做。
- 首頁「探索作品」最多顯示 60 部；未有完整目錄分頁／分類頁。
- 未做帳號同步、PWA 離線、廣告、真實 analytics、上色。
- 圖片代理冇全域 rate limit、冇 403 率 metrics、冇 circuit breaker；成功後冇轉 WebP（原樣 cache，content-type 照跟）。
- sync 嘅 discovery 靠 HTML 頁面；失敗會跳過該頁；建議 GitHub Actions 加失敗通知。
- 未做 Playwright E2E（本 slice 用 smoke + 手動瀏覽器實測）。
- 版面／文案用**繁體書面語**（唔用港式口語），一鍵轉簡體；如要改返港式口語，只改 UI 字串即可。
- 版權：本站非法律意見；DMCA 流程見 `/dmca`，正式上線前搵香港 IP 律師睇一次。
