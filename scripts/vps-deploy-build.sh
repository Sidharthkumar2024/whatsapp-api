#!/usr/bin/env bash
set -euo pipefail

VPS_HOST="${NEXAFLOW_VPS_HOST:-root@148.230.120.36}"
APP_DIR="${NEXAFLOW_VPS_APP_DIR:-/opt/whatsapp-api}"
BASE_URL="${NEXAFLOW_BASE_URL:-http://148.230.120.36}"
BRANCH="${NEXAFLOW_VPS_BRANCH:-codex/nexaflow-v2-platform}"
REPO_URL="${NEXAFLOW_REPO_URL:-https://github.com/Sidharthkumar2024/whatsapp-api.git}"

echo "Deploying NexaFlow to ${VPS_HOST}:${APP_DIR}"
echo "Docker runs Postgres/Redis/Elasticsearch; PM2 runs API, worker, and web."

ssh -o ConnectTimeout=12 -o StrictHostKeyChecking=no "${VPS_HOST}" "APP_DIR='${APP_DIR}' BASE_URL='${BASE_URL}' BRANCH='${BRANCH}' REPO_URL='${REPO_URL}' bash -s" <<'REMOTE'
set -euo pipefail

if [ ! -d "$APP_DIR/.git" ]; then
  mkdir -p "$(dirname "$APP_DIR")"
  rm -rf "$APP_DIR"
  git clone "$REPO_URL" "$APP_DIR"
fi

cd "$APP_DIR"

echo "Checking out ${BRANCH}..."
git fetch origin
git checkout "$BRANCH" || git checkout -b "$BRANCH" "origin/$BRANCH"
git pull --ff-only origin "$BRANCH" || true

echo
echo "Ensuring environment file..."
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
echo "Installing dependencies..."
npm install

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
echo "Configuring nginx..."
apt install -y nginx
cat >/etc/nginx/sites-available/nexaflow <<NGINX
server {
  listen 80 default_server;
  server_name _;

  location /api/ {
    proxy_pass http://127.0.0.1:3001;
    proxy_http_version 1.1;
    proxy_set_header Host \$host;
    proxy_set_header X-Real-IP \$remote_addr;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
  }

  location /webhooks/ {
    proxy_pass http://127.0.0.1:3001;
    proxy_http_version 1.1;
    proxy_set_header Host \$host;
    proxy_set_header X-Real-IP \$remote_addr;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
  }

  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host \$host;
    proxy_set_header X-Real-IP \$remote_addr;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
  }
}
NGINX
ln -sf /etc/nginx/sites-available/nexaflow /etc/nginx/sites-enabled/nexaflow
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl enable nginx
systemctl restart nginx

echo
echo "Starting PM2 services..."
npm install -g pm2
pm2 delete nexaflow-api nexaflow-worker nexaflow-web >/dev/null 2>&1 || true
PORT=3001 pm2 start "npm run start:api --workspace=@nexaflow/api" --name nexaflow-api
pm2 start "npm run start:worker --workspace=@nexaflow/api" --name nexaflow-worker
PORT=3000 pm2 start "npm run start --workspace=@nexaflow/web" --name nexaflow-web
pm2 save

ufw allow 80/tcp || true
ufw allow 22/tcp || true
ufw reload || true

echo
echo "Health checks:"
sleep 5
ss -lntp | grep -E ':80|:3000|:3001' || true
curl -I http://127.0.0.1:3000/login || true
curl -I http://127.0.0.1:3001/api/v1/health || true
curl -I "$BASE_URL/login" || true
pm2 status
REMOTE

echo
echo "Running VPS verification..."
NEXAFLOW_VPS_HOST="${VPS_HOST}" NEXAFLOW_BASE_URL="${BASE_URL}" npm run vps:smoke
