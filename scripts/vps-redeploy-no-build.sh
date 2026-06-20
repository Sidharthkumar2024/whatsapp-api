#!/usr/bin/env bash
set -euo pipefail

VPS_HOST="${NEXAFLOW_VPS_HOST:-root@148.230.120.36}"
APP_DIR="${NEXAFLOW_VPS_APP_DIR:-/opt/whatsapp-api}"
BASE_URL="${NEXAFLOW_BASE_URL:-http://148.230.120.36}"

echo "Redeploying NexaFlow PM2 services on ${VPS_HOST}:${APP_DIR}"

ssh -o BatchMode=yes -o ConnectTimeout=12 "${VPS_HOST}" "APP_DIR='${APP_DIR}' BASE_URL='${BASE_URL}' bash -s" <<'REMOTE'
set -euo pipefail
cd "$APP_DIR"

echo "Pulling latest code..."
git pull --ff-only || true

echo
echo "Repairing required environment keys..."
touch .env

ensure_env_key() {
  key="$1"
  value="$2"
  if ! grep -Eq "^${key}=.+" .env; then
    sed -i "/^${key}=/d" .env
    printf "%s=%s\n" "$key" "$value" >> .env
  fi
}

upsert_env_key() {
  key="$1"
  value="$2"
  sed -i "/^${key}=/d" .env
  printf "%s=%s\n" "$key" "$value" >> .env
}

ensure_env_key JWT_SECRET "$(openssl rand -hex 48)"
ensure_env_key NEXTAUTH_SECRET "$(openssl rand -hex 48)"
ensure_env_key DATABASE_URL "postgresql://nexaflow:nexaflow@localhost:5432/nexaflow_dev"
ensure_env_key REDIS_URL "redis://localhost:6379"
ensure_env_key ELASTICSEARCH_URL "http://localhost:9200"
ensure_env_key JWT_EXPIRY "15m"
ensure_env_key JWT_REFRESH_EXPIRY "7d"
ensure_env_key EMAIL_STRICT_DELIVERY "false"
ensure_env_key EMAIL_PROVIDER "console"
upsert_env_key NODE_ENV "production"
upsert_env_key PORT "3001"
upsert_env_key WEB_URL "$BASE_URL"
upsert_env_key API_URL "$BASE_URL"
upsert_env_key APP_URL "$BASE_URL"
upsert_env_key NEXTAUTH_URL "$BASE_URL"
upsert_env_key NEXT_PUBLIC_API_URL "$BASE_URL"

echo
echo "Starting infrastructure containers..."
docker compose up -d postgres redis elasticsearch

echo
echo "Applying Prisma schema..."
npx prisma generate --schema packages/db/prisma/schema.prisma
npx prisma db push --schema packages/db/prisma/schema.prisma

echo
echo "Seeding panel users if available..."
npm run seed:panel-users || true

echo
echo "Building app..."
NEXT_PUBLIC_API_URL="$BASE_URL" npm run build

echo
echo "Restarting PM2 services..."
if ! command -v pm2 >/dev/null 2>&1; then
  npm install -g pm2
fi
pm2 delete nexaflow-api nexaflow-worker nexaflow-web >/dev/null 2>&1 || true
PORT=3001 pm2 start "npm run start:api --workspace=@nexaflow/api" --name nexaflow-api
pm2 start "npm run start:worker --workspace=@nexaflow/api" --name nexaflow-worker
PORT=3000 pm2 start "npm run start --workspace=@nexaflow/web" --name nexaflow-web
pm2 save

echo
echo "Restarting nginx..."
nginx -t
systemctl restart nginx

echo
echo "Health checks:"
ss -lntp | grep -E ':80|:3000|:3001' || true
curl -I http://127.0.0.1:3000/login || true
curl -I http://127.0.0.1:3001/api/v1/health || true
curl -I "$BASE_URL/login" || true

echo
echo "Recent API errors:"
pm2 logs nexaflow-api --lines 120 --nostream 2>&1 | grep -E "INTERNAL_SERVER_ERROR|PrismaClientKnownRequestError|does not exist|Unhandled|ERROR|JWT_SECRET|Cannot find module" || true

echo
echo "PM2 status:"
pm2 status
REMOTE

echo
echo "Running local VPS verification..."
NEXAFLOW_VPS_HOST="${VPS_HOST}" NEXAFLOW_BASE_URL="${BASE_URL}" npm run vps:smoke
