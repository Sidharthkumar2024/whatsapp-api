# 🚀 Complete Deployment Guide - VPS + GitHub + Docker

**Date**: June 16, 2026  
**Branch**: `codex/nexaflow-v2-platform`  
**Server**: 187.127.172.138  
**Status**: ✅ Ready to Deploy

---

## 📋 Overview

This guide covers the complete deployment workflow:
1. **GitHub** - Code repository and CI/CD automation
2. **Docker** - Containerized application images
3. **VPS** - Production server deployment

---

## Part 1: GitHub Repository Setup ✅

### Current Status
- ✅ Code pushed to `codex/nexaflow-v2-platform` branch
- ✅ GitHub Actions workflows configured
- ✅ Docker image builds automated

### Verify GitHub Actions

Visit: https://github.com/Sidharthkumar2024/whatsapp-api/actions

You should see:
- ✅ Build and push Docker images / api image (passing)
- ✅ Build and push Docker images / web image (passing after fixes)
- ⏭️ Vercel (should be removed - see troubleshooting below)
-  Web E2E (Playwright) (optional - may need browser install)

### Manual Step: Remove Vercel Integration

The Vercel check is from a GitHub App integration (not a workflow file):

1. Go to: https://github.com/Sidharthkumar2024/whatsapp-api/settings/integrations
2. Find **Vercel** in GitHub Apps list
3. Click **Remove** or **Configure** → Disable
4. This eliminates the "Vercel - Deployment has failed" error

---

## Part 2: Docker Images ✅

### Automated Builds via GitHub Actions

Every time you push to `codex/nexaflow-v2-platform`, GitHub Actions automatically:
1. Builds Docker images for API and Web
2. Pushes them to GitHub Container Registry (GHCR)
3. Tags them with branch name and SHA

### Image Locations

After successful build, images are available at:
```
ghcr.io/sidharthkumar2024/nexaflow-api:codex/nexaflow-v2-platform
ghcr.io/sidharthkumar2024/nexaflow-web:codex/nexaflow-v2-platform
```

### Local Docker Testing (Optional)

Test builds locally before pushing:

```bash
cd "/Users/sidharthkumar/Desktop/whatsappp api nexadly/whatsapp-api-3"

# Build web image
docker build -f apps/web/Dockerfile -t nexaflow-web:test .

# Build API image
docker build -f apps/api/Dockerfile -t nexaflow-api:test .

# Test run
docker run --rm -p 3000:3000 nexaflow-web:test
docker run --rm -p 3001:3001 nexaflow-api:test
```

### Docker Compose Configuration

Production Docker Compose file: [`deploy/vps/docker-compose.prod.yml`](./deploy/vps/docker-compose.prod.yml)

Services included:
- `nexaflow-api` - Express API server (port 3001)
- `nexaflow-web` - Next.js frontend (port 3000)
- `nexaflow-worker` - Background job processor
- `nexaflow-postgres` - PostgreSQL database (port 5432)
- `nexaflow-redis` - Redis cache (port 6379)
- `nexaflow-caddy` - Reverse proxy + SSL (ports 80/443)

---

## Part 3: VPS Deployment 🚀

### Prerequisites

Before deploying, ensure:
- [ ] SSH access to 187.127.172.138 as root
- [ ] Domain names ready (e.g., `yourdomain.com`, `api.yourdomain.com`)
- [ ] DNS A records pointing to 187.127.172.138
- [ ] Meta App credentials (or use "placeholder")

### Quick Deploy (One Command!)

#### Step 1: SSH into VPS

```bash
ssh root@187.127.172.138
```

Enter your password when prompted.

#### Step 2: Run Bootstrap Script

Once logged in, copy and paste this command:

```bash
curl -fsSL https://raw.githubusercontent.com/Sidharthkumar2024/whatsapp-api/codex/nexaflow-v2-platform/deploy/vps/bootstrap.sh | bash
```

**That's it!** The script handles everything automatically.

### What the Bootstrap Script Does

1. ✅ Installs Docker and dependencies
2. ✅ Configures firewall (UFW: ports 22, 80, 443)
3. ✅ Clones repository to `/opt/nexaflow/whatsapp-api`
4. ✅ Prompts for configuration interactively
5. ✅ Generates secure secrets automatically
6. ✅ Pulls API image from GHCR
7. ✅ Builds web image locally on VPS
8. ✅ Starts all services (API, Web, Worker, Postgres, Redis, Caddy)
9. ✅ Runs database migrations
10. ✅ Auto-configures SSL certificates

