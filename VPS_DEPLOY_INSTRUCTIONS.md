# 🚀 Deploy NexaFlow AI to VPS (187.127.172.138)

**Server**: 187.127.172.138  
**Branch**: codex/nexaflow-v2-platform  
**Date**: June 16, 2026

---

## ⚡ Quick Deploy (One Command)

### On Your Local Machine

```bash
# SSH into your VPS
ssh root@187.127.172.138

# Once logged in, run this ONE command:
curl -fsSL https://raw.githubusercontent.com/Sidharthkumar2024/whatsapp-api/codex/nexaflow-v2-platform/deploy/vps/bootstrap.sh | bash
```

That's it! The bootstrap script handles everything automatically.

---

## 📋 What the Bootstrap Script Does

1. ✅ Installs Docker and dependencies
2. ✅ Configures firewall (UFW: ports 22, 80, 443)
3. ✅ Clones repository to `/opt/nexaflow/whatsapp-api`
4. ✅ Prompts for configuration interactively
5. ✅ Generates secure secrets automatically
6. ✅ Pulls API image from GitHub Container Registry
7. ✅ Builds web image locally on VPS
8. ✅ Starts all services (API, Web, Worker, Postgres, Redis, Caddy)
9. ✅ Runs database migrations
10. ✅ Auto-configures SSL certificates via Caddy

**Time**: ~15-30 minutes (first-time setup)

---

## 🔧 Interactive Configuration Prompts

When you run the bootstrap script, it will ask for:

### Required Inputs

1. **Web domain** (e.g., `medscrub.in`)
   - This is your main customer-facing domain
   
2. **API domain** (e.g., `api.medscrub.in`)
   - Defaults to `api.{web_domain}`
   
3. **Meta App ID** (from developers.facebook.com)
   - Can use "placeholder" initially
   
4. **Meta App Secret** (from developers.facebook.com)
   - Can use "placeholder" initially
   
5. **WhatsApp Webhook Token**
   - Auto-generated random string (press Enter to accept)
   
6. **Meta Phone Number ID** (optional)
   - Press Enter to skip, add later
   
7. **Meta Business Account ID** (optional)
   - Press Enter to skip, add later

### Optional Inputs (Press Enter to Skip)

8. **Anthropic API Key** - For AI features
9. **OpenAI API Key** - For embeddings
10. **Sentry DSN** - For error tracking

### Auto-Generated Secrets (DON'T LOSE THESE!)

The script automatically generates and saves:
- ✅ `POSTGRES_PASSWORD` - Database password
- ✅ `JWT_SECRET` - JWT signing key
- ✅ `TENANT_TOKEN_ENCRYPTION_KEY` - Encrypts WhatsApp tokens

⚠️ **CRITICAL**: Backup `.env.production` file after deployment!

---

## 📝 Manual Deployment (Alternative)

If you prefer manual control:

### 1. SSH into Server

```bash
ssh root@187.127.172.138
```

### 2. Install Prerequisites

```bash
# Update system
apt-get update && apt-get upgrade -y

# Install Docker
curl -fsSL https://get.docker.com | sh
systemctl enable --now docker

# Install Git
apt-get install -y git

# Configure firewall
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable
```

### 3. Clone Repository

```bash
mkdir -p /opt/nexaflow
cd /opt/nexaflow
git clone -b codex/nexaflow-v2-platform https://github.com/Sidharthkumar2024/whatsapp-api.git
cd whatsapp-api/deploy/vps
```

### 4. Create Environment File

```bash
cp .env.production.example .env.production
nano .env.production
```

Edit with your values:

```bash
# Domains
DOMAIN_API=api.yourdomain.com
DOMAIN_WEB=yourdomain.com
IMAGE_TAG=codex-nexaflow-v2-platform

# Database
POSTGRES_PASSWORD=<generate-strong-password>

# Auth
JWT_SECRET=<generate-32-byte-base64>
TENANT_TOKEN_ENCRYPTION_KEY=<generate-32-byte-base64>

# Meta
META_APP_ID=your_app_id
META_APP_SECRET=your_app_secret
WHATSAPP_WEBHOOK_TOKEN=<random-string>
META_PHONE_NUMBER_ID=
META_BUSINESS_ACCOUNT_ID=

# AI (optional)
ANTHROPIC_API_KEY=
OPENAI_API_KEY=

# Observability (optional)
SENTRY_DSN=
```

