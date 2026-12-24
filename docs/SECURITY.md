# SECURITY.md

NexaFlow handles WhatsApp messaging, customer PII, partner financials, and
credentials for Meta Cloud API. This document is the threat model and the
enforcement story. Update it the same PR you change behaviour.

## Credential, session and sender boundaries

- Partner Secret Vault and AI Provider Hub operations require the existing
  owner-only developer capability in addition to base permissions, tenant scope
  and platform-operator policy. Partner ADMIN and STAFF do not inherit the
  owner's credential-management authority from their shared base role.
- Temporary support impersonation may inspect permitted account state but
  cannot create, edit or revoke API keys, enroll or disable authentication
  factors, replace recovery codes, reveal or change vault secrets, or change
  provider configuration/use through its management router. The routers enforce this
  independently of their mounted path, alongside the global dangerous-action
  guard.
- Partner password changes and customer administrator recovery atomically
  increment the account's session version with the password update. Prior
  bearer, refresh and browser sessions fail the existing version check; auth
  caches and trusted devices are cleared and prior-version sockets disconnected.
- Split-origin browser sessions retain the original sign-in time. A capped
  Agent or Team Lead role limits both establishment and access renewal. Legacy
  cookies without an original time require fresh sign-in when a role cap applies;
  uncapped legacy sessions retain their existing lifetime.
- Password login reserves an account-bound attempt before checking a supplied
  second factor. A missing code remains a normal challenge, and successful
  sign-in clears the account counter. Existing IP and global limits remain.
- All AI Provider Hub connection tests, chat modules/scopes and model discovery
  use the bounded HTTPS public-destination transport. It pins verified DNS
  addresses, rejects redirects and private destinations, and caps encoded and
  decoded responses. Provider credentials are never forwarded along redirects.
- Number-bound developer keys cannot create leads, set lead status or opt a
  contact in through the public API: those operations can launch primary-number
  automations and require a workspace key. Other permitted CRM edits and
  number-scoped direct messages retain their existing behavior.

---

## Threat model (top items)

