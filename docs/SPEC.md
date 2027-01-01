# CookieFrame 餅餅相框：規格書

| 項目 | 內容 |
|---|---|
| 狀態 | 規格定案，尚未開工 |
| 日期 | 2026-12-21 |
| 專案名稱 | CookieFrame（暫定，尚未檢查是否撞名） |
| 參考專案 | ImmichFrame `main`，commit `bb87a50`（v1.0.40 之後） |
| Immich 支援 | v4.x 為主，相容 v3.3.0 以上 |

標示說明：

- **預設**：開工時直接採用，可在後台修改。
- **待調**：初始值，需要用真實照片調整。
- **待驗證**：尚未實測，動工時先確認。

---

## 1. 目標

一句話：**所有運算都在 NAS 完成，相框每次只收一張和螢幕同尺寸的成品圖。**

### 1.1 要做

| # | 目標 |
|---|---|
| G1 | 照片、時鐘、人物遮擋、天氣、行程、通知全部在伺服器合成 |
| G2 | 依每台相框的實際像素出圖 |
| G3 | 像手機鎖定畫面一樣，讓人物遮住部分時鐘 |
| G4 | 沿用 ImmichFrame 的 API，官方 App 可直接連線 |
| G5 | 支援 Immich v4 |
| G6 | 多主題、每台相框各自設定、繁體中文後台 |
| G7 | Home Assistant 即時通知卡 |

### 1.2 不做

- 相框端的任何動畫、轉場、模糊、影片播放
- 老照片修復
- 原版的自訂 CSS
- NVENC 影片轉碼
- 多使用者與權限分級

### 1.3 之後再做

自動拼貼、依天氣或時段選照片、時光對照、AI 圖說、依房間裡的人選照片、手機遙控。

---

## 2. 架構

```text
Immich v3.3+ / v4 ──┐
Open-Meteo ─────────┤
iCal 行事曆 ────────┼──► server（Bun）──► 成品 JPEG ──► 相框（App 的 WebView）
Home Assistant ─────┘        │
                             ├──► 影像子行程（sharp、Takumi）
                             └──► 去背子行程（ONNX Runtime，CPU 或 NVIDIA GPU）
```

只有一個容器。影像處理和去背各在伺服器啟動的子行程執行，做完就結束，把記憶體全部還給系統。記憶體不足時只會結束子行程，伺服器不受影響。

| 行程 | 職責 | GPU |
|---|---|---|
| `server` | API、選照片、後台、排程。不載入 sharp、Takumi 和字型 | 否 |
| 影像子行程 | 解碼、裁切、排版、出圖、編碼；閒置 5 秒就結束，下次需要時再啟動 | 否 |
| 去背子行程 | 去背，只回傳灰階遮罩 | 選用 |

去背無法使用時，相框必須照常運作，時鐘改放最上層。

### 2.1 出圖流程

| 步驟 | 工作 | 工具 | 頻率 |
|---|---|---|---|
| 1 | 選照片並過濾 | server | 每批 |
| 2 | 下載來源圖 | Immich API | 每張照片一次 |
| 3 | 去背 | BiRefNet | 每張照片一次 |
| 4 | 決定裁切與時鐘位置 | server | 每張照片 × 裝置 × 主題 |
| 5 | 裁切、縮放底圖與人物圖 | sharp | 同上 |
| 6 | 疊出照片、時鐘、人物、通知 | Takumi，輸出 RGBA | 每次出圖 |
| 7 | 校色、抖色、編碼 | sharp | 每次出圖 |

步驟 2 到 5 會提前準備好下一張照片。

---

## 3. 技術選型

版本為 2026-12-21 npm 上的最新版，開工時鎖定。「—」表示未查，開工時決定。

| 部分 | 選擇 | 版本 |
|---|---|---|
| 執行環境 | Bun + TypeScript | 1.5.0 |
| HTTP | Hono | 5.0.4 |
| 驗證 | Zod | 4.6.7 |
| 資料庫 | `bun:sqlite` + Drizzle ORM | 0.45.4 |
| 工作佇列 | p-queue，狀態存 SQLite | 10.0.0 |
| Immich 用戶端 | `@immich/sdk`，外包一層自己的 adapter | 4.0.0 |
| 影像處理 | sharp | 0.35.6 |
| 排版 | Takumi（`takumi-js`）+ JSX | 2.23.2 |
| 行事曆 | ical.js | 2.2.1 |
| 後台 | React + Vite | 19.3.1 / 8.4.5 |
| 後台路由、資料 | TanStack Router / Query | 1.171.0 / 5.108.9 |
| 後台介面 | shadcn/ui + Tailwind 4 | — |
| 後台表單、API | React Hook Form + Zod、Hono RPC | — |
| 相框頁 | 純 HTML + ES5 JavaScript，不用框架 | — |
| 去背 | `onnxruntime-node` + BiRefNet（ONNX） | 1.31.1 |
| 測試 | `bun test`、pixelmatch、Playwright | — |
| 部署 | Docker Compose + GHCR | — |

