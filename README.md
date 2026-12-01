# NTUSA Website

這個專案是 NTUSA 官網的 Next.js 應用程式，除了首頁內容展示，也包含文章投稿、審核流程、Google Workspace 權限判斷與郵件通知。

## 功能概覽

- 首頁顯示已通過審核的文章
- `/merchants` 顯示公關部 Google Sheet 中已上架的特約商家與優惠，支援中英文、搜尋、地圖檢視及商家詳情
- 使用 Google OAuth 登入，且僅允許 `@ntusa.ntu.edu.tw` 帳號
- 依 Google Workspace 群組決定使用者角色與部門
- 提供文章編輯器、送審、退回、核准、重新送審流程
- 上傳文章封面圖片到 Cloudflare R2
- 使用 Resend 寄送送審與審核結果通知信

## 技術棧

- Next.js 16 + React 19
- TypeScript
- NextAuth
- Prisma + PostgreSQL
- Cloudflare R2
- Resend
- next-intl

## 角色與權限

- `admin`
  - 目前由 `infor@ntusa.ntu.edu.tw` 群組成員取得
  - 可審核文章，也可管理其他文章
- `reviewer`
  - 為 `pr-dept@ntusa.ntu.edu.tw` 群組成員
  - 可在 `/review` 審核文章
- `editor`
  - 一般部門成員
  - 可撰寫、編輯、重新送審自己的文章

## 主要頁面

- `/`：首頁，僅顯示 `APPROVED` 文章
- `/editor`：新增文章
- `/editor/[id]`：編輯既有文章
- `/review`：審核後台

## 開發前準備

請先安裝以下服務或帳號：

- Node.js 18+，建議使用目前 LTS
- PostgreSQL
- Google OAuth Client
- Google Workspace Service Account，並啟用 Domain-Wide Delegation 與 Admin SDK Directory API
- Cloudflare R2 Bucket
- Resend API Key

## 本機啟動

1. 安裝套件

```bash
npm install
```

2. 複製環境變數檔

```bash
cp .env.example .env
```

3. 填入 `.env` 內容後，初始化 Prisma

```bash
npx prisma generate
npx prisma db push
```

4. 啟動開發伺服器

```bash
npm run dev
```

預設網址是 `http://localhost:3000`。

## 環境變數說明

### 必填

- `DATABASE_URL`
  - PostgreSQL 連線字串(目前db架在vm中)
- `NEXTAUTH_SECRET`
  - NextAuth session secret
- `NEXTAUTH_URL`
  - 本機通常是 `http://localhost:3000`，正式站請填正式網址
- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
  - Google OAuth 登入設定
- `GOOGLE_SERVICE_ACCOUNT_EMAIL`
- `GOOGLE_PRIVATE_KEY`
- `GOOGLE_WORKSPACE_ADMIN_EMAIL`
  - Google Workspace 群組查詢與角色判斷使用
- `MERCHANTS_SHEET_ID`
  - 特約商家資料表 ID；啟用特約商家頁面時必填，缺少時頁面顯示載入失敗狀態
- `MERCHANTS_SERVICE_ACCOUNT_EMAIL`
- `MERCHANTS_PRIVATE_KEY`
  - 特約商家專用服務帳號憑證；僅需取得網站專用試算表的檢視權限
- `R2_ACCOUNT_ID`
- `R2_ACCESS_KEY_ID`
- `R2_SECRET_ACCESS_KEY`
- `R2_BUCKET_NAME`
- `NEXT_PUBLIC_R2_PUBLIC_URL`
  - 封面圖上傳與公開讀取使用
- `RESEND_API_KEY`
  - 寄送送審通知與審核通知信

### 選填

- `NEXTAUTH_CLIENT_SECRET`
  - 若有額外代理或舊設定需求可提供；未填時會退回使用 `GOOGLE_CLIENT_SECRET`
- `REVIEWER_EMAILS`
  - 逗號分隔的通知收件人，預設為 `pr-dept@ntusa.ntu.edu.tw`

## 開發流程說明

### 特約商家資料

資料來源是公關部「特約商店資料庫（官網公告版）」Google Sheet 的四個分頁：`分類`、`適用對象`、`優惠店家`、`優惠內容`。每頁第一列是程式欄名、第二列是中文說明，資料從第三列開始。伺服器讀取時只使用這些公開欄位；商家與優惠的 `publish_status` 都必須為 `TRUE`，且優惠未過期才顯示。沒有有效優惠的商家不顯示，英文欄位未填時暫以中文顯示。資料表更新後，網站會在六小時快取到期後的下次造訪重新讀取；期限依台北日期判斷。搜尋及分類篩選在瀏覽器處理，詳情頁可直接開啟 `/merchants/{mer_id}`。

在 Google Cloud 啟用 Sheets API，建立不具網域全面委派權限的特約商家專用服務帳號，將**不含內部聯絡與合約資料**的網站專用試算表以「檢視者」分享給 `MERCHANTS_SERVICE_ACCOUNT_EMAIL`，並在網站執行環境設定 `MERCHANTS_SHEET_ID`、`MERCHANTS_SERVICE_ACCOUNT_EMAIL` 與 `MERCHANTS_PRIVATE_KEY`。讀取使用此服務帳號本身的唯讀身分，不透過管理員代理，也不共用 Admin SDK 的憑證。Sheet 無需發佈至網路；金鑰只放伺服器環境變數，不能放進 `NEXT_PUBLIC_` 變數或 Git。staging 與正式環境都需設定；沒有設定時網站顯示錯誤與重試，不會使用示範資料。CI 建置不會請求 Google Sheet。

#### 地圖座標

`/merchants?view=map` 會把找得到位置的商家標在地圖上（底圖為內政部國土測繪中心臺灣通用電子地圖）。網站依下列順序決定每家店的位置，公關部通常不需要另外填座標：