| Threat                                           | Surface                                                                     | Primary mitigation                                                                                                                                                                                                                                                       |
| ------------------------------------------------ | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Cross-tenant data leak**                       | Any Prisma query without `tenantId`                                         | Row-level scoping by JWT-derived `tenantId`; review checklist; tests                                                                                                                                                                                                     |
| **Privilege escalation by role tampering**       | Trusting role/`tenantId` from request body                                  | Always source from JWT (`req.userId`, `req.userRole`, `req.tenantId`)                                                                                                                                                                                                    |
| **WABA token theft**                             | `Tenant.wabaAccessToken` in DB                                              | Envelope-encrypted at rest (AES-256-GCM, per-record DEK under an HKDF-derived KEK; `v1:` prefix for future KMS swap) — T-094/ADR-024. Legacy plaintext passes through + re-encrypts on next write. Secrets never in logs or audit JSON                                   |
| **Provider credential theft**                    | `ProviderRoute.config` / `fallbackConfig` (BSP API keys) in DB              | Same envelope encryption as WABA token (ADR-019); reads return a redacted preview (masked values) only — SuperAdmin never sees, and audit logs never record, the raw secret (ADR-049)                                                                                    |
| **Refresh-token replay**                         | Stolen refresh JWT                                                          | Per-token `jti` in Redis; logout blacklists; rotation on refresh                                                                                                                                                                                                         |
| **Unsigned outbound webhook**                    | Tenant's external server can't verify origin                                | HMAC-SHA256 with per-subscription secret, header `X-NexaFlow-Signature`                                                                                                                                                                                                  |
| **Spoofed Meta webhook**                         | Anyone hitting `/webhooks/whatsapp`                                         | DB-managed or env-bootstrap verification token on GET; HMAC-SHA256 of raw body against `X-Hub-Signature-256` on POST; fails closed in production without a real Meta app secret (ADR-014/051)                                                                            |
| **Spoofed Shiprocket tracking webhook**          | Anyone hitting `/webhooks/integrations/tracking/:integrationId` or the legacy `/webhooks/integrations/shiprocket/:integrationId`           | Tenant-scoped CONNECTED integration lookup; encrypted Secret Vault token compared in constant time against `X-Api-Key`; fails closed in production when the token is absent or wrong (ADR-053)                                                                           |
| **Coupon abuse / cross-partner discount**        | Guessing codes or IDs, negative/fractional math, stale offers               | Coupon rows and every mutation are tenant-scoped; writes require partner billing permission plus OWNER/ADMIN sub-role and audit; integer minor-unit quote calculation caps at the order amount and validates status, dates, currency, minimum and usage limits (ADR-054) |
| **Review-request abuse**                         | Bulk uploads to the central platform sender                                 | Explicit opt-in attestation; E.164 validation/deduplication; 25k batch cap; tenant campaign quota; approved-template allowlist; opt-out, compliance, wallet and throttle gates                                                                                           |
| **Permanent suppression from transient failure** | Provider/auth outage incorrectly marks a good recipient invalid             | Only final Meta error `131026` flips `Contact.whatsappReachable=false`; all other failures remain retryable/report-only                                                                                                                                                  |
| **Webhook verification token disclosure**        | Admin read response or audit JSON leaks a reusable Meta verification secret | New values are envelope-encrypted, write-only in the admin API, omitted from audit field names, and legacy plaintext is read only as a transition fallback                                                                                                               |
| **Quota / wallet bypass**                        | Direct send call paths skipping the throttle gate                           | All send paths route through `assertCanSend` → adapter → `recordSend`; reviewed PR-by-PR                                                                                                                                                                                 |
| **Hostile flow**                                 | Tenant configures WEBHOOK node to scan internal network                     | `ssrfGuard.ts` (T-011) blocks private/RFC1918, localhost, and cloud-metadata hosts with a DNS-verify + timeout; shared with KB-ingest URLs                                                                                                                               |
| **API key guessing / API floods**               | Scripts calling `/api/public/v1` with made-up or leaked keys                | Keys are sha256-hashed, shown once, optionally tied to one number (ADR-088). Calls with a key are limited per key (120/min default); 30 wrong keys per IP per minute → 429 before any DB lookup, except keys that worked in the last 10 min; failed sign-ins never count against a key |
| **Brute force on login**                         | Public `/auth/login`                                                        | Global rate limit + per-account throttle (5 fails / 15 min, email sha256-hashed as the Redis key, checked before bcrypt so lockout can't burn CPU) — T-091                                                                                                               |
| **Operational-notification credit manipulation** | Login/reply/report WhatsApp alerts and replayed Meta callbacks              | Per-user event idempotency key; serializable pre-send wallet reservation; exact, separately-keyed compensation on immediate rejection or final failure; tests cover replay/concurrent credit paths                                                                       |
| **Monitoring-cardinality attack**                | Attacker repeatedly trips a public limiter to grow telemetry storage        | Rate-limit evidence is aggregated by hashed IP + normalized route + five-minute bucket; no raw request body or per-request row is retained                                                                                                                               |
| **Custom-domain takeover**                       | Tenant uploads a domain they don't own                                      | DNS verification (CNAME + TXT) is gating; domain not served until `LIVE`                                                                                                                                                                                                 |
| **Opt-out violation**                            | Code path that sends without checking `Contact.optedOut`                    | Check in `sendWhatsAppText`/`sendWhatsAppTemplate`; STOP keyword handler closes the loop                                                                                                                                                                                 |
| **AI prompt injection**                          | User-supplied text in templates / conversations                             | Validate LLM output with Zod; never let LLM output execute code or escape its tool surface                                                                                                                                                                               |
| **Peer schedule/performance exposure**           | Agent supplies another user's id or appointment filter                      | Agent reads and mutations are pinned to JWT `tenantId + userId`; self-performance accepts no agent id; managers use an audited separate surface                                                                                                                          |
| **Stale agent routing**                          | Closed browser remains assignable forever                                   | Optional live presence is a Redis TTL; configured profiles fail closed on stale heartbeat, while durable availability/shift/leave/capacity policy remains in PostgreSQL                                                                                                  |

---

## Multi-tenant isolation (the most important rule)

**Every** Prisma query against these tables must scope by `tenantId`:

> Contact, Conversation, Message, Lead, Campaign, WhatsAppTemplate, ChatbotFlow,
> FlowRun, Appointment, Service, CannedReply, ConversationNote, Webhook,
> WebhookLog, AiUsage, AuditLog, ApiKey, Subscription, Invoice, Domain,
> Wallet, Transaction, PartnerCoupon.

The middleware chain enforces this at the boundary:
`requireAuth → requireTenantScope → requirePermission → requireFeature → handler`.

`requireTenantScope` rejects any authenticated request without `req.tenantId`.
The only legitimate way to skip it is `requireRole(UserRole.SUPER_ADMIN)` for
platform-wide operations (admin routes).

### Things that have caused leaks (or could):

- Sub-resources (`/conversations/:id/notes`): we scope by both **the parent id**
  AND `tenantId`. Don't trust the parent id alone.
- Public endpoints (`/public/booking/:tenantId`): the tenant id in the URL is the
  intended one; the data returned is only what's safe for public booking (active
  services, basic tenant brand). Authentication-bypass is the _feature_; data
  exposure must be deliberate. Booking staff appear there only as the opaque
  `BookingStaff.id` and the name customers see, never user ids (ADR-091).