### 3.1 專案結構

```text
cookieframe/
├─ apps/
│  ├─ server/     # API、排程、出圖
│  ├─ admin/      # React 後台
│  └─ frame/      # 相框頁
├─ packages/
│  ├─ themes/     # Takumi 主題
│  ├─ render/     # 版面、遮擋、合成；伺服器與後台共用
│  ├─ immich/     # v3 / v4 adapter
│  └─ shared/     # 型別與設定 schema
├─ tools/
│  ├─ matting-model/  # 建置時匯出去背模型
│  └─ matting-cuda/   # :cuda 映像檔的 NVIDIA 函式庫
└─ compose.yml
```

### 3.2 主題元件限制

主題是畫一次就結束的純函式，在伺服器和後台的 Web Worker 都會執行。不可使用 `useState`、`useEffect`、事件或 shadcn/ui 元件，資料一律由 props 傳入。

---

## 4. Immich 相容

### 4.1 版本政策

| Immich | 支援 |
|---|---|
| 4.x | 主要目標，CI 必測 |
| 3.3.0 – 3.4.x | 相容，CI 測 3.4.3 |
| 低於 3.3.0 | 拒絕，後台顯示升級提示 |
| 5.x 以上 | 允許嘗試，後台顯示「尚未驗證」警告 |

啟動時、儲存設定時、每 6 小時各呼叫一次 `GET /server/version`。不可只因主版本較新就拒絕連線。

### 4.2 v3 → v4 對本專案的影響

以下由 v3.4.3 與 v4.0.0 的官方 OpenAPI 檔逐項比對得出。所用端點的路徑、參數、權限都沒有改變，差異在資料內容。

| v4 變更 | 處理方式 |
|---|---|
| `AssetMediaSize` 移除 `original` | 原圖一律呼叫 `GET /assets/{id}/original` |
| 資產回應移除 `resized` | 不讀取此欄位 |
| 人物 `name`、`thumbnailPath` 可為 `null` | adapter 轉成空字串，舊 API 不輸出 `null` |
| 搜尋回應移除 `albums`、`facets`、`total` | 不依賴這些欄位，張數改查 `/search/statistics` |
| 搜尋分頁改用 `cursor` | v4 用 `cursor`；v3 的 `smart` 搜尋用 `page` |
| 預覽圖可設為 JPEG XL，並可能帶 HDR | 見 4.4 |
| OpenAPI 改為 3.1 | 使用官方 SDK，不自行產生程式碼 |
| 請求內容預設只收 JSON | 一律送 `Content-Type: application/json` |
| 檢查 `Origin` 是否與主機相符 | 伺服器對伺服器的請求不送 `Origin` |

### 4.3 使用的端點與 API 金鑰權限

| 端點 | 用途 | 權限 |
|---|---|---|
| `POST /search/random` | 隨機選照片 | `asset.read` |
| `POST /search/statistics` | 計算張數 | `asset.statistics` |
| `POST /search/smart` | 收據過濾（輔助） | `asset.read` |
| `GET /assets/{id}` | 照片資訊 | `asset.read` |
| `GET /assets/{id}/ocr` | 判斷收據、文件 | `asset.read` |
| `GET /assets/{id}/thumbnail` | 預覽圖、大圖 | `asset.view` |
| `GET /assets/{id}/original` | 原圖 | `asset.download` |
| `GET /assets/{id}/video/playback` | 從影片取一格、相容舊端點 | `asset.view` |
| `GET /memories` | 回憶 | `memory.read` |
| `GET /faces` | 人臉位置 | `face.read` |
| `GET /albums`、`/people`、`/tags` | 後台選單 | `album.read`、`person.read`、`tag.read` |
| `GET /people/{id}/thumbnail` | 後台人物頭像 | `person.read` |
| `GET /server/version` | 版本檢查 | 無 |

後台「連線測試」逐項檢查權限，列出缺少的項目。缺少選用權限時停用對應功能，不中斷播放。

### 4.4 來源圖

1. 預設取 `size=preview&edited=true`。沒有編輯過的照片會自動回傳一般預覽圖；省略 `edited` 則會拿到編輯前的版本。
2. 裁切後像素不足時改取 `size=fullsize`：
   - 照片在 Immich 編輯過（`isEdited=true`）：加 `edited=true`。
   - 未編輯過：不加 `edited`。瀏覽器可直接顯示的格式會轉址到原圖，需要 `asset.download` 權限；加了反而可能退回預覽圖。
   - 下載後立即縮到相框所需的大小再快取，足以讓最小的裁切（最大裁切的 72%）填滿畫面，不裁切也不放大。去背與合成都使用這個版本。
3. 失敗時退回 `preview`，再失敗就跳過這張。
4. 只跟隨同一主機的轉址，避免把 API 金鑰送到別處。
5. 依 `Content-Type` 判斷格式，不看副檔名。
6. HDR 圖轉成 sRGB SDR。帶增益圖的 JPEG 直接使用其 SDR 底圖。

