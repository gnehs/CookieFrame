# matting

CookieFrame 的去背服務。輸入照片，回傳同尺寸的 8-bit 灰階遮罩（白為主體）。規格見 `docs/SPEC.md` §8.1 與 §13。

模型是 BiRefNet 的 matting 版本（`ZhengPeng7/BiRefNet-matting`，訓練集含 P3M-10k、AM-2k、HIM2K 等人像資料），對人物與髮絲邊緣較準。權重與模型程式碼都固定在 commit `8f8a4ff740900da6d8115ebff754bb4daae2e4cd`，每個檔案載入前以 SHA-256 檢查（見 `src/matting/weights.py`）。

## API

`POST /v1/matte`：body 是 JPEG 或 PNG 原始位元組（不用 multipart）。

| 狀態 | 情況 |
|---|---|
| 200 | `image/png`，8-bit 灰階，尺寸與輸入相同；標頭 `X-Model-Version` |
| 413 | 長邊超過 2048 px，或 body 超過 32 MiB |
| 415 | 不是 JPEG 或 PNG |
| 422 | 無法解碼 |
| 503 | 顯存不足，清空快取重試一次仍失敗；帶 `Retry-After`，呼叫端應放回佇列 |

尺寸以檔案內的像素為準，不套用 EXIF 旋轉。呼叫端要送已轉正的圖。

`GET /healthz`：`{"status":"ok","modelVersion":"...","loaded":false,"device":"cuda"}`。模型採延遲載入，`loaded` 為 `false` 不代表異常。

同時只處理一張，其餘請求排隊。推論在 CUDA 上用 fp16，其他裝置用 fp32。裝置自動選 cuda、mps、cpu。

## 環境變數

| 變數 | 預設 | 說明 |
|---|---|---|
| `MODELS_DIR` | `/models` | 權重資料夾。缺檔時第一次請求會從 Hugging Face 下載約 0.9 GB |
| `IDLE_UNLOAD_SECONDS` | `300` | 閒置多久後卸載模型並釋放顯存 |
| `MATTING_DEVICE` | 自動 | 強制指定 `cuda`、`mps` 或 `cpu` |

## 本機執行與測試

```sh
cd apps/matting
uv sync
MODELS_DIR=./models uv run uvicorn matting.app:app_factory --factory --port 8000
uv run pytest
```

真實推論測試預設略過：

```sh
MATTING_REAL=1 MATTING_SAMPLE=photo.jpg MATTING_OUT=matte.png MODELS_DIR=./models uv run pytest tests/test_real.py -s
```

## Docker 與 Unraid

映像以 `pytorch/pytorch:2.11.0-cuda12.8-cudnn9-runtime` 為基底。RTX 5060 Ti（Blackwell）需要 CUDA 12.8 以上的 PyTorch。

```sh
docker build -t cookieframe-matting apps/matting
```

compose 範例見 SPEC §13：`runtime: nvidia`、`NVIDIA_VISIBLE_DEVICES=all`、掛載 `./models:/models`，不要發佈連接埠。

- Unraid 要安裝 Nvidia Driver 外掛，50 系列請選 open kernel module 版驅動。
- 容器以 uid 1000 執行。`./models` 必須讓這個使用者可寫，否則第一次下載會失敗。例如 `chown -R 1000 models`。
- 第一次啟動後，先預熱一次（送一張圖），之後的請求才不含載入時間。閒置卸載後再來的第一個請求會重新載入。
- 服務只供內網使用，不要直接公開到網際網路。
