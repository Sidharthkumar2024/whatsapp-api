# NexaFlow AI - Implementation Roadmap

**Date**: June 16, 2026  
**Priority**: CRITICAL - Must complete before production launch  
**Estimated Timeline**: 8-12 weeks total (with parallel workstreams)

---

## Executive Summary

This document provides detailed implementation plans for the **four critical tasks** identified in the code review:

1. ✅ **Complete Payment Gateway Integration** (1-2 weeks) - Razorpay + Stripe
2. ✅ **Implement Structured Logging** (3-5 days) - Replace console.* with Pino
3. ✅ **Conduct Security Audit** (1 week) - Comprehensive security review
4. ✅ **Expand E2E Test Coverage** (3-4 weeks) - Playwright test suite

**Total Estimated Effort**: 8-12 weeks with 2-3 developers working in parallel

---

## Task 1: Complete Payment Gateway Integration 🔴 CRITICAL

**Priority**: CRITICAL  
**Timeline**: 1-2 weeks  
**Impact**: Cannot process real payments without this  
**Status**: Partially implemented (webhooks exist, actual charging is TODO)

### Current State Analysis

✅ **What's Already Done:**
- Razorpay webhook handler: `apps/api/src/routes/razorpay-webhook.routes.ts`
- Stripe webhook handler: `apps/api/src/routes/stripe-webhook.routes.ts`
- Payment order management: `apps/api/src/services/paymentOrder.service.ts`
- Wallet system with recharge UI: `apps/web/app/wallets/page.tsx`
- Razorpay HTTP client: `apps/api/src/lib/razorpay.ts`
- Stripe integration stub: `apps/api/src/lib/stripe.ts`
- Webhook signature verification for both gateways

❌ **What's Missing (Found TODOs):**
```typescript
// apps/api/src/services/autoRecharge.service.ts:77
// TODO: real Razorpay subscription charge / order create.

// apps/api/src/services/autoRecharge.service.ts:94
// TODO: real Stripe PaymentIntent create + capture.
```

### Implementation Plan

#### Week 1: Razorpay & Stripe Live Integration (Days 1-5)

**Files to Modify:**
1. `apps/api/src/lib/razorpay.ts` - Add charge/create methods
2. `apps/api/src/lib/stripe.ts` - Add charge methods  
3. `apps/api/src/services/autoRecharge.service.ts` - Complete TODO items

**Key Implementation Steps:**

1. **Razorpay Charge with Saved Token** (Day 1-2)
   - Implement `chargeWithSavedToken()` function
   - Handle auto-recharge scenarios
   - Add error handling and retry logic

2. **Stripe PaymentIntent Capture** (Day 3-4)
   - Implement `chargeSavedPaymentMethod()` function
   - Handle off-session payments
   - Add subscription support

3. **Testing & Validation** (Day 5)
   - Test with Razorpay/Stripe test credentials
   - Verify webhook processing
   - Test idempotency
   - Validate wallet credit updates

#### Week 2: Production Readiness (Days 6-10)

**Tasks:**
- Environment configuration documentation
- Error handling & retry logic
- Payment failure notifications
- Transaction audit trail
- Setup guide for production

**Success Criteria:**
- [ ] Razorpay live payments working
- [ ] Stripe live payments working
- [ ] Auto-recharge functional
- [ ] Webhook handlers processing correctly
- [ ] Wallet balances updating after payments
- [ ] Error handling with retries
- [ ] Idempotency protection

---

## Task 2: Implement Structured Logging 🟡 HIGH PRIORITY

**Priority**: HIGH  
**Timeline**: 3-5 days  
**Impact**: Better debugging, monitoring, production observability  
**Status**: Currently using console.log/warn/error (25+ instances)

### Implementation Plan

#### Day 1: Install & Configure Pino Logger

```bash
cd apps/api
npm install pino pino-pretty pino-http
```

**Create logger utility:** `apps/api/src/lib/logger.ts`
- Base logger with environment-aware configuration
- Request ID tracking
- Context-aware child loggers
- HTTP request middleware

#### Day 2: Replace All console.* Calls

Systematically replace in:
- webhook.service.ts (4 instances)
- walletRisk.service.ts (6 instances)
- walletReconciliation.service.ts (7 instances)
- whatsappTemplateSync.service.ts (7 instances)
- platformMonitor.service.ts (~10 instances)
- And all others...

**Pattern:**
```typescript
// Before
console.error("[webhook:emit]", err);

// After
logger.error({ error: err.message, stack: err.stack }, "Webhook emit failed");
```

#### Day 3: Add Context-Aware Logging

- Tenant context on all tenant-scoped operations
- User context on authenticated requests
- Request correlation IDs

#### Day 4: Configure Log Aggregation

- Datadog integration for production
- Log rotation configuration
- JSON formatting for production logs

#### Day 5: Testing & Documentation

- Test dev vs production output
- Create logging best practices guide
- Document query examples for log aggregators

