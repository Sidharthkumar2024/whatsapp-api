#!/usr/bin/env bash
# =============================================================================
# NexaFlow AI — one-command VPS provision + deploy (run ON the server as root).
#
#   curl -fsSL https://raw.githubusercontent.com/Sidharthkumar2024/whatsapp-api/main/deploy/vps-fresh-setup.sh | bash
#   # or, if the repo is already cloned:
#   bash deploy/vps-fresh-setup.sh
#
# Idempotent: safe to re-run after code changes (git pull + rebuild + restart).
# Installs Node 22, Docker, nginx; runs Postgres/Redis/Elasticsearch in Docker
# and API/worker/web under PM2 behind an nginx reverse proxy on port 80.
#
# Overrides (env vars):
#   APP_DIR=/opt/whatsapp-api  BRANCH=main  BASE_URL=http://<auto-detected-ip>
#   SEED_PASSWORD=Admin@12345  SKIP_ELASTICSEARCH=0
# =============================================================================
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/whatsapp-api}"
BRANCH="${BRANCH:-main}"
REPO_URL="${REPO_URL:-https://github.com/Sidharthkumar2024/whatsapp-api.git}"
SEED_PASSWORD="${SEED_PASSWORD:-Admin@12345}"
SKIP_ELASTICSEARCH="${SKIP_ELASTICSEARCH:-0}"

log() { printf "\n\033[1;36m==> %s\033[0m\n" "$*"; }

# --- Detect the public IP so baked URLs are correct -------------------------
detect_ip() {
  local ip
  ip="$(curl -fsS --max-time 5 https://api.ipify.org 2>/dev/null || true)"
  [ -z "$ip" ] && ip="$(curl -fsS --max-time 5 https://ifconfig.me 2>/dev/null || true)"
  [ -z "$ip" ] && ip="$(hostname -I 2>/dev/null | awk '{print $1}')"
  echo "$ip"
}
BASE_URL="${BASE_URL:-http://$(detect_ip)}"
log "Deploying ${BRANCH} to ${APP_DIR}  (public URL: ${BASE_URL})"

# --- 1. Base tools ----------------------------------------------------------
log "Installing base packages (git, curl, build tools, nginx, ufw)..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y curl git ca-certificates openssl build-essential ufw nginx

# --- 2. Node 22 -------------------------------------------------------------
if ! command -v node >/dev/null 2>&1 || [ "$(node -v | cut -c2-3)" -lt 20 ]; then
  log "Installing Node.js 22..."
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
log "Node $(node -v), npm $(npm -v)"

# --- 3. Docker --------------------------------------------------------------
if ! command -v docker >/dev/null 2>&1; then
  log "Installing Docker..."
  curl -fsSL https://get.docker.com | sh
fi
systemctl enable --now docker >/dev/null 2>&1 || true

# --- 4. Code ----------------------------------------------------------------
if [ ! -d "$APP_DIR/.git" ]; then
  log "Cloning repo..."
  mkdir -p "$(dirname "$APP_DIR")"; rm -rf "$APP_DIR"
  git clone "$REPO_URL" "$APP_DIR"
fi
cd "$APP_DIR"
log "Checking out ${BRANCH}..."
git fetch origin
git checkout "$BRANCH"
git pull --ff-only origin "$BRANCH"

# --- 5. Environment file (created once; preserved on re-runs) ----------------
if [ ! -f .env ]; then
  log "Creating .env..."
  cat > .env <<EOF
NODE_ENV=production
PORT=3001
DATABASE_URL=postgresql://nexaflow:nexaflow@localhost:5432/nexaflow_dev
REDIS_URL=redis://localhost:6379
ELASTICSEARCH_URL=http://localhost:9200
JWT_SECRET=$(openssl rand -hex 48)
NEXTAUTH_SECRET=$(openssl rand -hex 48)
JWT_EXPIRY=15m
JWT_REFRESH_EXPIRY=7d
EMAIL_PROVIDER=console
EMAIL_STRICT_DELIVERY=false
WEB_URL=${BASE_URL}
API_URL=${BASE_URL}
NEXTAUTH_URL=${BASE_URL}
NEXT_PUBLIC_API_URL=${BASE_URL}
EOF
else
  log ".env already exists — leaving it untouched."