**待驗證**：sharp 的 npm 預編譯版是否能解 JPEG XL 與 HEIC。若不能，`server` 映像檔改用含 libjxl、libheif 的 libvips 編譯 sharp。

---

## 5. API

### 5.1 沿用 ImmichFrame 的端點

路徑、參數、回應欄位全部維持不變，**不增加欄位**。

| 方法 | 路徑 | 行為 |
|---|---|---|
| GET | `/api/Asset` | 播放清單，已套用過濾 |
| GET | `/api/Asset/{id}/AssetInfo` | 不變 |
| GET | `/api/Asset/{id}/AssetFaces` | 不變 |
| GET | `/api/Asset/{id}/AlbumInfo` | 不變 |
| GET | `/api/Asset/{id}/Asset` | 縮放後的照片，**不含時鐘、不裁切**；影片直接轉送並支援 Range |
| GET | `/api/Asset/{id}/Image` | 同上，已棄用但保留 |
| GET | `/api/Asset/RandomImageAndInfo` | 縮放後的照片，不含時鐘 |
| GET | `/api/Config` | 欄位不變，值可依裝置不同 |
| GET | `/api/Config/Version` | 本專案版本 |
| GET | `/api/Weather` | 不變 |
| GET | `/api/Calendar` | 不變 |
| GET / POST / PUT | `/api/Admin/Status`、`/Setup`、`/Settings`、`/Settings/TestAccount` | 不變 |

- 舊端點不裁切，是因為人臉座標以整張照片為準。
- `/api/Config` 對弱效能裝置固定回傳：`imageZoom=false`、`imagePan=false`、`showProgressBar=false`、`transitionDuration=0`、`style="none"`。
- `clientIdentifier` 沿用原版規則：移除 `-` 等符號後再比對。

### 5.2 新端點：相框

| 方法 | 路徑 | 用途 |
|---|---|---|
| POST | `/api/Device/CheckIn` | 回報寬、高、DPR、User-Agent |
| GET | `/api/Frame/Next?clientIdentifier=&after=` | 等待並取得下一張成品圖 |
| GET | `/api/Frame/Fallback?clientIdentifier=` | 斷線備用圖，不含時鐘 |
| POST | `/api/Frame/Input` | 回報點擊座標或按鍵 |

`GET /api/Frame/Next` 細節：

| 項目 | 規格 |
|---|---|
| 首次請求 | `after` 留空，立即回傳目前畫面 |
| 之後請求 | 帶上一張的編號；畫面有變才回傳 |
| 成功 | `200`、`image/jpeg`，標頭 `X-Frame-Id` |
| 逾時 | 70 秒沒有新圖時回 `204`，相框立即重新請求 |
| 快取 | `Cache-Control: no-store` |
| 伺服器設定 | Bun 的 `idleTimeout` 設為 120 秒，避免連線提早中斷 |
| 重複連線 | 同一裝置只保留最新的請求 |

### 5.3 新端點：通知

`POST /api/Notify`，使用獨立的 `NotifyToken`。

| 欄位 | 型別 | 說明 |
|---|---|---|
| `title` | string，必填 | 最多 40 字 |
| `message` | string | 最多 120 字 |
| `icon` | string | 內建圖示名稱 |
| `imageUrl` | string | 只允許後台白名單內的主機 |
| `durationSec` | number | **預設** 30，範圍 5–600 |
| `priority` | `normal` / `high` | `high` 可在夜間顯示 |
| `tag` | string | 相同 tag 取代舊通知 |
| `devices` | string[] | 留空代表全部裝置 |

`DELETE /api/Notify/{tag}` 可提前收起通知。

通知卡和玻璃時鐘是同一種玻璃：邊緣一圈會折射照片，左上與右下角受光，後方照片依通透度模糊。照片太亮時自動壓暗，讓內文對比至少有 4.5:1。卡片畫在主題的所有內容之上，不影響文字陰影與漸層的強度。夜間主題維持不透光的暗色卡片，復古桌面主題用自己的訊息視窗。

Home Assistant 範例：

```yaml
rest_command:
  cookieframe_notify:
    url: "http://NAS_IP:8080/api/Notify"
    method: POST
    headers:
      Authorization: "Bearer YOUR_NOTIFY_TOKEN"
    content_type: "application/json"
    payload: >
      {{ {"title": title, "message": message, "tag": tag,
          "durationSec": duration | default(30)} | tojson }}
```

### 5.4 新端點：後台

| 路徑 | 用途 |
|---|---|
| `/api/Admin/Devices` | 裝置列表、設定、遠端指令 |
| `/api/Admin/Library` | 相簿、人物、標籤清單與符合張數 |
| `/api/Admin/Preview` | 以指定裝置、主題、照片出圖 |
| `/api/Admin/Photos/{id}` | 查看遮罩、隱藏照片、停用景深、重算 |
| `/api/Admin/Jobs` | 去背與過濾進度、暫停、繼續 |
| `/api/Admin/Cache` | 用量與清除 |