- SuperAdmin routes that cross tenants must always log to `AuditLog` so we can
  trace who looked at what.

---

## RBAC and permissions

Five roles in escalation order: `AGENT < TEAM_LEAD < BUSINESS_ADMIN < WHITE_LABEL_ADMIN < SUPER_ADMIN`.

Permissions live in `RolePermissions` in `packages/shared/src/index.ts`. Routes
guard via `requirePermission(Permissions.X)`. Adding a new permission means
adding it there and granting it explicitly per role — never default-allow.

When the Partner Portal ships, partner staff get their own role split
(Partner Owner / Admin / Staff) per blueprint §12. Until then, partners use
`WHITE_LABEL_ADMIN`.

### Workforce and appointment boundaries

- `WORKFORCE_MANAGE` is granted only to `BUSINESS_ADMIN` and `TEAM_LEAD`.
  Business admins can manage agents and team leads; team leads can manage and
  assign agents only. Workforce policy mutations write `AuditLog` rows.
- Agent heartbeat is ephemeral and unaudited by design; it only refreshes a
  tenant-and-user-namespaced Redis key and never changes durable policy.
- Agent appointment lists always overwrite any caller-supplied assignee with
  the authenticated `userId`. The agent status endpoint requires the same
  tenant, the same assigned agent, and refuses to reopen terminal states.
- Manager assignment validates active status, allowed target role, and tenant
  before writing. Appointment updates and AI/flow conversation assignments use
  tenant-scoped unique writes as defense in depth.

---

## Secrets

### Partner account commerce (20 November 2026)

- Partner retail offers are parent-tenant scoped and do not rewrite direct
  customer prices or historical invoices. Wholesale allowances and purchases use
  the existing PARTNER_CREDIT ledger with immutable snapshots and bounded
  serializable retries.
- Merchant checkout credentials are reserved, encrypted versions. Generic vault
  create/update cannot spoof their label/purpose, and list/reveal/rotate/delete/
  internal generic resolution cannot expose or mutate them. Only the owner
  finance route can create a new version or turn off new payments; support
  sessions cannot operate it.
- Customer checkout and status reads require that customer's authenticated
  workspace. Signed callbacks trigger a fresh lookup using the exact merchant
  credential and verify reference, amount, currency, mode and provider order.
  Retail capture never credits a platform wallet. Production rejects test-mode
  capture; new collection defaults off.
