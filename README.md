# CookieFrame 餅餅相框

把 [Immich](https://immich.app) 的照片變成電子相框。時鐘像手機鎖定畫面一樣躲在人物後面，天氣、行程和 Home Assistant 通知也會一起畫進照片。

所有運算都在伺服器完成，相框每次只收一張和螢幕同尺寸的 JPEG，舊平板也跑得動。

![鎖定畫面主題的玻璃時鐘：細長的數字延伸到人物後方](docs/images/lockscreen-glass.jpg)

| | |
|---|---|
| ![雜誌封面主題](docs/images/cover.jpg) | ![日程主題](docs/images/agenda.jpg) |
| ![藝廊主題](docs/images/gallery.jpg) | ![鎖定畫面主題的實心時鐘](docs/images/lockscreen.jpg) |

<sub>以上都是伺服器的實際輸出，天氣和行程為示範資料。照片來自 Unsplash：[狗](https://unsplash.com/photos/a-dog-sitting-on-a-rock-hsCO65SL9aA)由 [Mario Verduzco](https://unsplash.com/@mario) 拍攝，[人物](https://unsplash.com/photos/a-person-with-the-arms-out--SxIbNqvYKs)由 [Chris Yang](https://unsplash.com/@chrisyangchrisfilm) 拍攝。</sub>

> 專案還在早期階段，尚未在各種相框上長期測試。

## 特色

- **人物遮擋時鐘**：用 BiRefNet 去背，讓主體蓋住部分時鐘，同時確保看得出時間。
- **玻璃時鐘**：鎖定畫面的數字可以換成透明玻璃，邊緣會折射照片，高度會依主體的位置拉長。泡泡主題也能選玻璃，變成透明的重疊數字，也可以帶照片的顏色。在相框設定頁的「時鐘樣式」切換，「玻璃通透度」可以從霧面調到純透明，天氣圖示和通知卡也會跟著變。
- **保留主體的裁切**：依去背和人臉結果決定裁切範圍，裁不下就完整顯示。
- **13 個主題**：經典、鎖定畫面、雜誌封面、藝廊、日程、電影、泡泡、文字時鐘、日曆、郵票、復古桌面、歲時記、夜間。每台相框各自設定。
- **相容 ImmichFrame**：沿用它的 API，官方 App 可以直接連線，也能匯入原本的 `Settings.json` 或 `Settings.yml`。
- **繁體中文後台**：選照片來源、調主題、看預覽，都在瀏覽器完成。
- **Home Assistant 通知**：呼叫一個 API，相框就會顯示透明玻璃質感的通知卡。

## 需求

- Immich v3.3.0 以上，或 v4
- Docker 與 Docker Compose
- 用 CPU 去背時約需 4 GB 可用記憶體，閒置後會釋放。也可以在後台停用去背
- 用 GPU 去背時，需要 NVIDIA 驅動 580 以上和 [NVIDIA Container Toolkit](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/latest/install-guide.html)

## 安裝

1. 下載 [`compose.yml`](compose.yml)，並在同一個資料夾建立容器能寫入的目錄。容器以 UID 1000 執行：

   ```sh
   mkdir -p config cache
   sudo chown 1000:1000 config cache
   ```

2. 啟動：

   ```sh
   docker compose up -d
   ```

   要用 NVIDIA GPU 去背，再下載 [`compose.cuda.yml`](compose.cuda.yml)，改用這個指令：

   ```sh
   docker compose -f compose.yml -f compose.cuda.yml up -d
   ```

已經在用 ImmichFrame 的話，可以在第一次啟動前把原本的 `Settings.json` 或 `Settings.yml` 放進 `config`，設定會自動匯入。只匯入這一次，之後請到後台修改。設定檔裡要有 `General.AdminPassword`，或用環境變數 `IMMICHFRAME_ADMIN_PASSWORD` 指定，才能登入後台。

| 映像檔標籤 | 去背方式 | 架構 |
|---|---|---|
| `ghcr.io/gnehs/cookieframe:latest` | CPU | amd64、arm64 |
| `ghcr.io/gnehs/cookieframe:cuda` | NVIDIA GPU，無法使用時改用 CPU | amd64 |

去背模型已包在映像檔裡，不必另外下載。

## 開始使用

1. 開啟 `http://伺服器:8080/admin`，設定管理密碼。
2. 到「照片來源」按「新增帳號」，填入 Immich 網址和 API 金鑰，再選擇相簿、人物或標籤。金鑰需要這些權限：
   `asset.read`、`asset.statistics`、`asset.view`、`asset.download`、`memory.read`、`face.read`、`album.read`、`person.read`、`tag.read`。
3. 在相框的瀏覽器或 ImmichFrame App 開啟 `http://伺服器:8080`。
4. 相框會顯示四碼代碼，到後台的「相框」頁核對後按「允許播放」。每台都有自己的設定頁，可以改名稱、主題、時鐘樣式和夜間時段。

用瀏覽器開啟時，可以在網址加上 `?client=livingroom` 固定相框的識別碼，只能用英文和數字。如果設定了 `AuthenticationSecret`，加上 `?authsecret=密碼`。

接鍵盤或遙控器時：`→` 下一張、`←` 上一張、空白鍵暫停、`i` 顯示照片資訊。

**請只在內網使用，不要直接公開到網際網路。**

天氣在後台的「系統」頁選地點就會顯示。鎖定畫面和泡泡主題會加上天氣圖示，可以在相框的設定頁選玻璃或平面。資料來自 [Open-Meteo](https://open-meteo.com/)，不需要金鑰（免費方案限非商業用途）。設定檔裡原有的 OpenWeatherMap 金鑰仍然有效，在後台選了地點就改用 Open-Meteo。

行事曆目前還不能在後台設定，要用上面的設定檔匯入：

```yaml
General:
  AdminPassword: change-me
  Webcalendars:
    - https://example.com/calendar.ics
```

## Home Assistant 通知

先在後台的「通知」頁設定權杖，再加入 `rest_command`：

```yaml
rest_command:
  cookieframe_notify:
    url: http://伺服器:8080/api/Notify
    method: post
    headers:
      authorization: Bearer 你的權杖
    content_type: application/json
    payload: '{"title": "{{ title }}", "message": "{{ message }}", "tag": "ha"}'
```

| 欄位 | 說明 |
|---|---|
| `title` | 必填，最多 40 字 |
| `message` | 最多 120 字 |
| `imageUrl` | 附圖，主機必須在後台的白名單內 |
| `durationSec` | 顯示秒數，5 到 600，預設 30 |
| `priority` | `normal` 或 `high` |
| `tag` | 用來識別通知，`DELETE /api/Notify/{tag}` 可提前移除 |
| `devices` | 要顯示的相框，不填就是全部 |

## 環境變數

| 變數 | 預設 | 說明 |
|---|---|---|
| `TZ` | `Asia/Taipei` | 時鐘和排程的時區 |
| `MATTING_DEVICE` | `auto` | `auto`、`cpu` 或 `cuda`。`cuda` 失敗時不會改用 CPU |
| `MATTING_THREADS` | 全部核心 | 限制 CPU 去背的執行緒數 |
| `IMMICHFRAME_ADMIN_PASSWORD` | 無 | 用環境變數指定管理密碼，優先於後台設定的密碼 |
| `IMMICHFRAME_CONFIG_SOURCE` | `database` | 設為 `file` 時只讀設定檔，後台不能修改 |

## 目前限制

- 不支援 HEIC 原圖和 JPEG XL 預覽圖，這些照片會被跳過。
- 影片只會顯示其中一格畫面。

## 開發

需要 [Bun](https://bun.sh) 1.4 以上。

```sh
bun install
cd apps/server && bun start   # http://localhost:8080
cd apps/admin && bun dev      # 後台開發伺服器，另開一個終端機
```

測試要在各套件的資料夾執行，例如 `cd apps/server && bun test`。

本機預設沒有去背模型，相框仍可運作，只是沒有遮擋效果。要產生模型請看 [`tools/matting-model`](tools/matting-model/README.md)。

| 資料夾 | 內容 |
|---|---|
| `apps/server` | API、選照片、去背、出圖、排程 |
| `apps/admin` | 後台網頁 |
| `apps/frame` | 相框網頁 |
| `packages/themes` | 主題 |
| `packages/render` | 出圖核心，伺服器與後台預覽共用 |
| `packages/immich` | Immich API 用戶端 |
| `packages/shared` | 共用型別與設定格式 |
| `tools` | 匯出去背模型、打包 CUDA 函式庫 |

設計細節請看 [`docs/SPEC.md`](docs/SPEC.md)。

## 致謝

- [ImmichFrame](https://github.com/immichFrame/ImmichFrame)：API 與相框 App
- [BiRefNet](https://github.com/ZhengPeng7/BiRefNet)：去背模型
- [Inter](https://rsms.me/inter/)：內建歐文字型，SIL OFL 1.1
- [Noto Sans TC](https://fonts.google.com/noto/specimen/Noto+Sans+TC)：內建中文字型，SIL OFL 1.1
- [Noto Serif TC](https://fonts.google.com/noto/specimen/Noto+Serif+TC)：內建中文明體，用於歲時記與藝廊主題，SIL OFL 1.1
