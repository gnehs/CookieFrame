# syntax=docker/dockerfile:1
# Build context: repository root (see .github/workflows/docker.yml).
# Targets: `cpu` (amd64, arm64) and `cuda` (amd64, NVIDIA driver 580 or newer).

# BiRefNet as ONNX (tools/matting-model). The file is the same for every platform, so it is made once,
# natively. The fixed mtime keeps the layer digest stable when the build cache is lost.
FROM --platform=$BUILDPLATFORM python:3.13-slim AS model
COPY --from=ghcr.io/astral-sh/uv:0.12.1 /uv /bin/uv
WORKDIR /src
COPY tools/matting-model/pyproject.toml tools/matting-model/uv.lock ./
RUN uv sync --frozen --no-cache
COPY tools/matting-model/export.py ./
RUN uv run --frozen --no-sync export.py /model/birefnet-matting.onnx \
 && touch -d @0 /model/birefnet-matting.onnx

FROM oven/bun:1.4-slim AS deps
WORKDIR /app
COPY package.json bun.lock ./
COPY packages/shared/package.json packages/shared/
COPY packages/immich/package.json packages/immich/
COPY packages/themes/package.json packages/themes/
COPY apps/server/package.json apps/server/
COPY apps/frame/package.json apps/frame/
COPY apps/admin/package.json apps/admin/
# onnxruntime-node ships its binaries for every OS and architecture; keep this one's.
RUN bun install --production --frozen-lockfile --filter '@cookieframe/server' \
 && cd apps/server/node_modules/onnxruntime-node/bin/napi-v6 \
 && mv "linux/$(bun -p process.arch)" /tmp/ort \
 && rm -rf ./* \
 && mkdir linux && mv /tmp/ort "linux/$(bun -p process.arch)"

# Admin SPA (apps/admin) built with its dev dependencies; only dist/ reaches the final image.
FROM oven/bun:1.4-slim AS admin
WORKDIR /app
COPY package.json bun.lock ./
COPY packages/shared/package.json packages/shared/
COPY packages/immich/package.json packages/immich/
COPY packages/themes/package.json packages/themes/
COPY apps/server/package.json apps/server/
COPY apps/frame/package.json apps/frame/
COPY apps/admin/package.json apps/admin/
RUN bun install --frozen-lockfile --filter '@cookieframe/admin'
COPY packages/shared packages/shared
COPY apps/admin apps/admin
RUN cd apps/admin && bun run build

FROM oven/bun:1.4-slim AS sources
WORKDIR /app
COPY packages ./packages
COPY apps/server ./apps/server
COPY apps/frame/index.html apps/frame/frame.js ./apps/frame/
COPY --from=admin /app/apps/admin/dist ./apps/admin/dist
# Bundled Traditional Chinese font (OFL); fetched only when not already in the context.
RUN cd apps/server && bun scripts/fetch-fonts.ts

# What changes least comes first, so that an app update does not send the model again.
FROM oven/bun:1.4-slim AS base
COPY --link --from=model /model/birefnet-matting.onnx /opt/matting/birefnet-matting.onnx
# ffmpeg: video frame extraction (§7.4). tzdata: TZ=Asia/Taipei (§7.1).
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg tzdata ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && mkdir -p /config /cache && chown -R bun:bun /config /cache
ENV NODE_ENV=production \
    TZ=Asia/Taipei \
    CONFIG_DIR=/config \
    CACHE_DIR=/cache \
    MATTING_MODEL=/opt/matting/birefnet-matting.onnx \
    PORT=8080
WORKDIR /app
VOLUME ["/config", "/cache"]
EXPOSE 8080
CMD ["bun", "apps/server/src/main.ts"]

# The CUDA provider of ONNX Runtime and the NVIDIA libraries it loads (tools/matting-cuda).
FROM python:3.13-slim AS cuda-libs
ARG ORT_VERSION=1.31.1
ADD --checksum=sha256:cfb5315b87f812d8d91194075eb4aab3cbfd97a932f2b56c9bfa41e36087c4a2 \
    https://api.nuget.org/v3-flatcontainer/microsoft.ml.onnxruntime.gpu.linux/${ORT_VERSION}/microsoft.ml.onnxruntime.gpu.linux.${ORT_VERSION}.nupkg /tmp/ort.nupkg
COPY tools/matting-cuda/requirements.txt /tmp/
RUN pip install --no-cache-dir --no-deps --require-hashes --target /tmp/nvidia -r /tmp/requirements.txt \
 && python -m zipfile -e /tmp/ort.nupkg /tmp/ort \
 && mkdir -p /opt/cuda/provider \
 && find /tmp/nvidia -name '*.so*' ! -name '*.alt.*' ! -name 'libnvblas*' -exec mv -t /opt/cuda {} + \
 && mv /tmp/ort/runtimes/linux-x64/native/libonnxruntime_providers_cuda.so /tmp/ort/runtimes/linux-x64/native/libonnxruntime_providers_shared.so /opt/cuda/provider/ \
 && chmod 644 /opt/cuda/*.so* /opt/cuda/provider/* \
 && echo "$ORT_VERSION" > /opt/cuda/ort-version

FROM base AS cuda
COPY --link --from=cuda-libs /opt/cuda /opt/cuda
RUN echo /opt/cuda > /etc/ld.so.conf.d/cuda.conf && ldconfig
# Read by the NVIDIA container runtime.
ENV NVIDIA_VISIBLE_DEVICES=all \
    NVIDIA_DRIVER_CAPABILITIES=compute,utility
COPY --from=deps /app ./
# The provider must match the ONNX Runtime it plugs into, and only the driver's libcuda may be missing.
RUN cd apps/server/node_modules/onnxruntime-node \
 && grep -q "\"version\": \"$(cat /opt/cuda/ort-version)\"" package.json \
 && ln -s /opt/cuda/provider/*.so bin/napi-v6/linux/x64/ \
 && ldd /opt/cuda/*.so* /opt/cuda/provider/*.so > /tmp/ldd \
 && if grep 'not found' /tmp/ldd | grep -v 'libcuda\.so\.1'; then exit 1; fi \
 && rm /tmp/ldd
COPY --from=sources /app ./
USER bun

FROM base AS cpu
COPY --from=deps /app ./
COPY --from=sources /app ./
USER bun