- Confirmed capture and one partner-issued invoice survive an unfulfilled
  wholesale entitlement as REVIEW. Final activation and its wholesale charge
  commit together. Current merchant spending authority is checked under shared
  merchant and row locks; raw SQL serialization/deadlock errors receive only
  bounded retries. Revocation and duplicate-capture race tests use isolated PG.
- Unpaid suspension is per-tier opt-in, applies only to saved new-customer due
  dates, and never deletes data or suspends the parent. A valid paid account,
  manual suspension or compliance suspension cannot be overwritten by the
  recovery path.
- Shipment automation requires a verified integration callback plus an explicit
  tenant order, exact provider order/AWB and accessible conversation binding.
  It cannot choose a customer from a callback phone field. Receipt and flow
  enqueue are transactional and still require consent and no chatbot pause.


- **Never** commit `.env` or any file containing real tokens.
- `.env.example` carries safe placeholders; new env vars go here in the same PR.
- Tenant WABA tokens and provider-route credentials are encrypted at rest. The
  platform Meta app secret and central review-sender token can be written from
  SuperAdmin Platform Settings, are encrypted at rest, and are never returned;
  env values remain bootstrap fallbacks where supported. Anthropic,
  payment-provider, webhook-signing, and JWT bootstrap secrets remain env-owned.
- Logs **must not** include tokens. The audit JSON column captures `oldValues` / `newValues`; redact secrets at the call site.
- Envelope-encrypted columns are shipped for `Tenant.wabaAccessToken` (T-094) and `ProviderRoute.config`/`fallbackConfig` (ADR-019/049), all via the shared `tokenCrypto` module (`v1:` version prefix for a future KMS swap). Future: a managed secrets backend (AWS / Doppler / 1Password) to hold the KEK instead of `TENANT_TOKEN_ENCRYPTION_KEY` in env.

---

## Authentication invariants

- Passwords are bcrypt-hashed with cost 12. We will not store them in any other form.
- Reset / verify tokens are random 32-byte URL-safe strings; only their SHA-256 is stored.
- Token TTLs: access 15min, refresh 7d, email-verify 24h, password-reset 30min.
- Account-takeover attempts that fail password check **log to `AuditLog`** with
  the trusted client IP + UA. Redis also enforces a per-account throttle (five
  failures in 15 minutes) before bcrypt work; the email address is SHA-256
  hashed in the limiter key and successful login clears the counter.

---

## Webhook security

### Inbound (Meta → us)

- GET verification handshake honors the SuperAdmin-managed webhook token, with
  `WHATSAPP_WEBHOOK_TOKEN` as the bootstrap fallback.
- POST verification: `X-Hub-Signature-256` is HMAC-SHA256 over the raw request body, compared with `crypto.timingSafeEqual`. Without a real `META_APP_SECRET`, the verifier returns `true` in dev and **fails closed in production** (ADR-014).
- Idempotent on the provider message id: `Message.metaMessageId` is unique. `services/whatsappWebhook.service.ts:hasProcessedMetaMessage` short-circuits before any side effect (contact upsert, flow trigger, outbound webhook emit). The create itself is wrapped in `createInboundMessageOnce` — a P2002 race returns `null` rather than retrying.
- Handlers respond `200 EVENT_RECEIVED` immediately and process async. A bad signature returns `403 Forbidden` before any work.
- The Instagram (`/api/v1/instagram/webhook`) and Facebook Page (`/api/v1/facebook/webhook`) webhooks use the same signature check (ADR-095; they had none before). Comment to DM claims each comment in `CommentReplyLog` (unique platform + comment id) before sending, so retries never reply twice, and ignores the account's own comments.

### Outbound (us → tenant's URL)

- Every payload is HMAC-SHA256-signed with the per-subscription secret. Header `X-NexaFlow-Signature: sha256=<hex>`.
- 8-second timeout per delivery attempt.
- Failed deliveries persist to `WebhookLog`; exponential backoff `1m → 5m → 30m → 2h`; gives up after `webhook.retryAttempts` (default 4).
- The retrying worker honors `webhook.isActive` — pausing a subscription stops retries.