1. `優惠店家` 分頁的選填欄位 `coordinates`（第 1 列欄名、第 2 列填「座標」），格式為 Google Maps 圖釘按右鍵複製的 `25.0170553, 121.5323589`。也接受分開的 `latitude`、`longitude` 欄。有填就以試算表為準，可用來修正自動定位錯誤的店家。
2. 電腦版 Google Maps 分享的 `gmaps_link`：連結內含店家圖釘座標。
3. 手機分享的 `gmaps_link`（網址結尾 `?g_st=ic`）：連結內含地址，網站以臺北市、新北市政府開放的門牌位置資料比對出座標（`lib/taiwan-address.mjs`、`lib/address-lookup.mjs`）。

都找不到時，商家仍會出現在清單，地圖頁註明「位置待確認」。由連結取得的位置會快取一天。

門牌資料存在資料表 `AddressPoint`（臺北市約 24.5 萬筆、新北市約 41.3 萬筆一樓門牌，約 100 MB），由 `npm run geo:import` 從[臺北市](https://data.gov.tw/dataset/155472)與[新北市](https://data.gov.tw/dataset/168887)門牌位置數值資料下載、將 TWD97 座標換算為經緯度後匯入；每個城市在單一交易內替換，資料筆數異常時不會覆蓋舊資料。staging 與正式環境部署時會執行 `npm run geo:import -- --if-stale`，只在超過 30 天未匯入時重新匯入，匯入失敗不會中斷部署。

執行 `npm run merchants:coords` 可查看每家店在地圖上會使用的位置與來源（試算表、連結圖釘、門牌比對或待確認）；比對門牌需要 `DATABASE_URL`。工具只讀取試算表與資料庫，不會寫入。

目前匯出範本有兩處要在 Google Sheet 修正：`優惠店家` 的 Google Maps 網址驗證誤套到 B～D 欄，應只套 B 欄；`優惠內容` 的店家流水號公式固定指向第一家店，新增其他店家優惠時應改用可選店家 ID。建議後續增加獨立 `offer_id` 方便穩定維護。第一版沒有地區與優惠類型篩選，這些資料欄位及功能可在後續加入。

### 文章生命週期

1. 使用者在 `/editor` 建立文章
2. 新文章預設寫入 `PENDING`
3. 系統寄送待審核通知給 `REVIEWER_EMAILS`
4. 公關部成員或資訊部管理員可在 `/review` 核准或退回
5. 文章核准後才會出現在首頁
6. 已有文章被修改後，狀態會重設為 `PENDING` 並重新送審

### 權限來源

- 使用者登入後，系統會從 Google Workspace 群組判斷部門
- `infor@ntusa.ntu.edu.tw` 成員會被視為 `admin`
- `pr-dept@ntusa.ntu.edu.tw` 成員會被視為 `reviewer`
- 其他 `@ntusa.ntu.edu.tw` 群組成員預設為 `editor`

## 常用指令

```bash
npm run dev
npm run lint
npm run test
npm run test:e2e
npm run build
npm run verify:release
npm run merchants:coords   # 檢查特約商家在地圖上的位置與來源（唯讀）
npm run geo:import         # 匯入臺北市、新北市門牌座標（加 -- --if-stale 只在超過 30 天時匯入）
```

## 部署

目前正式環境的架構應為：

- `PM2` 啟動 Next.js 應用程式
- `Caddy` 負責 HTTPS 與反向代理到 Next.js 服務

部署前至少應先確認：

```bash
npm run verify:release
```

### 重新部署應用程式

```bash
pm2 restart ntusa-website
```

### 資料庫遷移

部署請使用 `npm run db:migrate`（Prisma Migrate），不要使用 `prisma db push`。`staging` 的 Vercel GitHub Actions 會使用 GitHub `staging` Environment Secret `STAGING_DATABASE_URL` 套用遷移，這個連線字串必須指向 Vercel Preview 使用的同一個資料庫；Vercel Secret 無法由 CLI 下載給 Actions。`main` 的自架部署會在建置及重啟 PM2 前，使用伺服器上的 `DATABASE_URL` 套用遷移。遷移失敗會停止部署，現有服務不會被重啟。

首次讓既有正式資料庫使用 Prisma Migrate 時，先在正式伺服器執行 `npx prisma migrate status`。若資料表已存在但沒有遷移紀錄，須先依現有 schema 確認並 baseline；不可直接對既有資料庫重跑建表遷移。staging 與正式環境應設定各自的 `DATABASE_URL`。

若無法從外部連進正式資料庫，請由可連入正式伺服器的人員，在包含本次 `prisma/migrations` 的候選發布版本、且 `DATABASE_URL` 指向正式庫的環境中，執行 `npx prisma migrate status` 與 `npx prisma db pull --print`，提供輸出以核對遷移紀錄及既有表結構；`--print` 只輸出 schema，不會覆寫 `schema.prisma`。請勿提供 `DATABASE_URL` 或其他密鑰。確認既有 `Post`、`MeetingMinute` 表與 baseline 遷移一致後，才能對正式庫執行 `npx prisma migrate resolve --applied 20260901000000_baseline_existing_schema`。最後再次執行 `npx prisma migrate status`，確認僅剩預期的新遷移，再推送 `main`。

### Caddy 注意事項

- `NEXTAUTH_URL` 應設為正式站的 `https` 網址
- Caddy 需將正式網域反向代理到 PM2 啟動中的 Next.js 服務
- 若 Caddy 代理的不是預設埠，請同步確認 PM2 啟動參數與 Caddy 設定一致

如果部署方式、網域或代理規則有變動，請一併更新這份 README，避免文件和實際環境脫節。