### 5.5 驗證

| 對象 | 方式 |
|---|---|
| 相框 | `AuthenticationSecret`，Bearer；沿用原版，未設定時不驗證 |
| 後台 | 管理密碼，Bearer；`IMMICHFRAME_ADMIN_PASSWORD` 優先 |
| 通知 | `NotifyToken`，Bearer；未設定時停用此端點 |

`/api/Config` 沿用原版，不需驗證，因此不可放入任何敏感資料。

---

## 6. 裝置與相框頁

### 6.1 解析度

1. 相框頁啟動、旋轉或視窗改變時回報。
2. 實際像素 = `innerWidth × DPR`、`innerHeight × DPR`，四捨五入。
3. 後台可手動覆寫寬、高、旋轉角度。
4. 「識別」會顯示裝置名稱、解析度與 1px 線條測試圖，用來確認沒有被二次縮放。
5. 未回報的原生 App 由後台手動指定；未指定時送 Immich 預覽圖。

#### 確認與封存

- 新相框第一次連線時不播放照片，只顯示「等待確認」與四碼代碼。後台「相框」頁核對代碼並允許後，立即開始播放。
- 加入此功能前已連線過的相框視為已確認。刪除相框等於撤銷，再次連線需重新確認。
- 後台停用時（設定檔模式，或沒有管理密碼）無法確認，因此直接播放。
- 這只管相框頁的播放。原版相容的 `/api/Asset` 等端點仍由 `AuthenticationSecret` 控管。
- 離線滿 7 天自動封存：從後台清單收起，設定保留，重新連線即恢復，不需再次確認。

### 6.2 相框頁

| 項目 | 規格 |
|---|---|
| 內容 | 黑底加一個 `<img>` |
| 語法 | ES5、`XMLHttpRequest`，不用 polyfill |
| 大小 | JS 小於 10 KB |
| 換圖 | 新圖解碼完成後才替換，釋放舊的 blob URL |
| 禁用 | 動畫、`backdrop-filter`、`mask-image`、Service Worker |
| 網址參數 | 沿用 `?client=` 與 `?authsecret=` |
| 按鍵 | 沿用原版：`→` 下一張、`←` 上一張、空白鍵暫停、`i` 照片資訊 |
| 點擊 | 左 1/3 上一張，右 1/3 下一張，中間暫停 |

保留按鍵是為了相容官方 App 與遙控器。App 的遠端指令是否透過按鍵觸發，**待驗證**。

### 6.3 斷線

| 狀況 | 行為 |
|---|---|
| 請求失敗 | 依 1、2、5、10、30 秒間隔重試 |
| 90 秒沒有新圖 | 換上不含時鐘的備用圖，避免顯示錯誤時間 |
| 恢復連線 | 立即取得目前畫面 |
| Immich 離線 | 用快取照片繼續播放，時鐘照常更新 |

---

## 7. 出圖

### 7.1 何時出圖

| 事件 | 行為 |
|---|---|
| 每分鐘整點 | 提前畫好，準時送出 |
| 換照片 | 依 `Interval`，**預設** 45 秒；後台「相框」頁可改，所有相框共用，改完立即重新計時 |
| 通知出現或收起 | 立即重畫 |
| 按鍵、點擊、後台修改 | 立即重畫 |
| 裝置離線超過 2 分鐘 | 停止出圖，也不再挑選或準備新照片 |

時間以伺服器為準，容器需設定 `TZ=Asia/Taipei`。不顯示秒數。

### 7.2 裁切

- 輸出尺寸等於裝置像素，不多留邊。
- 裁切優先順序：已命名人臉、其他人臉、主體遮罩、畫面中央。
- 裁切必須保留至少 97% 的頭部與每張已命名人臉、55% 的主體，否則改用完整照片。頭頂離上緣不到畫面高度的 9% 時扣分，寧可少留一點身體。
- 裁切後剩餘面積低於 45%（**待調**）時不強制填滿，改用模糊背景加完整照片。
- 照片區是橫的而照片是直的時，再挑一張直式照片並排（`classic`、`lockscreen`、`agenda`、`bubble`），地點與日期各自標在所屬的照片上。任一張裁切後填不滿半邊，或找不到第二張，就只顯示一張。
- 不放大超過 1.5 倍（**待調**）；超過就縮小照片，以模糊背景補滿。

### 7.3 編碼與面板校色

| 設定 | 預設 | 說明 |
|---|---|---|
| 格式 | JPEG | 轉 sRGB，移除 EXIF |
| 品質 | 85 | 每台裝置可調 |
| 色溫、對比、飽和、Gamma | 不調整 | 每台裝置可調 |
| 銳利度 | 輕微 | 縮圖後套用 |
| 抖色 | 關 | 可模擬 6-bit 或 5-6-5 面板 |