---

## WhatsApp / Meta compliance

- Outbound sends respect `Contact.optedOut`. A missed check is a P0 compliance bug.
- `STOP`, `UNSUBSCRIBE`, `CANCEL`, `STOP ALL` (exact, case-insensitive, trimmed) flip `optedOut=true` + stamp `optedOutAt` + deactivate the conversation.
- The send throttle enforces per-second/provider smoothing; wallet/rate rules and Meta quality controls govern WhatsApp volume.
- Templates submitted to Meta stay in `DRAFT` until the provider returns `APPROVED`. Ask-for-Reviews campaigns re-check both Meta approval and the SuperAdmin allow-list inside the worker immediately before initial dispatch and retry. The generic broadcast worker still needs the same approval gate across every non-review campaign type (see TASKS).
- 24-hour customer-service window: outbound sends outside the window require an approved template (provider already enforces; our worker should refuse early to avoid waste).
- Ask for Reviews only exposes up to four approved templates. Its central
  template contract reserves `{{1}}` for business name and `{{2}}` for an HTTPS
  Google review link; user-supplied URLs are allowlisted to Google hosts and
  those two values are pinned server-side even for direct API callers.
- Automated post-visit review requests require a purpose-specific opt-in stamp
  on the appointment. The appointment worker creates an approved-template
  campaign with a database compare-and-swap; it never sends the review link as
  free text and never infers marketing consent from a booking.
- Delivery callbacks are monotonic and compare-and-swap guarded. A final failed
  review message reverses the exact original debit under a distinct,
  idempotent `ReviewMessageCompensation` ledger reference; callback replays
  cannot double-credit a wallet.
- Paid operational notifications (login, inbound reply and report-ready) are
  explicit per-user opt-ins and use separately approved UTILITY templates.
  They reserve at least one WhatsApp credit through the serializable wallet
  ledger before provider handoff. This closes the concurrent overspend gap of a
  read-only affordability check. Immediate provider rejection and final Meta
  failure release the exact reservation under a distinct, idempotent reference.
  The preference screen and delivery ledger never expose provider credentials.

---

## Server and suspicious-activity visibility

`GET /api/v1/admin/server-security` is SuperAdmin-only and feeds the Server &
Security Center inside Platform Health. It returns real measurements from the
currently running API host/container: memory (including cgroup limits), process
RSS/heap, persistent-volume free space, process/host uptime, CPU/load, live
Socket.IO client count, Postgres/Redis reachability and non-secret configuration
posture. It also aggregates two evidence sources over 24 hours:

- failed/throttled login audit events grouped by source IP;
- requests actually blocked by the API limiter, grouped by source IP + route.

Signals are aggregated into five-minute buckets and retained for 30 days;
best-effort cleanup runs at most once every six hours per API process so the
monitoring table cannot grow without bound from ordinary traffic.

The screen deliberately says "suspicious activity", not "attacker". Repeated
requests are evidence, not attribution. Full VPS network sockets, kernel events,
SSH authentication, malware/vulnerability scanning and multi-host metrics still
require a host agent/node exporter plus an external SIEM; the application cannot
truthfully infer those from an Express process.

`TRUST_PROXY` is an explicit non-negative proxy-hop count. Direct/local runs
default to `0`, so user-supplied forwarding headers are ignored. The production
reverse proxy deployment sets the actual hop count; source-IP rate limits,
login alerts and audit evidence all use Express's address after that boundary.

---

## Domain takeover prevention

- Custom domains carry CNAME + TXT records. Verification calls real DNS resolvers.
- `Domain.status` machine: a domain is **never** served to traffic unless `LIVE`.
- TXT token is single-use and tied to the tenant; rotating the token invalidates prior verifications.
- The edge proxy must consult `Domain` (or a cached lookup) before serving. Until that's wired, custom domains route to the default app and the brand is fetched server-side by tenant id.

