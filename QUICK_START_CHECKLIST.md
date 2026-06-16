# Quick Start - Implementation Checklist

**Use this checklist to track progress on the 4 critical tasks**

---

## 📋 Task 1: Payment Gateway Integration (1-2 weeks) 🔴 CRITICAL

### Week 1: Implementation

#### Day 1-2: Razorpay Charge Implementation
- [ ] Review `apps/api/src/lib/razorpay.ts`
- [ ] Add `chargeWithSavedToken()` function
- [ ] Add `createSubscription()` function  
- [ ] Update `apps/api/src/services/autoRecharge.service.ts` line 77
- [ ] Test with Razorpay test credentials
- [ ] Verify order creation works

#### Day 3-4: Stripe Charge Implementation
- [ ] Review `apps/api/src/lib/stripe.ts`
- [ ] Add `chargeSavedPaymentMethod()` function
- [ ] Add `createStripeSubscription()` function
- [ ] Update `apps/api/src/services/autoRecharge.service.ts` line 94
- [ ] Test with Stripe test credentials
- [ ] Verify PaymentIntent creation works

#### Day 5: Testing & Validation
- [ ] Test idempotency (duplicate requests don't double-charge)
- [ ] Test error handling (invalid tokens, network failures)
- [ ] Verify webhook handlers process payments
- [ ] Check wallet balances update correctly
- [ ] Review transaction logs

### Week 2: Production Readiness

#### Day 6-7: Configuration
- [ ] Document required environment variables
- [ ] Create `.env.production.example` updates
- [ ] Set up test vs live mode switching
- [ ] Configure webhook URLs for production

#### Day 8-9: Error Handling
- [ ] Implement retry logic with exponential backoff
- [ ] Add payment failure notifications
- [ ] Log all payment attempts with context
- [ ] Handle edge cases (refunds, chargebacks)

#### Day 10: Documentation
- [ ] Write payment integration guide
- [ ] Document troubleshooting steps
- [ ] Create setup instructions for new developers
- [ ] Update API documentation

### Success Criteria
- [ ] ✅ Razorpay live payments working
- [ ] ✅ Stripe live payments working
- [ ] ✅ Auto-recharge functional
- [ ] ✅ Zero duplicate charges in testing
- [ ] ✅ Webhook processing < 5 seconds

---

## 📋 Task 2: Structured Logging (3-5 days) 🟡 HIGH

### Day 1: Setup
- [ ] Install dependencies: `npm install pino pino-pretty pino-http`
- [ ] Create `apps/api/src/lib/logger.ts`
- [ ] Configure base logger with environment detection
- [ ] Add request ID middleware
- [ ] Test logger output in development

### Day 2: Replace console.* Calls
- [ ] Find all console.log instances: `grep -rn "console\.log" apps/api/src`
- [ ] Find all console.warn instances: `grep -rn "console\.warn" apps/api/src`
- [ ] Find all console.error instances: `grep -rn "console\.error" apps/api/src`
- [ ] Replace in webhook.service.ts (4 instances)
- [ ] Replace in walletRisk.service.ts (6 instances)
- [ ] Replace in walletReconciliation.service.ts (7 instances)
- [ ] Replace in whatsappTemplateSync.service.ts (7 instances)
- [ ] Replace in remaining files (~15 more)

### Day 3: Context-Aware Logging
- [ ] Add tenantId context to tenant-scoped operations
- [ ] Add userId context to authenticated requests
- [ ] Add requestId to all log entries
- [ ] Test correlation ID tracking across requests

### Day 4: Production Configuration
- [ ] Configure JSON output for production
- [ ] Set up Datadog integration (optional)
- [ ] Configure log rotation in Docker
- [ ] Test production log format

### Day 5: Testing & Docs
- [ ] Verify dev output is pretty-printed
- [ ] Verify prod output is JSON
- [ ] Test different log levels (debug, info, warn, error)
- [ ] Write logging best practices guide
- [ ] Document query examples for log aggregators

### Success Criteria
- [ ] ✅ Zero console.* calls remaining
- [ ] ✅ Request correlation IDs in all logs
- [ ] ✅ Context-aware logging (tenantId, userId)
- [ ] ✅ Different formats for dev vs production
- [ ] ✅ Logging documentation complete

---

## 📋 Task 3: Security Audit (1 week) 🔴 CRITICAL

### Day 1: Dependency Scan
- [ ] Run `npm audit --audit-level=moderate`
- [ ] Fix all HIGH vulnerabilities: `npm audit fix`
- [ ] Review MEDIUM vulnerabilities manually
- [ ] Document any accepted LOW vulnerabilities
- [ ] Set up Dependabot or Snyk for automated scanning

### Day 2: Authentication Review
- [ ] Review JWT implementation in `auth.service.ts`
- [ ] Verify JWT_SECRET is >= 32 characters
- [ ] Check token TTL settings (15min access, 7-day refresh)
- [ ] Test brute force protection (rate limiting)
- [ ] Verify JTI revocation works
- [ ] Test cross-tenant access prevention

### Day 3: Input Validation
- [ ] Review all route handlers for input validation
- [ ] Test SQL injection attempts (should be safe with Prisma)
- [ ] Test XSS attempts (React escapes by default)
- [ ] Check for command injection (none found)
- [ ] Verify path traversal protection
- [ ] Test oversized payload handling

### Day 4: Data Protection
- [ ] Review encryption in `tokenCrypto.ts`
- [ ] Verify WABA tokens encrypted at rest
- [ ] Check password hashing (bcrypt cost 12)
- [ ] Ensure no sensitive data in logs
- [ ] Verify all secrets in environment variables
- [ ] Fix CORS configuration (add URL validation)

### Day 5-6: Penetration Testing
- [ ] Run OWASP ZAP scan on staging
- [ ] Run Nmap scan on server
- [ ] Test authentication bypass attempts
- [ ] Test authorization escalation
- [ ] Test business logic abuse (negative balances, etc.)
- [ ] Document all findings

### Day 7: Report & Remediation
- [ ] Create security audit report
- [ ] List all findings by severity
- [ ] Prioritize fixes
- [ ] Implement critical fixes immediately
- [ ] Schedule medium/low priority fixes
- [ ] Plan quarterly security reviews

### Success Criteria
- [ ] ✅ Zero HIGH/CRITICAL vulnerabilities
- [ ] ✅ All auth flows tested and secure
- [ ] ✅ Input validation on all endpoints
- [ ] ✅ CORS properly configured with URL validation
- [ ] ✅ No hardcoded secrets in codebase
- [ ] ✅ Penetration test completed

---

## 📋 Task 4: E2E Test Coverage (3-4 weeks) 🟡 HIGH

### Week 1: Infrastructure & Auth Tests

#### Day 1-2: Setup
- [ ] Review existing tests in `apps/web/e2e/`
- [ ] Create test data fixtures: `apps/web/e2e/fixtures/test-data.ts`
- [ ] Set up authenticated page fixture
- [ ] Configure test database seeding
- [ ] Mock external services (OAuth, payments)

#### Day 3-5: Authentication Tests
- [ ] Create `apps/web/e2e/auth.spec.ts`
- [ ] Test user registration
- [ ] Test login with valid credentials
- [ ] Test login with invalid credentials
- [ ] Test logout functionality
- [ ] Test password reset flow
- [ ] Test session timeout

### Week 2: Core Feature Tests

#### Day 6-7: Contact Management
- [ ] Create `apps/web/e2e/contacts.spec.ts`
- [ ] Test create contact
- [ ] Test import CSV
- [ ] Test search contacts
- [ ] Test tag contacts
- [ ] Test delete contact

#### Day 8-9: Campaign Management
- [ ] Create `apps/web/e2e/campaigns.spec.ts`
- [ ] Test create broadcast campaign
- [ ] Test preview message
- [ ] Test schedule send
- [ ] Test track analytics
- [ ] Test export report

#### Day 10: WhatsApp Integration
- [ ] Create `apps/web/e2e/whatsapp.spec.ts`
- [ ] Test connect WABA (mocked)
- [ ] Test create template
- [ ] Test send message
- [ ] Test receive webhook

### Week 3: Advanced Feature Tests

#### Day 11-12: Wallet & Payments
- [ ] Create `apps/web/e2e/wallets.spec.ts`
- [ ] Test view balance
- [ ] Test initiate recharge
- [ ] Test transaction history
- [ ] Test auto-recharge settings

#### Day 13-14: Flow Builder
- [ ] Create `apps/web/e2e/flows.spec.ts`
- [ ] Test create new flow
- [ ] Test add nodes (drag-drop)
- [ ] Test connect nodes
- [ ] Test save and publish

#### Day 15: Analytics
- [ ] Create `apps/web/e2e/analytics.spec.ts`
- [ ] Test view dashboard metrics
- [ ] Test filter by date range
- [ ] Test export reports

### Week 4: Edge Cases & Polish

#### Day 16-17: Error Handling
- [ ] Create `apps/web/e2e/error-handling.spec.ts`
- [ ] Test API errors (500, 404, 403)
- [ ] Test network timeouts
- [ ] Test form validation
- [ ] Test graceful degradation

#### Day 18-19: Accessibility & Performance
- [ ] Test keyboard navigation
- [ ] Test screen reader compatibility
- [ ] Measure page load times
- [ ] Test with large datasets (1000+ contacts)
- [ ] Check for memory leaks

#### Day 20: CI/CD Integration
- [ ] Configure GitHub Actions for E2E tests
- [ ] Set up parallel test execution
- [ ] Configure test result reporting
- [ ] Add test coverage badges
- [ ] Document how to run tests locally

### Success Criteria
- [ ] ✅ 80%+ coverage of critical user journeys
- [ ] ✅ All tests passing in CI/CD
- [ ] ✅ Test execution time < 10 minutes
- [ ] ✅ Zero flaky tests
- [ ] ✅ Accessibility score > 90

---

## 🎯 Overall Progress Tracker

| Task | Status | Start Date | End Date | Owner |
|------|--------|------------|----------|-------|
| Payment Integration | ⬜ Not Started | | | |
| Structured Logging | ⬜ Not Started | | | |
| Security Audit | ⬜ Not Started | | | |
| E2E Tests | ⬜ Not Started | | | |

**Legend:**
- ⬜ Not Started
- 🔄 In Progress
- ✅ Complete
- ⏸️ Blocked

---

## 📊 Weekly Check-In Questions

**Every Friday, answer these:**

1. **Payment Integration:**
   - What payment gateway did you work on this week?
   - Any blockers with Razorpay/Stripe APIs?
   - Are test transactions working?

2. **Logging:**
   - How many console.* calls replaced?
   - Any issues with Pino configuration?
   - Is request correlation working?

3. **Security:**
   - How many vulnerabilities found/fixed?
   - Any critical security issues?
   - Is penetration testing scheduled?

4. **E2E Tests:**
   - How many test files created?
   - What's the current coverage %?
   - Any flaky tests identified?

---

## 🚀 Quick Commands Reference

### Payment Testing
```bash
# Start API in dev mode
cd apps/api
npm run dev

# Test Razorpay (use test keys)
curl -X POST http://localhost:3001/api/v1/wallets/recharge \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -d '{"amount": 1000, "gateway": "RAZORPAY"}'
```

### Logging
```bash
# Run with debug logging
LOG_LEVEL=debug npm run dev

# View production-style JSON logs
NODE_ENV=production npm start | jq
```

### Security
```bash
# Check vulnerabilities
npm audit

# Fix automatically
npm audit fix

# Force fix (review carefully)
npm audit fix --force
```

### E2E Tests
```bash
# Run all tests
npm run test:e2e

# Run specific test
npm run test:e2e -- auth.spec.ts

# Run with UI (debugging)
npm run test:e2e:ui

# Run in debug mode
PWDEBUG=1 npm run test:e2e:debug
```

---

## 📞 Getting Help

**Stuck on something?**

1. Check IMPLEMENTATION_ROADMAP.md for detailed steps
2. Review CODE_REVIEW_REPORT.md for context
3. Search existing code for similar patterns
4. Ask in team standup
5. Review official docs:
   - Razorpay: https://razorpay.com/docs/
   - Stripe: https://stripe.com/docs
   - Pino: https://github.com/pinojs/pino
   - Playwright: https://playwright.dev/

---

**Last Updated**: June 16, 2026  
**Print this page** and check off items as you complete them! ✅