JPEG 壓縮會抹掉抖色的細點。開啟抖色時，品質自動提高到 95 並使用 4:4:4 色度取樣，檔案會明顯變大。**待驗證**：實際效果是否值得。

### 7.4 影片

不播放影片。`ShowVideos=true` 時，用 FFmpeg 從影片取 5 個時間點，選最清楚的一格當照片。

---

## 8. 景深

### 8.1 去背

| 項目 | 規格 |
|---|---|
| 執行方式 | 伺服器以 `Bun.spawn` 啟動子行程，用 IPC 傳圖；第一張照片需要時才啟動 |
| 模型 | BiRefNet-matting，權重固定版本並檢查雜湊值，建置映像檔時匯出成 ONNX |
| 輸入、輸出 | 縮放為 1024 × 1024 送入模型；遮罩存成 8-bit 灰階 PNG，長邊最多 2048 px |
| 裝置 | `MATTING_DEVICE`＝`auto`、`cpu` 或 `cuda`。`auto` 在有 CUDA 函式庫時先試 GPU，失敗改用 CPU 並顯示原因；`cuda` 失敗時不改用 CPU |
| 同時處理 | 1 張 |
| 卸載 | 閒置 5 分鐘結束子行程，釋放全部記憶體與顯存（**預設**） |
| 等待上限 | 出圖最多等 30 秒，之後先不用遮罩；去背繼續執行，結果供下次使用 |
| 逾時 | 子行程 5 分鐘沒有回應就強制結束 |
| 失敗 | 子行程結束、逾時或回報錯誤時，停用 1 分鐘後重試，最多 3 次 |

遮罩以「照片 checksum + 編輯狀態 + 模型版本」為鍵，所有裝置共用。

### 8.2 時鐘遮擋條件

用 Takumi 單獨畫出時鐘，再以**實際數字像素**與遮罩比對。以下皆為**待調**：

| 條件 | 門檻 |
|---|---|
| 主體占畫面 | 2–70% |
| 時鐘整體被遮 | 4–35% |
| 單一數字被遮 | 不超過 55% |
| 數字上半部被遮 | 不超過 35% |
| 重疊區的半透明像素 | 不超過 25% |

### 8.3 選位

1. 列出候選裁切位置，以及五種時鐘位置：上方置中、左上、右上、左下、右下。時鐘在下方時，日期貼近底邊，地點、通知與資訊卡改放上方。並排時不用上方置中，以免壓在接縫上。
2. 移除不符合上表的組合。
3. 依遮擋量、人臉完整度、壓到主體的面積、裁切損失評分，取最高分。
4. 全部不合格時，時鐘放在最上層，並避開人臉。

原則：**寧可不遮，也不要看不出時間。** 分鐘改變後數字形狀不同，因此每分鐘重新檢查；位置固定不動，只切換是否遮擋。

---

## 9. 主題

| 代號 | 名稱 | 內容 | 需要去背 |
|---|---|---|---|
| `classic` | 經典 | 接近原版外觀，含直式並排 | 否 |
| `lockscreen` | 鎖定畫面 | 大時鐘，人物在時鐘前方，含直式並排 | 是 |
| `cover` | 雜誌封面 | 地名、年份大字在人物後方 | 是 |
| `gallery` | 藝廊 | 美術館展牆：照片裝裱掛在牆上，旁邊的展籤寫作品資訊和現在時間 | 否 |
| `agenda` | 日程 | 照片加瑞士國際主義風格的時刻表：時間、天氣、今日行程，含直式並排 | 否 |
| `cinema` | 電影 | 上下黑邊與字幕式地點日期，可開啟人物出框 | 出框時需要 |
| `bubble` | 泡泡 | 重疊的圓胖數字，顏色取自照片，放在四個角落之一，含直式並排 | 是 |
| `words` | 文字時鐘 | 45 個中文字排成方陣，亮起的字連起來就是現在時間，放在避開人物的角落，含直式並排 | 建議 |
| `calendar` | 日曆 | 照片加撕頁日曆：國曆、農曆、節日或節氣、時間、天氣，含直式並排 | 否 |
| `stamp` | 郵票 | 照片印成郵票貼在航空信封上，郵戳就是現在的日期和時間 | 否 |
| `desktop` | 復古桌面 | 九〇年代電腦桌面，照片、時鐘、天氣、今日行程各開一個視窗，含直式並排 | 否 |
| `seasons` | 歲時記 | 宣紙上由右至左直排節氣、時辰、農曆，蓋上年份印章，照片像冊頁貼在一旁 | 否 |
| `night` | 夜間 | 低亮度時鐘與當晚月相，可不顯示照片 | 否 |

共通設定：字型、字級、顏色（自動或手動）、日期格式、12/24 小時制、邊距、顯示項目。