---

## AI safety

- LLM output is **never** executed. We validate against a Zod schema, then use the parsed values.
- Anthropic key absence degrades gracefully — features return clear 400s instead of crashing.
- Per-tenant `aiCreditsPerMonth` will be enforced via the wallet ledger (planned). Until then, `AiUsage` records cost in cents; SuperAdmin sees it.
- AI Agent flows (planned) are bounded by an `allowedActions` list. The agent cannot perform actions outside that list even if the LLM asks for them.

---

## Wallet integrity

- Append-only `Transaction` ledger; `Wallet.balance` is the cached sum.
- All credit changes are wrapped in `prisma.$transaction` with both the wallet update and the ledger insert in the same tx.
- Reversals are **new** ledger entries with the opposite sign and a `relatedTransactionId` pointer.
- Daily reconciliation job recomputes `balance` from ledger sum and alerts on drift > 1 paisa.

---

## Customer-approved support access

- Routine customer workspace access requires a six-digit PIN generated by the
  customer's Business Admin. The plaintext PIN is displayed once and is never
  stored or written to an audit record.
- Redis stores a tenant-bound HMAC digest for 10 minutes. Verification is
  constant-time; five failed attempts delete the grant, and a successful check
  atomically consumes it so replay cannot open a second session.
- SuperAdmin can support any active business. White Label operators are limited
  server-side to their own direct child tenants; UI visibility is not the
  authorization boundary.
- The resulting token is short-lived, carries the operator identity and support
  grant id, displays a persistent support banner, and inherits the impersonation
  mutation deny-list. PIN generation and verification are also denied from
  inside an impersonated session.
- Issue, revoke, failed verify, successful start and exit events are audited.
  Redis or secret-configuration failures fail closed with no fallback PIN.

---

## Audit logging

The following actions **must** call `logAudit(...)`:

- Auth: login, login_failed, signup, logout, password_reset_request, password_reset_complete, email_verified, impersonate, support PIN issue/revoke/verify
- Tenants: create, update, suspend, reactivate, delete, branding change
- Permissions / feature flags: any change
- Wallet: every credit / debit / transfer / reversal (in addition to the Transaction row)
- Domains: create, verify, suspend, delete
- Partners (planned): create, suspend, commission change
- WhatsApp settings: WABA token change, display-name change, provider change

Audit captures `userId`, `tenantId`, `ipAddress`, `userAgent`, `action`,
`resource`, `resourceId`, JSON `oldValues` and `newValues`. **Redact secrets**
at the call site — the audit blob is queryable by SuperAdmin and partner staff.

---

## Incident response (short)