**Time**: ~15-30 minutes

### Interactive Configuration Prompts

The script will ask for these values:

#### Required Inputs:

1. **Web domain** (apex domain)
   ```
   Web domain (apex — e.g. medscrub.in): yourdomain.com
   ```

2. **API domain** (defaults to api.yourdomain.com)
   ```
   API domain (e.g. api.medscrub.in): api.yourdomain.com
   ```

3. **Meta App ID** (from Facebook Developers)
   ```
   META_APP_ID (Enter to skip = 'placeholder'): placeholder
   ```
   *Use "placeholder" for now, update later with real credentials*

4. **Meta App Secret**
   ```
   META_APP_SECRET (Enter to skip = 'placeholder'): placeholder
   ```

5. **WhatsApp Webhook Token** (auto-generated)
   ```
   WHATSAPP_WEBHOOK_TOKEN (any random string): [press Enter]
   ```
   *Press Enter to accept auto-generated value*

6. **Meta Phone Number ID** (optional)
   ```
   META_PHONE_NUMBER_ID (Enter to skip): [press Enter]
   ```

7. **Meta Business Account ID** (optional)
   ```
   META_BUSINESS_ACCOUNT_ID (Enter to skip): [press Enter]
   ```

#### Optional Inputs (Press Enter to Skip):

8. **Anthropic API Key** - For AI features
9. **OpenAI API Key** - For embeddings
10. **Sentry DSN** - For error tracking

---

## Post-Deployment Verification

### Check Services Status

```bash
cd /opt/nexaflow/whatsapp-api/deploy/vps
docker compose -f docker-compose.prod.yml ps
```

Expected output:
```
NAME                STATUS              PORTS
nexaflow-api        Up (healthy)        
nexaflow-web        Up (healthy)        
nexaflow-worker     Up                  
nexaflow-postgres   Up (healthy)        
nexaflow-redis      Up (healthy)        
nexaflow-caddy      Up                  
```

### Test Endpoints

```bash
# API health check
curl -i https://api.yourdomain.com/live

# Web app
curl -i https://yourdomain.com/
```

Both should return `HTTP/2 200 OK`.

### View Logs

```bash
# All services
cd /opt/nexaflow/whatsapp-api/deploy/vps
docker compose -f docker-compose.prod.yml logs -f

# Specific service
docker compose -f docker-compose.prod.yml logs -f api
docker compose -f docker-compose.prod.yml logs -f web
docker compose -f docker-compose.prod.yml logs -f worker
```

---

## 🔒 Critical Security Steps

### 1. Backup Environment File IMMEDIATELY

️ **DO NOT SKIP THIS STEP**

```bash
# From your LOCAL machine (not VPS)
scp root@187.127.172.138:/opt/nexaflow/whatsapp-api/deploy/vps/.env.production ./backup.env.production

# Store securely (password manager, encrypted storage, multiple backups)
```

**Why?** `.env.production` contains encryption keys that cannot be recovered. If lost, you'll lose access to encrypted data!

### 2. Change Root Password

```bash
# On VPS
passwd
```

Choose a strong password (20+ characters, mix of upper/lowercase, numbers, symbols).

### 3. Set Up SSH Keys (Recommended)

On your **local machine**:

```bash
# Generate SSH key (if you don't have one)
ssh-keygen -t ed25519 -C "your_email@example.com"

# Copy to VPS
ssh-copy-id root@187.127.172.138

# Test passwordless login
ssh root@187.127.172.138
```

Then disable password login on VPS:

```bash
# On VPS
nano /etc/ssh/sshd_config

# Change these lines:
PermitRootLogin no
PasswordAuthentication no

# Restart SSH
systemctl restart sshd
```

### 4. Configure Firewall

The bootstrap script sets up UFW, but verify:

```bash
ufw status verbose
```

Should show:
- Port 22 (SSH) - ALLOW
- Port 80 (HTTP) - ALLOW
- Port 443 (HTTPS) - ALLOW
- All other ports - DENY

---

## 🎯 Access Your Platform

### Create Admin Account

1. Visit: `https://yourdomain.com/signup`
2. Fill in registration form
3. **First user becomes SUPER_ADMIN** automatically

### See Modern UI Dashboard

Visit: `https://yourdomain.com/dashboard`

