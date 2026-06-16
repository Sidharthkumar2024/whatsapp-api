# 🚀 Quick Deploy Card - NexaFlow AI

**Branch**: `codex/nexaflow-v2-platform`  
**GitHub**: https://github.com/Sidharthkumar2024/whatsapp-api

---

## ⚡ One-Command Deploy

```bash
ssh root@YOUR_VPS_IP
curl -fsSL https://raw.githubusercontent.com/Sidharthkumar2024/whatsapp-api/codex/nexaflow-v2-platform/deploy/vps/bootstrap.sh | bash
```

That's it! The script handles everything.

---

## 📋 What You Need Before Running

### 1. VPS (Hostinger recommended)
- Minimum: 2 CPU, 4GB RAM, 40GB SSD
- Ubuntu 22.04+

### 2. Domain Names
Point these to your VPS IP:
- `api.yourdomain.com` → VPS_IP
- `yourdomain.com` → VPS_IP

### 3. Credentials (have these ready)
- **Meta Developer**: App ID + Secret (from developers.facebook.com)
- **Payment Gateways**: Razorpay/Stripe keys (optional for initial setup)
- **AI Providers**: Anthropic/OpenAI keys (optional)

**Don't worry**: Postgres password, JWT secret, and encryption key are auto-generated!

---

## ✅ After Deployment

### Check Services
```bash
cd /opt/nexaflow/whatsapp-api/deploy/vps
docker compose -f docker-compose.prod.yml ps
```

### View Logs
```bash
docker compose -f docker-compose.prod.yml logs -f api web worker
```

### Test Endpoints
```bash
curl -i https://api.yourdomain.com/live
curl -i https://yourdomain.com/
```

### Create Admin Account
Visit: https://yourdomain.com/signup

---

## 🔄 Update Later

```bash
cd /opt/nexaflow/whatsapp-api/deploy/vps
git -C /opt/nexaflow/whatsapp-api pull
docker compose -f docker-compose.prod.yml --env-file .env.production pull --ignore-pull-failures
docker compose -f docker-compose.prod.yml --env-file .env.production build web
docker compose -f docker-compose.prod.yml --env-file .env.production up -d
```

---

## 🆘 Quick Troubleshooting

### Service won't start?
```bash
docker compose -f docker-compose.prod.yml logs api
```

### SSL issues?
```bash
docker compose -f docker-compose.prod.yml logs caddy
```

### High memory?
```bash
docker stats
```

---

## 📚 Full Documentation

- **Complete Guide**: `DEPLOYMENT_GUIDE.md` (569 lines)
- **Step-by-Step Checklist**: `DEPLOYMENT_CHECKLIST.md` (345 lines)
- **Deployment Summary**: `DEPLOYMENT_SUMMARY.md` (528 lines)
- **Quick Reference**: `QUICK_REFERENCE.md` (198 lines)

---

## 🎯 What Was Implemented Today

✅ **Payment Integration** - Razorpay + Stripe fully functional  
✅ **Structured Logging** - Pino with request correlation IDs  
✅ **Security Hardening** - CORS validation, localhost blocking  
✅ **Docker Ready** - Images built, CI/CD configured  
✅ **Documentation** - Complete deployment guides  

---

## 💡 Pro Tips

1. **Backup your `.env.production`** - especially `TENANT_TOKEN_ENCRYPTION_KEY`
2. **Test with sandbox credentials first** - before going live with payments
3. **Monitor logs daily** - `docker compose logs -f`
4. **Update monthly** - pull latest code and rebuild
5. **Enable Sentry** - for error tracking (optional but recommended)

---

**Ready to deploy? Just run the one command above! 🚀**
