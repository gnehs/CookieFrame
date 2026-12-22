# syntax=docker/dockerfile:1
# Published as cookieframe-assets:model. Two exports of the same weights differ in a few bytes, so
# app builds copy this image instead of exporting again, and its layer never has to be pulled twice.
FROM --platform=$BUILDPLATFORM python:3.13-slim AS export
COPY --from=ghcr.io/astral-sh/uv:0.12.1 /uv /bin/uv
WORKDIR /src
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-cache
COPY export.py ./
RUN uv run --frozen --no-sync export.py /model/birefnet-matting.onnx

FROM scratch
COPY --from=export /model/birefnet-matting.onnx /