**Success Criteria:**
- [ ] Pino logger installed and configured
- [ ] All console.* calls replaced
- [ ] Request ID tracking
- [ ] Context-aware logging (tenantId, userId)
- [ ] Different formats for dev vs production
- [ ] Datadog integration (optional but recommended)

---

## Task 3: Conduct Security Audit 🔴 CRITICAL

**Priority**: CRITICAL  
**Timeline**: 1 week  
**Impact**: Identify and fix vulnerabilities before production  
**Status**: Good foundation, needs formal audit

### Security Audit Checklist

#### Day 1: Dependency Vulnerability Scan

```bash
npm audit --audit-level=moderate
npm audit fix
```

- Fix all HIGH/CRITICAL vulnerabilities
- Review MEDIUM vulnerabilities
- Set up Dependabot/Snyk for automated scanning

#### Day 2: Authentication & Authorization Review

**Review:**
- JWT implementation (secret strength, algorithm, TTL)
- RBAC enforcement on all routes
- Impersonation security
- Session management

**Test:**
- Login brute force protection
- Token expiration handling
- Cross-tenant access attempts
- Privilege escalation vectors

#### Day 3: Input Validation & Injection Prevention

**Check:**
- SQL injection prevention (Prisma ORM - ✅ good)
- XSS prevention (React escaping - ✅ good)
- Command injection (none found - ✅ good)
- Path traversal protection

**Test:**
- SQL injection attempts
- XSS attacks
- Oversized payloads
- Invalid input types

#### Day 4: Data Protection & Encryption

**Review:**
- Password hashing (bcrypt cost 12 - ✅ good)
- WABA token encryption at rest
- API keys in environment variables
- No sensitive data in logs

**Fix CORS Configuration:**
```typescript
// Add URL validation to origin parsing
function isValidOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);
    return ["http:", "https:"].includes(url.protocol);
  } catch {
    return false;
  }
}
```

#### Day 5-6: Penetration Testing

**Automated Scanning:**
```bash
# OWASP ZAP
docker run -t owasp/zap2docker-stable zap-baseline.py \
  -t https://your-staging-domain.com

# Nmap scan
nmap -sV -sC your-server-ip
```

**Manual Testing:**
- Authentication bypass attempts
- Authorization escalation
- Business logic abuse (negative balances, double-spending)
- Rate limiting effectiveness

#### Day 7: Security Report & Remediation

Create comprehensive report with:
- Executive summary
- Critical/high/medium findings
- Remediation steps
- Recommendations for ongoing security

**Success Criteria:**
- [ ] Zero HIGH/CRITICAL vulnerabilities
- [ ] All auth flows tested and secure
- [ ] Input validation on all endpoints
- [ ] Sensitive data encrypted at rest
- [ ] CORS properly configured
- [ ] No hardcoded secrets
- [ ] HTTPS enforced in production

---

## Task 4: Expand E2E Test Coverage 🟡 HIGH PRIORITY

**Priority**: HIGH  
**Timeline**: 3-4 weeks  
**Impact**: Catch integration bugs, ensure critical flows work  
**Status**: Playwright configured, limited coverage

### Critical User Journeys to Test

1. **Authentication Flow**
   - Registration → Email verification → Login
   - Password reset
   - Logout and session invalidation

2. **WhatsApp Integration**
   - Connect WABA account
   - Create template
   - Send message
   - Receive webhook

3. **Contact Management**
   - Create contact
   - Import CSV
   - Search/filter
   - Tag contacts

4. **Campaign Management**
   - Create broadcast campaign
   - Schedule send
   - Track analytics
   - Export reports

5. **Payment Flow**
   - View wallet balance
   - Initiate recharge
   - Complete payment (mocked)
   - Verify credits added

6. **Flow Builder**
   - Create new flow
   - Add nodes (drag-drop)
   - Connect nodes
   - Save and publish

### Implementation Plan

#### Week 1: Test Infrastructure & Auth Flows (Days 1-5)

**Day 1-2: Setup Test Data Fixtures**
- Create test user seeding script
- Setup authenticated page fixture
- Mock API responses for OAuth flows

**Day 3-5: Write Authentication Tests**
- `apps/web/e2e/auth.spec.ts`
  - Registration test
  - Login with valid/invalid credentials
  - Logout test
  - Password reset test
  - Session timeout test

#### Week 2: Core Feature Tests (Days 6-10)

**Day 6-7: Contact Management Tests**
- `apps/web/e2e/contacts.spec.ts`
  - Create contact
  - Import CSV
  - Search contacts
  - Tag contacts
  - Delete contact

**Day 8-9: Campaign Tests**
- `apps/web/e2e/campaigns.spec.ts`
  - Create broadcast campaign
  - Preview message
  - Schedule send
  - Track analytics
  - Export report

**Day 10: WhatsApp Integration Tests**
- `apps/web/e2e/whatsapp.spec.ts`
  - Connect WABA (mocked OAuth)
  - Create template
  - Send test message
  - Verify webhook received

#### Week 3: Advanced Feature Tests (Days 11-15)

