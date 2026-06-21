# 🚀 Quick Deployment Checklist

**Date**: June 16, 2026  
**Branch**: `codex/nexaflow-v2-platform`

---

## ✅ Pre-Deployment Checks

### Code Ready
- [x] Payment gateway integration complete (Razorpay + Stripe)
- [x] Structured logging infrastructure (Pino)
- [x] CORS security fix implemented
- [x] All changes committed to Git
- [x] Changes pushed to GitHub

### Infrastructure Ready
- [ ] VPS provisioned (Hostinger or equivalent)
- [ ] Domain names purchased
- [ ] DNS A records configured:
  - [ ] `api.yourdomain.com` → VPS_IP
  - [ ] `yourdomain.com` → VPS_IP
- [ ] SSL certificates will be auto-provisioned by Caddy

### Credentials Ready
- [ ] Meta Developer account created
- [ ] WhatsApp Business API credentials obtained:
  - [ ] META_APP_ID
  - [ ] META_APP_SECRET
  - [ ] WHATSAPP_WEBHOOK_TOKEN
  - [ ] META_PHONE_NUMBER_ID (optional for initial setup)
  - [ ] META_BUSINESS_ACCOUNT_ID (optional for initial setup)
- [ ] Payment gateway accounts:
  - [ ] Razorpay test/live keys
  - [ ] Stripe test/live keys
- [ ] AI provider keys (optional):
  - [ ] Anthropic API key
  - [ ] OpenAI API key

---

## 🎯 One-Command Deployment

```bash
# SSH into your VPS
ssh root@YOUR_VPS_IP

# Run bootstrap (one command!)
curl -fsSL https://raw.githubusercontent.com/Sidharthkumar2024/whatsapp-api/codex/nexaflow-v2-platform/deploy/vps/bootstrap.sh | bash
```

The script will prompt you for:
1. **Web domain** (e.g., `medscrub.in`)
2. **API domain** (e.g., `api.medscrub.in`)
3. **Meta credentials** (can use placeholders initially)
4. **Optional keys** (AI providers, Sentry)

Auto-generated secrets:
- ✅ POSTGRES_PASSWORD
- ✅ JWT_SECRET
- ✅ TENANT_TOKEN_ENCRYPTION_KEY

---

## ✅ Post-Deployment Verification

### 1. Check Services Running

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
nexaflow-caddy      Up                  80/tcp, 443/tcp, 443/udp
```

### 2. Test Endpoints

```bash
# API health check
curl -i https://api.yourdomain.com/live
# Expected: HTTP/2 200 OK

# API readiness check
curl -i https://api.yourdomain.com/api/v1/ready
# Expected: HTTP/2 200 OK with JSON response

# Web frontend
curl -i https://yourdomain.com/
# Expected: HTTP/2 200 OK with HTML
```

### 3. View Logs

```bash
# Real-time logs
docker compose -f docker-compose.prod.yml logs -f api web worker

# Last 100 lines
docker compose -f docker-compose.prod.yml logs --tail=100 api
```

### 4. Access Platform

- **Web App**: https://yourdomain.com
- **API Docs**: https://api.yourdomain.com/api/v1/ready

Create your first admin account via the web UI.

---

## 🔧 Configuration Tasks

### 1. Update Meta WhatsApp Credentials

Edit `.env.production`:
```bash
nano /opt/nexaflow/whatsapp-api/deploy/vps/.env.production
```

Update:
```bash
META_APP_ID=your_actual_app_id
META_APP_SECRET=your_actual_app_secret
WHATSAPP_WEBHOOK_TOKEN=your_webhook_token
META_PHONE_NUMBER_ID=your_phone_number_id
META_BUSINESS_ACCOUNT_ID=your_business_account_id
```

Restart API:
```bash
docker compose -f docker-compose.prod.yml restart api
```

### 2. Configure Payment Gateways

Add to `.env.production`:
```bash
RAZORPAY_KEY_ID=rzp_live_xxxx
RAZORPAY_KEY_SECRET=xxxx
STRIPE_SECRET_KEY=sk_live_xxxx
STRIPE_WEBHOOK_SECRET=whsec_xxxx
```

Restart API:
```bash
docker compose -f docker-compose.prod.yml restart api
```

### 3. Set Up Webhooks

**Razorpay Webhook URL:**
```
https://api.yourdomain.com/api/v1/webhooks/razorpay
```

**Stripe Webhook URL:**
```
https://api.yourdomain.com/api/v1/webhooks/stripe
```

**WhatsApp Webhook URL:**
```
https://api.yourdomain.com/api/v1/webhooks/whatsapp
```

Configure these in respective dashboards.

---

## 📊 Monitoring Setup

### Enable Sentry (Optional)

Add to `.env.production`:
```bash
SENTRY_DSN=https://xxx@xxx.ingest.sentry.io/xxx
SENTRY_TRACES_SAMPLE_RATE=0.1
```

Restart services:
```bash
docker compose -f docker-compose.prod.yml restart api worker
```

### Monitor Resources

```bash
# CPU/Memory usage
docker stats

