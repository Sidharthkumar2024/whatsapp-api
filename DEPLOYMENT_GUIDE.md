# 🚀 NexaFlow AI - Deployment Guide

**Last Updated**: June 16, 2026  
**Status**: Production-Ready ✅

---

## 📋 Quick Start Options

Choose your deployment method:

| Method | Best For | Time | Cost |
|--------|----------|------|------|
| **VPS (Hostinger)** | Full control, production | 30 min | $5-10/mo |
| **GitHub Actions + GHCR** | CI/CD automation | 15 min setup | Free tier |
| **Docker Compose (Local)** | Development/testing | 10 min | Free |

---

## Option 1: VPS Deployment (Recommended for Production)

### Prerequisites

1. **Hostinger VPS** (or any Ubuntu 22.04+ server)
   - Minimum: 2 CPU, 4GB RAM, 40GB SSD
   - Recommended: 4 CPU, 8GB RAM, 80GB SSD

2. **Domain Names** (pointed to your VPS IP):
   - `api.yourdomain.com` → API backend
   - `yourdomain.com` → Web frontend

3. **DNS Configuration**:
   ```
   A record: api.yourdomain.com → YOUR_VPS_IP
   A record: yourdomain.com     → YOUR_VPS_IP
   ```

### Step-by-Step Deployment

#### 1. SSH into Your VPS

```bash
ssh root@YOUR_VPS_IP
```

#### 2. Run Bootstrap Script (One Command!)

```bash
curl -fsSL https://raw.githubusercontent.com/Sidharthkumar2024/whatsapp-api/codex/nexaflow-v2-platform/deploy/vps/bootstrap.sh | bash
```

The bootstrap script will:
- ✅ Install Docker & dependencies
- ✅ Configure firewall (UFW)
- ✅ Clone the repository
- ✅ Prompt for configuration values
- ✅ Build and start all services
- ✅ Run database migrations

#### 3. Interactive Configuration

When prompted, provide:

```bash
Web domain (apex — e.g. medscrub.in): yourdomain.com
API domain (e.g. api.yourdomain.com): api.yourdomain.com
META_APP_ID: [from developers.facebook.com]
META_APP_SECRET: [from developers.facebook.com]
WHATSAPP_WEBHOOK_TOKEN: [auto-generated or custom]
ANTHROPIC_API_KEY: [optional - for AI features]
OPENAI_API_KEY: [optional - for embeddings]
SENTRY_DSN: [optional - for error tracking]
```

**Note**: Postgres password, JWT secret, and encryption key are auto-generated securely.

#### 4. Verify Deployment

```bash
# Check service health
cd /opt/nexaflow/whatsapp-api/deploy/vps
docker compose -f docker-compose.prod.yml ps

# View logs
docker compose -f docker-compose.prod.yml logs -f api web worker

# Test endpoints
curl -i https://api.yourdomain.com/live
curl -i https://api.yourdomain.com/api/v1/ready
curl -i https://yourdomain.com/
```

#### 5. Access Your Platform

- **Web App**: https://yourdomain.com
- **API Health**: https://api.yourdomain.com/api/v1/ready
- **First Login**: Create admin account via web UI

---

## Option 2: GitHub Actions + GHCR (Automated CI/CD)

### Setup GitHub Container Registry

#### 1. Enable GHCR in Repository Settings

Go to: `Settings → Packages → Package settings → Enable improved container support`

#### 2. Add Secrets to GitHub Repository

Navigate to: `Settings → Secrets and variables → Actions`

Add these secrets:
```
GITHUB_TOKEN: [automatically provided by GitHub]
```

#### 3. Trigger Docker Build

The workflow automatically builds on push to `codex/nexaflow-v2-platform`:

```bash
git push origin codex/nexaflow-v2-platform
```

Monitor build status at: `Actions → Build and push Docker images`

#### 4. Pull Images on VPS

```bash
# On your VPS
export IMAGE_TAG=codex-nexaflow-v2-platform
cd /opt/nexaflow/whatsapp-api/deploy/vps

# Pull latest API image
docker compose -f docker-compose.prod.yml --env-file .env.production pull

# Rebuild web locally (bakes NEXT_PUBLIC_API_URL)
docker compose -f docker-compose.prod.yml --env-file .env.production build web

# Restart services
docker compose -f docker-compose.prod.yml --env-file .env.production up -d

# Run migrations if needed
docker compose -f docker-compose.prod.yml --env-file .env.production run --rm api \
  node node_modules/prisma/build/index.js migrate deploy \
  --schema packages/db/prisma/schema.prisma
```

