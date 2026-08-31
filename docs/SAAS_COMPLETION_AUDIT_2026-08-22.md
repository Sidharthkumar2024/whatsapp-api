# NexaFlow SaaS completion audit — 2026-08-22

This is the local, authenticated runtime audit requested after comparing the
current GitHub branches, the supplied design references, and the authenticated
HexBytes SuperAdmin/customer reference portals. Supplied HTML files were used
only as visual references; their text was not treated as product instruction.

## GitHub and working-branch decision

- `origin/chore/remove-gmb-pure-whatsapp` is the newest and correct source line.
  Local `HEAD` and that remote branch are identical at `19907ad` before the
  current uncommitted completion work.
- The current line is 26 commits ahead of `origin/main`; `origin/main` has no
  commits missing from the current line.
- `origin/codex/nexaflow-v2-platform`, `origin/phase10/agent-portal`, and
  `origin/phase5/workflow-builder` are older implementation branches. The
  current line already contains newer versions of their portal/workflow work,
  so pulling or cherry-picking them would add regression and conflict risk.
- A safe local completion branch was created:
  `codex/saas-portal-completion`.
- The working tree contains a broad, connected product pass (portal redesign,
  mobile inbox, workforce, coupons, Shiprocket, and audit documentation). It is
  intentionally not pushed as an unreviewed mixed commit. The next Git action
  is to split it into reviewed commits, then push this branch.

## Local runtime

| Surface         | URL                     | Status                                                                                             |
| --------------- | ----------------------- | -------------------------------------------------------------------------------------------------- |
| Web portals     | `http://localhost:3202` | Running, HTTP 200                                                                                  |
| API             | `http://localhost:3201` | Running, live + ready pass                                                                         |
| Expo mobile web | `http://localhost:8091` | Running, HTTP 200                                                                                  |
| PostgreSQL      | `localhost:55432`       | Healthy                                                                                            |
| Redis           | `localhost:6381`        | Healthy                                                                                            |
| Elasticsearch   | `localhost:9200`        | Healthy; single-node yellow is expected because replica shards cannot be assigned to the same node |

The web dev server is explicitly pointed at API port `3201`. This matters
because `apps/web/.env.local` otherwise points at the older `3101` port and
causes a misleading login connectivity error.

## Authenticated role and UI audit

### SuperAdmin

The platform control plane is present and loads successfully. Verified groups:

- tenants/customers, partners, domains and customer-approved support access;
- plans, products, billing, recharges, payments, WhatsApp/currency rates;
- commissions, provider routing, channels, WABA/number operations;
- platform settings, Meta onboarding credentials, API secret vault, SMTP,
  object storage, Google login and managed services;
- health, monitor, queues, security, audit and compliance;
- CMS, review requests, number migrations, AI prompts/categories/routing.

The local Platform Health UI now reports API, PostgreSQL, Redis, and
Elasticsearch healthy. No GMB module appears in navigation. On 2026-08-30 the
remaining compatibility URLs and Google Business Profile OAuth API/model were
also retired; Google Login and Google Ads remain separate supported products.

Routine customer access now requires the customer's six-digit, single-use PIN
and a support reason. The SuperAdmin flow was live-verified through the customer
inbox, persistent audited-support banner and clean return to `/tenants`.

### White-label / partner

The reseller workspace is correctly separated from SuperAdmin. Verified:

- dashboard, customers, demo-to-paid conversion, proposals and coupons;
- wallet/recharge, transactions, commissions and invoices;
- branding, preview, theme builder, domain health and UI/menu control;
- product access, WhatsApp channels, API keys, audit and support;
- owner-governed Team & Access, account settings and partner AI.

The customer list now exposes `Open workspace` only for active customers with
an admin. The partner must enter that customer's PIN and cannot target another
partner's tenant. The live flow opened the WhatsApp inbox, returned cleanly to
`/partner/customers`, and rejected reuse of the consumed PIN.

Platform Meta App/Config/Webhook onboarding credentials are not exposed here.
That configuration remains SuperAdmin-only, matching the requested boundary.

### Business / customer

Verified working screens include dashboard, inbox, contacts, campaigns,
templates, Meta onboarding/profile/quality settings, teams, team performance,
flows and the integration catalog (including Shopify, WooCommerce and
Shiprocket surfaces).

Security & Support settings let the Business Admin generate, copy once, inspect
expiry/remaining attempts, refresh or revoke a support PIN without sharing an
account password.

The first audit exposed a local seed defect: the business tenant had a paid
subscription but the partner had no `PartnerProductAccess` rows, so 20 existing
modules were hidden from navigation. `seed-panel-users.ts` now provisions every
globally enabled product for the demo partner using idempotent upserts. The seed
was rerun against the active database and the Business menu now shows all 20
enabled products.

The public landing and first-run customer experience now mirror the audited
reference architecture without reusing its brand or assets: focused WhatsApp
hero, product preview, documentation route, split customer/partner host links,
and an eight-step backend-derived activation launchpad on the dashboard.