- 每台裝置可設定白天與夜間主題，以及切換時間。夜間時段可以關閉（`nightEnabled`），關閉後整天使用白天主題，一般通知也不再隱藏。
- 電影主題的人物出框：重新挑裁切，讓頭超出畫面上緣，占上方黑邊的 20% 至 52%，時間與日期排在剩下的空間。頭頂貼齊照片邊緣、人物寬度超過畫面的 55%、直式照片在橫式相框上，都照原樣顯示。
- 泡泡主題：每個數字各自旋轉 4 至 11 度並上下錯開，由到這一位為止的時間決定，所以同一分鐘重畫不變，分鐘變動時小時不動。四個角落中選最不碰到人物的一角，日期與地點放在對面邊緣。色相取照片中常見、又和時鐘後方不同的顏色，明暗依後方調整；同一張照片的顏色不隨時間改變。指定文字顏色時，改用該色的色相。時鐘樣式選玻璃時，數字改成透明玻璃，預設無色；文字顏色選「照片色」（`photo`）或指定顏色時，顏色集中在邊緣，中間仍近乎全透明。玻璃會折射照片和後面那個數字；沒有照片時維持實心。
- 鎖定畫面與泡泡主題的天氣畫成圖示，和氣溫、天氣描述一起放在時鐘對面邊緣的右側；泡泡主題的日期在左側。`weatherStyle` 選玻璃（`glass`，預設）或平面（`flat`），兩者圖形相同；沒有照片時一律用平面。左右放不下時，天氣移到日期上方。圖示代號不認得時改顯示文字。
- 玻璃通透度（`glassClarity`，0 至 1，預設 0.5）由時鐘、天氣圖示和通知卡共用。0 是霧面，後方照片模糊且底色較濃；1 是純透明，中間幾乎沒有底色，只靠邊緣的顏色、折射和亮線看出形狀；0.5 是各種玻璃原本的樣子。
- 文字時鐘：一律用口語的 12 小時說法（例如「現在是下午兩點零五分」），不受 12/24 小時制影響。底板永遠在人物上方，選角落時最避免碰到頭，寧可壓在身體上；沒有去背時只看人臉位置。
- 日曆：日期、農曆和節氣是主題本身，不受「日期」開關影響。平日深藍、星期六綠、星期日紅。農曆取自 `Intl` 的農曆曆法，節氣由太陽黃經計算，兩者都以 UTC+8 為準；當天沒有節日或節氣時，顯示距離下一個節氣的天數。
- 郵票：照片完整顯示，不裁切。郵戳的波浪線會跨過郵票邊緣，但停在人臉之前。
- 復古桌面：沒有行程或關閉行程時，改開當月月曆。文字顏色套用在時鐘數字上，選深色時面板改成淺色液晶。
- 藝廊：照片完整顯示，不裁切，外圍依序是卡紙斜切面、卡紙和黑色細框。展籤依美術館慣例寫標題（照片說明，沒有時用地點，都沒有時寫「無題」）、地點與年份、媒材，分隔線以下是時間、日期和天氣。橫式畫面展籤掛在作品右側並對齊框底，直式畫面放在作品下方。
- 日程：米白底、黑色無襯線字、單一紅色，以橫線分欄。行程排成時刻表，左欄是開始與結束時間，右欄是標題。已結束的行程轉灰，進行中或下一個行程的時間標紅。
- 夜間：時鐘上方畫當晚的月亮和農曆日期。月相由平均朔望月推算，誤差約半天；以北半球所見為準，上弦前後亮面在右。月亮亮面用暗色，不比時鐘亮。
- 歲時記：節氣、農曆和印章是主題本身，不受「日期」開關影響。最大的字是當天所在的節氣，遇到節日改寫節日，節氣移到最左欄；平日最左欄寫距離下一個節氣的天數。時辰依十二時辰寫成「巳初二刻」：子時從 23:00 起，每個時辰分初、正兩半，每半四刻，整點不寫刻；關閉「時鐘」時不顯示時辰和數字時間。日期以午夜換日，不採子時換日。印章是干支加生肖，例如「丙午馬年」。下方橫排保留數字時間、國曆日期、天氣和照片地點。字級放大上限 110%。
- 日曆、郵票、復古桌面、藝廊的版面固定，字級放大有上限：日曆 100%、復古桌面 110%、郵票與藝廊展籤 115%。
- 去背不可用時，`lockscreen` 與 `cover` 改把文字放最上層。
- 文字與背景對比不足時，自動加陰影或漸層。
- 字型隨映像檔內建繁體中文字型，需採可再散布的授權：思源黑體（Noto Sans TC）供一般文字，思源宋體（Noto Serif TC）供指定明體的主題。歲時記整頁和藝廊展籤的作品資訊用明體，不受「字型」設定影響。

---

## 10. 選照片

### 10.1 來源

沿用原版全部條件：相簿、排除相簿、人物、標籤、最愛、回憶、生日、封存、影片、日期範圍、評分、多帳號。多帳號依符合張數分配比例。

