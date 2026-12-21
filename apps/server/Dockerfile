# Build context: repository root (see .github/workflows/docker.yml).
FROM oven/bun:1.4-slim AS deps
WORKDIR /app
COPY package.json bun.lock ./
COPY packages/shared/package.json packages/shared/
COPY packages/immich/package.json packages/immich/
COPY packages/themes/package.json packages/themes/
COPY apps/server/package.json apps/server/
COPY apps/frame/package.json apps/frame/
RUN bun install --production --frozen-lockfile --filter '@cookieframe/server'

# The admin build is optional: an empty directory when apps/admin/dist does not exist.
FROM oven/bun:1.4-slim AS admin
COPY apps /tmp/apps
RUN mkdir -p /admin-dist && if [ -d /tmp/apps/admin/dist ]; then cp -r /tmp/apps/admin/dist/. /admin-dist/; fi

FROM oven/bun:1.4-slim
# ffmpeg: video frame extraction (§7.4). tzdata: TZ=Asia/Taipei (§7.1).
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg tzdata ca-certificates \
 && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production \
    TZ=Asia/Taipei \
    CONFIG_DIR=/config \
    CACHE_DIR=/cache \
    PORT=8080
WORKDIR /app
# Isolated installs keep node_modules per workspace package; take them all, then the sources.
COPY --from=deps /app ./
COPY packages ./packages
COPY apps/server ./apps/server
COPY apps/frame/index.html apps/frame/frame.js ./apps/frame/
COPY --from=admin /admin-dist ./apps/admin/dist
# Bundled Traditional Chinese font (OFL); fetched only when not already in the context.
RUN cd apps/server && bun scripts/fetch-fonts.ts \
 && mkdir -p /config /cache && chown -R bun:bun /config /cache
USER bun
VOLUME ["/config", "/cache"]
EXPOSE 8080
CMD ["bun", "apps/server/src/main.ts"]
