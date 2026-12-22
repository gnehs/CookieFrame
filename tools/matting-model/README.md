# 去背模型匯出

把固定版本的 `ZhengPeng7/BiRefNet-matting` 匯出成 ONNX。這個資料夾有變動時，CI 會重新匯出並發布成 `ghcr.io/gnehs/cookieframe-assets:model`，伺服器映像檔再從那裡複製，部署的人不需要碰這裡。

本機開發要跑真實去背時，先匯出一次：

```sh
cd tools/matting-model
uv run export.py ../../models/birefnet-matting.onnx
```

會從 Hugging Face 下載約 0.9 GB 的權重並檢查 SHA-256，輸出約 470 MB。加上 `--weights <資料夾>` 可保留權重，下次不必重新下載。`models/` 不進 git。

伺服器預設讀取 `models/birefnet-matting.onnx`，放在別處時用 `MATTING_MODEL` 指定。檔案不存在時相框照常運作，只是沒有遮擋效果。

模型檔存在時，`bun test` 會多跑真實推論測試。

更換 `REVISION` 或修改會影響遮罩的匯出步驟時，要一併更新 `apps/server/src/photos/matte-engine.ts` 的 `MODEL_VERSION`，舊遮罩才不會被當成新的。
