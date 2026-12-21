import os
from dataclasses import dataclass
from pathlib import Path

MAX_LONG_EDGE = 2048
MAX_BODY_BYTES = 32 * 1024 * 1024


@dataclass(frozen=True)
class Settings:
    models_dir: Path
    idle_unload_seconds: float
    device: str | None

    @classmethod
    def from_env(cls) -> "Settings":
        return cls(
            models_dir=Path(os.environ.get("MODELS_DIR", "/models")),
            idle_unload_seconds=float(os.environ.get("IDLE_UNLOAD_SECONDS", "300")),
            device=os.environ.get("MATTING_DEVICE") or None,
        )