Generate secure secrets:
```bash
openssl rand -base64 32
```

### 5. Start Services

```bash
# Pull API image
docker compose -f docker-compose.prod.yml --env-file .env.production pull

# Build web image locally
docker compose -f docker-compose.prod.yml --env-file .env.production build web

# Start all services
docker compose -f docker-compose.prod.yml --env-file .env.production up -d

# Wait for Postgres to be ready
sleep 10

# Run migrations
docker compose -f docker-compose.prod.yml --env-file .env.production run --rm api \
  node node_modules/prisma/build/index.js migrate deploy \
  --schema packages/db/prisma/schema.prisma
```

---

## ✅ Verify Deployment

### Check Service Status

```bash
cd /opt/nexaflow/whatsapp-api/deploy/vps
docker compose -f docker-compose.prod.yml ps
```

Expected output:
```
NAME                STATUS              PORTS
nexaflow-api        Up (healthy)        3001/tcp
nexaflow-web        Up (healthy)        3000/tcp
nexaflow-worker     Up                  -
nexaflow-postgres   Up (healthy)        5432/tcp
nexaflow-redis      Up (healthy)        6379/tcp
nexaflow-caddy      Up                  80/tcp, 443/tcp
```

### Test Endpoints

```bash
# API health check
curl -i https://api.yourdomain.com/live

# API readiness
curl -i https://api.yourdomain.com/api/v1/ready

# Web frontend
curl -i https://yourdomain.com/
```

All should return HTTP/2 200 OK.

### View Logs

```bash
# Real-time logs
docker compose -f docker-compose.prod.yml logs -f api web worker

# Last 100 lines
docker compose -f docker-compose.prod.yml logs --tail=100 api
```

---

## 🌐 DNS Configuration

Before deployment, ensure DNS records point to your VPS:

```
A record: yourdomain.com     → 187.127.172.138
A record: api.yourdomain.com → 187.127.172.138
```

Caddy will automatically provision SSL certificates once DNS is configured.

---

## 🔒 Post-Deployment Security

### 1. Change Root Password

```bash
passwd
```

### 2. Disable Root SSH Login (Recommended)

Edit `/etc/ssh/sshd_config`:
```bash
PermitRootLogin no
PasswordAuthentication no
PubkeyAuthentication yes
```

Restart SSH:
```bash
systemctl restart sshd
```

### 3. Set Up SSH Keys

On your local machine:
```bash
ssh-keygen -t ed25519 -C "your_email@example.com"
ssh-copy-id root@187.127.172.138
```

### 4. Backup Environment File

```bash
# Copy .env.production to safe location
scp root@187.127.172.138:/opt/nexaflow/whatsapp-api/deploy/vps/.env.production ./backup.env.production

# Store securely (password manager, encrypted storage)
```

⚠️ **NEVER commit `.env.production` to Git!**

---

## 🔄 Update Workflow

When you push new code to GitHub:

### On VPS

```bash
cd /opt/nexaflow/whatsapp-api/deploy/vps

# Pull latest code
git -C /opt/nexaflow/whatsapp-api pull

# Pull new Docker images
docker compose -f docker-compose.prod.yml --env-file .env.production pull --ignore-pull-failures

# Rebuild web (bakes NEXT_PUBLIC_API_URL)
docker compose -f docker-compose.prod.yml --env-file .env.production build web

# Restart services
docker compose -f docker-compose.prod.yml --env-file .env.production up -d

# Run migrations if schema changed
docker compose -f docker-compose.prod.yml --env-file .env.production run --rm api \
  node node_modules/prisma/build/index.js migrate deploy \
  --schema packages/db/prisma/schema.prisma
```

---

## 🆘 Troubleshooting

