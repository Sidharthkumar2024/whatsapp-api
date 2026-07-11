#!/usr/bin/env bash
# =============================================================================
# NexaFlow AI — add HTTPS to a running VPS deploy (run ON the server as root).
#
# Prereq: the app is already deployed (see vps-fresh-setup.sh) AND a domain's
# DNS A record points at this server's public IP. Then:
#
#   DOMAIN=app.yourdomain.com EMAIL=you@yourdomain.com bash deploy/vps-https-setup.sh
#
# Installs Caddy, which auto-provisions + renews a Let's Encrypt certificate,
# and reverse-proxies the domain to the PM2 api/worker/web on the host. Replaces
# the plain-HTTP nginx from the fresh-setup. HTTPS is REQUIRED for Google OAuth
# (GMB connect) and Meta/WhatsApp webhooks, so run this before wiring those up.
# =============================================================================
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/whatsapp-api}"
DOMAIN="${DOMAIN:-}"
EMAIL="${EMAIL:-admin@${DOMAIN:-example.com}}"

log() { printf "\n\033[1;36m==> %s\033[0m\n" "$*"; }

if [ -z "$DOMAIN" ]; then
  echo "ERROR: set DOMAIN, e.g.  DOMAIN=app.yourdomain.com EMAIL=you@x.com bash deploy/vps-https-setup.sh"
  echo "Make sure a DNS A record for \$DOMAIN already points at this server's IP."
  exit 1
fi
log "Enabling HTTPS for https://${DOMAIN}  (ACME email: ${EMAIL})"

# --- 1. Install Caddy -------------------------------------------------------
if ! command -v caddy >/dev/null 2>&1; then
  log "Installing Caddy..."
  apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl gnupg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
  apt-get update -y
  apt-get install -y caddy
fi

# --- 2. Free ports 80/443 from nginx (Caddy takes over) ---------------------
if systemctl is-active --quiet nginx 2>/dev/null; then
  log "Stopping nginx so Caddy can own 80/443..."
  systemctl disable --now nginx || true
fi

# --- 3. Caddyfile — auto-HTTPS, proxy to the host PM2 processes --------------
log "Writing /etc/caddy/Caddyfile..."
cat >/etc/caddy/Caddyfile <<CADDY
{
	email ${EMAIL}
}

${DOMAIN} {
	encode zstd gzip
	# API, public assets, webhooks and the realtime socket → API (:3001).
	handle /api/*      { reverse_proxy 127.0.0.1:3001 }
	handle /public/*   { reverse_proxy 127.0.0.1:3001 }
	handle /webhooks/* { reverse_proxy 127.0.0.1:3001 }
	handle /realtime*  { reverse_proxy 127.0.0.1:3001 }
	handle /socket.io/* { reverse_proxy 127.0.0.1:3001 }
	# Everything else → the Next.js web app (:3000). Caddy upgrades WebSockets.
	handle             { reverse_proxy 127.0.0.1:3000 }
}
CADDY

caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
systemctl enable --now caddy
systemctl reload caddy || systemctl restart caddy

# --- 4. Point the app's server-side URLs at https --------------------------
if [ -f "$APP_DIR/.env" ]; then
  log "Updating .env URLs to https://${DOMAIN}..."
  cd "$APP_DIR"
  upsert() { sed -i "/^$1=/d" .env; printf "%s=%s\n" "$1" "$2" >> .env; }
  upsert WEB_URL "https://${DOMAIN}"
  upsert API_URL "https://${DOMAIN}"
  upsert NEXTAUTH_URL "https://${DOMAIN}"
  upsert NEXT_PUBLIC_API_URL "https://${DOMAIN}"
  log "Rebuilding web with the https origin + restarting services..."
  NEXT_PUBLIC_API_URL="https://${DOMAIN}" npm run build --workspace=@nexaflow/web
  pm2 restart nexaflow-api nexaflow-worker nexaflow-web
fi

# --- 5. Firewall ------------------------------------------------------------
ufw allow 443/tcp >/dev/null 2>&1 || true

# --- 6. Health check (TLS cert issuance can take ~30s on first run) ----------
log "Waiting for the certificate + checking https..."
code=""
for i in $(seq 1 15); do
  code="$(curl -s -o /dev/null -w '%{http_code}' "https://${DOMAIN}/login" 2>/dev/null || true)"
  [ "$code" = "200" ] && break
  sleep 4
done
echo
if [ "$code" = "200" ]; then
  echo "✅ HTTPS LIVE — open https://${DOMAIN}"
  echo "   Set your Google OAuth redirect URI to: https://${DOMAIN}/gmb-connect/callback"
  echo "   Set your Meta webhook callback URL to:  https://${DOMAIN}/webhooks/whatsapp"
else
  echo "⚠️  https://${DOMAIN}/login returned '${code}'. Common causes:"
  echo "    - DNS A record for ${DOMAIN} not yet pointing at this server (check: dig +short ${DOMAIN})"
  echo "    - Port 443 blocked upstream (cloud firewall / security group)"
  echo "    Watch cert issuance: journalctl -u caddy -n 50 --no-pager"
fi