### 10.2 過濾

每張照片分析一次並存入資料庫，可逐項開關。門檻皆為**待調**。

| 項目 | 判斷方式 |
|---|---|
| 截圖 | 沒有相機資訊，且檔名或尺寸符合常見截圖 |
| 收據、文件 | OCR 文字數量與面積偏高 |
| 模糊 | 縮圖的 Laplacian 變異數過低 |
| 連拍 | 3 秒內且畫面雜湊相近，只留最清楚的一張 |
| 重複播放 | 最近 200 張不重播，照片不足時自動縮小 |

後台可查看被過濾的照片與原因，並手動放行。已選為最愛的照片不過濾。

---

## 11. 設定與資料

### 11.1 設定來源

沿用原版：首次啟動匯入 `Settings.json` 或 `Settings.yml`，之後以資料庫為準；`IMMICHFRAME_CONFIG_SOURCE=file` 時設定檔唯讀，後台停用。原版欄位名稱全部接受。

### 11.2 新增欄位

放在獨立的 `CookieFrame` 區塊，原版的 `General` 與 `Accounts` 不動。`/api/Admin/Settings` 不輸出這個區塊，由新端點管理。

```yaml
CookieFrame:
  NotifyToken: null
  NotifyImageHosts: []
  Matting:
    Enabled: true
    IdleUnloadSeconds: 300
    Prefetch: true
  Cache:
    MaxGB: 20
  Filters:
    Screenshots: true
    Documents: true
    Blurry: true
    Bursts: true
  Weather:
    Place: null        # { Name, Latitude, Longitude }；有值就用 Open-Meteo，否則沿用 General 的 OpenWeatherMap
    Unit: celsius
  DeviceDefaults:
    Theme: lockscreen
    NightTheme: night
    NightStart: "23:00"
    NightEnd: "07:00"
    JpegQuality: 85
```

舊設定檔的 `Matting.Url` 會忽略；留空的 `Url` 視為 `Enabled: false`。

### 11.3 資料表

| 資料表 | 內容 |
|---|---|
| `settings` | 設定與結構版本 |
| `devices` | 識別碼、名稱、解析度、主題、校色、是否已確認、最後連線時間 |
| `photos` | 照片 ID、帳號、checksum、過濾結果、人工標記 |
| `mattes` | 遮罩路徑、模型版本、狀態、錯誤 |
| `layouts` | 照片 × 裝置 × 主題的裁切與時鐘位置，人物出框另存一筆 |
| `history` | 每台裝置的播放紀錄 |
| `jobs` | 背景工作與進度 |

### 11.4 磁碟

| 路徑 | 內容 | 備份 |
|---|---|---|
| `/config` | 資料庫、設定檔 | 要 |
| `/cache` | 來源圖、遮罩、裁切圖 | 不用 |

`/cache` 超過上限時刪除最久未用的檔案。成品圖只留在記憶體，不寫入磁碟。

---

## 12. 後台

| 頁面 | 功能 |
|---|---|
| 總覽 | 相框狀態、目前畫面、錯誤提示 |
| 相框 | 主題、文字、夜間時段、解析度、校色，邊改邊看即時預覽；上一張、下一張、暫停、識別 |
| 照片來源 | 用縮圖挑相簿、人物、標籤，顯示符合張數 |
| 景深檢查 | 顯示遮罩、是否遮擋與原因，可停用或重算 |
| 過濾 | 被排除的照片與原因 |
| 通知 | 測試通知、權杖、圖片主機白名單 |
| 系統 | Immich 版本與權限、去背狀態、快取、佇列、設定匯出 |

預覽由瀏覽器即時重畫，但用的是和伺服器同一套 `packages/render`，不是用 HTML 仿製，因為 Takumi 與 Chrome 支援的 CSS 不同。兩邊只有 `#platform` 不同：伺服器用 sharp 與原生 Takumi，瀏覽器用 Canvas 解碼與 Takumi WASM，在 Web Worker 執行。

- `POST /api/Admin/Preview/Scene` 回傳照片、遮罩、天氣和行程；`GET /api/Admin/Preview/Fonts/{file}` 回傳字型。WASM 約 4 MB、字型約 30 MB，瀏覽器會快取。
- 拖曳時先畫小圖並沿用原本的裁切，停手後才重排版面並畫完整尺寸。
- 引擎載入前，或瀏覽器無法執行時，改用 `POST /api/Admin/Preview` 的伺服器輸出。
- 預覽不含 JPEG 壓縮的失真。

夜間可選擇呼叫官方 Android App 的本機端點 `http://相框IP:53287/brightness` 降低背光。需在後台填入相框位址。

---

## 13. 部署

```yaml
services:
  server:
    image: ghcr.io/OWNER/cookieframe:latest
    ports: ["8080:8080"]
    environment:
      TZ: Asia/Taipei
    volumes:
      - ./config:/config
      - ./cache:/cache
    restart: unless-stopped
```

