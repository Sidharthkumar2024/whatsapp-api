# 🚀 DEPLOY NOW - Quick Start Card

**Server**: 187.127.172.138  
**Branch**: codex/nexaflow-v2-platform  
**Status**: ✅ Ready to Deploy

---

## ⚡ One-Command Deployment

```bash
# SSH into your VPS
ssh root@187.127.172.138

# Run this ONE command (takes ~15-30 minutes)
curl -fsSL https://raw.githubusercontent.com/Sidharthkumar2024/whatsapp-api/codex/nexaflow-v2-platform/deploy/vps/bootstrap.sh | bash
```

That's it! The script handles everything automatically.

---

## 📋 What You'll Need During Setup

The bootstrap script will ask for these values:

### Required:
1. **Web domain**: `yourdomain.com`
2. **API domain**: `api.yourdomain.com`
3. **Meta App ID**: `placeholder` (update later)
4. **Meta App Secret**: `placeholder` (update later)
5. **WhatsApp Webhook Token**: [Press Enter for auto-generated]

### Optional (Press Enter to skip):
- Meta Phone Number ID
- Meta Business Account ID
- Anthropic API Key
- OpenAI API Key
- Sentry DSN

---

## ✅ After Deployment

### 1. Backup Environment File (CRITICAL!)

From your **local machine**:
```bash
scp root@187.127.172.138:/opt/nexaflow/whatsapp-api/deploy/vps/.env.production ./backup.env.production
```

️ **Store this securely!** Contains encryption keys that cannot be recovered.

### 2. Create Admin Account

Visit: `https://yourdomain.com/signup`

First user becomes SUPER_ADMIN automatically.

### 3. See Modern UI

Visit: `https://yourdomain.com/dashboard`

You'll see the redesigned dashboard with gradient cards and animations!

### 4. Change Root Password

On VPS:
```bash
passwd
```

---

## 🔍 Verify Everything Works

```bash
cd /opt/nexaflow/whatsapp-api/deploy/vps

# Check all services
docker compose -f docker-compose.prod.yml ps

# Should show all services "Up" and "healthy"

# Test endpoints
curl -i https://api.yourdomain.com/live
curl -i https://yourdomain.com/
```

Both should return HTTP/2 200 OK.

---

## 🆘 If Something Fails

### Bootstrap Script Fails
```bash
# Check internet
ping google.com

# Stop conflicting services
systemctl stop apache2  # or nginx

# Retry
curl -fsSL https://raw.githubusercontent.com/Sidharthkumar2024/whatsapp-api/codex/nexaflow-v2-platform/deploy/vps/bootstrap.sh | bash
```

### SSL Not Working
```bash
# Check DNS points to 187.127.172.138
# Wait 2-5 minutes for certificate issuance
docker compose -f docker-compose.prod.yml logs -f caddy
```

### Services Not Starting
```bash
# View logs
docker compose -f docker-compose.prod.yml logs -f api web worker

# Restart specific service
docker compose -f docker-compose.prod.yml restart api
```

---

## 📚 Full Documentation

For detailed guides, see:
- [`COMPLETE_DEPLOYMENT_GUIDE.md`](./COMPLETE_DEPLOYMENT_GUIDE.md) - Everything you need
- [`GITHUB_ACTIONS_FIXES.md`](./GITHUB_ACTIONS_FIXES.md) - CI/CD troubleshooting
- [`VPS_DEPLOY_INSTRUCTIONS.md`](./VPS_DEPLOY_INSTRUCTIONS.md) - Detailed VPS guide
- [`UI_CHANGES_APPLIED.md`](./UI_CHANGES_APPLIED.md) - Modern UI documentation

---

## 🎯 You're Ready!

Just run the one-command deployment and follow the prompts. In ~20 minutes, your platform will be live with the new modern UI! 🚀

**Questions?** All answers are in [`COMPLETE_DEPLOYMENT_GUIDE.md`](./COMPLETE_DEPLOYMENT_GUIDE.md)