1. Suspect a tenant compromise → SuperAdmin sets `Tenant.status = SUSPENDED`. This stops sends (the throttle still passes; the route layer doesn't check status today — **fix this**, see TASKS).
2. Suspect a token leak → rotate `JWT_SECRET`. All sessions invalidate.
3. Suspect a webhook compromise → suspend the subscription in `/webhooks`. Retries stop.
4. Always file an `AuditLog` entry with `action: "INCIDENT"` describing what was done.

---

## What is NOT done yet (security debt)

- **2FA hardening**: TOTP/email enrolment, recovery codes and login gates are
  wired. Remaining work is step-up authentication for the highest-risk
  SuperAdmin mutations and external recovery-code security review.
- **OAuth providers**: `OAuthAccount` exists, providers not wired.
- **Tenant suspension at the route layer**: explicit per-tenant invalidation hook is not wired yet — relies on the 60s `AUTH_CTX_CACHE_TTL_SECONDS` expiry from T-090.
- **Flow WEBHOOK node SSRF protection**: 15s timeout exists; no blocklist for RFC1918 / metadata IPs.
- **Rate limiting per account + per tenant** on AI endpoints.
- **Host/kernel security agent**: the app reports its own host/container and API
  evidence, not SSH logs, firewall packets, CVE scans or every VPS connection.
- **Dependency remediation**: the current production dependency audit must be
  clean (or have a reviewed exception) before a live deploy. Do not label the
  application production-ready merely because the admin health screen is green.

### Dependency release boundary (2026-08-20)

- API/database/shared production graph: no high or critical npm advisories in
  the verified release build. The API runtime image intentionally excludes the
  web and mobile workspaces.
- Web production graph: no high or critical npm advisories in the verified
  Next 16 release build. Its standalone runtime image excludes Expo and React
  Native.
- Mobile was upgraded from Expo 49 / React Native 0.72 to Expo 57 / React Native
  0.86. Expo Doctor passes 21/21 and Android/iOS/Web production bundles export.
  The focused production audit improved from 28 high + 2 critical advisories to
  8 high + 0 critical. The remaining findings are transitive Expo build-tool
  paths through Babel/Metro (`@babel/core` and `image-size`); npm offers no
  non-breaking repair on the current supported Expo line. Store publication is
  blocked until a compatible upstream fix lands or security records an explicit
  exception with build-input controls.
- A root-level monorepo audit combines independently deployed API, web, mobile
  and development tool graphs. Focused production audits, runtime-image
  isolation and the mobile build-tool exception/fix are the release gates.

Each of these is tracked in `TASKS.md`.

## Lead source URLs

- The token in `/webhooks/leads/:token` is a credential. It is hashed for lookup, encrypted at rest and masked in request logs.
- A wrong, rotated or disabled token returns the same 404. Requests are rate limited.
- XML is read as flat text; entities and external references are never expanded.
- Raw leads hold personal data and are deleted after 30 days.

## Request input and exports

- A NUL character in a URL is refused, and dropped from a JSON body. Prisma batches lookups, so one such id used to fail other users' requests made at the same moment. Webhook signatures still use the untouched bytes.
- CSV exports prefix text that a spreadsheet would run as a formula. Contact names come from strangers' WhatsApp profiles.

### Exact bridge signed callbacks (2026-12-13)

Chair Manage must verify HMAC v2 over the exact timestamp plus raw body, reject
duplicate signature headers and stale timestamps, and bind the event's provider
tenant/number/API key and originating clientEventId to its own durable attempt.
Neither a browser callback body nor possession of a number key alone authorizes
a delivery update. Unquoted reply correlation uses signed Meta event time, not
ingestion time. The early receipt journal contains no phone/content and is
scoped only to verified active Meta sender plus an existing/recent exact attempt;
cleanup is bounded. Existing signed subscriptions and recipient consent remain
separate operator configuration and live acceptance gates.


The exact bridge's signed handoff now persists deterministic WebhookLog records
before queueing. Bounded replay runs in the existing webhook worker (ten status
and ten inbound rows per minute) and reuses stable delivery/job IDs after a
crash or lost queue acknowledgement. Exact inbound evidence is metadata only
and commits within the existing Message/STOP transaction; replay checks the
saved message, original number/key/event and recipient hash. Legacy unbound
inbound handling is unchanged, and replay never submits a WhatsApp message.

## Release hardening, 24 December 2026

- Web pages send `Content-Security-Policy: frame-ancestors 'self' https://*.nexadly.com`, so other
  websites cannot place the login or workspace pages in a hidden frame. `X-Powered-By` is off.
- Realtime packages (`engine.io`, `socket.io-adapter`, `socket.io-parser`, `ws`) are pinned to releases
  without the known denial-of-service faults. `parse5` 8 reads outside web pages for the knowledge base.
- The VPS runs fail2ban for SSH: 5 wrong passwords in 10 minutes block the address for 1 hour
  (`/etc/fail2ban/jail.d/nexadly-sshd.local`).
- Still open: root sign-in over SSH accepts a password; the remaining `npm audit` findings are in
  Firebase, the Android app's build tools and `exceljs` (its unzip fault needs extraction to disk,
  which the API does not do).