fi

# --- 6. Dependencies (also generates the Prisma client via postinstall) ------
log "Installing dependencies..."
npm install

# --- 7. Databases -----------------------------------------------------------
if [ "$SKIP_ELASTICSEARCH" = "1" ]; then
  log "Starting Postgres + Redis (Elasticsearch skipped)..."
  docker compose up -d postgres redis
else
  log "Starting Postgres + Redis + Elasticsearch..."
  docker compose up -d postgres redis elasticsearch || {
    log "Elasticsearch failed to start (low RAM?) — continuing with Postgres + Redis only."
    docker compose up -d postgres redis
  }
fi
log "Waiting for Postgres to accept connections..."
for i in $(seq 1 30); do
  docker exec nexaflow-postgres pg_isready -U nexaflow >/dev/null 2>&1 && break
  sleep 2
done

# --- 8. Schema + seed -------------------------------------------------------
log "Applying database schema..."
npx prisma generate --schema packages/db/prisma/schema.prisma
npx prisma db push --schema packages/db/prisma/schema.prisma
log "Seeding panel users (password: ${SEED_PASSWORD})..."
SEED_PANEL_PASSWORD="$SEED_PASSWORD" npm run seed:panel-users || true

# --- 9. Build ---------------------------------------------------------------
log "Building apps (this can take a few minutes)..."
NEXT_PUBLIC_API_URL="$BASE_URL" npm run build

# --- 10. PM2 (api + worker + web) -------------------------------------------
log "Starting services with PM2..."
npm install -g pm2 >/dev/null 2>&1 || true
pm2 delete nexaflow-api nexaflow-worker nexaflow-web >/dev/null 2>&1 || true
PORT=3001 pm2 start "npm run start:api --workspace=@nexaflow/api" --name nexaflow-api
pm2 start "npm run start:worker --workspace=@nexaflow/api" --name nexaflow-worker
PORT=3000 pm2 start "npm run start --workspace=@nexaflow/web" --name nexaflow-web
pm2 save
pm2 startup systemd -u root --hp /root >/dev/null 2>&1 || true

# --- 11. nginx reverse proxy ------------------------------------------------
log "Configuring nginx..."
cat >/etc/nginx/sites-available/nexaflow <<'NGINX'
server {
  listen 80 default_server;
  server_name _;
  location /api/      { proxy_pass http://127.0.0.1:3001; proxy_http_version 1.1; proxy_set_header Host $host; proxy_set_header X-Real-IP $remote_addr; proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for; proxy_set_header X-Forwarded-Proto $scheme; }
  location /webhooks/ { proxy_pass http://127.0.0.1:3001; proxy_http_version 1.1; proxy_set_header Host $host; proxy_set_header X-Real-IP $remote_addr; proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for; proxy_set_header X-Forwarded-Proto $scheme; }
  location /          { proxy_pass http://127.0.0.1:3000; proxy_http_version 1.1; proxy_set_header Host $host; proxy_set_header X-Real-IP $remote_addr; proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for; proxy_set_header X-Forwarded-Proto $scheme; }
}
NGINX
ln -sf /etc/nginx/sites-available/nexaflow /etc/nginx/sites-enabled/nexaflow
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl enable nginx && systemctl restart nginx

# --- 12. Firewall -----------------------------------------------------------
ufw allow 22/tcp >/dev/null 2>&1 || true
ufw allow 80/tcp >/dev/null 2>&1 || true
yes | ufw enable >/dev/null 2>&1 || true

# --- 13. Health check -------------------------------------------------------
log "Health check..."
sleep 5
api_direct="$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3001/api/v1/ready || true)"
api_nginx="$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1/api/v1/ready || true)"
web_code="$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/login || true)"
pm2 status
echo
echo "  API (3001, direct) : ${api_direct}"
echo "  API (via nginx)    : ${api_nginx}"
echo "  Web (3000)         : ${web_code}"
echo
if [ "$api_direct" = "200" ] && [ "$web_code" = "200" ]; then
  echo "✅ LIVE — open ${BASE_URL}  (super admin: admin@medscub.in / ${SEED_PASSWORD})"
else
  echo "⚠️  Something isn't answering. Check: pm2 logs nexaflow-api --lines 40 --nostream"
fi
