#!/bin/sh
# Container entrypoint for the NexaFlow API / worker image.
#
# Attempts to apply pending database migrations before the process starts.
#
# IMPORTANT: this repo has NO base/init migration — the earliest migration
# already ALTERs tables (Tenant, …) that nothing creates, so `migrate deploy`
# fails on a fresh DB and is a no-op-or-error on an existing one. The schema is
# actually kept in sync with `prisma db push` (schema.prisma is the source of
# truth). See packages/db/prisma/migrations/README.md for the full rationale and
# how to squash to a real baseline later.
#
# The `migrate deploy` call below is therefore best-effort and kept only so that
# the day a 0_init baseline exists, boots apply it automatically. It is wrapped
# so a failure (the expected case today, or an unreachable DB) logs loudly and
# still starts the app rather than crash-looping — Prisma then surfaces
# per-request errors exactly as before, never reducing availability.

echo "[entrypoint] applying database migrations (prisma migrate deploy)…"
if npx prisma migrate deploy --schema packages/db/prisma/schema.prisma; then
  echo "[entrypoint] migrations up to date."
else
  echo "[entrypoint] WARNING: 'prisma migrate deploy' failed; starting the app anyway."
fi

# exec so the Node process becomes PID 1 and receives SIGTERM/SIGINT directly,
# preserving the app's graceful-shutdown handler.
exec npx tsx apps/api/src/index.ts
