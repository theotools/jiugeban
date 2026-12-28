# 九格半 9½ — Expo React Native App MVP

九格半手機 App 第一版（Expo SDK 58 + React Native + TypeScript）。一套 code 同時跑 iOS／Android，直接共用現有 Cloudflare Pages Functions／D1／R2 API。

## 已包含

- 首頁熱門探索、熱度排行、繁簡搜尋（D1 查詢）
- 作品詳情：跨源整合資訊、可讀章節數、只看可讀 filter
- Native Reader：`/api/mobile/read/:id` JSON + `/i/` 圖片代理、閱讀進度、上一話／下一話、章節整理中頁
- 書架／閱讀紀錄／每日 9½ 簽到抽獎（本機 AsyncStorage，登入後經 Bearer token 同步 D1）
- 帳號：Email + 密碼登入／註冊、合併訪客本機資料、跨裝置同步、Plus 狀態顯示
- 離線下載：Reader 按「下載本章」，經 `expo-file-system` 儲存圖片到本機，之後離線可讀
- Push 追更骨架：`expo-notifications` 登記 Expo push token 到 `/api/me/push-token`（實際推送待後端 sync／monitor 接上）
- 廣告：預留 Plus 會員狀態；AdMob 原生 SDK 待 dev build／廣告 ID 再接（MVP 先用 Plus gating 骨架）

## API base

預設 `https://jiugeban.pages.dev`，可改 `mobile/app.json` 的 `expo.extra.apiBase` 或環境變數：

```bash
EXPO_PUBLIC_API_BASE=http://192.168.1.10:8788
```

Push 需要 `mobile/app.json` 的 `expo.extra.eas.projectId` 或 `EXPO_PUBLIC_EAS_PROJECT_ID`；未填時 App 會提示待設定，不會假裝已登記。

## 開發

```bash
cd mobile
npm install
npm run typecheck
npm run start      # Expo dev server
npm run android    # Android emulator／裝置
npm run ios        # iOS simulator（Mac）
```

## 對應後端 API

- `GET /api/mobile/home?limit=30`
- `GET /api/mobile/rank?limit=50`
- `GET /api/mobile/search?q=...`
- `GET /api/mobile/manga/:slug`
- `GET /api/mobile/read/:id`（圖片 paths 相對 `/i/...`，App 自動加 API base）
- `POST /api/auth/register` / `login` / `logout`、`GET /api/auth/me`（mobile 用 `Authorization: Bearer <token>`）
- `GET /api/me/state`、`POST /api/me/sync`（`mode=merge|replace`）、`POST /api/me/progress`、`POST /api/me/push-token`

## 限制（MVP）

- 未有真正商店上架、EAS Build、AdMob 廣告單元、真實付款（Plus 只讀 entitlement）。
- Push 只完成 token 登記；新話推送發送器未接。
- 圖片 proxy 仍依來源站可用性；部分來源（如 Manhuagui 的 hamreus CDN）需 production 網絡驗證。
- 未經真機／模擬器人手測試（已通過 `tsc --noEmit` 及對應 API E2E）。