| 映像檔標籤 | 用途 | 架構 |
|---|---|---|
| `latest`、`1.2.3` | 用 CPU 去背 | amd64、arm64 |
| `cuda`、`1.2.3-cuda` | 用 NVIDIA GPU 去背 | amd64 |

使用 GPU 時加上 `compose.cuda.yml`：`docker compose -f compose.yml -f compose.cuda.yml up -d`。

| 環境變數 | 預設 | 說明 |
|---|---|---|
| `MATTING_DEVICE` | `auto` | `auto`、`cpu`、`cuda`，見 §8.1 |
| `MATTING_THREADS` | 全部核心 | 限制 CPU 去背使用的執行緒數 |
| `MATTING_MODEL` | 映像檔內建 | 換用其他位置的 ONNX 模型 |

| 項目 | 要求 |
|---|---|
| CPU 去背記憶體 | 執行時尖峰約 4 GB，閒置後釋放；可在後台停用去背 |
| NVIDIA 驅動 | 580 以上（CUDA 13） |
| Unraid | 安裝 Nvidia Driver 外掛，50 系列選 open kernel module 版驅動 |
| 網路 | 供內網使用，不直接公開到網際網路 |
| 授權 | 參考並相容 GPL-3.0 的 ImmichFrame，散布時建議採 GPL-3.0 |

---

## 14. 效能目標

| 項目 | 目標 |
|---|---|
| 每分鐘更新 | 整點後 1 秒內顯示 |
| 通知到顯示 | 2 秒內 |
| 下一張，已準備 | 1 秒內 |
| 單張成品圖 | 約 400 KB，最多 1 MB；開啟抖色時不限 |
| 流量 | 每台每天約 600 MB，另加換照片與通知 |
| 閒置記憶體 | 一台 1080p 相框約 50 MB，不含去背；用 `bun scripts/bench-memory.ts` 量測 |

以 5060 Ti 所在的 NAS 與區網為準，全部**待驗證**。

---

## 15. 測試

| 類型 | 內容 |
|---|---|
| API 相容 | 以原版 `openApi/swagger.json` 檢查所有舊端點，不可多欄位、少欄位 |
| 原版前端 | 未修改的 ImmichFrame 網頁可連線並輪播 |
| Immich | 對 v3.4.3 與 v4.0.0 的實際容器執行整合測試 |
| `null` 處理 | 未命名人物、沒有 EXIF、沒有 thumbhash、沒有地點 |
| 主題 | 固定照片與時間的截圖比對，包含中文長文字 |
| 時鐘 | 對 1,440 個時間檢查可讀性門檻 |
| 斷線 | 分別停止 Immich、影像子行程、去背子行程、`server` |
| 長時間 | 連續執行 72 小時，記憶體不持續成長 |

---

## 16. 開發階段

| 階段 | 內容 | 完成條件 |
|---|---|---|
| 0 | 一張完整鎖定畫面：真實照片、中文日期、人物遮擋 | 在實際相框上顯示正確，髮絲邊緣可接受 |
| 1 | Immich adapter、相容 API、設定匯入 | 原版前端與官方 App 正常播放；v3.4.3、v4.0.0 測試通過 |
| 2 | 裝置回報、`Frame/Next`、斷線處理 | 連續 24 小時時間正確，停掉伺服器後 90 秒內換備用圖 |
| 3 | 去背、選位、12 個主題 | 100 張自己的照片全部看得出時間 |
| 4 | 後台、過濾、校色 | 不需編輯檔案即可完成全部設定 |
| 5 | Home Assistant 通知 | 觸發後 2 秒內顯示 |
| 6 | 72 小時測試、映像檔、文件 | 第 15 節全部通過 |

---

## 17. 待驗證與備案

| 項目 | 階段 | 備案 |
|---|---|---|
| Takumi 的繁中粗細、換行、標點 | 0 | 改用不同字型檔，或由主題控制換行 |
| 透明人物圖的髮絲邊緣 | 0 | 去除邊緣底色、輕微羽化 |
| 舊 WebView 能否穩定維持長時間等待的請求 | 0 | 改為每 5 秒詢問一次 |
| 官方 App 在 WebView 模式的遠端指令 | 1 | 改由後台控制 |
| sharp 解 JPEG XL、HEIC | 1 | 自行編譯 libvips |
| BiRefNet 在 5060 Ti 的耗時與顯存 | 0 | 降低輸入尺寸，或改用較小模型 |
| 抖色效果 | 4 | 移除此功能 |

---

## 附錄：v4 資料來源

- Immich v3.4.3、v4.0.0 的 `open-api/immich-openapi-specs.json`
- Immich v4.0.0 的 `server/src/services/asset-media.service.ts`
- [Migrating to v4](https://immich.app/blog/v4-migration)
- [ImmichFrame #763：v4 搜尋回應相容問題](https://github.com/immichFrame/ImmichFrame/issues/763)
