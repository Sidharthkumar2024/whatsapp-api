#!/bin/sh
# Container entrypoint for the NexaFlow API / worker image.
#
# VPS deployment prepares and verifies the database once before starting any
# service. Other deployments keep the legacy best-effort startup behavior.
case "${NEXAFLOW_SCHEMA_MODE:-push}" in
  external)
    echo "[entrypoint] using the externally prepared database schema."
    ;;
  push)
    echo "[entrypoint] syncing database schema (prisma db push)…"
    if node node_modules/prisma/build/index.js db push --schema packages/db/prisma/schema.prisma --skip-generate; then
      echo "[entrypoint] schema in sync."
    else
      echo "[entrypoint] WARNING: 'prisma db push' did not apply; starting the app anyway." >&2
    fi
    ;;
  *)
    echo "[entrypoint] invalid NEXAFLOW_SCHEMA_MODE; use external or push." >&2
    exit 1
    ;;
esac

# exec so the Node process becomes PID 1 and receives SIGTERM/SIGINT directly,
# preserving the app's graceful-shutdown handler.
exec node --import tsx apps/api/src/index.ts
