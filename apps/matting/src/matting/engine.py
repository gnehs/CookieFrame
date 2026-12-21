import asyncio
import logging
import time
from collections.abc import Callable

import numpy as np
from PIL import Image

from .model import DeviceOutOfMemory, MattingModel

log = logging.getLogger("matting.engine")


class Unavailable(Exception):
    """暫時無法處理，呼叫端應重新排隊。"""


class Engine:
    """一次只處理一張；第一次使用才載入模型，閒置後卸載。"""

    def __init__(
        self,
        loader: Callable[[], MattingModel],
        *,
        version: str,
        device: str,
        idle_unload_seconds: float,
        free_memory: Callable[[], None] = lambda: None,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.version = version
        self.device = device
        self._loader = loader
        self._idle = idle_unload_seconds
        self._free_memory = free_memory
        self._clock = clock
        self._lock = asyncio.Lock()
        self._model: MattingModel | None = None
        self._last_used = clock()

    @property
    def loaded(self) -> bool:
        return self._model is not None

    async def matte(self, image: Image.Image) -> np.ndarray:
        async with self._lock:
            try:
                if self._model is None:
                    log.info("loading model")
                    self._model = await asyncio.to_thread(self._loader)
                return await self._predict_with_retry(image)
            finally:
                self._last_used = self._clock()

    async def _predict_with_retry(self, image: Image.Image) -> np.ndarray:
        assert self._model is not None
        try:
            return await asyncio.to_thread(self._model.predict, image)
        except DeviceOutOfMemory:
            log.warning("out of memory, clearing cache and retrying once")
            await asyncio.to_thread(self._free_memory)
        try:
            return await asyncio.to_thread(self._model.predict, image)
        except DeviceOutOfMemory as e:
            await asyncio.to_thread(self._free_memory)
            raise Unavailable("device out of memory") from e

    async def unload_if_idle(self) -> bool:
        """閒置超過期限就卸載；處理中（鎖被佔用）不卸載。"""
        if self._model is None or self._lock.locked():
            return False
        async with self._lock:
            if self._model is None or self._clock() - self._last_used < self._idle:
                return False
            log.info("idle for %.0fs, unloading model", self._idle)
            self._model = None
            await asyncio.to_thread(self._free_memory)
            return True

    async def run_idle_unloader(self) -> None:
        interval = max(1.0, min(30.0, self._idle / 4))
        while True:
            await asyncio.sleep(interval)
            await self.unload_if_idle()
