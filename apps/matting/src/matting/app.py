import asyncio
import contextlib
import io
import logging
from collections.abc import Callable
from contextlib import asynccontextmanager

import numpy as np
from fastapi import FastAPI, HTTPException, Request, Response
from PIL import Image, UnidentifiedImageError

from .config import MAX_BODY_BYTES, MAX_LONG_EDGE, Settings
from .engine import Engine, Unavailable
from .model import BiRefNetModel, free_device_memory, resolve_device
from .weights import MODEL_VERSION

log = logging.getLogger("matting.app")


def default_engine(settings: Settings) -> Engine:
    device = resolve_device(settings.device)
    return Engine(
        lambda: BiRefNetModel.load(settings.models_dir, device),
        version=MODEL_VERSION,
        device=device,
        idle_unload_seconds=settings.idle_unload_seconds,
        free_memory=free_device_memory,
    )


async def read_body(request: Request) -> bytes:
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > MAX_BODY_BYTES:
        raise HTTPException(413, "body too large")
    buf = bytearray()
    async for chunk in request.stream():
        buf += chunk
        if len(buf) > MAX_BODY_BYTES:
            raise HTTPException(413, "body too large")
    return bytes(buf)


def decode_image(data: bytes) -> Image.Image:
    try:
        img = Image.open(io.BytesIO(data))
        if img.format not in ("JPEG", "PNG"):
            raise HTTPException(415, "only JPEG or PNG is accepted")
        if max(img.size) > MAX_LONG_EDGE:
            raise HTTPException(413, f"long edge exceeds {MAX_LONG_EDGE}px")
        img.load()
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as e:
        raise HTTPException(422, "cannot decode image") from e
    return img.convert("RGB")


def encode_mask(mask: np.ndarray) -> bytes:
    out = io.BytesIO()
    Image.fromarray(mask, mode="L").save(out, format="PNG", compress_level=1)
    return out.getvalue()


def create_app(engine_factory: Callable[[Settings], Engine] = default_engine) -> FastAPI:
    settings = Settings.from_env()
    engine = engine_factory(settings)

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        task = asyncio.create_task(engine.run_idle_unloader())
        yield
        task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await task

    app = FastAPI(title="CookieFrame matting", lifespan=lifespan)

    @app.get("/healthz")
    async def healthz():
        return {
            "status": "ok",
            "modelVersion": engine.version,
            "loaded": engine.loaded,
            "device": engine.device,
        }

    @app.post("/v1/matte")
    async def matte(request: Request):
        img = await asyncio.to_thread(decode_image, await read_body(request))
        try:
            mask = await engine.matte(img)
        except Unavailable as e:
            raise HTTPException(503, str(e), headers={"Retry-After": "5"}) from e
        png = await asyncio.to_thread(encode_mask, mask)
        return Response(png, media_type="image/png", headers={"X-Model-Version": engine.version})

    return app


def app_factory() -> FastAPI:
    logging.basicConfig(level=logging.INFO)
    return create_app()
