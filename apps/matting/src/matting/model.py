import gc
import logging
from typing import Protocol

import numpy as np
from PIL import Image

from .weights import MODEL_VERSION, ensure_weights

log = logging.getLogger("matting.model")

INPUT_SIZE = 1024
MEAN = (0.485, 0.456, 0.406)
STD = (0.229, 0.224, 0.225)


class DeviceOutOfMemory(Exception):
    """推論時顯存不足。"""


class MattingModel(Protocol):
    def predict(self, image: Image.Image) -> np.ndarray:
        """RGB 圖片進，與圖片同尺寸的 uint8 (H, W) 遮罩出。"""
        ...


def resolve_device(preferred: str | None = None) -> str:
    if preferred:
        return preferred
    import torch

    if torch.cuda.is_available():
        return "cuda"
    if torch.backends.mps.is_available():
        return "mps"
    return "cpu"


def free_device_memory() -> None:
    gc.collect()
    import torch

    if torch.cuda.is_available():
        torch.cuda.empty_cache()
    if torch.backends.mps.is_available():
        torch.mps.empty_cache()


class BiRefNetModel:
    version = MODEL_VERSION

    def __init__(self, model, device: str, dtype) -> None:
        self._model = model
        self._device = device
        self._dtype = dtype

    @classmethod
    def load(cls, models_dir, device: str) -> "BiRefNetModel":
        import torch
        from transformers import AutoModelForImageSegmentation

        path = ensure_weights(models_dir)
        torch.set_float32_matmul_precision("high")
        model = AutoModelForImageSegmentation.from_pretrained(
            str(path), trust_remote_code=True, low_cpu_mem_usage=False
        )
        dtype = torch.float16 if device == "cuda" else torch.float32
        model = model.to(device=device, dtype=dtype).eval()
        return cls(model, device, dtype)

    def predict(self, image: Image.Image) -> np.ndarray:
        import torch
        import torch.nn.functional as F

        w, h = image.size
        arr = np.asarray(image.convert("RGB"), dtype=np.float32) / 255.0
        x = torch.from_numpy(arr).permute(2, 0, 1).unsqueeze(0)
        x = x.to(self._device, dtype=self._dtype)
        mean = torch.tensor(MEAN, device=self._device, dtype=self._dtype).view(1, 3, 1, 1)
        std = torch.tensor(STD, device=self._device, dtype=self._dtype).view(1, 3, 1, 1)
        try:
            with torch.inference_mode():
                x = F.interpolate(x, size=(INPUT_SIZE, INPUT_SIZE), mode="bilinear", align_corners=False)
                pred = self._model((x - mean) / std)[-1].sigmoid().float()
                pred = F.interpolate(pred, size=(h, w), mode="bilinear", align_corners=False)
                out = (pred[0, 0].clamp(0, 1) * 255.0).round().to(torch.uint8).cpu().numpy()
        except torch.cuda.OutOfMemoryError as e:
            raise DeviceOutOfMemory(str(e)) from e
        return out