**Day 11-12: Payment & Wallet Tests**
- `apps/web/e2e/wallets.spec.ts`
  - View balance
  - Initiate recharge
  - View transaction history
  - Test auto-recharge settings

**Day 13-14: Flow Builder Tests**
- `apps/web/e2e/flows.spec.ts`
  - Create new flow
  - Add nodes (drag-drop)
  - Connect nodes
  - Configure node properties
  - Save and publish

**Day 15: Analytics Tests**
- `apps/web/e2e/analytics.spec.ts`
  - View dashboard metrics
  - Filter by date range
  - Export reports
  - Verify data accuracy

#### Week 4: Edge Cases & Performance (Days 16-20)

**Day 16-17: Error Handling Tests**
- `apps/web/e2e/error-handling.spec.ts`
  - API errors (500, 404, 403)
  - Network timeouts
  - Form validation
  - Graceful degradation

**Day 18-19: Accessibility Tests**
- Keyboard navigation
- Screen reader compatibility
- Color contrast
- ARIA labels

**Day 20: Performance Tests**
- Page load times
- Large dataset rendering (1000+ contacts)
- Memory leaks
- Bundle size analysis

### Test Execution Strategy

**Local Development:**
```bash
# Run all E2E tests
npm run test:e2e

# Run specific test file
npm run test:e2e -- auth.spec.ts

# Run with UI mode (debugging)
npm run test:e2e:ui

# Run in debug mode
npm run test:e2e:debug
```

**CI/CD Integration:**
```yaml
# .github/workflows/e2e.yml
name: E2E Tests
on: [push, pull_request]

jobs:
  e2e:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      - uses: actions/setup-node@v3
      - run: npm ci
      - run: npx playwright install --with-deps
      - run: npm run test:e2e
```

**Success Criteria:**
- [ ] 80%+ coverage of critical user journeys
- [ ] All tests passing in CI/CD
- [ ] Test execution time < 10 minutes
- [ ] Flaky tests identified and fixed
- [ ] Visual regression testing (optional)
- [ ] Accessibility score > 90 (Lighthouse)

---

## Parallel Workstream Strategy

To complete all 4 tasks in 8-12 weeks, assign developers as follows:

### Developer 1: Payment Integration (Weeks 1-2)
- Focus: Task 1 only
- Deliverables: Working Razorpay + Stripe integration

### Developer 2: Logging + Security (Weeks 1-2)
- Week 1: Task 2 (Structured Logging)
- Week 2: Task 3 (Security Audit)

### Developer 3: E2E Tests (Weeks 1-4)
- Focus: Task 4 only
- Deliverables: Comprehensive test suite

### Weeks 3-4: Integration & Polish
- All developers: Bug fixes, documentation, final testing
- Code review and merge
- Staging deployment
- Final validation

---

## Risk Mitigation

### High-Risk Items

1. **Payment Gateway Integration**
   - **Risk**: Gateway API changes, webhook delivery failures
   - **Mitigation**: Extensive testing in sandbox mode, idempotency keys, retry logic

2. **Security Vulnerabilities**
   - **Risk**: Critical issues found late in audit
   - **Mitigation**: Start security audit early, prioritize critical fixes

3. **E2E Test Flakiness**
   - **Risk**: Tests fail intermittently due to timing/network issues
   - **Mitigation**: Use proper waits, mock external services, retry flaky tests

### Contingency Planning

- If payment integration takes longer: Prioritize one gateway first (Razorpay for India market)
- If security issues found: Allocate additional week for remediation
- If E2E tests too slow: Parallelize test execution, optimize selectors

---

## Success Metrics

### Task 1: Payment Integration
- ✅ Successful test transactions with both gateways
- ✅ Auto-recharge working end-to-end
- ✅ Zero duplicate charges in testing
- ✅ Webhook processing < 5 seconds

### Task 2: Structured Logging
- ✅ Zero console.* calls remaining
- ✅ Request correlation IDs in all logs
- ✅ JSON logs in production
- ✅ Datadog integration (if configured)

### Task 3: Security Audit
- ✅ Zero HIGH/CRITICAL vulnerabilities
- ✅ All authentication flows secure
- ✅ CORS properly configured
- ✅ Penetration test completed

### Task 4: E2E Tests
- ✅ 80%+ critical journey coverage
- ✅ All tests passing in CI/CD
- ✅ Test execution < 10 minutes
- ✅ Zero flaky tests

---

## Next Steps

1. **Immediate (Today)**
   - Review this roadmap with team
   - Assign developers to tasks
   - Set up project board (Jira/GitHub Projects)

2. **This Week**
   - Start Task 1 (Payment Integration)
   - Install Pino logger (Task 2 prep)
   - Assess current E2E test coverage

3. **Ongoing**
   - Daily standups to track progress
   - Weekly demos of completed work
   - Continuous integration of changes

---

**Document Owner**: Development Team  
**Last Updated**: June 16, 2026  
**Next Review**: After Week 2 milestone check-in