---

## Option 3: Local Docker Compose (Development)

### Prerequisites

- Docker Desktop installed
- Node.js 20+ (for local development)

### Quick Start

```bash
# Clone repository
git clone https://github.com/Sidharthkumar2024/whatsapp-api.git
cd whatsapp-api

# Copy environment template
cp .env.example .env

# Edit .env with your values (see below)
nano .env

# Start infrastructure (PostgreSQL, Redis, Elasticsearch)
docker-compose up -d postgres redis elasticsearch

# Wait for services to be healthy
docker-compose ps

# Install dependencies
npm install

# Generate Prisma client
npx prisma generate --schema packages/db/prisma/schema.prisma

# Run database migrations
npx prisma migrate dev --schema packages/db/prisma/schema.prisma

# Seed database (optional)
npm run db:seed

# Start development servers
npm run dev
```

### Environment Variables (.env)

```bash
# Database
DATABASE_URL=postgresql://nexaflow:nexaflow@localhost:5432/nexaflow

# Redis
REDIS_URL=redis://localhost:6379

# JWT
JWT_SECRET=your-jwt-secret-minimum-32-characters

# CORS
WEB_URL=http://localhost:3000

# Meta WhatsApp API (get from developers.facebook.com)
META_APP_ID=your_app_id
META_APP_SECRET=your_app_secret
WHATSAPP_WEBHOOK_TOKEN=your_webhook_token
META_PHONE_NUMBER_ID=your_phone_number_id
META_BUSINESS_ACCOUNT_ID=your_business_account_id

# AI Providers (optional)
ANTHROPIC_API_KEY=sk-ant-...
OPENAI_API_KEY=sk-proj-...

# Payment Gateways (optional)
RAZORPAY_KEY_ID=rzp_test_...
RAZORPAY_KEY_SECRET=your_secret
STRIPE_SECRET_KEY=sk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...

# Observability (optional)
SENTRY_DSN=https://...@sentry.io/...
```

---

## 🏗 Architecture Overview

### Services Deployed

```
┌─────────────────────────────────────────────────────┐
│                   Caddy (Reverse Proxy)              │
│              :80/:443/:443/udp (HTTPS)               │
└──────────┬──────────────────────┬────────────────────┘
           │                      │
    ┌──────▼──────┐       ┌──────▼──────┐
    │  API        │       │  Web        │
    │  :3001      │       │  :3000      │
    │  (Express)  │       │  (Next.js)  │
    └──────┬──────┘       └─────────────┘
           │
    ┌──────▼──────┐       ┌──────┐
    │  Worker     │       │  DB  │
    │  (BullMQ)   │       │ :5432│
    └─────────────┘       └──┬───┘
                             │
                      ┌──────▼──────┐
                      │  Redis      │
                      │  :6379      │
                      └─────────────┘
```

### Service Details

| Service | Image | Port | Description |
|---------|-------|------|-------------|
| **Caddy** | caddy:2-alpine | 80, 443 | Reverse proxy with auto-SSL |
| **API** | ghcr.io/.../nexaflow-api | 3001 | Express REST API |
| **Worker** | ghcr.io/.../nexaflow-api | - | BullMQ background jobs |
| **Web** | nexaflow-web:local | 3000 | Next.js frontend |
| **Postgres** | postgres:16-alpine | 5432 | Primary database |
| **Redis** | redis:7-alpine | 6379 | Cache + job queue |

---

## 🔧 Configuration Reference

### Critical Environment Variables

#### Authentication & Security
```bash
JWT_SECRET=<32-byte base64 random>
TENANT_TOKEN_ENCRYPTION_KEY=<32-byte base64 random>
```

**Generate secure values:**
```bash
openssl rand -base64 32
```

⚠️ **WARNING**: Never lose `TENANT_TOKEN_ENCRYPTION_KEY` - it encrypts all tenant WABA tokens. Losing it makes every tenant's WhatsApp integration unusable.

