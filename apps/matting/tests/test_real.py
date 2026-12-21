import io
import os
import time
from pathlib import Path

import pytest
from PIL import Image

pytestmark = pytest.mark.skipif(not os.environ.get("MATTING_REAL"), reason="MATTING_REAL=1 才跑真實推論")


def test_real_inference():
    from matting.model import BiRefNetModel, resolve_device

    sample = Path(os.environ["MATTING_SAMPLE"])
    out_path = Path(os.environ["MATTING_OUT"])
    device = resolve_device()
    t0 = time.perf_counter()
    model = BiRefNetModel.load(Path(os.environ.get("MODELS_DIR", "models")), device)
    print(f"\nload {time.perf_counter() - t0:.1f}s on {device}")
    img = Image.open(sample).convert("RGB")
    for i in range(2):
        t0 = time.perf_counter()
        mask = model.predict(img)
        print(f"predict #{i + 1} {time.perf_counter() - t0:.2f}s size={img.size}")
    assert mask.shape == (img.height, img.width)
    assert mask.max() > 200 and mask.min() < 50
    Image.fromarray(mask, mode="L").save(out_path)
