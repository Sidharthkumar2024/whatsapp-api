#!/bin/sh
# Container entrypoint for the NexaFlow API / worker image.
#
# Syncs the database schema before the process starts serving. Without this,
# shipping a new image whose Prisma client knows about new columns/tables —
# while the database is still on the old schema — makes every handler that
# touches the new shape throw a runtime error (HTTP 500).
#
# This repo has NO base/init migration, so `prisma migrate deploy` cannot replay
# the migrations folder (it fails on the very first one). The schema's source of
# truth is schema.prisma, applied with `prisma db push`. See
# packages/db/prisma/migrations/README.md for the rationale and how to squash to
# a real `migrate deploy` baseline later.
#
# `db push` here is safe by design:
#   - additive changes (new tables/columns — the common case) apply idempotently;
#   - destructive changes are REFUSED (no --accept-data-loss), so a boot can
#     never drop a column/table — it just warns and starts on the current schema.
#
# Best-effort: any failure (a refused destructive diff, or an unreachable DB)
# logs loudly and still starts the app rather than crash-looping — Prisma then
# surfaces per-request errors exactly as before, never reducing availability.
#
# Note: the api and worker containers run this independently; `db push` does not
# take the migrate advisory lock, but it is diff-based and idempotent, so a
# concurrent run is at worst a no-op or a benign warning.

echo "[entrypoint] syncing database schema (prisma db push)…"
if npx prisma db push --schema packages/db/prisma/schema.prisma --skip-generate; then
  echo "[entrypoint] schema in sync."
else
  echo "[entrypoint] WARNING: 'prisma db push' did not apply; starting the app anyway."
fi

# exec so the Node process becomes PID 1 and receives SIGTERM/SIGINT directly,
# preserving the app's graceful-shutdown handler.
exec npx tsx apps/api/src/index.ts