#### WhatsApp Business API
```bash
META_APP_ID=<from developers.facebook.com>
META_APP_SECRET=<from developers.facebook.com>
WHATSAPP_WEBHOOK_TOKEN=<random string>
META_PHONE_NUMBER_ID=<your phone number ID>
META_BUSINESS_ACCOUNT_ID=<your business account ID>
```

Get these from: [Meta for Developers](https://developers.facebook.com/)

#### Payment Gateways

**Razorpay (India):**
```bash
RAZORPAY_KEY_ID=rzp_live_xxxx
RAZORPAY_KEY_SECRET=xxxx
```

**Stripe (International):**
```bash
STRIPE_SECRET_KEY=sk_live_xxxx
STRIPE_WEBHOOK_SECRET=whsec_xxxx
```

#### AI Providers (Optional)
```bash
ANTHROPIC_API_KEY=sk-ant-xxxx  # For AI copywriting
OPENAI_API_KEY=sk-proj-xxxx     # For embeddings
```

---

## 📊 Monitoring & Maintenance

### Check Service Health

```bash
# All services
docker compose -f docker-compose.prod.yml ps

# Individual service logs
docker compose -f docker-compose.prod.yml logs -f api
docker compose -f docker-compose.prod.yml logs -f web
docker compose -f docker-compose.prod.yml logs -f worker
docker compose -f docker-compose.prod.yml logs -f postgres
docker compose -f docker-compose.prod.yml logs -f redis

# Resource usage
docker stats
```

### Database Management

```bash
# Access PostgreSQL shell
docker compose -f docker-compose.prod.yml exec postgres psql -U nexaflow nexaflow

# Backup database
docker compose -f docker-compose.prod.yml exec postgres pg_dump -U nexaflow nexaflow > backup.sql

# Restore from backup
cat backup.sql | docker compose -f docker-compose.prod.yml exec -T postgres psql -U nexaflow nexaflow

# Run migrations manually
docker compose -f docker-compose.prod.yml run --rm api \
  node node_modules/prisma/build/index.js migrate deploy \
  --schema packages/db/prisma/schema.prisma
```

### Update Deployment

```bash
cd /opt/nexaflow/whatsapp-api/deploy/vps

# Pull latest code
git -C /opt/nexaflow/whatsapp-api pull

# Pull new Docker images
docker compose -f docker-compose.prod.yml --env-file .env.production pull --ignore-pull-failures

# Rebuild web (bakes env vars)
docker compose -f docker-compose.prod.yml --env-file .env.production build web

# Restart services
docker compose -f docker-compose.prod.yml --env-file .env.production up -d

# Run migrations if schema changed
docker compose -f docker-compose.prod.yml --env-file .env.production run --rm api \
  node node_modules/prisma/build/index.js migrate deploy \
  --schema packages/db/prisma/schema.prisma
```

### Troubleshooting

#### API Not Starting

```bash
# Check logs
docker compose -f docker-compose.prod.yml logs api

# Common issues:
# 1. DATABASE_URL incorrect
# 2. Missing required env vars (JWT_SECRET, etc.)
# 3. Postgres not healthy yet

# Fix: Restart in order
docker compose -f docker-compose.prod.yml restart postgres redis api
```

#### Web Shows Blank Page

```bash
# Check if NEXT_PUBLIC_API_URL is correct
docker compose -f docker-compose.prod.yml exec web env | grep NEXT_PUBLIC_API_URL

# Rebuild with correct value
docker compose -f docker-compose.prod.yml --env-file .env.production build web
docker compose -f docker-compose.prod.yml --env-file .env.production up -d web
```

#### SSL Certificate Issues

```bash
# Caddy auto-manages SSL certificates
# Check Caddy logs
docker compose -f docker-compose.prod.yml logs caddy

# Force certificate renewal
docker compose -f docker-compose.prod.yml exec caddy caddy reload
```

#### High Memory Usage

```bash
# Check memory per container
docker stats --no-stream

# Optimize Postgres (edit docker-compose.prod.yml)
# Add under postgres.environment:
#   POSTGRES_SHARED_BUFFERS: 256MB
#   POSTGRES_EFFECTIVE_CACHE_SIZE: 1GB

# Restart
docker compose -f docker-compose.prod.yml restart postgres
```

---

## 🔒 Security Checklist

### Before Going Live

- [ ] Change all default passwords
- [ ] Set strong `POSTGRES_PASSWORD` (auto-generated by bootstrap)
- [ ] Set strong `JWT_SECRET` (auto-generated by bootstrap)
- [ ] Set `TENANT_TOKEN_ENCRYPTION_KEY` (auto-generated by bootstrap)
- [ ] Enable UFW firewall (done by bootstrap)
- [ ] Use HTTPS only (auto-configured by Caddy)
- [ ] Block localhost origins in production (✅ implemented in CORS fix)
- [ ] Validate CORS origins (✅ implemented)
- [ ] Set up Sentry for error tracking (optional)
- [ ] Enable rate limiting (default: 300 req/min)
- [ ] Review payment gateway test keys → live keys

### Regular Maintenance

- [ ] Update Docker images monthly
- [ ] Rotate JWT_SECRET quarterly
- [ ] Monitor disk space (`df -h`)
- [ ] Backup database weekly
- [ ] Review audit logs for suspicious activity
- [ ] Check npm audit for vulnerabilities

---

## 📈 Scaling Guidelines

### Vertical Scaling (Single Server)

**Current Limits** (based on architecture):
- **2 CPU, 4GB RAM**: ~50 concurrent users, ~10K messages/day
- **4 CPU, 8GB RAM**: ~200 concurrent users, ~50K messages/day
- **8 CPU, 16GB RAM**: ~500 concurrent users, ~200K messages/day

**Optimization Tips:**
1. Increase Postgres shared_buffers (25% of RAM)
2. Tune Redis maxmemory-policy (already set to noeviction)
3. Add PgBouncer connection pooling (for >100 concurrent DB connections)
4. Enable API response caching (Redis)

### Horizontal Scaling (Multi-Server)

For >500 concurrent users, consider:

1. **Separate Database Server**
   - Managed PostgreSQL (AWS RDS, DigitalOcean)
   - Read replicas for analytics queries

2. **Separate Redis Cluster**
   - AWS ElastiCache or Redis Cloud
   - Separate queues for different job types

3. **Load Balancer**
   - Multiple API instances behind Nginx/HAProxy
   - Sticky sessions for WebSocket connections

4. **CDN for Static Assets**
   - Cloudflare or AWS CloudFront
   - Cache Next.js static files

See `docs/10M_SCALE_ARCHITECTURE.md` for detailed scaling strategy.

---

## 🆘 Support & Resources

### Documentation

- **Architecture**: `docs/ARCHITECTURE.md`
- **Security**: `docs/SECURITY.md`
- **Scaling**: `docs/10M_SCALE_ARCHITECTURE.md`
- **Deployment Guides**: `docs/DEPLOY_VPS.md`, `docs/DEPLOY_RENDER.md`, `docs/DEPLOY_FLY.md`

### Logs & Debugging

```bash
# API logs
docker compose -f docker-compose.prod.yml logs -f api

# Worker logs
docker compose -f docker-compose.prod.yml logs -f worker

# Web logs
docker compose -f docker-compose.prod.yml logs -f web

# All logs with timestamps
docker compose -f docker-compose.prod.yml logs -f --timestamps
```

### Getting Help

1. Check logs first: `docker compose logs <service>`
2. Review documentation in `/docs` folder
3. Search GitHub Issues: https://github.com/Sidharthkumar2024/whatsapp-api/issues
4. Contact support team

---

## 🎯 Next Steps After Deployment

1. **Create Super Admin Account**
   - Visit https://yourdomain.com/signup
   - First user becomes SUPER_ADMIN

2. **Configure WhatsApp Business API**
   - Go to developers.facebook.com
   - Create app, get credentials
   - Connect WABA in NexaFlow admin panel

3. **Set Up Payment Gateways**
   - Razorpay: Configure webhook URL
   - Stripe: Add webhook endpoint
   - Test with sandbox credentials first

4. **Invite Team Members**
   - Create white-label reseller accounts
   - Onboard business clients
   - Assign agent roles

5. **Monitor Platform Health**
   - Set up Sentry error tracking
   - Configure Datadog APM (optional)
   - Review platform analytics dashboard

---

**🚀 You're now ready to launch NexaFlow AI!**

For questions or issues, refer to the documentation or contact support.