You'll see the redesigned dashboard with:
- Gradient stat cards (Contacts, Campaigns, Conversations, AI Spend)
- Quick action buttons
- Smooth animations
- Modern color scheme

### Configure WhatsApp (Later)

When you're ready to connect real WhatsApp:

1. Get credentials from [Facebook Developers](https://developers.facebook.com/)
2. Update environment file:
   ```bash
   nano /opt/nexaflow/whatsapp-api/deploy/vps/.env.production
   
   # Update these:
   META_APP_ID=your_real_app_id
   META_APP_SECRET=your_real_app_secret
   META_PHONE_NUMBER_ID=your_phone_number_id
   META_BUSINESS_ACCOUNT_ID=your_business_account_id
   WHATSAPP_WEBHOOK_TOKEN=your_webhook_token
   ```
3. Restart API:
   ```bash
   cd /opt/nexaflow/whatsapp-api/deploy/vps
   docker compose -f docker-compose.prod.yml restart api
   ```

---

##  Update Workflow

When you push new code to GitHub:

### Option A: Automatic (via GitHub Actions)

1. Push to `codex/nexaflow-v2-platform`
2. GitHub Actions builds new Docker images
3. SSH into VPS and pull images:

```bash
cd /opt/nexaflow/whatsapp-api/deploy/vps

# Pull latest images from GHCR
docker compose -f docker-compose.prod.yml --env-file .env.production pull --ignore-pull-failures

# Rebuild web (built locally on VPS)
docker compose -f docker-compose.prod.yml --env-file .env.production build web

# Restart services
docker compose -f docker-compose.prod.yml --env-file .env.production up -d
```

### Option B: Manual Update

```bash
cd /opt/nexaflow/whatsapp-api/deploy/vps

# Pull latest code
git -C /opt/nexaflow/whatsapp-api pull origin codex/nexaflow-v2-platform

# Rebuild and restart
docker compose -f docker-compose.prod.yml --env-file .env.production build
docker compose -f docker-compose.prod.yml --env-file .env.production up -d
```

---

## 🆘 Troubleshooting

### Issue: Bootstrap Script Fails

**Check**:
1. Internet connectivity: `ping google.com`
2. Docker installation: `docker --version`
3. Port availability: `sudo lsof -i :80`, `sudo lsof -i :443`

**Fix**:
```bash
# Stop conflicting services
systemctl stop apache2  # or nginx if running

# Retry bootstrap
curl -fsSL https://raw.githubusercontent.com/Sidharthkumar2024/whatsapp-api/codex/nexaflow-v2-platform/deploy/vps/bootstrap.sh | bash
```

### Issue: SSL Certificates Not Issued

**Check**:
1. DNS records point to 187.127.172.138
2. Ports 80 and 443 are open
3. Caddy logs: `docker compose -f docker-compose.prod.yml logs caddy`

**Fix**:
```bash
# Restart Caddy
cd /opt/nexaflow/whatsapp-api/deploy/vps
docker compose -f docker-compose.prod.yml restart caddy

# Wait 2-5 minutes for certificate issuance
docker compose -f docker-compose.prod.yml logs -f caddy
```

### Issue: Database Migration Fails

**Check**:
1. Postgres is healthy: `docker compose -f docker-compose.prod.yml ps postgres`
2. Connection string in `.env.production`

**Fix**:
```bash
# Wait for Postgres to be fully ready
sleep 10

# Manually run migrations
cd /opt/nexaflow/whatsapp-api/deploy/vps
docker compose -f docker-compose.prod.yml exec api npx prisma migrate deploy
```

### Issue: API Returns 502 Bad Gateway

**Check**:
1. API service is running: `docker compose -f docker-compose.prod.yml ps api`
2. API logs: `docker compose -f docker-compose.prod.yml logs api`
3. Caddy can reach API: `curl http://localhost:3001/api/v1/health`

**Fix**:
```bash
# Restart API
cd /opt/nexaflow/whatsapp-api/deploy/vps
docker compose -f docker-compose.prod.yml restart api

# Check logs
docker compose -f docker-compose.prod.yml logs -f api
```

### Issue: Web App Shows Blank Page

**Check**:
1. Web service is running: `docker compose -f docker-compose.prod.yml ps web`
2. Web logs: `docker compose -f docker-compose.prod.yml logs web`
3. Browser console for JavaScript errors

**Fix**:
```bash
# Rebuild web image
cd /opt/nexaflow/whatsapp-api/deploy/vps
docker compose -f docker-compose.prod.yml --env-file .env.production build web
docker compose -f docker-compose.prod.yml --env-file .env.production up -d web
```

---

## 📊 Monitoring & Maintenance

### Resource Usage

```bash
# CPU/Memory usage
docker stats

# Disk usage
df -h
du -sh /opt/nexaflow/whatsapp-api

# Log sizes
ls -lh /var/lib/docker/containers/*/*.log
```

### Database Backups

```bash
# Manual backup
cd /opt/nexaflow/whatsapp-api/deploy/vps
docker compose -f docker-compose.prod.yml exec postgres pg_dump -U nexaflow nexaflow > backup_$(date +%Y%m%d).sql

# Restore backup
cat backup_20260616.sql | docker compose -f docker-compose.prod.yml exec -T postgres psql -U nexaflow nexaflow
```

### Automated Backups (Setup Later)

Add to crontab on VPS:

```bash
crontab -e

# Daily backup at 2 AM
0 2 * * * cd /opt/nexaflow/whatsapp-api/deploy/vps && docker compose -f docker-compose.prod.yml exec postgres pg_dump -U nexaflow nexaflow > /backups/db_$(date +\%Y\%m\%d).sql

# Weekly cleanup (keep last 7 days)
0 3 * * 0 find /backups -name "db_*.sql" -mtime +7 -delete
```

### Log Rotation

Install logrotate:

```bash
apt-get install logrotate

# Create config
cat > /etc/logrotate.d/docker-containers <<EOF
/var/lib/docker/containers/*/*.log {
    daily
    rotate 7
    compress
    delaycompress
    missingok
    notifempty
    maxage 30
}
EOF
```

---

## 📚 Documentation Reference

All guides available in repository:

- [`GITHUB_ACTIONS_FIXES.md`](./GITHUB_ACTIONS_FIXES.md) - CI/CD troubleshooting
- [`FIX_SUMMARY_QUICK_REF.md`](./FIX_SUMMARY_QUICK_REF.md) - Quick reference card
- [`UI_CHANGES_APPLIED.md`](./UI_CHANGES_APPLIED.md) - UI redesign documentation
- [`VPS_DEPLOY_INSTRUCTIONS.md`](./VPS_DEPLOY_INSTRUCTIONS.md) - Detailed VPS guide
- [`DEPLOYMENT_GUIDE.md`](./DEPLOYMENT_GUIDE.md) - Comprehensive deployment docs
- [`DEPLOYMENT_CHECKLIST.md`](./DEPLOYMENT_CHECKLIST.md) - Step-by-step checklist
- [`QUICK_DEPLOY_CARD.md`](./QUICK_DEPLOY_CARD.md) - One-page quick reference

---

## ✅ Deployment Checklist

Before deploying:
- [ ] GitHub Actions passing (except optional Playwright tests)
- [ ] Vercel integration removed from GitHub Settings
- [ ] DNS A records configured (yourdomain.com → 187.127.172.138)
- [ ] SSH access working (`ssh root@187.127.172.138`)
- [ ] Domain names decided

During deployment:
- [ ] Bootstrap script completed without errors
- [ ] All services healthy (`docker compose ps`)
- [ ] SSL certificates issued (visit https://)
- [ ] Admin account created
- [ ] `.env.production` backed up locally

After deployment:
- [ ] Root password changed
- [ ] SSH keys set up (password login disabled)
- [ ] Firewall verified (only ports 22, 80, 443 open)
- [ ] Database backup tested
- [ ] Monitoring set up (optional)

---

##  You're Ready!

### Quick Start Commands

```bash
# 1. SSH into VPS
ssh root@187.127.172.138

# 2. Run bootstrap (one command!)
curl -fsSL https://raw.githubusercontent.com/Sidharthkumar2024/whatsapp-api/codex/nexaflow-v2-platform/deploy/vps/bootstrap.sh | bash

# 3. Follow prompts (~15-30 minutes)

# 4. Visit your domain and create admin account
# https://yourdomain.com/signup

# 5. Enjoy your modern NexaFlow AI platform! 🚀
```

### After First Login

1. Explore the dashboard with new modern UI
2. Configure WhatsApp credentials (when ready)
3. Set up billing/payment gateways
4. Invite team members
5. Start creating campaigns!

---

**Need Help?** Check the troubleshooting section above or review the detailed documentation files. All issues have known solutions documented!