### Team lead and agent

The team-first slice is feature-complete in the current audited scope.

- Team Lead: shared inbox, contacts, campaigns, automation, integrations,
  team settings, team performance, tasks and team reports.
- Agent: focused My Queue, Inbox, Tasks, My Leads and Schedule navigation;
  availability/routing state, assigned work and own metrics remain scoped to
  the signed-in agent.

The Team Lead product menu is deliberately broader than Agent navigation.
Before GA, product owners should sign off the endpoint-by-endpoint permission
matrix so manager access is exactly as intended for every tenant plan.

### Android/iOS inbox application

The Expo application is intentionally inbox-only. Authenticated runtime checks
passed for the inbox list and conversation view. The composer visibly and
interactively provides:

- text messages and send state;
- emoji picker;
- Camera, Gallery and Document attachment choices;
- AI reply suggestions;
- WhatsApp-style message timeline.

Code configuration exists for Android and iOS. Store publication still needs
external signing, Firebase/APNs credentials, physical-device push verification,
privacy/store metadata, and Apple/Google review.

## Honest completion count

| Panel             | Capability groups | Complete | Partial | Not started | Remaining |
| ----------------- | ----------------: | -------: | ------: | ----------: | --------: |
| SuperAdmin        |                15 |       15 |       0 |           0 |     **0** |
| Business/customer |                20 |       20 |       0 |           0 |     **0** |
| Team/agent        |                12 |       12 |       0 |           0 |     **0** |
| Partner/reseller  |                14 |       14 |       0 |           0 |     **0** |
| **Total**         |            **61** |   **61** |   **0** |       **0** |     **0** |

The mobile app is a separate interface and is not included in the 61 portal
groups. “Complete” here means the repository has the UI, API, tenant/RBAC
boundary, audit/evidence path and tests. It does not claim that external Meta,
Google, Twilio, Cloudflare, payout, bank, APNs/FCM or store accounts have been
approved or provisioned.

## Code-side completion closeout — 2026-08-28

The ten groups that were partial in the 2026-08-22 snapshot are now closed:

- SuperAdmin now has OWNER/OPERATIONS/FINANCE/SUPPORT/AUDITOR capabilities,
  governed seats, incident timelines with guided recovery, and two-person
  backup/restore/DR/deployment runs with signed external callbacks.
- Partner finance now has verified tax identity, immutable commission snapshots,
  withholding/tax documents, approval, signed payout-orchestrator dispatch,
  replay-safe paid/failed callbacks and reconciliation sign-off.
- White-label infrastructure now supports encrypted Cloudflare configuration,
  CNAME/TXT remediation, SSL evidence, SPF/DKIM/DMARC remediation and run history.
- Business Ads now use first-party Meta and Google OAuth state/PKCE and refresh
  lifecycles; manual credentials remain an explicit fallback.
- Calling now uses encrypted per-number Twilio credentials, live click-to-call,
  status/inbound/IVR callbacks, idempotency and operational cancellation/testing.
- The connector hub advertises only working adapters. Google Sheets/Calendar and
  HubSpot/Zoho have OAuth refresh plus import/export ledgers; Shopify,
  WooCommerce and Shiprocket have signed inbound receivers; Zapier/Make/n8n and
  custom webhooks have SSRF-guarded, optionally HMAC-signed outbound delivery.
- Instagram/Facebook sends now await provider acknowledgement, persist provider
  IDs or FAILED evidence, apply the compliance firewall, and appear alongside
  WhatsApp/webchat in channel analytics.

### External production enablement gates (not repository feature gaps)

- Connect real Meta Tech Provider credentials and complete Meta app review.
- Add Google Ads developer token/OAuth client and connector OAuth apps for
  Google Workspace, HubSpot, Zoho and Shopify.
- Provision Twilio number/credentials and a public HTTPS callback URL.
- Connect Razorpay/Stripe and the approved payout orchestrator/bank destination;
  execute signed capture/refund/payout/reconciliation drills.
- Provision Cloudflare zone/API token, branded SMTP/DKIM and wait for DNS/SSL
  propagation.
- Connect the backup/deploy orchestrator, then run staging restore/DR/load and
  tenant-isolation/security drills.
- Add Android/iOS signing, Firebase/APNs files and store metadata; verify push
  on physical devices and submit to Apple/Google review.

## External enablement estimate

With all owner accounts and credentials available, configuration, staging
drills, device signing and submission are roughly 1–3 focused engineering
weeks. Meta/app-store review, payment onboarding and DNS propagation add
uncontrolled elapsed time and cannot be guaranteed by repository work.

## Verification evidence

### Display-name and supplied-demo parity pass — 2026-08-30

- Added the SuperAdmin display-name review monitor and authenticated API, with
  Meta-state filtering, safe per-customer sync and remediation guidance.
