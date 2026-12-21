import io
import threading
import time

import numpy as np
from PIL import Image

from matting.app import create_app
from matting.engine import Engine
from matting.model import DeviceOutOfMemory


class FakeModel:
    def __init__(self, oom_failures: int = 0, delay: float = 0.0) -> None:
        self.oom_failures = oom_failures
        self.delay = delay
        self.calls = 0
        self.active = 0
        self.max_active = 0
        self._lock = threading.Lock()

    def predict(self, image: Image.Image) -> np.ndarray:
        with self._lock:
            self.active += 1
            self.max_active = max(self.max_active, self.active)
        try:
            self.calls += 1
            time.sleep(self.delay)
            if self.oom_failures > 0:
                self.oom_failures -= 1
                raise DeviceOutOfMemory("fake oom")
            w, h = image.size
            return np.full((h, w), 200, dtype=np.uint8)
        finally:
            with self._lock:
                self.active -= 1


class Clock:
    def __init__(self) -> None:
        self.now = 0.0

    def __call__(self) -> float:
        return self.now


class Harness:
    def __init__(self, model: FakeModel, idle: float = 300.0) -> None:
        self.model = model
        self.clock = Clock()
        self.loads = 0
        self.freed = 0

        def loader():
            self.loads += 1
            return model

        def free():
            self.freed += 1

        self.engine = Engine(
            loader,
            version="fake@1",
            device="cpu",
            idle_unload_seconds=idle,
            free_memory=free,
            clock=self.clock,
        )

    def app(self):
        return create_app(lambda _settings: self.engine)


def image_bytes(size=(64, 48), fmt="PNG", mode="RGB") -> bytes:
    out = io.BytesIO()
    Image.new(mode, size, (10, 120, 200) if mode == "RGB" else 128).save(out, format=fmt)
    return out.getvalue()
