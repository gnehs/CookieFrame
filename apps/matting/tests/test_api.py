import io

import httpx
import pytest
from PIL import Image

from fakes import FakeModel, Harness, image_bytes


async def client_for(h: Harness):
    app = h.app()
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t")


@pytest.mark.parametrize("fmt", ["PNG", "JPEG"])
async def test_matte_returns_grayscale_png_same_size(fmt):
    h = Harness(FakeModel())
    async with await client_for(h) as c:
        r = await c.post("/v1/matte", content=image_bytes((80, 50), fmt), headers={"Content-Type": f"image/{fmt.lower()}"})
    assert r.status_code == 200
    assert r.headers["content-type"] == "image/png"
    assert r.headers["x-model-version"] == "fake@1"
    out = Image.open(io.BytesIO(r.content))
    assert out.mode == "L"
    assert out.size == (80, 50)


async def test_long_edge_limit_boundary():
    h = Harness(FakeModel())
    async with await client_for(h) as c:
        ok = await c.post("/v1/matte", content=image_bytes((2048, 8)))
        too_big = await c.post("/v1/matte", content=image_bytes((8, 2049)))
    assert ok.status_code == 200
    assert too_big.status_code == 413
    assert h.model.calls == 1


@pytest.mark.parametrize("body", [b"not an image", b""])
async def test_undecodable_is_422(body):
    h = Harness(FakeModel())
    async with await client_for(h) as c:
        r = await c.post("/v1/matte", content=body)
    assert r.status_code == 422


async def test_non_jpeg_png_is_415():
    h = Harness(FakeModel())
    async with await client_for(h) as c:
        r = await c.post("/v1/matte", content=image_bytes(fmt="GIF", mode="P"))
    assert r.status_code == 415


async def test_oom_once_retries_and_succeeds():
    h = Harness(FakeModel(oom_failures=1))
    async with await client_for(h) as c:
        r = await c.post("/v1/matte", content=image_bytes())
    assert r.status_code == 200
    assert h.model.calls == 2
    assert h.freed == 1


async def test_oom_twice_is_503_and_engine_stays_usable():
    h = Harness(FakeModel(oom_failures=2))
    async with await client_for(h) as c:
        r = await c.post("/v1/matte", content=image_bytes())
        again = await c.post("/v1/matte", content=image_bytes())
    assert r.status_code == 503
    assert again.status_code == 200
    assert h.freed == 2


async def test_healthz_reflects_lazy_load_and_idle_unload():
    h = Harness(FakeModel(), idle=300)
    async with await client_for(h) as c:
        before = (await c.get("/healthz")).json()
        await c.post("/v1/matte", content=image_bytes())
        loaded = (await c.get("/healthz")).json()
        h.clock.now = 299
        assert await h.engine.unload_if_idle() is False
        h.clock.now = 301
        assert await h.engine.unload_if_idle() is True
        after = (await c.get("/healthz")).json()
        await c.post("/v1/matte", content=image_bytes())
    assert before == {"status": "ok", "modelVersion": "fake@1", "loaded": False, "device": "cpu"}
    assert loaded["loaded"] is True
    assert after["loaded"] is False
    assert h.loads == 2
    assert h.freed == 1


async def test_requests_are_processed_one_at_a_time():
    import asyncio

    h = Harness(FakeModel(delay=0.05))
    async with await client_for(h) as c:
        rs = await asyncio.gather(*[c.post("/v1/matte", content=image_bytes()) for _ in range(5)])
    assert [r.status_code for r in rs] == [200] * 5
    assert h.model.calls == 5
    assert h.model.max_active == 1
    assert h.loads == 1


async def test_no_unload_while_request_in_flight():
    import asyncio

    h = Harness(FakeModel(delay=0.2), idle=1)
    async with await client_for(h) as c:
        task = asyncio.create_task(c.post("/v1/matte", content=image_bytes()))
        await asyncio.sleep(0.05)
        h.clock.now = 1000
        assert await h.engine.unload_if_idle() is False
        r = await task
    assert r.status_code == 200
