"""固定版本的 BiRefNet-matting 權重：下載、檢查 SHA-256。

birefnet.py 會被當成程式碼載入，所以它與權重一樣固定雜湊值。
"""

import hashlib
import logging
import os
import urllib.request
from pathlib import Path

log = logging.getLogger("matting.weights")

REPO = "ZhengPeng7/BiRefNet-matting"
REVISION = "8f8a4ff740900da6d8115ebff754bb4daae2e4cd"
MODEL_VERSION = f"birefnet-matting@{REVISION[:12]}"

FILES: dict[str, str] = {
    "config.json": "b2b235983b80fbff325976ca517bb7eda25e915b84a97b150eca41266cf8a13b",
    "BiRefNet_config.py": "e7b8c2a74f6cea6a59553d517f71d47f2c1d90e670a13416af17c25fe2f3dc52",
    "birefnet.py": "2a45b4e0ece72d7c4212bca1a988e7d7e52bfe9f98ec59c58b8809c8a8b7a831",
    "model.safetensors": "a9875de5b1e6c8eb5fdaa8c727a82927ce442cdc87ba3abee6a77e6fa46c25bb",
}


class WeightsError(RuntimeError):
    pass


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        while chunk := f.read(8 * 1024 * 1024):
            h.update(chunk)
    return h.hexdigest()


def model_dir(models_dir: Path) -> Path:
    return models_dir / f"birefnet-matting-{REVISION[:12]}"


def _download(name: str, dest: Path) -> None:
    url = f"https://huggingface.co/{REPO}/resolve/{REVISION}/{name}"
    tmp = dest.with_name(dest.name + ".part")
    log.info("downloading %s", url)
    with urllib.request.urlopen(url, timeout=60) as resp, tmp.open("wb") as out:
        while chunk := resp.read(8 * 1024 * 1024):
            out.write(chunk)
    os.replace(tmp, dest)


_verified: dict[Path, tuple[int, int]] = {}


def ensure_weights(models_dir: Path) -> Path:
    """回傳已通過雜湊檢查的權重資料夾；缺檔會下載，雜湊不符會丟 WeightsError。"""
    target = model_dir(models_dir)
    target.mkdir(parents=True, exist_ok=True)
    for name, expected in FILES.items():
        path = target / name
        if not path.exists():
            _download(name, path)
        st = path.stat()
        if _verified.get(path) == (st.st_size, st.st_mtime_ns):
            continue
        actual = sha256_file(path)
        if actual != expected:
            raise WeightsError(f"{name} SHA-256 不符：預期 {expected}，實際 {actual}")
        _verified[path] = (st.st_size, st.st_mtime_ns)
    return target
