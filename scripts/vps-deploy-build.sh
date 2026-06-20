#!/usr/bin/env bash
set -euo pipefail

VPS_HOST="${NEXAFLOW_VPS_HOST:-root@148.230.120.36}"
APP_DIR="${NEXAFLOW_VPS_APP_DIR:-/opt/medscub}"
COMPOSE_FILES=(
  "-f"
  "${NEXAFLOW_VPS_COMPOSE_FILE:-docker-compose.live.yml}"
  "-f"
  "${NEXAFLOW_VPS_COMPOSE_OVERRIDE:-docker-compose.ip-only.yml}"
)

echo "Deploying NexaFlow to ${VPS_HOST}:${APP_DIR}"
echo "Password auth, if needed, is handled by your SSH client; no password is stored by this script."

ssh -o ConnectTimeout=12 -o StrictHostKeyChecking=no "${VPS_HOST}" "APP_DIR='${APP_DIR}' bash -s" <<'REMOTE'
set -euo pipefail
cd "$APP_DIR"

if [ ! -f docker-compose.live.yml ]; then
  echo "docker-compose.live.yml not found in $APP_DIR" >&2
  exit 1
fi

echo "Git state on VPS:"
if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  git status --short
else
  echo "(not a git checkout)"
fi

echo
echo "Building API image..."
docker compose -f docker-compose.live.yml -f docker-compose.ip-only.yml build api

echo
echo "Starting API + worker..."
docker compose -f docker-compose.live.yml -f docker-compose.ip-only.yml up -d --no-deps --force-recreate api worker

echo
echo "Waiting for API health..."
for _ in $(seq 1 60); do
  status="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' medscub-api 2>/dev/null || true)"
  if [ "$status" = "healthy" ]; then
    break
  fi
  sleep 2
done
api_status="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' medscub-api 2>/dev/null || true)"
if [ "$api_status" != "healthy" ]; then
  echo "medscub-api is not healthy: ${api_status:-unknown}" >&2
  docker logs --tail 120 medscub-api >&2 || true
  exit 1
fi

echo
echo "Building web image..."
docker compose -f docker-compose.live.yml -f docker-compose.ip-only.yml build web

echo
echo "Starting web + caddy..."
docker compose -f docker-compose.live.yml -f docker-compose.ip-only.yml up -d --no-deps --force-recreate web caddy

echo
echo "Waiting for web health..."
for _ in $(seq 1 60); do
  status="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' medscub-web 2>/dev/null || true)"
  if [ "$status" = "healthy" ]; then
    break
  fi
  sleep 2
done
web_status="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' medscub-web 2>/dev/null || true)"
if [ "$web_status" != "healthy" ]; then
  echo "medscub-web is not healthy: ${web_status:-unknown}" >&2
  docker logs --tail 120 medscub-web >&2 || true
  exit 1
fi

echo
echo "Container status:"
docker ps --format "table {{.Names}}\t{{.Status}}" | sed -n '1,30p'

echo
echo "Recent API errors:"
docker logs --since 5m medscub-api 2>&1 | grep -E "INTERNAL_SERVER_ERROR|PrismaClientKnownRequestError|does not exist|Unhandled|ERROR" || true
REMOTE

echo
echo "Running VPS verification..."
NEXAFLOW_VPS_HOST="${VPS_HOST}" NEXAFLOW_BASE_URL="${NEXAFLOW_BASE_URL:-http://148.230.120.36}" npm run vps:verify
