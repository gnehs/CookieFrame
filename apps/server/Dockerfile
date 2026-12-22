# syntax=docker/dockerfile:1
# Build context: repository root (see .github/workflows/docker.yml).
# Targets: `cpu` (amd64, arm64) and `cuda` (amd64, NVIDIA driver 580 or newer).

# Layers are ordered by how rarely they change, and the big ones come from images that CI builds once
# (tools/matting-model, tools/matting-cuda), so an app update pulls only the last few MB.
ARG MODEL_IMAGE=ghcr.io/gnehs/cookieframe-assets:model
ARG CUDA_IMAGE=ghcr.io/gnehs/cookieframe-assets:cuda
# Pinned: a moved tag would rebuild the ffmpeg layer (170 MB) of every image.
ARG BUN_IMAGE=oven/bun:1.4-slim@sha256:b780593f3e10918cbdaec3d5a08d52224b9198069a65eb47812085c2ec007643

FROM ${MODEL_IMAGE} AS model
FROM ${CUDA_IMAGE} AS cuda-libs

FROM ${BUN_IMAGE} AS deps
WORKDIR /app
COPY package.json bun.lock ./
COPY packages/shared/package.json packages/shared/
COPY packages/immich/package.json packages/immich/
COPY packages/themes/package.json packages/themes/
COPY packages/render/package.json packages/render/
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
FROM ${BUN_IMAGE} AS admin
WORKDIR /app
COPY package.json bun.lock ./
COPY packages/shared/package.json packages/shared/
COPY packages/immich/package.json packages/immich/
COPY packages/themes/package.json packages/themes/
COPY packages/render/package.json packages/render/
COPY apps/server/package.json apps/server/
COPY apps/frame/package.json apps/frame/
COPY apps/admin/package.json apps/admin/
RUN bun install --frozen-lockfile --filter '@cookieframe/admin'
COPY packages packages
COPY apps/admin apps/admin
RUN cd apps/admin && bun run build

FROM ${BUN_IMAGE} AS sources
WORKDIR /app
COPY packages ./packages
COPY --exclude=assets/fonts apps/server ./apps/server
COPY apps/frame/index.html apps/frame/frame.js ./apps/frame/
COPY --from=admin /app/apps/admin/dist ./apps/admin/dist

# Bundled fonts (OFL); fetched only when not already in the context.
FROM ${BUN_IMAGE} AS fonts
WORKDIR /app/apps/server
COPY apps/server/scripts/fetch-fonts.ts scripts/
COPY apps/server/assets/fonts assets/fonts
RUN bun scripts/fetch-fonts.ts

FROM ${BUN_IMAGE} AS base
COPY --link --from=model /birefnet-matting.onnx /opt/matting/birefnet-matting.onnx
# ffmpeg: video frame extraction (§7.4). tzdata: TZ=Asia/Taipei (§7.1).
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg tzdata ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && mkdir -p /config /cache && chown -R bun:bun /config /cache
COPY --link --from=fonts /app/apps/server/assets/fonts /app/apps/server/assets/fonts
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

FROM base AS cuda
COPY --link --from=cuda-libs / /opt/cuda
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