### Services Won't Start

```bash
# Check logs
docker compose -f docker-compose.prod.yml logs api

# Common issues:
# 1. DATABASE_URL incorrect
# 2. Missing required env vars
# 3. Postgres not healthy yet

# Fix: Restart in order
docker compose -f docker-compose.prod.yml restart postgres redis api
```

### SSL Certificate Issues

```bash
# Check Caddy logs
docker compose -f docker-compose.prod.yml logs caddy

# Force certificate renewal
docker compose -f docker-compose.prod.yml exec caddy caddy reload
```

### High Memory Usage

```bash
# Check memory per container
docker stats --no-stream

# Optimize Postgres (edit docker-compose.prod.yml)
# Add under postgres.environment:
#   POSTGRES_SHARED_BUFFERS: 256MB

docker compose -f docker-compose.prod.yml restart postgres
```

### Database Access

```bash
# PostgreSQL shell
docker compose -f docker-compose.prod.yml exec postgres psql -U nexaflow nexaflow

# Backup database
docker compose -f docker-compose.prod.yml exec postgres pg_dump -U nexaflow nexaflow > backup.sql
```

---

## 📊 Monitoring Commands

### Resource Usage

```bash
# CPU/Memory per container
docker stats

# Disk space
df -h

# Database size
docker compose -f docker-compose.prod.yml exec postgres psql -U nexaflow -c \
  "SELECT pg_size_pretty(pg_database_size('nexaflow'));"
```

### Service Health

```bash
# All services
docker compose -f docker-compose.prod.yml ps

# Individual service
docker compose -f docker-compose.prod.yml logs -f api
```

---

## 🎯 Next Steps After Deployment

1. **Create Admin Account**
   - Visit: `https://yourdomain.com/signup`
   - First user becomes SUPER_ADMIN

2. **Configure WhatsApp Business API**
   - Go to developers.facebook.com
   - Get real credentials
   - Update `.env.production`
   - Restart API: `docker compose restart api`

3. **Set Up Payment Gateways**
   - Add Razorpay/Stripe keys to `.env.production`
   - Register webhook URLs
   - Restart API

4. **Invite Team Members**
   - Create white-label reseller accounts
   - Onboard business clients

5. **Monitor Platform**
   - Check logs daily
   - Review analytics dashboard
   - Set up Sentry (optional)

---

## 📚 Documentation References

- [`DEPLOYMENT_GUIDE.md`](file:///Users/sidharthkumar/Desktop/whatsappp%20api%20nexadly/whatsapp-api-3/DEPLOYMENT_GUIDE.md) - Complete guide
- [`DEPLOYMENT_CHECKLIST.md`](file:///Users/sidharthkumar/Desktop/whatsappp%20api%20nexadly/whatsapp-api-3/DEPLOYMENT_CHECKLIST.md) - Step-by-step checklist
- [`QUICK_DEPLOY_CARD.md`](file:///Users/sidharthkumar/Desktop/whatsappp%20api%20nexadly/whatsapp-api-3/QUICK_DEPLOY_CARD.md) - Quick reference
- [`UI_REDESIGN_GUIDE.md`](file:///Users/sidharthkumar/Desktop/whatsappp%20api%20nexadly/whatsapp-api-3/UI_REDESIGN_GUIDE.md) - Modern UI components

---

## ⚠️ Important Reminders

1. **Never share passwords or credentials**
2. **Backup `.env.production` immediately after deployment**
3. **Change root password after first login**
4. **Use SSH keys instead of password authentication**
5. **Keep Docker images updated monthly**
6. **Monitor logs for errors**
7. **Test with sandbox credentials before going live**

---

## 🎉 Ready to Deploy!

**Execute this on your VPS:**

```bash
ssh root@187.127.172.138
curl -fsSL https://raw.githubusercontent.com/Sidharthkumar2024/whatsapp-api/codex/nexaflow-v2-platform/deploy/vps/bootstrap.sh | bash
```

Follow the prompts, and your platform will be live in ~20 minutes!

**Good luck! 🚀**