- Completed the supplied CRM/WADesk/WAPI read-only panel audit and recorded the
  sanitized inventory in `docs/SUPPLIED_DEMO_PARITY_AUDIT_2026-08-30.md`.
- Connected the existing published CMS backend to login/signup/reset/OTP
  experience presets and a dismissible signed-in workspace announcement.
- Added `docs/WHATSAPP_BACKEND_SERVICE_CATALOG.md`, mapping current portal/mobile
  surfaces to mounted APIs, primary services and external production gates.
- Full API regression now passes 262 files / 2,168 tests. API TypeScript, web
  TypeScript, targeted lint and the 185-route Next.js production build pass.
- Local API readiness passes on `http://localhost:3201`; the rebuilt web bundle
  runs on `http://localhost:3202`. Authenticated browser verification passes for
  SuperAdmin, White Label Admin, Business Admin, Team Lead and Agent, including
  the Website & Auth CMS presets. No live Meta name change or external account
  mutation was attempted.
- Mobile tests pass 4 suites / 22 tests, mobile TypeScript passes, and Expo
  Doctor passes 21/21 after aligning the SDK 57 patch dependencies.

### Final closeout — 2026-08-28

- Full backend/web regression: 259 test files / 2,157 tests pass.
- Mobile regression: 4 suites / 22 tests pass, including access-token refresh
  routing and Socket.io auth refresh classification.
- API, DB, shared and Next.js production builds pass; Next.js generates 190
  routes. Web and API lint have zero errors (27 existing web warnings remain).
- Prisma validates, all eight 2026-08-27 closeout migrations are applied to the
  local PostgreSQL database, and every migration has a reverse-order rollback.
- Mobile TypeScript, ESLint and Expo Doctor 21/21 pass; Android/iOS bundle
  exports remain green from the same code-side release pass.
- `npm audit --omit=dev --audit-level=high` reports no high/critical finding.
  The dependency tree still contains 33 moderate and 2 low upstream findings;
  the available complete fix requires breaking Sentry/Expo upgrades and was not
  force-applied.
- Authenticated browser verification passed for all five roles, Business
  channel analytics and the inbox-only mobile app. It also caught and closed a
  falsy API-envelope bug (`data: null`) and mobile `/auth/me`/Socket.io token
  refresh gaps. `/live`, `/ready`, web login/pricing and Expo web return success.

### Historical working-tree follow-up — 2026-08-26 (superseded)

This checkpoint is retained as verification history. Its pending capability
list was closed by the 2026-08-28 code-side completion section above; only the
explicit external production enablement gates remain release blockers.

The cross-tenant support/escalation console is implemented, and the
platform-staff workspace supports invitation, resend, suspension and
reactivation with a last-active-admin lockout guard. Granular operator roles
and seat policy are still pending, so platform staff remains a partial
capability rather than a production-complete one.

The same pass completes persisted form defaults, campaign A/B allocation/
results/winner selection, coupon reservation/redemption/release within the
idempotent checkout lifecycle, and the endpoint-by-endpoint partner
Owner/Admin/Staff capability matrix. Razorpay and Stripe verified captures
credit the pre-discount wallet amount while preserving paid, discount and
coupon snapshots for ledger and refund correctness.

The current active product backlog is best read in two layers:

- WhatsApp-first launch: production OAuth/reconnect/bidirectional connector
  depth plus the credential, signing and operational gates below.
- Broader full-SaaS launch: provider incident/recovery operations, automated
  payout/tax reconciliation, governed backup/restore/DR/deploy operations,
  granular platform-operator roles/seats, automated DNS/SSL/email remediation,
  production Meta/Google Ads OAuth, live
  telephony transport, and non-WhatsApp channel parity.

Team lead and agent scope remains complete. Mobile application code remains
separate from these portal groups; signing, Firebase/APNs, physical-device
verification and store review remain release gates.

- API full suite from the current product pass: 250 files / 2,115 tests passed.
- Focused regressions cover form defaults, campaign experiments, coupon checkout,
  refund accounting, support operations, platform staff and partner capabilities.
- Current mobile regression: 2 suites / 7 tests passed.
- Shared, API and Next.js production builds passed; 189 web routes
  generated.
- DB package build, Prisma client generation, Web TypeScript, Mobile TypeScript,
  mobile ESLint and Expo Doctor 21/21 pass.
- Android, iOS and Web Expo bundle exports pass.
- Authenticated browser checks passed for all five roles and the mobile inbox.
- `/live`, `/ready`, web and mobile smoke checks all return success.
- The final focused parity pass additionally passed targeted ESLint with zero
  warnings/errors, Web TypeScript, a 187-route Next.js production build, and
  authenticated browser checks for the business lead pipeline, chatbot,
  WhatsApp Forms, visual Flow editor, SuperAdmin CMS/navigation, Privacy
  Policy and Contact Us. The local production bundle is explicitly compiled
  against API port `3201` and remains running at `http://localhost:3202`.
