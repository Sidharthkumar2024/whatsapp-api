# syntax=docker/dockerfile:1.7
#
# Multi-stage build for the NexaFlow API in a npm workspaces monorepo.
# Build context: the repo root (NOT apps/api). Build with:
#   docker build -f apps/api/Dockerfile -t nexaflow-api:dev .

# -----------------------------------------------------------------------------
# deps — install workspace dependencies once, cache aggressively
# -----------------------------------------------------------------------------
FROM node:20-alpine AS deps
WORKDIR /app

# OpenSSL is required by Prisma's query engine on Alpine.
RUN apk add --no-cache libc6-compat openssl

# Copy only manifests so npm ci can cache when source files change.
COPY package.json package-lock.json* turbo.json ./
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
COPY apps/mobile/package.json ./apps/mobile/
COPY packages/shared/package.json ./packages/shared/
COPY packages/db/package.json ./packages/db/
COPY packages/ui/package.json ./packages/ui/

# packages/db has a `postinstall: prisma generate` that runs during `npm ci`,
# so the schema must exist before install — otherwise npm ci fails with
# "Could not load --schema from ... prisma/schema.prisma: not found". The
# schema changes rarely, so this stays cache-friendly.
COPY packages/db/prisma ./packages/db/prisma

# Harden npm install against flaky networks (registry hiccups, slow CI).
RUN npm config set fetch-retries 5 \
  && npm config set fetch-retry-mintimeout 20000 \
  && npm config set fetch-retry-maxtimeout 120000 \
  && npm ci --no-audit --no-fund

# -----------------------------------------------------------------------------
# build — generate Prisma client + compile shared/db/api to dist
# -----------------------------------------------------------------------------
FROM deps AS build
WORKDIR /app

# Source for everything the API needs at build time.
COPY tsconfig*.json ./
COPY packages ./packages
COPY apps/api ./apps/api

RUN npx prisma generate --schema packages/db/prisma/schema.prisma
RUN cd packages/shared && npx tsc
RUN cd packages/db && npx tsc
RUN cd apps/api && npx tsc

# -----------------------------------------------------------------------------
# prod-deps — API-only production dependency tree
# -----------------------------------------------------------------------------
FROM deps AS prod-deps
WORKDIR /app

# Do not ship the web/mobile workspaces (and their build toolchains/CVEs) in
# the API runtime image. Prisma remains a production dependency because the
# entrypoint performs the documented schema safety check before boot.
RUN rm -rf /app/node_modules /app/apps/*/node_modules /app/packages/*/node_modules \
  && npm ci --omit=dev --no-audit --no-fund \
    --workspace=@nexaflow/api \
    --workspace=@nexaflow/db \
    --workspace=@nexaflow/shared \
    --include-workspace-root=false

# -----------------------------------------------------------------------------
# runtime — slim image with prod deps + compiled dist
# -----------------------------------------------------------------------------
FROM node:20-alpine AS runtime
WORKDIR /app

# DejaVu provides deterministic glyphs for server-rendered branded post text.
RUN apk add --no-cache libc6-compat openssl font-dejavu

ENV NODE_ENV=production
ENV PORT=3001

# Non-root user.
RUN addgroup --system --gid 1001 nodejs \
  && adduser --system --uid 1001 nexaflow

# Copy the focused production tree; Expo, React Native, Next.js, linters and
# test runners are intentionally absent from the live API image.
COPY --from=prod-deps --chown=nexaflow:nodejs /app/node_modules ./node_modules
COPY --from=prod-deps --chown=nexaflow:nodejs /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=build --chown=nexaflow:nodejs /app/package.json ./package.json
COPY --from=build --chown=nexaflow:nodejs /app/packages/db/package.json ./packages/db/package.json
COPY --from=build --chown=nexaflow:nodejs /app/packages/db/dist ./packages/db/dist
COPY --from=build --chown=nexaflow:nodejs /app/packages/db/prisma ./packages/db/prisma
COPY --from=build --chown=nexaflow:nodejs /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=build --chown=nexaflow:nodejs /app/packages/shared/dist ./packages/shared/dist
COPY --from=build --chown=nexaflow:nodejs /app/apps/api/src ./apps/api/src
COPY --from=build --chown=nexaflow:nodejs /app/apps/api/tsconfig.json ./apps/api/tsconfig.json
COPY --from=build --chown=nexaflow:nodejs /app/apps/api/dist ./apps/api/dist
COPY --from=build --chown=nexaflow:nodejs /app/apps/api/package.json ./apps/api/package.json
COPY --from=build --chown=nexaflow:nodejs /app/apps/api/docker-entrypoint.sh ./apps/api/docker-entrypoint.sh

USER nexaflow

EXPOSE 3001

# Basic healthcheck against the public health endpoint. Start period covers the
# first boot's `prisma migrate deploy` (a no-op once the DB is up to date).
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD wget --quiet --spider http://localhost:3001/api/v1/health || exit 1

# Apply pending migrations, then start the app. `tsx` is used because the TS
# compiler currently emits ESM imports without `.js` extensions; it resolves
# the workspace source correctly until the API moves to NodeNext resolution.
CMD ["sh", "apps/api/docker-entrypoint.sh"]