# Disk space
df -h

# Database size
docker compose -f docker-compose.prod.yml exec postgres psql -U nexaflow -c "SELECT pg_size_pretty(pg_database_size('nexaflow'));"
```

---

## 🔄 Update Workflow

When you push new code to GitHub:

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

### Service Won't Start

```bash
# Check logs
docker compose -f docker-compose.prod.yml logs api

# Common fixes:
# 1. Check env vars
cat .env.production

# 2. Verify database connectivity
docker compose -f docker-compose.prod.yml exec postgres pg_isready -U nexaflow

# 3. Restart dependencies
docker compose -f docker-compose.prod.yml restart postgres redis
docker compose -f docker-compose.prod.yml restart api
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

# Optimize Postgres
# Edit docker-compose.prod.yml, add under postgres.environment:
#   POSTGRES_SHARED_BUFFERS: 256MB

docker compose -f docker-compose.prod.yml restart postgres
```

---

## 📝 Important Notes

### Backup Strategy

```bash
# Manual backup
docker compose -f docker-compose.prod.yml exec postgres pg_dump -U nexaflow nexaflow > backup_$(date +%Y%m%d).sql

# Automate with cron (on host)
echo "0 2 * * * docker compose -f /opt/nexaflow/whatsapp-api/deploy/vps/docker-compose.prod.yml exec postgres pg_dump -U nexaflow nexaflow > /backups/backup_\$(date +\%Y\%m\%d).sql" | crontab -
```

### Security Reminders

- ⚠️ Never commit `.env.production`
- ⚠️ Keep `TENANT_TOKEN_ENCRYPTION_KEY` safe (cannot recover encrypted tokens)
- ⚠️ Rotate `JWT_SECRET` quarterly
- ⚠️ Monitor audit logs regularly
- ⚠️ Keep Docker images updated

### Performance Tips

- Use PgBouncer for >100 concurrent DB connections
- Add Redis caching layer for frequently accessed data
- Enable CDN for static assets (Cloudflare)
- Monitor slow queries with Prisma Studio

---

## ✅ Final Checklist

Before announcing launch:

- [ ] All services healthy (`docker compose ps`)
- [ ] SSL certificates valid (visit https://yourdomain.com)
- [ ] Admin account created
- [ ] WhatsApp Business API connected
- [ ] Payment gateways configured (test mode first)
- [ ] Webhooks registered with providers
- [ ] Sentry monitoring enabled (optional)
- [ ] Database backup automated
- [ ] Team members invited
- [ ] Documentation reviewed
- [ ] Load testing completed (optional)

---

## 🎉 You're Live!

**Next Steps:**
1. Onboard your first client
2. Connect their WhatsApp Business API
3. Create first broadcast campaign
4. Monitor platform analytics
5. Iterate based on feedback

**Support:**
- Documentation: `/docs` folder
- GitHub Issues: https://github.com/Sidharthkumar2024/whatsapp-api/issues
- Logs: `docker compose logs -f <service>`

---

**Good luck with your launch! 🚀**
