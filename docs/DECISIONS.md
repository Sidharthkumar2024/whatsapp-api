# DECISIONS.md

Architectural decisions in lightweight ADR form. **Append only.** When a
decision is superseded, write a new entry referencing the old one rather than
editing it in place.

Format:

- **ADR-NNN**: short title
  - **Date**: YYYY-MM-DD
  - **Status**: Accepted / Superseded by ADR-X / Deprecated
  - **Context**: why this came up
  - **Decision**: what we chose
  - **Consequences**: trade-offs we accept

---

## ADR-001 — Express, not NestJS, for the API

- **Date**: 2026-05-16
- **Status**: Accepted
- **Context**: V2 PRD listed NestJS. The Express scaffold from Phase 1 was working.
- **Decision**: Keep Express. A rewrite costs weeks of churn for zero user-visible benefit at this stage.
- **Consequences**: We give up Nest's DI + decorator ergonomics. We accept manual wiring. Revisit only if request volume or team size justifies it.

---

## ADR-002 — Multi-tenancy is row-level via `tenantId`, not schema-per-tenant

- **Date**: 2026-05-16
- **Status**: Accepted
- **Context**: Two viable strategies for multi-tenant Postgres: row-level scoping vs schema-per-tenant.
- **Decision**: Row-level. Every tenant-scoped model has a `tenantId` column. Every query scopes by it. Enforced via `requireTenantScope` middleware + code review.
- **Consequences**:
  - Cheaper migrations (one schema).
  - Faster cross-tenant SuperAdmin queries.
  - Risk: a missing `tenantId` in a `where` clause leaks data. Mitigated by the Claude review checklist and centralized middleware.
  - Future option: row-level security policies in Postgres for defense-in-depth.

---

## ADR-003 — JWT refresh tokens use Redis-backed JTI, not opaque DB lookup

- **Date**: 2026-05-16
- **Status**: Accepted
- **Context**: Need refresh-token revocation without a hot DB write on every refresh.
- **Decision**: Refresh tokens carry a `jti`. The `jti` is stored in Redis with 7-day TTL. Refresh rotates the `jti`. Logout adds the `jti` to a blacklist set.
- **Consequences**:
  - Sub-millisecond refresh + revocation check.
  - Redis outage means refresh fails closed (correct).
  - Lost refresh-token data on Redis loss invalidates active sessions — acceptable for security; users re-login.

---

## ADR-004 — Anthropic Claude as the primary LLM; OpenAI as fallback (not implemented yet)

- **Date**: 2026-05-17
- **Status**: Accepted
- **Context**: AI is the moat. We need consistent JSON output and large context windows.
- **Decision**: Claude 3.5 Sonnet for all AI features. All LLM calls return JSON validated by Zod. Usage logged to `AiUsage` with cost in cents.
- **Consequences**:
  - Single-provider lock-in until the fallback abstraction lands.
  - Tightly couples AI feature behavior to Claude's JSON-mode quality.
  - Cost ceiling enforced per-tenant via `Tenant.aiCreditsPerMonth` (not yet metered against AiUsage — see TASKS).

---

## ADR-005 — Send throttle is per-tenant, Redis-backed, fail-open

- **Date**: 2026-05-17
- **Status**: Accepted
- **Context**: Meta penalizes bursts. The final billing architecture does not sell artificial WhatsApp message caps in plans; Meta/provider quality tiers plus NexaFlow wallet/rate rules govern volume.
- **Decision**: `canSendNow(tenantId)` checks Redis sorted-set rolling 1-second caps per tenant and per WABA phone number. The legacy monthly counter remains only as telemetry, with an opt-in operational safety cap behind `SEND_MONTHLY_SAFETY_CAP_ENABLED=true`. **Fails open on Redis outage** — we'd rather slightly over-send than fail every WhatsApp dispatch when infra is degraded.
- **Consequences**:
  - Bypasses are visible as console warnings.
  - We accept brief quota overshoot during infra incidents.
  - When we adopt the wallet ledger, the wallet check is **in addition to** (not instead of) the throttle.

---

## ADR-006 — Flow runtime stores nodes/edges as JSON strings on `ChatbotFlow`

- **Date**: 2026-05-17
- **Status**: Accepted
- **Context**: Flows have arbitrary shape. Two options: separate `FlowNode` + `FlowEdge` tables, or JSON columns.
- **Decision**: JSON columns. Flows are small (<200 nodes typical), edited atomically, and validated on save.
- **Consequences**:
  - Atomic edits + simple round-trip.
  - No SQL queries by node type — fine; we never need them.
  - Editor positions live at `node.config._editor.position`. Runtime ignores `_editor.*`.

---

## ADR-007 — Provider Abstraction Layer for WhatsApp (planned, not yet shipped)

- **Date**: 2026-05-18
- **Status**: Accepted (design); implementation pending
- **Context**: Blueprint §5.3 requires Meta Cloud + Gupshup + 360dialog + Haptik + Twilio. Today we're hard-wired to Meta Cloud.
- **Decision**: Single `WhatsAppProvider` interface (signature in `ARCHITECTURE.md`). One adapter per provider. A `ProviderRoute` table maps `(tenantId | partnerId) → providerKey`. The factory in `services/whatsapp/index.ts` is the **only** code that knows providers exist.
- **Consequences**:
  - All current `sendWhatsAppText` / `sendWhatsAppTemplate` callers continue to work; the factory is a drop-in.
  - Webhook normalization: each adapter normalizes inbound payloads to our internal `InboundMessage` shape before they touch the rest of the system.
  - Quality-rating / messaging-limit fields on `Tenant` map to the adapter's `getQualityRating` / `getMessagingLimit`.
  - Templates: each provider has its own approval flow. `WhatsAppTemplate.metaTemplateId` becomes `providerTemplateId`.

---

## ADR-008 — Wallet ledger is append-only, balance is derived

- **Date**: 2026-05-18
- **Status**: Accepted
- **Context**: Blueprint §3.5 + §9 require credit transfers, reversals, audit, prepaid/postpaid.
- **Decision**: `Wallet` has a cached `balance`. The truth is `Transaction` rows (`tenantId`, `walletId`, `amountInPaisa` signed, `kind`, `reason`, `actorUserId`, `relatedId`). Balance is recomputed from transactions on demand and reconciled by a daily job.
- **Consequences**:
  - No direct `wallet.update({balance: ...})` is allowed in code (enforced by review).
  - Reversals are new transactions, never edits.
  - Hot read path uses cached balance; reconciliation catches drift.
  - Future: switch to event-sourced wallet projection if we hit contention.

---

## ADR-009 — Custom domain becomes LIVE only after DNS + SSL pass

- **Date**: 2026-05-18
- **Status**: Accepted
- **Context**: Blueprint §4. Risk: serving a tenant's portal on an unverified domain enables hostname-based privilege escalation.
- **Decision**: Status machine `PENDING_DNS → DNS_FOUND → TXT_VERIFIED → SSL_PENDING → SSL_ACTIVE → LIVE`. Edge / proxy refuses to serve a domain unless `status === LIVE`. DNS verification uses real CNAME + TXT lookups against the resolver chain (not just the registrar). SSL via Cloudflare for SaaS.
- **Consequences**:
  - Slower onboarding (minutes, not seconds), but no impersonation surface.
  - Failed states are surfaced in the UI with the exact missing record.

---

## ADR-010 — Single-process workers now; separate worker pod when we shard

- **Date**: 2026-05-18
- **Status**: Accepted
- **Context**: Six background workers run in the API process. Fine for one box; risky if we scale API horizontally.
- **Decision**: For now, workers live in the API. When we run >1 API replica, workers move to a dedicated worker process with Redis-backed leader election. See `docs/10M_SCALE_ARCHITECTURE.md`.
- **Consequences**:
  - Today: simple ops, simple deploy.
  - When sharding: deploy boundary is a refactor of `index.ts` and one new Dockerfile target.
  - Webhook retries and SLA stamping are idempotent today, so duplicate workers wouldn't corrupt state — they'd waste cost.

---

## ADR-011 — Feature flags default to ON, stored sparsely

- **Date**: 2026-05-17
- **Status**: Accepted
- **Context**: We're adding many features behind tenant gates. Need to ship them without forcing a backfill on every tenant.
- **Decision**: `Tenant.featuresEnabled` is a JSON object that **only** stores `false` values. Missing keys default to ON in `getTenantFeatures`. The middleware order is `requireAuth → requireTenantScope → requirePermission → requireFeature → handler`.
- **Consequences**:
  - Existing tenants keep working as we add new features.
  - Storage cost stays tiny.
  - "Plan-based" enablement (e.g. Starter excludes AI) is layered above this — set the `false` keys on tenant create.

---

## ADR-012 — Editor / runtime separation in flow JSON via `_editor` namespace

- **Date**: 2026-05-17
- **Status**: Accepted
- **Context**: React Flow needs node coordinates. The runtime should not depend on them.
- **Decision**: All UI-only fields go under `node.config._editor`. The runtime's `getConfig<T>` helper ignores keys starting with `_`.
- **Consequences**:
  - Editor and runtime evolve independently.
  - If we add a different visual editor, it claims its own subkey under `_editor` or migrates.

---

## ADR-013 — Wallet billing is feature-flagged; cost unit is credits; debits are idempotent

- **Date**: 2026-05-18
- **Status**: Accepted
- **Context**: Per blueprint §3.5, every WhatsApp send and AI call must deduct from the tenant wallet. But forcibly enabling that on existing un-funded tenants would block production sends overnight.
- **Decision**:
  - **Feature flag** `WALLET_BILLING_ENABLED` (default `false`). When off, `assertCanAffordMessage` and `debitMessage` are no-ops. When on, full enforcement.
  - **Unit**: integer **credits**, not paisa. Cost env vars: `WHATSAPP_MESSAGE_COST_CREDITS` (default 1), `AI_CALL_COST_CREDITS` (default 1). This matches `WalletTransaction.amountCredits Int`.
  - **Idempotency**: unique index on `WalletTransaction(walletId, referenceType, referenceId)`. Send debits reference the Meta message id; AI debits reference the `AiUsage` row id. A replay never double-debits.
  - **Failure mode**: debits never fail the send. If the post-send debit errors (e.g. Postgres outage), we log and continue — the message is already on the wire. Reconciliation will catch drift.
  - **Pre-check before send**: refuses the send (402 `INSUFFICIENT_CREDITS`) when wallet can't afford it. Campaign worker treats 402 as `halt + PAUSED` so the rest of the campaign survives a top-up.
- **Consequences**:
  - Safe rollout: flip the flag per tenant via env once their wallet is funded.
  - Slight balance overshoot possible under race; ledger truth captured.
  - Pre-check and debit are wrapped at the **call site**, not the throttle service — keeps `sendThrottle` provider-agnostic and lets billing live with the wallet domain.

---

## ADR-014 — Meta webhook: signature verified over raw body, idempotency on `Message.metaMessageId`

- **Date**: 2026-05-18
- **Status**: Accepted
- **Context**: Two debts closed together. (1) `/webhooks/whatsapp` accepted any POST that passed the GET handshake — a public URL with no authenticity check. (2) Meta retries inbound notifications until we 200, so the same `wamid.*` could legitimately arrive twice and we'd insert it twice, double-trigger flows, and emit duplicate `MESSAGE_RECEIVED` outbound webhooks.
- **Decision**:
  - **Signature**: `express.json({ verify })` stashes the raw bytes on `req.rawBody`. The handler computes `sha256=HMAC(META_APP_SECRET, rawBody)` and compares against `X-Hub-Signature-256` with `crypto.timingSafeEqual`. Mismatch → `403 Forbidden` before any processing.
  - **Fail closed in production**: if `META_APP_SECRET` is unset / placeholder, the verifier returns `false` when `NODE_ENV=production` and `true` in dev. Production simply cannot run without a real secret.
  - **Idempotency**: unique constraint on `Message.metaMessageId`. Each inbound message is checked with `hasProcessedMetaMessage(msg.id)` before any side effect (contact upsert, conversation upsert, flow trigger, outbound webhook emit). The create itself is wrapped in `createInboundMessageOnce` — a P2002 race returns `null` so a duplicate caller bails cleanly.
  - **Logic lives in a service**: `services/whatsappWebhook.service.ts` owns `verifyMetaSignature`, `hasProcessedMetaMessage`, `createInboundMessageOnce`. Route file is a transport layer.
- **Consequences**:
  - Mounting order matters: `webhookRouter` mounts **before** `express.json()` is reused for /api/* — wait, both mounts use the same `verify` hook, so `rawBody` is available globally. No double-parse.
  - Tests cover the five cases that matter: valid sig, missing sig, bad sig, dev fallback, prod fail-closed, duplicate replay, P2002 race. Service mocks Prisma; route stays integration-tested via the live API.
  - We accept that the signature check rejects retries with malformed signatures — Meta itself never sends those, so a 403 is a real attacker, not a flake.
  - This closes the two oldest items on the SECURITY.md debt list.

---

## ADR-015 — BullMQ for durable queues; campaign worker is the first migration

- **Date**: 2026-05-18
- **Status**: Accepted (campaign worker migrated; remaining 5 workers tracked in TASKS Phase A)
- **Context**: All six background workers ran as in-process `setInterval` polls. That model couldn't survive an API process restart (in-flight work was lost), couldn't scale horizontally (every replica would re-do the same scans), and gave no operator visibility into queue depth. The 1M-user scale plan §8 calls out durable queues as the first move.
- **Decision**:
  - **Library**: BullMQ ≥ 5 with `ioredis` (the `bull` v4 dep was vestigial; removed).
  - **Connection**: `lib/queue.ts:getQueueConnection()` returns a `{ url, maxRetriesPerRequest: null }` object. BullMQ owns connection lifecycle; we never expose an IORedis instance.
  - **First migration**: campaign worker. `dispatchCampaign(id)` is unchanged (still the unit of work). The polling loop is replaced by:
    1. A repeatable `scan` job (every 30s via `upsertJobScheduler`) that queries `SCHEDULED` campaigns whose `scheduledFor <= now` and enqueues a `dispatch` job per campaign.
    2. A BullMQ `Worker` with `concurrency: 1` that processes both `scan` and `dispatch` jobs on the same queue.
    3. The campaign API route's "send now" path calls `enqueueCampaign(id)` instead of invoking the dispatcher directly.
  - **Idempotency**: every `dispatch` job uses `jobId: dispatch:<campaignId>`. BullMQ silently drops duplicate adds, so the scan scheduler racing a manual "send now" can never produce two parallel dispatches.
  - **Concurrency**: 1 per worker process. Horizontal scale comes from running `APP_MODE=worker` on multiple boxes. Bumping in-process concurrency would race the per-tenant send throttle.
  - **Retry**: `attempts: 3` with exponential backoff (5s base). `dispatchCampaign` itself is idempotent on `Message.metaMessageId` and `WalletTransaction(walletId, referenceType, referenceId)`, so a retry doesn't double-send or double-debit.
  - **Observability**: `GET /api/v1/admin/queues` returns `{waiting, active, delayed, failed, completed}` per queue. SuperAdmin only.
  - **Failure mode at boot**: if Redis is unreachable, `startCampaignWorker` logs and returns — the API still serves traffic. Matches the prior degraded-mode behaviour.
- **Consequences**:
  - First worker is real; the other five (`appointment`, `flow`, `sla`, `webhook-retry`, `lead-follow-up`) still run in-process. They migrate one at a time per the scale plan (T-082 through T-086) so we never deploy six new failure modes at once.
  - `bull` v4 dropped; nobody else imported it. Reduces install surface.
  - When `APP_MODE=worker` is set in deployment, the worker process consumes the queue without an HTTP listener.
  - Shutdown order is now `stopWorkers() → closeQueues() → prisma.$disconnect + closeRedis`. `closeQueues` awaits in-flight jobs to drain.

---

## ADR-016 — PgBouncer in transaction mode for runtime; direct URL for migrations

- **Date**: 2026-05-18
- **Status**: Accepted
- **Context**: Phase A scale plan wants multi-replica API + worker deployments. A single Postgres only tolerates ~100 connections. With Prisma's default connection pool of 17 per client, 6 replicas already exhausts the budget.
- **Decision**:
  - **Pooler**: `edoburu/pgbouncer:v1.24.1-p1` in docker-compose, listening on `:6432`, transaction-mode (`POOL_MODE=transaction`), `MAX_CLIENT_CONN=1000`, `DEFAULT_POOL_SIZE=25`.
  - **Two URLs**:
    - `DATABASE_URL` → direct upstream (port 5432). Used by Prisma `migrate` / `db push` (session-mode features the transaction-mode pool can't proxy).
    - `DATABASE_URL_POOLED` → through PgBouncer (port 6432, query string `?pgbouncer=true` so Prisma disables prepared statements).
  - **Runtime selection**: `packages/db/src/index.ts` reads `DATABASE_URL_POOLED || DATABASE_URL` and passes the chosen URL via `datasources.db.url` at PrismaClient construction. The schema's `url = env("DATABASE_URL")` is unchanged — migrations still read the direct URL.
  - **Backwards compatible**: dev with no PgBouncer keeps working because `DATABASE_URL_POOLED` is optional.
- **Consequences**:
  - The app can scale to many replicas while the upstream Postgres connection count stays bounded.
  - Transaction mode forbids session-level features (`SET LOCAL` outside a tx, advisory locks across calls, etc). Prisma client doesn't use them; if a future feature needs them, route it through `directUrl`.
  - PgBouncer's `pgbouncer` admin DB requires its own auth and is not exposed via the app user. The compose health check uses `pg_isready` on the upstream behind the pool.

---

## ADR-017 — WhatsApp provider abstraction (Meta-only adapter as the baseline)

- **Date**: 2026-05-19
- **Status**: Accepted; supersedes the planning entry in ADR-007.
- **Context**: Every send-path call (`whatsapp.routes.ts`, `conversations.routes.ts`, `campaign.service.ts`, `appointment.service.ts`, `leadFollowUp.service.ts`, `flow/nodes.ts`) used to import Meta-specific code directly. Adding Gupshup / 360dialog / Twilio would mean rewriting every one of those sites.
- **Decision**:
  - Define a `WhatsAppProvider` interface in `services/whatsapp/types.ts` with `sendText`, `sendTemplate`, a `key` discriminator (`"meta" | "gupshup" | "360dialog" | "twilio" | "haptik"`), and a `supportsMedia` capability flag.
  - The Meta Cloud API code moves verbatim into `services/whatsapp/providers/meta.ts` as the first adapter — same wire format, same error mapping, no behavior change.
  - `services/whatsapp/index.ts` owns the factory: `getWhatsAppProvider()` returns the active adapter. For now it always returns Meta; step 2 (T-005b) adds a `ProviderRoute` table that lets the factory pick by tenant.
  - The old `services/whatsapp.service.ts` becomes a thin re-exporter so every existing caller keeps working. `verifyMetaWebhookSubscription` stays there because it's provider-agnostic subscription-token policy, not a send-path operation.
  - Result shape is `{ providerMessageId: string }` to leave room for additional metadata later; back-compat wrappers unwrap to a bare string so old call sites compile unchanged.
- **Consequences**:
  - Zero-change refactor — 23/23 tests still pass; the live API boots and shuts down cleanly through the new path.
  - The factory is the **only** code outside `services/whatsapp/` that may know which provider is in use. Reviewers should reject any new direct import from `providers/*` outside that boundary.
  - When step 2 lands, the factory will accept a `tenantId` (or `{tenantId, phoneNumberId}`) so multi-provider routing per tenant becomes a one-line change at every call site that already has the tenant in scope.
  - Webhook inbound is **not** yet provider-aware. Each new BSP will need to normalize its inbound payload to the Meta-shape `MetaWebhookBody` we already parse, OR we'll define a `parseInbound(raw): InboundMessage` method on the interface when the second adapter lands. Deliberately deferred until we have a real second provider to design against.

---

## ADR-018 — ProviderRoute table is the source of truth for BSP routing

- **Date**: 2026-05-19
- **Status**: Accepted; extends ADR-017 (T-005 step 2)
- **Context**: With the provider interface in place (ADR-017), the factory needs to pick the right adapter per send. Hardcoding by tenant ID would defeat the point; we want runtime config that SuperAdmin can update without a deploy.
- **Decision**:
  - New `ProviderRoute` model: `(tenantId, providerKey, phoneNumberId?, isActive, config?)` with a unique constraint on `(tenantId, phoneNumberId)`.
  - `phoneNumberId = NULL` = the **default route** for that tenant. A row with a specific `phoneNumberId` is the **scoped route** that takes precedence when the call site knows which WABA phone to use.
  - `WhatsAppProviderKey` enum: `META | GUPSHUP | DIALOG_360 | TWILIO | HAPTIK`. Adding a new BSP = new enum value + new adapter in `services/whatsapp/providers/`.
  - `config String?` is a JSON blob for provider-specific credentials (Gupshup needs app name + API key; 360dialog needs an API key). It will be **envelope-encrypted on write** using the same `tokenCrypto` we ship for `Tenant.wabaAccessToken` (T-094). For the Meta-only baseline, `config` stays null because Meta credentials still live on the `Tenant` row.
  - Factory lookup order: phone-scoped active row → tenant default active row → Meta fallback. Unknown `providerKey` (e.g. a future provider compiled into a different build) also falls back to Meta with a `console.warn` so operators see misconfig but no traffic drops.
  - All 7 send sites (campaign, appointment, conversation reply, whatsapp routes ×2, lead follow-up, flow MESSAGE node) now pass `tenantId` to the back-compat wrappers. Callers that don't have tenant context still work via the unconditional Meta path.
- **Consequences**:
  - Zero-disruption rollout — no existing tenant has a `ProviderRoute` row, so every send still routes through Meta exactly as before. The first tenant with a Gupshup or 360dialog provider is one row insert away once T-005c lands.
  - 5 new unit tests in `services/whatsapp/index.test.ts` cover the lookup matrix (no selector, no row, phone-scoped match, missing adapter, DB failure). All five pass.
  - The unique constraint on `(tenantId, phoneNumberId)` means deactivating a route is a `isActive: false` flip — never a delete — so audit trails stay intact.
  - Future SuperAdmin UI lands as a CRUD on this table; partner-portal flows pick the same factory by passing the tenant they're operating on.

---

## ADR-019 — Per-tenant provider config carried via `SendContext`; encrypted in `ProviderRoute.config`

- **Date**: 2026-05-19
- **Status**: Accepted; extends ADR-017 + ADR-018 (T-005 step 4 — T-005d)
- **Context**: ADR-018 introduced `ProviderRoute.config` as a String? blob, but the Gupshup adapter shipped in T-005c only read env vars. Two problems with the env-only path: (1) it forces a single set of Gupshup credentials across every tenant, defeating the point of per-tenant routing; (2) it can't survive multi-tenant deployments where each customer brings their own BSP account.
- **Decision**:
  - Extend the `WhatsAppProvider` interface so both `sendText` and `sendTemplate` accept an optional `ctx: SendContext`. `SendContext.config` is the decrypted, JSON-parsed contents of `ProviderRoute.config` for the matching route. Meta's adapter accepts but ignores `ctx`; Gupshup (and future BSPs) read `ctx.config` first and fall back to env vars only when the ctx is missing or incomplete.
  - The factory does the decrypt + parse, then **closure-binds** the context onto the returned adapter (`bindContext(adapter, config)`) so call sites don't see the new arg. The back-compat wrappers (`sendWhatsAppText` / `sendWhatsAppTemplate`) keep their existing signature — call sites pass `tenantId` as before, and the routing + config-binding happens transparently.
  - On disk, `ProviderRoute.config` will be **envelope-encrypted** using the same `tokenCrypto` module that protects `Tenant.wabaAccessToken` (T-094, ADR-014). The decrypt path uses `decryptTokenIfNeeded` so a legacy plaintext blob is read transparently and re-encrypted on next write. The write path (Admin/SuperAdmin CRUD route — to land as T-005e) is the only place encryption fires.
  - Failure modes are deliberately quiet: a malformed JSON blob, a decrypt failure, or a missing required key (e.g. Gupshup with no `apiKey`) does **not** demote the provider. The adapter just falls back to env at send time and operators see the regular Gupshup "not configured" error if env is also unset.
- **Consequences**:
  - Zero-disruption rollout — adapters that don't care about ctx (Meta) ignore it; ones that do (Gupshup) get cleaner per-tenant credentials. Existing tenants with no `ProviderRoute` row are untouched.
  - 4 new unit tests cover ctx-preferred-over-env, partial-ctx fall-through, factory binding through the adapter, and malformed-JSON tolerance.
  - The factory pattern of "return a closure-bound adapter" leaves room for future per-tenant policy injection (rate-limit budgets, trace metadata, retry hints) by extending `SendContext` without touching call sites.
  - **T-005e** (next): SuperAdmin route for `ProviderRoute` CRUD that encrypts `config` on write. Until that lands, per-tenant routes must be inserted manually.

---

## ADR-020 — SuperAdmin CRUD for `ProviderRoute` with encrypt-on-write + redact-on-read

- **Date**: 2026-05-19
- **Status**: Accepted (T-005 step 5 — T-005e). Completes the T-005 series.
- **Context**: ADR-019 introduced `SendContext` + per-tenant `ProviderRoute.config`, but the only way to write a row was a raw Postgres INSERT. That left two doors open: an operator could store plaintext credentials by mistake, and the audit trail captured nothing.
- **Decision**:
  - New SuperAdmin route group `/api/v1/admin/provider-routes` — list / create / patch / delete. Mounted behind `requireAuth` + `requireRole(SUPER_ADMIN)` + `requirePermission(PROVIDER_ROUTE_MANAGE)`. The new permission is added to `RolePermissions[SUPER_ADMIN]` automatically via `Object.values(Permissions)`.
  - **Encrypt on write**: the request body's `config` (a JSON object) is `JSON.stringify`d and passed through `tokenCrypto.encryptToken` before hitting Prisma. The DB column never holds plaintext credentials.
  - **Redact on read**: every list / create / patch response returns `configPreview` — keys present, values masked. Mask format: ≤4 chars → `•••`, 5–8 → `•••${last2}`, >8 → `${first3}•••${last4}`. The raw decrypted blob never leaves the service.
  - **Audit**: every mutation calls `logAudit` with `resource: "ProviderRoute"`. The audit payload includes `configKeys` (the JSON keys of the config blob) but explicitly never the values — even masked. Operators can answer "what shape of credential was stored when?" without leaking the credential.
  - **Conflict handling**: the `(tenantId, phoneNumberId)` unique constraint is surfaced as HTTP 409 before Prisma can throw P2002. `phoneNumberId === null` is the tenant's default route; one per tenant.
  - **Web UI**: `/provider-routes` (SuperAdmin only) — list with masked config previews, "+ New route" form (with a JSON textarea — the only place plaintext exists, in the browser session), toggle-active, delete with confirm. Nav entry added under the Platform group.
- **Consequences**:
  - 7 new service-level tests + the existing factory tests; 44/44 backend tests green.
  - Live smoke ran the full flow: create encrypts (`v1:IGzi0ffJp...` in DB), list returns mask `sk_•••2345`, duplicate POST → 409, non-admin → 403, delete → 200, audit log records both CREATE + DELETE with `configKeys: ["apiKey","appName","source"]` and no values.
  - **Rotation path is now obvious**: PATCH with a fresh `config` re-encrypts the blob (new DEK + IV per encrypt — verified by the random-per-call test from T-094). PATCH with `config: null` clears it; PATCH without the `config` key leaves the existing blob intact (the data object literally doesn't include the key, so Prisma generates no `UPDATE` clause for it).
  - **What's intentionally not in this commit**: an inline "reveal once" flow that returns the freshly-decrypted config to the SuperAdmin so they can verify the stored value. The blast radius of that surface (every load is a credential disclosure path) outweighs the operator convenience until we have a real demand for it. Today the operator copy-pastes from their BSP console at create-time and re-pastes if they need to rotate; the mask preview confirms the shape was stored.

---

## ADR-021 — Meta Embedded Signup: browser-side popup + server-side exchange

- **Date**: 2026-05-19
- **Status**: Accepted (T-004 — closes the manual-WABA-config debt)
- **Context**: The manual `/whatsapp-settings` form needs operators to copy a Meta access token by hand from Business Manager. That's a non-starter for non-technical customers and a credential-leak risk (the raw token sits in a textbox, in the browser DOM, in clipboard history). Embedded Signup is Meta's officially blessed flow: a popup that returns a short-lived code + the chosen WABA / phone-number / business ids, which the server exchanges for a long-lived access token without the browser ever touching the secret.
- **Decision**:
  - **Browser** loads the Facebook JS SDK lazily (only when the operator clicks "Connect with Meta") and calls `FB.login` with the Embedded Signup `config_id` from Meta's developer console. The popup posts a `WA_EMBEDDED_SIGNUP` `MessageEvent` (origin `https://www.facebook.com`) when the user finishes selecting the WABA + phone; the page joins that bundle with the `code` + `business_id` from the FB.login callback and POSTs to `/api/v1/whatsapp/embedded-signup`.
  - **Server** (`services/metaSignup.service.ts`) exchanges the code at `oauth/access_token` for a long-lived token, subscribes our app to the WABA via `POST /<waba_id>/subscribed_apps`, then encrypts the token with the existing `tokenCrypto.encryptToken` (the same envelope encryption from ADR-014) and writes it onto the `Tenant` row alongside `metaBusinessId` / `wabaId` / `wabaPhoneNumber`.
  - **Refuses to start** when `META_APP_ID` / `META_APP_SECRET` are unset or carry the `.env.example` placeholder values. Production never silently no-ops the OAuth step.
  - **Persist-on-subscribe-fail**: if the subscribe step fails after the exchange succeeds, the access token is still persisted so the operator only retries the subscribe step (`POST /config/sync` triggers a refresh; a follow-up task can expose the subscribe call as its own button). The alternative — leaving the tenant un-credentialed — would force a full Embedded Signup re-run on Meta's UI.
  - **Audit log** captures `accessTokenPreview` (masked) + `webhookSubscribed`. The raw token never enters an `AuditLog.newValues` blob.
  - **Schema**: new `Tenant.metaBusinessId String?` — the parent Meta Business Manager id, useful for tenant identification + future business-profile reads. Other Embedded Signup fields reuse existing `Tenant.wabaId` / `wabaPhoneNumber` / `wabaAccessToken`.
- **Consequences**:
  - 5 new service tests cover happy path / unconfigured env / Meta OAuth error / subscribe-fail / unknown tenant. Combined with the existing 44, total is **49/49 green**.
  - The web button gracefully degrades when `NEXT_PUBLIC_META_APP_ID` + `NEXT_PUBLIC_META_EMBEDDED_SIGNUP_CONFIG_ID` aren't set — the manual form stays as the fallback path.
  - The token lives encrypted at rest exactly as ADR-014 specified, so this ADR doesn't add new crypto surface area; it just adds a more convenient way to get the token in.
  - **Future T-004 follow-ups** (intentionally deferred): (1) handling of Meta's `token_expires_at` so we proactively refresh long-lived tokens before they expire; (2) re-subscribe button on the WhatsApp settings page for the subscribe-fail case; (3) reading + persisting the business profile (display name, vertical, address) during onboarding.

---

## ADR-022 — WABA token expiry: warn, don't auto-refresh

- **Date**: 2026-05-20
- **Status**: Accepted; closes two of the three deferred T-004 follow-ups (expiry tracking + re-subscribe button).
- **Context**: Meta Embedded Signup mints tokens via `oauth/access_token`. By default these expire in 60 days; only System Users explicitly flagged "never-expires" come back with no `expires_in`. Meta deliberately does **not** expose a refresh endpoint for these tokens — there's no equivalent of `grant_type=refresh_token`. When a token expires, inbound messages stop arriving silently and the next outbound returns `OAuthException`. Customers lose hours-to-days of WhatsApp traffic before someone notices.
- **Decision**:
  - **Persist the expiry** at signup. `exchangeMetaCodeForToken` returns `{ accessToken, expiresAt }`; `expiresAt` is `now + expires_in*1000` when Meta sends one, otherwise null. New `Tenant.wabaTokenExpiresAt DateTime?` + `wabaTokenExpiryWarnedAt DateTime?` columns hold the stamp + warn cooldown.
  - **Warn, never auto-refresh.** No refresh endpoint exists, so the only safe move is to nudge the operator to re-run Embedded Signup. The `wabaTokenExpiry.service` worker scans daily (BullMQ scheduled, every 6h) for tokens within `WABA_TOKEN_EXPIRY_WARN_DAYS` (default 14). For each match not warned in the last 24h it (a) stamps `wabaLastSyncError` so `/whatsapp-settings` surfaces it, (b) emits `TOKEN_EXPIRING` outbound webhook with severity `warning` / `critical` / `expired`, (c) stamps `wabaTokenExpiryWarnedAt` so we don't re-warn every tick.
  - **Severity bands**: `>14d` → no warn; `4–14d` → `warning`; `≤3d` → `critical`; past expiry → `expired`. Same band drives the UI chip color (amber / red / dark-red) and the webhook severity field operators can route on.
  - **Recovery path is two-click**: the warn banner on `/whatsapp-settings` carries a "Re-subscribe webhook" button that POSTs `/api/v1/whatsapp/config/resubscribe` — calls `subscribeWabaToApp` again with the existing decrypted token. Useful when the subscribe step failed during onboarding but the token itself is still valid. For an actually-expired token, the operator clicks "Connect with Meta" instead, which mints a fresh one through the standard T-004 flow.
  - **TOKEN_EXPIRING is a real Prisma enum value** on `WebhookEvent`, not a string-only entry on the webhook union — that way tenants can `events: { has: "TOKEN_EXPIRING" }` against the schema.
- **Consequences**:
  - 4 new tests on `scanWabaTokenExpiry` cover the warn / critical / expired severity paths plus the no-op case. 53/53 backend tests green.
  - Never-expires tokens (no `expires_in` from Meta) write `wabaTokenExpiresAt = null` and the worker filters them out at the SQL level — zero work for tenants on permanent System User tokens.
  - The 24h warn cooldown prevents alert fatigue. If an operator dismisses the chip but doesn't reconnect, we'll re-warn tomorrow.
  - **Still deferred**: the third T-004 follow-up — sync the business profile (display name / vertical / address) from Meta during onboarding. That needs new Tenant columns and is a separate slice.

---

## ADR-023 — WhatsApp business profile: flat columns, auto-sync at onboarding, manual refresh endpoint

- **Date**: 2026-05-20
- **Status**: Accepted; closes the last T-004 follow-up.
- **Context**: After Embedded Signup completes we have the tenant's WABA + phone-number ids but nothing human-readable. The inbox header says "Phone +15551234567" instead of "Cutz & Bangs Coffee". Meta exposes two endpoints to fix this — `GET /<phone_number_id>/whatsapp_business_profile` returns the visible-to-customers profile (about, vertical, description, verified name, websites), and `GET /<waba_id>?fields=name,vertical` returns the WABA-level identity. We want both, and we want them inside the same request the operator just clicked through.
- **Decision**:
  - **Flat columns, not JSON blob.** Four new fields on `Tenant`: `wabaBusinessName`, `wabaBusinessVertical`, `wabaBusinessAbout`, `wabaBusinessProfileSyncedAt`. The inbox header, the analytics dashboard, and the future white-label preview all want to read these without parsing JSON. If Meta later adds new profile fields (address, websites) we'll add columns for the ones we actually display, not collect every field for show.
  - **Phone-number profile wins over WABA profile** for `name` (`verified_name` is what customers see) and `vertical`. WABA-level fields are the fallback when the phone-number profile is empty (common right after onboarding before the operator has filled it in).
  - **Auto-sync at the tail of `completeEmbeddedSignup`.** Fired as a `void`-discarded promise so a transient Meta hiccup doesn't undo the onboarding. The operator can refresh manually if the auto-fetch misses.
  - **Manual refresh endpoint**: `POST /api/v1/whatsapp/config/sync-profile` (`WABA_CONFIGURE` permission) re-runs the same sync logic. Audit-logged with `name` + `vertical` in `newValues` — never the raw token, which lives in `wabaAccessToken` and stays encrypted.
  - **UI surface**: `/whatsapp-settings` gets a "Business profile" sidebar card showing the synced name / vertical / about with a "Sync from Meta" button. The card sits above the existing "Quality Health" panel so connecting the WABA shows immediate human-readable confirmation.
- **Consequences**:
  - 4 new unit tests on `syncWhatsAppBusinessProfile` cover the verified-name-wins path, WABA-name-fallback path, not-connected refusal, and the Meta-error-surface case. 57/57 backend tests green.
  - The `business*` fields stay null for tenants that haven't connected via Embedded Signup or whose phone-number profile hasn't been populated in Meta Business Manager — the UI renders `—` placeholders, no broken layout.
  - We're not yet syncing address, email, or websites. When the white-label preview or the agent inbox header needs them, add columns and extend `fetchPhoneProfile`'s `fields=` query string — no schema migration needed beyond the column adds.
  - T-004 is now **complete-with-no-deferrals**. Future Meta-side enhancements (business hours, vertical taxonomy refresh) land as new ADRs.

---

## ADR-024 — AI flow nodes: typed helpers in `ai.service`, thin handlers in `flow/aiNodes.ts`

- **Date**: 2026-05-20
- **Status**: Accepted; partial implementation of blueprint §6.4 (T-050 first slice — `AI_CLASSIFY_INTENT`, `AI_SUMMARIZE`, `AI_EXTRACT_DATA`)
- **Context**: The flow builder shipped with a single `AI_RESPONSE` node that proxied `suggestReplies`. Customers want richer AI building blocks — intent routing for branching, conversation summarization for agent handoff, structured data extraction for booking flows. Inlining each model call inside its handler (the way Codex's first cut did) duplicates prompt engineering across files and makes the prompts un-testable in isolation.
- **Decision**:
  - **Typed helpers in `services/ai.service.ts`** own the prompts + output validation: `classifyIntent({tenantId, text, intents, context?}) → {intent, confidence, reasoning}`, `summarizeConversation({tenantId, messages, focus?}) → {summary, bullets[]}`, `extractStructuredData({tenantId, text, fields}) → Record<string, string|number|boolean|null>`. Each is a thin wrapper over the existing private `callLlmJson`, picks up wallet billing + `AiUsage` logging for free, and snaps model output back to a deterministic shape (intent → "unknown" when out of list, bullets capped at 7, values coerced or null).
  - **Thin handlers in `services/flow/aiNodes.ts`** unpack `node.config`, call the typed helper, write the result into `ctx.vars`, and pick `node.branches[<intent>] | node.branches.default | node.next` for routing. The `{{var.path}}` interpolation helper is shared so handlers stay one-liners.
  - **Variable splat for extracted data**: `AI_EXTRACT_DATA` writes both `aiExtracted` (the full object) AND `extracted_<field>` (one var per field) so downstream `CONDITION` nodes can branch on individual fields via `{{extracted_email}}` without writing JSON-path expressions.
  - **Intent snapping**: the classifier prompt instructs the model to use the literal "unknown" when nothing fits, AND the post-processing layer rejects any return value that isn't in the allowed list. Both layers must agree — defense in depth against prompt-injection attempts that name a non-existent label.
  - **Editor ergonomics**: `AI_EXTRACT_DATA.config.fields` accepts both `string[]` (shorthand for "extract the customer's X") and `Record<string,string>` (custom descriptions). The handler converts internally so the UI can stay simple.
  - **Default configs** for all 5 new node types ship in the editor's `addNodeOfType` switch — dragging a fresh `AI_CLASSIFY_INTENT` gives `{labels: ["pricing", "support", "booking"], context: ""}` instead of an empty object the operator has to fill in by hand.
- **Consequences**:
  - 9 new unit tests cover the helpers directly with the Anthropic SDK mocked: intent snap-to-unknown, in-list passthrough, empty-input short-circuit, intents-required validation, summary bullet capping + non-string filtering, value coercion (numbers stay numbers, nested objects → JSON string, nulls preserved), empty-text + empty-fields short-circuits. 71/71 backend tests green.
  - The 5 supporting handlers Codex shipped (`AI_TRANSLATE`, `AI_COMPLIANCE_CHECK`, `WAIT_FOR_REPLY`, `SWITCH`, `FILTER`) keep their existing inline implementations — they're either too simple to need typed helpers (translate / compliance) or have no AI surface at all (wait / switch / filter).
  - **Still deferred** from blueprint §6.4: `AI_RECOMMEND`, `AI_CHURN_PREDICT`, `AI_ROUTE_BEST_AGENT`. They each need real data inputs (purchase history, behavioral features, agent skill matrix) that we don't yet wire through the flow ctx — separate slices.

---

## ADR-025 — AI Agent Builder: persisted config first, runtime ships separately

- **Date**: 2026-05-23
- **Status**: Accepted; first slice of T-052 (blueprint §6 — AI Agent Builder)
- **Context**: T-051 shipped the Knowledge Base — tenants now have a place to put their FAQs, policies, and product copy. The next gap is letting tenants point a configurable AI agent at that knowledge so it can auto-handle the easy 80% of inbound conversations. The PDF blueprint sketches a single `AiAgent` entity (persona, model selection, knowledge scope, allowed tools, fallback behavior) plus a runtime that calls the LLM with KB grounding and dispatches tool calls. Shipping all of that in one commit hides bugs: the persistence model, the LLM call loop, and the tool-dispatch surface all have independent failure modes.
- **Decision**:
  - **Slice 1 = persistence only.** `AiAgent` Prisma model + `AiAgentStatus` (DRAFT / ACTIVE / DISABLED / ARCHIVED) + `AiAgentFallback` (ESCALATE_TO_HUMAN / SEND_TEMPLATE / SILENT) + service CRUD + `/api/v1/ai-agents` REST + `AI_AGENT_MANAGE` permission + `aiAgents` feature flag. **No runtime ships in this slice.** Tenants can configure agents from the API today; nothing reads those rows yet. Slice 2 wires the actual run loop into the flow runtime + inbound message handler.
  - **Provider + model allowlist enforced at write time.** `aiAgent.service.validateModelChoice` rejects unknown providers and rejects models that don't belong to the chosen provider's list. If a tenant PATCHes `provider: "anthropic"` against a record whose existing `model` is `gpt-4o-mini`, the service folds the existing model into the validation step and rejects the patch — we never persist a (provider, model) pair we can't actually call. This means slice 2's runtime doesn't have to defensively handle "valid row, unsupported combo".
  - **`knowledgeScope` is a JSON column, not a join table.** The shape is `{categories: string[], tags: string[], topK: number}`. A tenant typically has 1–4 agents, each scoped to a small slice of the KB — a join table would be a 1:N where N <= 30 and would cost an extra query on every retrieve. JSON keeps reads cheap; the trade-off is no referential integrity on category/tag values, but those are already free-form strings on `KnowledgeBaseEntry`.
  - **Lifecycle transitions are explicit and idempotent.** `publishAgent` (→ ACTIVE), `disableAgent` (→ DISABLED), `archiveAgent` (→ ARCHIVED, terminal). Re-publishing an ACTIVE agent or re-archiving an ARCHIVED one is a no-op return, not a 4xx — operators script these and we want re-runs to succeed. ARCHIVED is terminal: you can't publish or disable from it, mirroring how `KnowledgeBaseEntry` handles archived rows.
  - **Cross-field validation on fallback.** When `fallbackBehavior=SEND_TEMPLATE` the row must also carry a `fallbackTemplateId`. Checked at both `createAgent` and `updateAgent` (where the patch is merged against the existing row before the check). Runtime never has to handle a "fallback set, template missing" partial.
  - **Same permission gate as KB.** `AI_AGENT_MANAGE` joins `KNOWLEDGE_BASE_MANAGE` on the BUSINESS_ADMIN + TEAM_LEAD role lists; SUPER_ADMIN gets it automatically via `Object.values(Permissions)`. The thinking: anyone who can curate the KB should be able to configure the agent that consumes it.
- **Consequences**:
  - **15 new unit tests** in `aiAgent.service.test.ts` cover validation (bad provider / mismatched model / fallback-template guard), normalization (tag dedup, topK cap, tool allowlist), and lifecycle idempotence (publish-when-already-ACTIVE, archive-when-already-ARCHIVED, archived-blocks-publish). Total backend: **16 files, 92 tests green**.
  - The model is intentionally permissive on `persona` length (8k chars) — long instructions are how customers steer agent voice. We'll cap at the runtime layer if we see prompts blowing past the model's effective system-message budget; persisting the full string today keeps the door open for prompt-engineering UX (diff viewer, A/B test) without a column change.
  - **Slice 2 (next)**: `aiAgentRunner.service.ts` — takes a `{tenantId, agentId, conversation}` and returns `{reply, toolCalls?, escalated?}`. Wires `retrieveKnowledge` from T-051 in as the grounding step. Slice 3: an `AI_AGENT` flow node + an inbound-routing hook so unhandled DMs auto-dispatch to a tenant's default agent.
  - **Not yet built**: visual builder UI. The API surface is enough for Codex / hand-curated configs and unblocks slice 2 work in parallel.

---

## ADR-026 — AI Agent runtime: stateless `runAgent` returns a result, never sends a message

- **Date**: 2026-05-23
- **Status**: Accepted; second slice of T-052 (blueprint §6 — AI Agent Builder)
- **Context**: Slice 1 (ADR-025) shipped the configurable `AiAgent` row. The runtime needs to take that config + a live conversation and produce something the caller can act on. The obvious shortcut is to make `runAgent` _also_ send the WhatsApp reply, update the conversation, and dispatch tool calls — one function call, fully autonomous. That hides too much logic from the caller and entangles three different concerns (LLM call, side-effect dispatch, transport). When the inbound webhook handler eventually wraps this in slice 3, it needs to apply per-conversation rules (`autoReplyEnabled`, agent-on-call, business-hours gating) BEFORE deciding whether to send. The runtime can't make that call alone.
- **Decision**:
  - **`runAgent` is stateless: in = `{tenantId, agentId, conversation, context?}`, out = `{reply, toolCalls, citations, escalated, escalationBehavior, reason, modelUsed, providerUsed}`.** It does the LLM call, debits the wallet, and returns the result. It never touches `Message`, `Conversation`, the WhatsApp provider, or any tool side-effect. The flow node in slice 3 owns "now actually send this reply", the inbound handler owns "should we have called the agent at all", and a future test-drive UI can reuse the same function without setting up a real conversation.
  - **Tool calls are surfaced, not executed.** If the model returns `{"tool":"CREATE_LEAD","arguments":{...}}` and the tool key is in `agent.tools`, `runAgent` returns it as a structured `AgentToolCall`. Executing the lead creation is a separate concern — slice 3 will route tool calls to existing services (`leads.service.createLead`, `appointments.service.bookAppointment`, etc.) with the right permission checks. Keeping execution out of the runtime lets us version the tool surface without touching prompts.
  - **`AgentRunResult.reason` is a discriminated union so the caller doesn't have to inspect `reply === null` heuristically.** Values: `ok`, `fallback_no_active_agent`, `fallback_empty_user_message`, `fallback_no_llm_configured`, `fallback_llm_error`. The flow node + inbound handler branch on this to pick the right fallback (escalate to human, send template, stay silent).
  - **Provider routing falls back cross-vendor rather than 500-ing.** If an agent is configured `provider: "openai"` but only the Anthropic key is set, the runtime swaps to Anthropic and uses `claude-3-5-haiku-latest` (small + cheap, matches the spirit of "smaller side of OpenAI's lineup"). The swap is reflected in `result.providerUsed` and `result.modelUsed` so operators see what actually happened. The alternative — hard-failing — would make a single misconfigured env var take down agents that were working fine before, which is the opposite of graceful degradation.
  - **KB grounding loops categories.** When `knowledgeScope.categories` lists multiple categories (FAQ + POLICY + SERVICE), the runner calls `retrieveKnowledge` once per category with `perCat = ceil(topK / N)`, merges, re-sorts by score, and clamps to `topK`. Single-query multi-category would be more efficient at the SQL layer but the retrieval helper doesn't support it yet — and the loop is the simplest thing that keeps each category represented when one has dramatically more entries than the others. **KB failure is non-fatal**: a `retrieveKnowledge` throw is caught, logged, and the agent runs ungrounded rather than escalating, because "model answers from persona alone" is a strictly worse experience than "agent down".
  - **Wallet debit only on successful LLM response.** `assertCanAffordAi` runs BEFORE the LLM call (cheap pre-check; can throw 402). `aiUsage.create` + `debitAi` run AFTER on the happy path only. A model 503 means the operator pays $0, not the round-trip cost. The pre-check is critical because Anthropic still bills on attempted retries, and we don't want a tenant whose wallet is at $0.01 to rack up debt during a transient outage.
  - **Tool-JSON extraction is permissive.** Both Claude and GPT occasionally wrap JSON in markdown fences (` ```json ... ``` `). The extractor unwraps fenced blocks AND accepts a bare `{"tool":...}` response. Anything else falls through as plain text. If the model returns a tool the agent's allowlist doesn't include, we surface the raw JSON as text rather than silently swallowing — operators need to see the misbehavior to fix their persona.
- **Consequences**:
  - **15 new unit tests** in `aiAgentRunner.service.test.ts` cover the 404 path, all five `reason` codes, the cross-vendor provider fallback, KB-failure-non-fatal, tool-call extraction (allowlist match, allowlist mismatch, fenced JSON), the multi-category KB merge, and the wallet-debit-on-error guarantee. Total backend: **17 files, 107 tests green**.
  - The `POST /api/v1/ai-agents/:id/test` endpoint is the first consumer. It just calls `runAgent` and returns the structured result — letting an operator iterate on a persona without spawning real conversations. Wallet is debited exactly as if the run was real, so persona-tuning costs are visible.
  - **Slice 3 (next)**: an `AI_AGENT` flow node that takes `{agentId}` from `node.config` and uses `runAgent`, plus an inbound-routing fallback in `whatsappWebhook.service` that routes unhandled DMs to a tenant's default agent. Tool-call execution (CREATE_LEAD, BOOK_APPOINTMENT, ADD_TAG, TRANSFER_TO_HUMAN, SEND_TEMPLATE, LOOKUP_CONTACT, LOOKUP_ORDER) lands in the same slice as a dispatch table that maps the tool key to the existing service function.
  - **Not yet built**: streaming responses. WhatsApp messages aren't streamed anyway (a message is a single HTTP post), so this is fine for the current product. When/if we add a "preview as agent types" feature in the operator UI, the runner gains a `stream?: true` mode that yields chunks; the call sites in slice 3 stay on the non-streaming default.

---

## ADR-027 — AI Agent flow node + tool dispatch: wire-not-glue

- **Date**: 2026-05-23
- **Status**: Accepted; third slice of T-052 (blueprint §6 — AI Agent Builder)
- **Context**: Slice 2 (ADR-026) gave us `runAgent` — a stateless function that returns a structured result. To make agents actually do work in production, two pieces have to land: (a) something that lets operators invoke `runAgent` from inside a workflow, and (b) something that turns the runner's `toolCalls[]` into real CRM writes. The naive shape is one mega-node that does the LLM call AND sends the WhatsApp reply AND executes tools AND escalates — but that bundles four concerns whose failure modes belong to different operator decisions.
- **Decision**:
  - **AI_AGENT writes a variable; it does NOT send WhatsApp.** The node calls `runAgent`, writes `result.reply` to `aiAgentReply` (or a configurable var name), and routes. Operators wire `AI_AGENT → MESSAGE` to actually send the reply. This keeps the existing throttle / wallet / WABA-config / opt-out checks centralized in `MESSAGE` instead of duplicating that gauntlet inside the agent node. Two-node-chain is a tiny UX cost; the architectural cleanliness is worth it.
  - **Tools are dispatched inside the AI_AGENT node, not as a separate `EXECUTE_TOOL` node.** Tool calls are tightly coupled to the agent invocation (same conversation, same model context, same security boundary) — splitting them across nodes would make every flow that uses tools at least 3 nodes long, and would let operators forget to wire the dispatch. The trade-off: when a tool fails, the AI_AGENT trail captures `{tool, ok:false, error}` and the run _continues_ rather than failing. Tool failure ≠ flow failure. Operators who want to branch on tool success can read `aiAgentToolResults` from a downstream `CONDITION` node.
  - **Three branch outcomes, only one branch name.** The runner's five `reason` codes collapse to two operational outcomes:
    - **continue** (`reason: "ok"` or `"fallback_empty_user_message"`) → `node.next`. The "empty user message" case looks like an escalation but isn't actionable for the human — there's literally nothing to forward.
    - **escalate** (`reason: "fallback_no_active_agent"`, `"fallback_no_llm_configured"`, `"fallback_llm_error"`) → `node.branches.escalated` (or `node.branches.fallback` as a synonym) when set; falls back to `node.next` otherwise. Editor surfaces one branch ("escalated") to keep the visual graph readable; operators who need finer routing read `aiAgentReason` from a downstream `SWITCH` node.
  - **Tool dispatch lives in its own service.** `aiAgentTool.service.ts` is the registry. Each tool is a function `(ctx, args) → {ok, result?, error?}`; no throws into the caller. The registry pattern matches `flow/nodes.ts` — adding a new tool is a single function + a registry entry. Permission gate is defense-in-depth: the dispatcher independently verifies `ctx.allowedTools` before calling the impl, even though the runner already filtered. A custom caller (a future direct-dispatch endpoint, or a unit test) can't accidentally bypass the agent's allowlist.
  - **Model arg-name forgiveness.** `CREATE_LEAD` accepts both `description` (schema) and `notes` (training-data preference); `BOOK_APPOINTMENT` accepts both `scheduledAt` (schema) and `startAt` (model habit). The runtime normalizes — operators don't have to write the persona telling the model "use the exact arg name 'scheduledAt'". Cost is two `??` operators per tool; benefit is far fewer prompt-tweaking cycles.
  - **`LOOKUP_ORDER` returns a controlled not-implemented response.** There's no Order model in the schema yet (e-commerce integrations are a separate slice). Returning `{ok: true, result: {found: false, reason: "..."}}` lets the model gracefully tell the customer "I can't look up orders yet" instead of escalating. When Shopify/WooCommerce integration lands, the function body fills in, the tool key stays the same, and personas don't change.
  - **`SEND_TEMPLATE` resolves but doesn't send.** Reasoning: actually firing a WhatsApp template message means going through WABA config, send-throttle, wallet-billing, conversation upsert — all of which live in the existing `SEND_TEMPLATE` flow node. Duplicating that here would double the surface area and the chance for the two paths to drift. The dispatcher resolves the template (verifies it exists in the tenant, returns the template id), and the response note explicitly tells operators to wire `AI_AGENT → SEND_TEMPLATE` for the actual send.
- **Consequences**:
  - **27 new unit tests** (17 in `aiAgentTool.service.test.ts`, 10 in `aiAgentFlowNode.test.ts`) cover: allowlist defense-in-depth, schema-field mapping for each tool, tenant-scope refusal, conversation-build from prisma.message vs triggerText, all three branch outcomes, tool dispatch accumulation, tool failure surfacing in trail. Total backend: **19 files, 134 tests green** (+27).
  - **Editor work deferred to a follow-up commit**: the React Flow editor palette needs an `AI_AGENT` entry with sensible defaults (`{agentId: "", replyVar: "aiAgentReply"}`) + an agent picker that lists active agents from `/api/v1/ai-agents`. Out of scope for the runtime slice but trivial — half a file change in `FlowEditor.tsx`.
  - **Inbound-routing fallback** (originally also in slice 3 scope) deferred to slice 4 — it needs an `isDefault` flag on `AiAgent` and a tenant-level setting for "auto-reply when no flow triggers", both of which warrant their own ADR. The flow-node path shipped here is enough to start using agents in production: an operator just sets up a flow with a keyword trigger or an `EVENT: message_received` trigger and drops in an `AI_AGENT → MESSAGE` chain.

---

## ADR-028 — Inbound auto-reply: opt-in, one default per tenant, last-resort fallback

- **Date**: 2026-05-23
- **Status**: Accepted; fourth slice of T-052 (blueprint §6 — AI Agent Builder). Closes the "agent answers every inbound DM" loop.
- **Context**: Slices 1-3 let an operator configure an `AiAgent`, run it from a flow node, and dispatch tool calls. To make agents useful for tenants who _don't_ want to author flows, we need a default-on-inbound path: when a customer DMs the WhatsApp number and no keyword/event-triggered flow matches, an "always-on" agent should answer. The naive design is to attach the agent at the WhatsApp-config level (`Tenant.defaultAgentId`) — but that conflates "this agent is the default" with "this agent runs every inbound", and tenants need to be able to stage the rollout (configure the agent quietly, then flip the switch).
- **Decision**:
  - **Two independent toggles**, both required for auto-reply to fire:
    1. **`AiAgent.isDefault: Boolean`** — exactly one agent per tenant carries this flag. Service enforces the one-of invariant inside a `prisma.$transaction` that calls `updateMany({where: {tenantId, isDefault: true, id: {not: agentId}}, data: {isDefault: false}})` THEN `update({where: {id: agentId}, data: {isDefault: true}})`. Both writes in the same transaction means there's no observable window where two agents are default — concurrent writes serialize via the conflicting row's lock.
    2. **`Tenant.aiAgentAutoReply: Boolean`** — master switch. Default false; tenants opt in explicitly. Flipping this on without a default agent set is a deliberate no-op (the webhook checks both) so an operator can stage: set up the agent in DRAFT → publish to ACTIVE → mark default → flip auto-reply. Each step is reversible without breaking the others.
  - **Only ACTIVE agents can be marked default.** Marking a DRAFT/DISABLED/ARCHIVED agent as default would silently fail at the webhook (the inbound fallback path requires `status: "ACTIVE"`), and tenants would be confused why their "default" isn't answering. Refusing at write time forces the operator to publish first, which is the actual intent.
  - **Fallback is last-resort, not first-resort.** The trigger order is keyword flow → `message_received` flow → AI auto-reply. An operator who's authored explicit scripted flows keeps that exact UX; the AI is the "if nothing else, answer politely" net. The opposite order (AI first, flows as fallback) would make agent rollout terrifying — every existing flow would suddenly get pre-empted.
  - **`dispatchFlowTriggers` now returns the run count** so `dispatchInboundMessageFlows` can branch on "did anything actually fire". The previous fire-and-forget signature couldn't distinguish "we had no matching flows" from "we tried and they all errored", which would have let auto-reply double-fire on transient errors. Existing callers (`lead_created`, `tag_added`, `appointment_booked` triggers) ignore the return value — backwards compatible.
  - **Tool dispatch runs in the background during inbound auto-reply.** The customer's WhatsApp experience is "send message → get reply", which means the agent's text reply MUST land before the CREATE_LEAD round-trip completes. Tool calls fire via `void Promise.all(...)`, errors are logged, and the reply send proceeds. This is the only path where tools fire-and-forget — the `AI_AGENT` flow node still awaits each dispatch synchronously, because the flow author knows what they're doing.
  - **The inbound handler reuses the MESSAGE-node send gauntlet** (`canSendNow` throttle, `assertCanAffordMessage` wallet check, `decryptTokenIfNeeded`, `sendWhatsAppText`, `recordSend`, `debitMessage`, OUTBOUND Message row with `aiGenerated: true`). Duplicating ~40 lines is the lesser evil for now; the cleaner alternative (extract `sendOutboundText` helper) is a separate refactor that touches both call sites. Marked TODO; not blocking.
  - **`InboundAutoReplyResult.reason` is a 10-variant union** so the test surface and any future observability (Prometheus counter per reason) doesn't have to grep error strings. Variants: `ok_sent`, `skipped_autoreply_off`, `skipped_no_default_agent`, `skipped_contact_opted_out`, `skipped_no_waba`, `skipped_throttled`, `skipped_unfunded`, `skipped_token_decrypt_failed`, `skipped_agent_escalated`, `skipped_agent_empty_reply`, `send_failed`.
- **Consequences**:
  - **22 new unit tests** across `aiAgentInbound.service.test.ts` (12 — every reason code + tool-dispatch + conversation synthesis), `aiAgent.service.test.ts` extension (7 — setDefault transactional demote, idempotence, ACTIVE-only refusal, clearDefault, getDefaultAgent), and `flowTrigger.service.test.ts` extension (3 — keyword path doesn't trigger AI, event-trigger fires preempts AI, fall-through to AI when nothing matched). Total backend: **20 files, 156 tests green** (+22).
  - **New routes** on `/api/v1/ai-agents`: `GET/PATCH /settings` (tenant auto-reply toggle), `POST /:id/set-default`, `POST /:id/clear-default`. All audit-logged.
  - **The "skip reason" log line is gated behind `AI_AGENT_LOG_SKIPS=true`** since the most common case (auto-reply off) would otherwise spam logs at info on every inbound for every non-opted-in tenant. Operators flip the env var when debugging.
  - **T-052 is feature-complete for the API/runtime surface.** What remains is editor palette wiring for `AI_AGENT` and a small operator UI for "make agent default + flip auto-reply" — frontend work. The blueprint §6 AI Agent Builder line item now has end-to-end runtime coverage.

---

## ADR-029 — Compliance Firewall checks before WhatsApp sends

- **Date**: 2026-05-30
- **Status**: Accepted; first automation-first PDF module (T-080)
- **Context**: NexaFlow now sends WhatsApp content from multiple paths: campaigns, drip sequences, flow nodes, direct text replies, direct template sends, and AI-assisted replies. The automation-first roadmap calls for a Compliance Firewall that gives operators a fast safety layer before outbound sends without making hot chat paths slow or brittle. The platform already had opt-out and send-throttle gates; this adds content risk review.
- **Decision**:
  - **Persist every review as `ComplianceCheck`.** Rows are tenant-scoped and store `scope`, `refId`, content hash, verdict, score, violations, rewrite, mode, created-by user, and override metadata. This gives operators an audit trail for both automated worker decisions and manual checks from `/compliance`.
  - **Default mode is `ASSISTED`.** `MANUAL` records verdicts without blocking, `ASSISTED` allows `PASS`, pauses/requires override for `REVIEW`, and hard-blocks `BLOCK`; `AUTOPILOT` allows only `PASS`. The mode is stored sparsely in `Tenant.complianceMode` JSON, with optional per-scope overrides.
  - **Heuristics always run first.** The deterministic pass checks hard policy phrases, aggressive urgency, public short links, all-caps density, currency storms, and punctuation spikes. Optional AI review can raise the risk score or supply a rewrite, but a missing/failed LLM falls back to the heuristic verdict and records that in `reasoning`.
  - **Cache by tenant + scope + content hash for 24 hours.** Re-running the same content should not re-bill the LLM. When the caller changes `refId` or mode, the service clones the cached verdict into a new row so the audit trail still points at the current entity.
  - **Workers may use AI; hot HTTP send paths stay heuristic-only.** Campaign and drip background sends can afford the extra review latency and use the AI reviewer. Conversation replies, direct text sends, campaign creation previews, drip creation previews, and direct template sends use heuristic-only checks so agents and admins do not wait on an LLM in the request path.
  - **Direct template sends must resolve a local template row.** Sending a Meta template by name without a local `WhatsAppTemplate.bodyText` would bypass content review. The `/whatsapp/send-template` route now requires the local template and checks that body before billing, throttle, WABA, or message creation.
  - **Override is narrow.** Only `REVIEW` verdicts in `ASSISTED` mode can be overridden, and the route requires `COMPLIANCE_REVIEW` plus a reason. `BLOCK` remains a hard stop.
- **Consequences**:
  - New UI surface: `/compliance` with mode selector, manual checker, recent checks table, rewrite/reasoning display, and REVIEW override.
  - New enforcement points: campaign worker pauses/fails before the first send, drip worker fails enrollment before the step send, reply/direct text routes return 409 and do not call WhatsApp, direct template sends require a local checked template.
  - Feature flag `complianceFirewall` and permission `COMPLIANCE_REVIEW` gate the module. Business admins and team leads can review/override; agents can trigger reply checks but cannot override.
  - Follow-up: add route-level integration tests once the Express test harness is expanded. Core service behavior is covered by unit tests and the full API test suite.

## ADR-030 — Partner AI sales tools: generate-then-approve, never auto-persist, deterministic fallback

- **Date**: 2026-05-30
- **Status**: Accepted; PRD-v2 §6 Sprint 3 slices 3–4 (AI Demo Builder + AI Proposal Generator)
- **Context**: The automation-first roadmap adds two partner-facing AI tools that turn a one-line prospect brief into something sellable: the **Demo Builder** (brief → a tailored demo workspace: contacts, templates, campaign, AI agent persona) and the **Proposal Generator** (brief → a structured sales proposal: exec summary, pain points, recommended plan + pricing, ROI, timeline). Both are tempting to build as one-shot "brief in, provisioned artifact out" calls. That couples an LLM — which is non-deterministic and occasionally unavailable — directly to irreversible writes (a live tenant, a saved proposal) and gives the partner no chance to review what the model produced before it becomes real.
- **Decision**:
  - **Two-step generate-then-approve.** Generation endpoints (`POST /partner/demo/blueprint`, `POST /partner/proposals/generate`) are pure: they call the LLM, sanitize, and return JSON. They never touch the DB. A separate approve step (`POST /partner/demo/create-with-blueprint`, `POST /partner/proposals`) takes the partner-reviewed payload and persists/provisions. The partner is always the gate between the model and any irreversible action.
  - **The AI output shape _is_ the persisted input shape.** `generateDemoBlueprint` returns the exact `DemoSeedPlan` that `createDemoTenant({ seedPlan })` already accepts; `generateProposalDraft` returns the `GeneratedProposal` that `createProposal` accepts. No translation layer, and the partner can hand-edit any field client-side before approving.
  - **Deterministic fallback, never an empty state.** Every generator has an industry-aware fallback used when the LLM throws or the platform has no Anthropic key. The result is tagged `source: "ai" | "fallback"` so the UI and audit log can tell them apart. An AI response that comes back empty is treated as a failure and swapped for the fallback.
  - **Billed to the partner tenant.** Both generators bill through the existing `runTenantLlmJson` plumbing (`assertCanAffordAi` + `debitAi`) against the partner tenant — the partner is the consumer of the tool, not the (not-yet-existent) prospect.
  - **Server-side validation before any write.** Routes validate the approved payload with Zod (length caps, enum guards, E.164-ish phone limits) independently of what the model claimed, so a hand-edited or replayed blueprint can't smuggle oversized or malformed data into a tenant.
  - **Proposal lifecycle is guarded.** `Proposal.status` moves DRAFT → SENT → ACCEPTED/DECLINED; the service rejects illegal regressions (e.g. ACCEPTED → DRAFT) while allowing ACCEPTED ↔ DECLINED correction, and stamps `sentAt` once on first SEND. `shareToken` is reserved on the row for a future public read-only view — no unauthenticated route is exposed in this slice.
- **Consequences**:
  - New endpoints under `/api/v1/partner/demo` (blueprint, create-with-blueprint) and `/api/v1/partner/proposals` (generate, create, list, get, status). All gated by `CLIENT_CREATE` + a partner-role assertion.
  - New `Proposal` model + `ProposalStatus` enum + migration `20260530190000_proposal`; new audit actions `PROPOSAL_GENERATED` / `PROPOSAL_CREATED` / `PROPOSAL_STATUS_CHANGED`.
  - Unit tests cover the proposal fallback paths and the status-transition guard; the demo blueprint reuses the existing demo provisioning test surface.
  - Follow-up: a public `/p/:shareToken` proposal view and a "send proposal over WhatsApp" action are deferred to a later slice (both expand a proposal's audience and need their own explicit-consent + branding handling).

## ADR-031 — Retention Engine: score from Contact-row signals, not per-contact message fan-out

- **Date**: 2026-05-30
- **Status**: Accepted; PRD-v2 §7 Sprint 4 slice 1 (customer AI Retention Engine)
- **Context**: The customer-facing automation layer needs a retention/win-back engine that tells a business _which of their contacts are slipping away_ and what to do about it. The accurate-but-naive design scores each contact by querying their message history (last inbound, reply cadence, conversation recency). For a tenant with tens of thousands of contacts that's tens of thousands of aggregate queries per scan — the scan would either hammer the DB or never finish. The CustomerHealthScore engine (ADR-adjacent, Sprint 3) sidesteps this at the _tenant_ level by reading a handful of counts; the retention engine operates at the _contact_ level where fan-out is the dominant cost.
- **Decision**:
  - **Score from cheap Contact-row signals only.** `Contact.lastInteractionAt`, `optedOut`, `lifecycleStage`, and `aiScore` are already maintained by the inbound/CRM pipelines. The whole scan is a single `findMany` per tenant — no per-contact message queries — so it scales to large books. The trade-off (no fine-grained reply-cadence signal) is acceptable for a tiering engine and revisited only if accuracy demands it.
  - **Deterministic, explainable tiers.** Recency windows map to ACTIVE (≤14d) / COOLING (≤30d) / DORMANT (≤90d) / LOST (>90d); opt-out is terminal LOST with score 0 regardless of recency. The 0-100 score is a weighted composite (recency 0.6, lifecycle 0.25, intent 0.15) with a per-signal `factors` breakdown persisted on each row so the customer sees _why_ a contact landed where it did.
  - **Pure scoring function, isolated and unit-tested.** `scoreContact(contact, now)` is exported and side-effect-free; the persistence/scan/serve layers wrap it. Tests pin the tier boundaries, the opt-out floor, the null-`lastInteractionAt` fallback to `createdAt`, and the lifecycle/intent weighting.
  - **Idempotent daily upsert.** One row per `(tenantId, contactId, dayKey)` UNIQUE so a repeated scan updates in place. Reads serve the latest persisted `dayKey`; `refresh=true` recomputes and persists on demand (the same pattern as the partner customer-health surface). Tier totals come from a `groupBy` over the full day so the tier filter never distorts the counts.
  - **Bounded scan worker.** A 6-hour `setInterval` worker scans the 25 most-recently-active BUSINESS tenants, ≤2000 contacts each, `unref`'d so it never holds the process open. Gated behind the new `retentionEngine` feature flag; the route requires `CONTACT_READ`.
- **Consequences**:
  - New `ContactRetentionScore` model + `RetentionTier` enum + migration `20260530200000_contact_retention`; new `retentionEngine` feature flag; `GET /api/v1/retention` (refresh + tier filter + summary) and a `/retention` customer page.
  - Slice 2 layers on top without schema churn: LLM-written win-back copy per DORMANT contact, and an autopilot action that auto-enrolls DORMANT contacts into a designated win-back `DripSequence` (the enrollment plumbing already exists).
  - Follow-up: if tier accuracy proves too coarse, add a periodic job that denormalizes reply-cadence onto the Contact row so the engine can read it without fan-out.

## ADR-032 — Retention autopilot: Manual/Assisted/Autopilot gate, enroll into existing drip, idempotent + opt-out-safe

- **Date**: 2026-05-30
- **Status**: Accepted; PRD-v2 §7 Sprint 4 slice 2 (win-back autopilot)
- **Context**: Slice 1 (ADR-031) tiers contacts but takes no action. Slice 2 closes the loop: act on DORMANT contacts. The risky shortcut is to build a bespoke win-back sender that blasts messages directly. That duplicates the drip engine's scheduling/throttle/compliance path and — worse — lets an automation send WhatsApp messages to a customer's contacts with no human gate and no re-send protection. Sending on behalf of a business is exactly the kind of irreversible, audience-expanding action that needs an explicit opt-in and strong guardrails.
- **Decision**:
  - **Reuse the drip engine; never build a parallel sender.** Autopilot does one thing — it _enrolls_ DORMANT contacts into a partner-chosen `DripSequence` via the existing `enrollContact`. All actual sending, delay scheduling, throttle, and compliance checks stay in the one drip path that's already tested and audited. The retention engine decides _who_, the drip engine owns _how_.
  - **Manual / Assisted / Autopilot gate (the PRD-v2 cross-cutting toggle).** Stored on a per-tenant `RetentionConfig` row, default `MANUAL`. MANUAL = recommendations only, no enrollment. ASSISTED = the run surfaces a candidate count for operator approval but enrolls nothing. AUTOPILOT = candidates are enrolled, capped by `maxEnrollPerRun` (default 50, hard-capped at 500) so a first run on a large dormant book can't fan out thousands of sends.
  - **Idempotent and opt-out-safe by construction.** Candidates are filtered to non-opted-out contacts not already enrolled in the win-back sequence (any status), so a re-scan never re-spams someone who already went through win-back. `enrollContact` independently re-checks opt-out and ACTIVE-sequence status, so even a stale filter or race can't double-send. A non-ACTIVE win-back sequence short-circuits with a clear reason instead of failing per-contact.
  - **Config validated + audited.** `winbackSequenceId` is checked to belong to the tenant before persisting (no pointing at another tenant's drip) and is `SetNull` on sequence delete. Mode changes and real (non-dry-run) autopilot runs write audit rows. The route requires `DRIP_SEQUENCE_MANAGE` to change config or run; reads need `CONTACT_READ`.
  - **Worker self-gates.** The 6-hour retention scan calls `runRetentionAutopilot` per tenant after scoring; it cheaply no-ops unless the tenant is in AUTOPILOT with an ACTIVE sequence. An autopilot error is caught and never aborts the rest of the scan.
- **Consequences**:
  - New `RetentionConfig` model + `RetentionMode` enum + migration `20260530210000_retention_config`; routes `GET/PUT /api/v1/retention/config` and `POST /api/v1/retention/autopilot/run` (with `dryRun`).
  - 7 new unit tests cover the mode gate, the not-configured / not-ACTIVE short-circuits, opt-out + already-enrolled filtering, the enroll cap, and dry-run.
  - Follow-up: LLM-written win-back copy (a generate-then-approve preview like the proposal/demo tools) and per-contact "enroll now" from the retention table are the next adds; both reuse this config + the drip path.

## ADR-033 — LLM win-back copy: generate-only, opt-out is a hard 400, never auto-send

- **Date**: 2026-05-30
- **Status**: Accepted; PRD-v2 §7 Sprint 4 slice 3 (LLM win-back copy)
- **Context**: Slice 1 scored contacts and slice 2 enrolled them into a partner-chosen drip. Operators still need help with the _words_: the "what should I actually say to Priya who's been quiet 45 days?" problem. The tempting design is a one-click "draft and send" that runs the LLM, writes the message, and dispatches over WhatsApp. That couples a non-deterministic model directly to an irreversible outbound message to a customer's customer — exactly the move ADR-030 banned for partner sales tools, and the stakes are higher here because the _recipient_ is a third party who hasn't opted into AI-written outreach. The right shape is the same one that worked for proposals and demos: generate-then-approve.
- **Decision**:
  - **Generation-only endpoint, no send.** `POST /retention/winback-copy` returns a `{message, variants, source}` draft. The operator reviews, edits, and pastes into a template, campaign, or drip. There is no "send this now" option in this slice; if outreach is wanted, the existing drip auto-enroll (slice 2) handles delivery with all its compliance/throttle plumbing intact.
  - **Opt-out is a hard 400.** Even though the response is just text, drafting outreach to an opted-out contact normalizes a workflow where the next click sends. The service rejects with a 400 before the LLM is called, and the UI hides the suggest button on opted-out rows. Cheaper than the LLM, and the audit trail is cleaner.
  - **Same fallback pattern as ADR-030.** A deterministic, name-personalized fallback message is returned (tagged `source: "fallback"`) whenever the LLM errors, the platform has no API key, or the model returns nothing usable. The UI is never empty. When the LLM only returns `variants`, the first is promoted to `message` so the response shape stays consistent.
  - **Billed to the tenant.** Uses the existing `runTenantLlmJson` plumbing — `assertCanAffordAi` + `debitAi` against the customer tenant, recorded on `aiUsage`. Spend is capped, audited, and matched to the tenant whose customers benefit.
  - **Sanitized output, bounded prompt.** Message and each variant clamped to 1000 chars; up to 3 variants kept; empty strings filtered. System prompt forbids ALL-CAPS, fake urgency, and multi-emoji spam — guardrails the model can still violate, but the operator-review step is the real safety net.
  - **Surface only on at-risk rows.** The `/retention` table shows "✦ Suggest win-back copy" on COOLING / DORMANT / LOST rows (not ACTIVE) and not on opted-out rows. Result panel shows the message, alternates as a collapsed `<details>`, copy buttons, and a regenerate button. A "Generation only — nothing has been sent" footer keeps expectations clear.
- **Consequences**:
  - New service export `generateWinbackCopy` + `POST /api/v1/retention/winback-copy` route; gated by the existing `retentionEngine` feature flag and `CONTACT_READ`. No new schema, no migration, no audit action — text drafts aren't stored, only the `aiUsage` debit row is.
  - 6 new unit tests pin: AI happy path with variant sanitization, opt-out 400 with no LLM call, 404 cross-tenant scoping, LLM-throw fallback, empty-response fallback, variants-only promotion to `message`.
  - Follow-up: a "save as template" / "save as drip step" shortcut on the draft panel would close the loop without inventing a new sender; both are pure DB writes against existing tables.

## ADR-034 — White-label domain health: append-only samples + 3-strike escalation, never auto-heal

- **Date**: 2026-05-31
- **Status**: Accepted; PRD-v2 §5 Sprint 5 slice 1 (white-label automation)
- **Context**: Partner-owned white-label domains can drift between manual checks — a registrar tweak knocks the CNAME out, a Let's Encrypt cert lapses, or a CDN swap mangles SSL — and today the platform only re-verifies when an operator clicks "Verify domain". The tempting shortcut is one of (a) "check on every request", (b) "self-heal by re-issuing the cert / rewriting DNS", or (c) "alert on every single failing probe." (a) inflicts DNS work on the hot path and depends on a flaky network call; (b) gives the platform credentials and authority over the partner's registrar, which we don't and shouldn't have; (c) drowns the SuperAdmin queue with single-tick blips from DNS caches or transient network failures.
- **Decision**:
  - **Append-only `DomainHealthSample` ledger.** Each scan tick writes one row per domain with `outcome` (OK / DNS_DRIFT / SSL_FAILED / UNREACHABLE), the three booleans (cname/txt/ssl), a latency, and a short error. The `Domain` row is updated in-place for its authoritative state; samples drive trend display and the escalation streak. Old samples are pruned to a 14-day window.
  - **Scoped to "should-be-healthy" domains only.** The scan picks `LIVE / SSL_ACTIVE / TXT_VERIFIED / SSL_PENDING`. Domains still in `PENDING_DNS` / `DNS_FOUND` are skipped — they haven't reached the verified bar yet and the operator owns that onboarding flow. The monitor isn't an onboarding tool.
  - **3-consecutive-fails escalation, with SSL as the exception.** DNS_DRIFT and UNREACHABLE need 3 consecutive non-OK samples (>= 12 hours of sustained drift at the 6h cadence) before a PlatformActionItem opens — protects the triage queue from registrar-cache blips and transient network failures. SSL_FAILED escalates on the first observation because a cert outage is immediately customer-visible and the operator needs to act now, not in 12 hours.
  - **Deterministic, no LLM.** Domain health is a binary functional question — the cert is valid or it isn't, the CNAME resolves or it doesn't. Adding an LLM here would just add latency and cost without changing the operator's decision.
  - **Never auto-heal.** No code path re-issues a cert, rewrites DNS, suspends a tenant, or pages the partner. The drift is surfaced as a `DOMAIN_HEALTH_DEGRADED` PlatformActionItem (HIGH severity), the Domain row's `lastError` is updated, and the partner / SuperAdmin acts. The platform doesn't own the partner's registrar or DNS provider, so taking write actions there is out of scope.
  - **Scoped read endpoints.** `GET /partner/domains/health` lists the partner's own domains with recent samples + current failing streak. `POST /partner/domains/health/refresh` runs one scan tick on demand so a partner who just fixed a registrar record doesn't wait 6 hours for the next pass. Both gated by `CLIENT_CREATE` + the partner-tenant role check (same as the rest of the partner surface).
  - **`dedupeKey = code:domainId:dayKey`.** A sustained outage upserts the same PlatformActionItem instead of stacking duplicates; if a resolved item drifts again the next day, it re-opens.
- **Consequences**:
  - New `DomainHealthSample` model + `DomainHealthOutcome` enum + migration `20260530220000_domain_health`; new `PlatformActionCode.DOMAIN_HEALTH_DEGRADED` enum value (added via `DO $$ ALTER TYPE ... $$` so partial re-applies don't fail).
  - 6-hour scan worker wired into `index.ts` next to wallet-risk / platform-monitor / customer-health / retention; `unref`'d so it never holds the process open.
  - 8 unit tests on `decideEscalation` pin every transition: OK no-op, SSL fast-track, single/double drift no-op, 3-strike escalation, OK-breaks-streak, sustained 4+ strikes stays HIGH.
  - Follow-up: a partner-facing `/partner/domains` UI card that lists each domain's health, last sample, and a "refresh now" button reusing this endpoint; an LLM "what does this error mean / how do I fix it" hint over the deterministic `lastError` (generate-then-approve pattern from ADR-030/033).

## ADR-035 — Domain-error explainer: read-only LLM hint over a deterministic playbook fallback

- **Date**: 2026-05-31
- **Status**: Accepted; PRD-v2 §5 Sprint 5 slice 3 (white-label automation)
- **Context**: The Sprint 5 slice 1 monitor produces machine-friendly outcomes (`DNS_DRIFT`, `SSL_FAILED`, `UNREACHABLE`) and a short deterministic `lastError`. Partners (often non-technical) still ask "OK but what do I actually click?" The tempting design is an LLM that _fixes_ it — auto-trigger a registrar API call, re-issue a cert, suspend the affected tenant. That makes the LLM a decision-maker over partner infrastructure we don't own, and one model hallucination away from breaking a live customer portal. The cheap-but-empty alternative — just append generic copy like "contact your DNS provider" — doesn't justify the AI line on the bill.
- **Decision**:
  - **Generate-then-approve, read-only.** `explainDomainError` returns a `{summary, steps[]}` diagnosis. No write-back, no auto-heal, no audit row, no triggered side effect. The partner reads the steps and runs them themselves — same shape as ADR-030 (sales tools), ADR-033 (win-back copy).
  - **Deterministic per-outcome playbook fallback that does the real work.** Each `DomainHealthOutcome` has a hand-written `{summary, steps[]}` that quotes the partner's actual `cnameHost / cnameValue / txtHost / txtValue` verbatim. That playbook is what runs when no API key is configured, when the LLM errors, when it returns nothing usable, AND when the latest sample is OK or absent (so we don't waste AI credits explaining a healthy domain). The LLM is a polish layer over a usable deterministic answer.
  - **Tenant-scoped lookup on the route.** The Domain is loaded with `findFirst({ id, partnerTenantId })` — a partner can never call `/partner/domains/d_other/explain` and have it succeed, regardless of what tenantId is on the JWT. 404 otherwise. Same partner-scope pattern as the win-back copy endpoint (ADR-033).
  - **Strict system prompt: never invent record values.** The model is told to quote only the four exact strings provided (cnameHost, cnameValue, txtHost, txtValue). The route never sends the LLM other partners' DNS values, and the response is clamped (summary ≤400 chars, ≤8 steps × ≤500 chars each) so a bad model response can't drown the UI.
  - **Billed to the partner tenant.** Same `runTenantLlmJson` plumbing — `assertCanAffordAi` + `debitAi`. The partner pays for what they consume.
  - **Healthy-domain short-circuit before the LLM.** `if (!latest || outcome === OK) return fallback;` Prevents idle "Explain" clicks on a green row from burning AI credits, and prevents type-narrowing surprises from `outcome: DomainHealthOutcome | "UNKNOWN"`.
- **Consequences**:
  - New service export `explainDomainError` + `POST /api/v1/partner/domains/:domainId/explain`. No schema change — diagnoses aren't persisted, only the `aiUsage` debit row is. "✦ Explain this error" button appears only on rows with a non-zero failing streak and a non-OK last outcome.
  - 8 new unit tests pin: cross-partner 404 (verified by call args), no-samples fallback (no LLM call), OK-sample fallback (no LLM call), LLM happy path with empty-step sanitization, LLM-throw fallback to deterministic, empty-LLM-response fallback, partner-scope on the where clause, and DNS_DRIFT fallback embedding the exact cname/txt values.
  - Follow-up: extend to other auto-monitored failures (wallet risk, compliance violations) with the same generate-then-approve shape — each one already has a deterministic explanation surface to fall back on.

## ADR-036 — Webhook failure spike monitor: deterministic three-tier classifier + one auto-heal action (disable)

- **Date**: 2026-05-31
- **Status**: Accepted; PRD-v2 §9 Sprint 6 slice 1 (SaaS reliability — first self-heal)
- **Context**: `WEBHOOK_FAILURE_SPIKE` has been declared on the PlatformActionCode enum since Sprint 2 but had no signal source. Outbound webhooks to tenant endpoints accumulate failures silently — the dispatcher keeps trying, the tenant's endpoint stays dead, and AI credits + provider quota burn on retries until somebody notices. The tempting fix is one of (a) "ML model that predicts failure", (b) "send a Slack alert when any single failure happens", or (c) "delete dead webhooks." (a) is overkill — failure-rate windows are unambiguous; (b) drowns SuperAdmins in noise from transient blips; (c) loses the partner's configuration and means they have to re-set everything up after fixing their endpoint.
- **Decision**:
  - **Pure classifier, three deterministic tiers.** `classifyWebhookHealth({ total, failures })` is the only piece of logic. Below the 10-event volume gate it returns null — too small a sample to act on. 50%+ failure rate → HIGH. 80%+ → URGENT. 95%+ on ≥20 events → URGENT _and_ auto-disable. No LLM, no fancy windowing — a 24h rolling count is the signal, full stop.
  - **One auto-heal action, and it's reversible: flip `Webhook.isActive=false`.** The dispatcher already gates on `isActive`, so flipping the bit stops retries immediately and costs nothing. The Webhook row stays — partner can re-enable manually after fixing their endpoint, and all their config (URL, events, secret, retry settings) is intact. Auto-disable runs once: if a webhook is already inactive, the scan skips the write so we don't churn `updatedAt` every 6 hours.
  - **Volume gate before rate gate.** The auto-disable specifically requires `total >= 20` so a webhook with 5 fast failures during a brief outage doesn't get disabled. Standard HIGH/URGENT items still raise at 10+ events so operators can investigate flaky endpoints before they cross the catastrophic threshold.
  - **Two `groupBy` queries + one resolve.** `WebhookLog` has no `tenantId` column, so we group by `webhookId` for totals and failures separately, then resolve `{ tenantId, url, isActive }` in a single `findMany` keyed by the candidate ids. Bounded fan-out: only webhooks crossing a threshold trigger the resolve query. Failure detection includes `statusCode >= 400`, `statusCode IS NULL` (dispatcher never got a response), and `error IS NOT NULL` — every failure mode the dispatcher records.
  - **One PlatformActionItem per webhook per day.** `dedupeKey = WEBHOOK_FAILURE_SPIKE:webhookId:dayKey` upserts the same row across scans so a sustained outage doesn't stack duplicates. The `context` carries `{webhookUrl, failureRate, failures, total, autoDisabled}` so an operator gets full context in one click.
  - **Per-gatherer try/catch.** Same pattern as wallet/compliance/provider: a flaky webhook scan can't kill the rest of `runDailyScan`. Failure surfaces in logs; the count just doesn't appear in this scan's output.
- **Consequences**:
  - New gatherer `gatherWebhookFailureSignals` + exported `classifyWebhookHealth` in `platformMonitor.service.ts`. `ScanResult.webhookItems` added; SuperAdmin refresh response shape extended; platform-monitor page TypeScript type updated to match.
  - 10 unit tests pin every transition: below-volume null, exactly-9 null, <50% null, 50%+ HIGH, 80%+ URGENT-not-disable, 95%+ at vol<20 URGENT-not-disable (volume gate enforced), 95%+ at vol≥20 URGENT+disable, 100% on 100 events URGENT+disable, 60%-on-100 HIGH not URGENT (rate gates everything), zero-failures null.
  - No schema change. The auto-disable mutation is the first true self-heal action in the platform; future slices (e.g. auto-cap a runaway AI burner) can follow the same pattern: do one thing, reversibly, and surface it loudly in the action item.
  - Follow-up: an LLM "explain this webhook failure" hint (ADR-035 pattern) over the `lastError` from the most recent failed `WebhookLog`; an `AI_USAGE_SPIKE` gatherer that uses the same three-tier shape against `AiUsage.costInCents` rolling sums.

## ADR-037 — AI usage spike monitor: 24h-vs-7d-baseline classifier, alert-only (no auto-throttle)

- **Date**: 2026-05-31
- **Status**: Accepted; PRD-v2 §9 Sprint 6 slice 2 (SaaS reliability — second monitor, deliberately no self-heal)
- **Context**: `AI_USAGE_SPIKE` joins `WEBHOOK_FAILURE_SPIKE` as a PlatformActionCode declared in Sprint 2 but never wired. AI spend is the platform's largest variable cost and the most likely runaway-bill vector (a misconfigured Flow, an infinite loop in an AI Agent, a bot scraping endpoints). The obvious twin to the webhook auto-disable in ADR-036 would be to auto-throttle AI for the tenant — but the cost/benefit doesn't line up the same way, and the design decision is _not_ to auto-act here.
- **Decision**:
  - **Alert-only, deliberately no auto-throttle.** Unlike webhook outages, an AI spend "spike" is often intentional: a campaign push, a partner running a bulk classification job, a new AI Agent going live. Auto-throttling would silently break Flows, AI Agents, and Campaign Autopilot — a much wider blast radius than a single webhook. The wallet's existing `assertCanAffordAi` (with `creditLimit` for postpaid) is the real circuit breaker for runaway cost. This monitor's job is to surface the anomaly to the operator, who decides.
  - **Unit-independent baseline: 24h spend ÷ 7-day rolling daily average.** The schema has two AI cost units (`Tenant.aiCreditsPerMonth` in "credits", `AiUsage.costInCents` in actual cents). Comparing across them is awkward and breaks for tenants without a budget configured. The own-history baseline sidesteps both problems: works for every tenant, naturally skips new tenants with no history, and adapts automatically as a tenant's normal usage grows.
  - **Pure three-tier classifier with an absolute floor.** `classifyAiUsageSpike({ spend24hCents, sevenDayAvgCents })`:
    - `spend24hCents < 500` (≈$5) → null. Don't escalate "I spent $0.50 on a 10x spike vs my $0.05/day baseline." Volume floor protects from noise on tiny tenants.
    - `sevenDayAvgCents <= 0` → null. No baseline, can't decide.
    - `multiplier >= 5` → URGENT.
    - `multiplier >= 3` → HIGH.
    - else → null.
  - **Two `groupBy` queries + one resolve.** Same shape as the webhook gatherer: groupBy by tenantId for 24h sum, groupBy for 7d sum, merge in memory, classify, resolve tenant names for only the candidates that crossed a threshold. The 7d window overlaps the 24h window deliberately — the average is over the longer span, so a sustained high day is still the spike even if it's pulling its own baseline up.
  - **Same dedupeKey pattern: per-tenant per-day.** `AI_USAGE_SPIKE:tenantId:dayKey`. One row per tenant per day; sustained burn upserts the same row across scans.
  - **Per-gatherer try/catch.** Same pattern as the rest: a flaky AI usage scan can't break the others.
- **Consequences**:
  - New gatherer `gatherAiUsageSpikeSignals` + exported `classifyAiUsageSpike` in `platformMonitor.service.ts`. `ScanResult.aiUsageItems` added; SuperAdmin refresh response shape extended; platform-monitor page TypeScript type updated to match.
  - 11 unit tests pin: below-floor null (even at 30x), no-baseline null, negative-baseline null (defensive), 2x null, exactly-3x HIGH, between HIGH, exactly-5x URGENT, above-5x URGENT, floor-trumps-multiplier null, flat-spend null, 10x URGENT.
  - This establishes the **alert-only counterpart** to ADR-036's auto-disable. The platform now has two reliability monitors with clear different blast-radius rules: webhooks self-heal because the blast radius is one URL and the action is reversible; AI usage alerts because the blast radius is the tenant's whole AI surface and the action would be irreversible mid-burst.
  - Follow-up: a "compare to a 30-day baseline + per-feature breakdown" deeper-dive panel on the SuperAdmin platform-monitor page when an `AI_USAGE_SPIKE` item is clicked — pure read enrichment, no behavior change.

## ADR-038 — SuperAdmin platform-monitor LLM summary: prioritize across codes, never mutate items

- **Date**: 2026-05-31
- **Status**: Accepted; PRD-v2 §9 Sprint 6 slice 3 (SaaS reliability — LLM polish on the deterministic triage queue)
- **Context**: The platform-monitor page lists open `PlatformActionItem` rows grouped by severity, but a SuperAdmin staring at a queue of 50 mixed items still has to manually decide what to do first. The deterministic gatherers (wallet/compliance/provider/webhook/AI usage) are good at _flagging_ but bad at _grouping_ — e.g. three `WEBHOOK_FAILURE_SPIKE` items for the same tenant are really one customer-side outage. The tempting design is an LLM that _also acts_ — auto-resolves duplicates, auto-snoozes seemingly-fixed ones, auto-pings the owning partner. Bad: items have downstream effects (e.g. an auto-disabled webhook waiting on the partner to acknowledge), and a misread by the model would let a real outage drop out of the queue silently.
- **Decision**:
  - **Generate-only prioritization. No mutations, ever.** `runPlatformMonitorSummary` returns a `{headline, actions[], worstItems[], totals, byCode, source}` envelope. The SuperAdmin reads it and decides — no item is ack'd, resolved, or snoozed by the LLM call. Same shape and rationale as ADR-030 (partner sales tools), ADR-033 (win-back copy), ADR-035 (domain error explainer).
  - **Deterministic baseline always runs.** The totals, byCode counts, and severity-ranked worstItems are computed unconditionally from the open queue. The LLM reasons _over_ that — it doesn't replace the math. If the LLM is unavailable or returns empty, the fallback is "Triage: {item.title}" per worst-by-severity item, so a SuperAdmin always has a usable action list.
  - **Hard itemId validation.** Every `itemId` the model returns is filtered against the actual set of open items before being persisted in the response. A model hallucinating a "ghost_42" item id never leaks to the UI. Tested explicitly: when LLM returns `["real_1", "ghost_2", "fabricated_3"]`, the response carries only `["real_1"]`.
  - **Billed to the SuperAdmin's own tenant.** The route requires `req.tenantId` and routes to `runTenantLlmJson({ tenantId: req.tenantId, ... })` — the same `assertCanAffordAi` + `debitAi` plumbing every other LLM caller uses. SuperAdmin platform-level operations bill against the platform tenant's wallet; partners who carry their own platform pay their own bill.
  - **Worst-items budget capped at 10 in the prompt.** The model sees the 10 highest-severity items (and total counts/codes for the rest), so a 200-item queue doesn't blow the input window. Sorting is severity-asc first, then `createdAt` desc — pin URGENTs to the top, newest URGENT first.
  - **Actions capped at 3, headline at 22 words.** Same constraint as the AI Partner Assistant (ADR — implicit in `runPartnerAssistantSummary`). Three actions is the "what should I do right now" budget; a 10-item suggestion is just the list again.
- **Consequences**:
  - New service export `runPlatformMonitorSummary` + `POST /api/v1/admin/platform-monitor/summary` (SUPER_ADMIN only via the existing requireRole middleware). No schema change.
  - "✦ Daily summary" button on the SuperAdmin platform-monitor page renders a dismissable card with `{headline, ordered actions[], item-id chips, source tag}` and a "Prioritization only — nothing has been resolved or dismissed" footer.
  - 8 unit tests pin: empty-queue fallback (no LLM call), totals/byCode aggregation, LLM happy path with source: "ai", invented-itemId filtering, LLM-throw deterministic fallback, blank-headline-+-zero-actions fallback, severity-then-recency sort into worstItems, 3-action cap.
  - This is the third "generate-then-approve summary" the platform has now: partner-portfolio (customerHealth), customer-retention (already deterministic, slice 2's autopilot dispatches), and platform-triage (here). Same envelope, same fallback discipline.
  - Follow-up: schedule this summary to run nightly (BullMQ scheduled job) and PUSH it to the SuperAdmin's devices via `sendToTenant` — turns the summary from on-demand into a morning briefing. That's the next slice if the priority is incident response time.

## ADR-039 — Scheduled summary push: every 24h, but only push when there's URGENT or HIGH

- **Date**: 2026-05-31
- **Status**: Accepted; PRD-v2 §9 Sprint 6 slice 4 (the ADR-038 follow-up — scheduled morning briefing)
- **Context**: ADR-038 shipped the on-demand LLM summary. To get incident response time down, the SuperAdmin needs the briefing pushed to their phone without having to remember to log in and click the button. The naive design is "schedule the summary every 24h and push the result every time." On healthy days that becomes a daily empty notification that operators learn to ignore — exactly the failure mode the wallet-risk push and the customer-health push were designed to avoid (escalation-on-change, not daily-recap). The other tempting wrong shape is "push only when something _new_ lands" — but that fights with the existing per-gatherer dedupeKey logic that re-opens stale items on the next day. We want a calendar-paced briefing without the noise.
- **Decision**:
  - **Schedule the _build_ every 24h, but gate the _push_ on URGENT/HIGH presence.** The BullMQ scheduler fires `runScheduledPlatformSummary` once a day. Inside, the summary is built (cheap, reuses slice 3's `runPlatformMonitorSummary`) and the push only goes out when `totals.URGENT > 0 || totals.HIGH > 0`. On clean mornings the operator gets no notification — exactly right; the platform is healthy. On busy mornings they get one digest with the LLM-prioritized top-3 actions in the body.
  - **Pick the platform tenant deterministically.** `findPlatformTenantId` returns the oldest active DIRECT tenant. Stable across reboots, doesn't get confused by SuperAdmin impersonation of partners, works on multi-DIRECT test envs. If there's no DIRECT tenant at all, the job returns `{pushed:false, reason:"No active DIRECT tenant found."}` and the next 24h tick tries again.
  - **One BullMQ scheduler, second job name on the same worker.** The platform-monitor worker already runs the 6h scan; the summary scheduler slots in as a second `upsertJobScheduler` with name `"summary"` and `{ every: 24h }`. Adds zero new infrastructure — same queue, same Redis connection, same `trackWorker` lifecycle. The worker fn switches on `job.name` to dispatch to `runDailyScan` or `runScheduledPlatformSummary`. Both stop together on shutdown.
  - **Every failure mode returns the same shape, never throws.** No DIRECT tenant, summary build errors, FCM dispatcher throws — each path returns `{pushed:false, reason, ...}`. Tested explicitly: 8 cases including `findFirst` rejecting, `sendToTenant` rejecting, and the LLM-build path rejecting. A flaky FCM service account or a Redis-disconnected platform doesn't take down the scheduler.
  - **Push payload is operator-actionable in the lock-screen preview.** Title is `Daily ops summary: N urgent · M high`, body is the LLM headline (or fallback) clamped to 140 chars. `data` carries `{type: "PLATFORM_MONITOR_SUMMARY", urgentCount, highCount, totalOpen, source}` so the mobile app can deep-link to `/platform-monitor` on tap. Doesn't include any sensitive tenant data — operators can see counts on the lock screen, real triage happens in-app.
- **Consequences**:
  - New service exports `runScheduledPlatformSummary` + `findPlatformTenantId`; `PlatformMonitorJobData` union extended with `{ kind: "summary" }`. Second `upsertJobScheduler` added to `startPlatformMonitorWorker`. No schema change, no new queue, no new env var.
  - 8 unit tests pin: no-DIRECT-tenant skip, clean-queue skip, MEDIUM/LOW-only skip, single-URGENT push, only-HIGH push, push-dispatcher-throws graceful, summary-build-throws graceful, deterministic oldest-DIRECT selection. The push-payload title and `data.type` are asserted explicitly.
  - This closes the SuperAdmin morning-briefing loop: scoring (wallet risk, compliance, provider, webhook, AI usage, customer health, domain health, retention) → triage queue (platform-monitor items) → prioritization (slice 3 LLM summary) → push (this slice). The platform now self-narrates its own daily incident posture without an operator having to log in first.
  - Follow-up: a "Sent at" timestamp on the SuperAdmin's UI showing when the last scheduled push went out, with a "send me one now" button that triggers the same `runScheduledPlatformSummary` ad-hoc — useful for verifying FCM setup and after long quiet stretches.

## ADR-040 — Last-run view + manual trigger: read BullMQ's own state, don't invent a parallel one

- **Date**: 2026-05-31
- **Status**: Accepted; PRD-v2 §9 Sprint 6 slice 5 (the ADR-039 follow-up — operator verification)
- **Context**: ADR-039 ships the morning-briefing push but creates a new failure mode: a SuperAdmin who configures FCM for the first time, or returns from a long quiet stretch, has no way to tell whether "no push today" means "the platform is healthy" or "FCM is broken." They need both a _view_ (did the last scheduled run happen, and what did it do?) and a _trigger_ (can I force one now to verify the pipeline?). The wrong shape would be to add a new `LastScheduledRun` table or abuse the audit log — both create a parallel source of truth that can drift from what BullMQ actually did.
- **Decision**:
  - **BullMQ's completed-jobs storage IS the source of truth.** `getLastSummaryRun()` calls `queue.getJobs(["completed"], 0, 50)`, filters to `summary` jobs, and picks the freshest by `finishedOn`. The job's `returnvalue` is already the `ScheduledSummaryResult` the worker returned, so the UI gets the same shape whether it came from a scheduled tick or a manual trigger. No schema change, no parallel state to keep in sync.
  - **Manual trigger enqueues a job; it does not run inline.** `triggerSummaryNow()` calls `queue.add(...)` with `kind: "summary"`. The existing worker picks it up and runs `runScheduledPlatformSummary` exactly the same way the scheduler would. The result lands in completed jobs and surfaces via the next `/last-run` poll. Two payoffs: one code path produces all summary runs (no special "manual" branch), and the manual run is visible in BullMQ's UI/queue dashboards just like the scheduled ones.
  - **Idempotent within a 5-second window.** `jobId: summary-manual-${Math.floor(Date.now() / 5000)}` collapses double-taps to one job — the operator's accidental re-click can't burn two LLM calls. The bucket is short enough that a deliberate "I clicked it once, then again 10 seconds later" still produces two jobs.
  - **Read endpoint failures are non-fatal.** `getLastSummaryRun` catches and returns `null` on any Redis/queue error. The page just doesn't render the banner — the rest of the platform-monitor surface is independent.
  - **Audit only the manual trigger, not the read.** `POST /send-now` writes an audit row with `resource: "PlatformSummaryRun"`, `newValues: { trigger: "manual", jobId }`. The scheduled runs already log to BullMQ; auditing every 24h tick would just be noise. Operator-initiated actions get the audit row.
- **Consequences**:
  - New service exports `getLastSummaryRun` + `triggerSummaryNow`. Two new routes: `GET /api/v1/admin/platform-monitor/summary/last-run` (SUPER_ADMIN, audit-free read) and `POST .../send-now` (SUPER_ADMIN, audited).
  - UI: "Last scheduled push: 3h ago · Delivered · 2 urgent · 1 high" status line under the header on `/platform-monitor`, plus a "📲 Send me one now" button next to "✦ Daily summary" and "Refresh now". After clicking send-now, the page polls last-run once after 1.5s so the timestamp updates without a manual reload.
  - 9 unit tests on the queue inspection logic with a mocked queue: empty queue → null, no summary jobs in completed → null, freshest-by-finishedOn (not list order), skips jobs without `finishedOn`, queue-throws → null, ignores "scan" jobs even when newer, enqueue with bucketed jobId, double-tap dedup within 5s window, null jobId returned cleanly.
  - This is the platform's first instance of "lean on the queue's own state instead of mirroring it." The same shape applies to anywhere else we'd want to expose "when did X last run / let me run it now" — campaign dispatchers, wallet reconciliation, retention scan, etc.
  - **Applied to wallet reconciliation (Sprint 6 slice 6).** `getLastReconciliationRun` + `GET /api/v1/admin/wallet-reconciliation/last-run` use the identical shape: `queue.getJobs(["completed"])` → filter by job name → pick by `finishedOn` → return `returnvalue` as the typed summary. The wallet reconciliation worker was updated to _return_ its summary (previously `void`) so BullMQ now stores it on `Job.returnvalue`. The existing `POST /run` route stays inline since the operator-initiated run is synchronous-by-design (operator wants the result in the response, not a job id to poll); only the _scheduled_ run benefits from the queue-introspection view. No DB schema change, no new audit shape, 7 unit tests cover the same edge cases as the platform-monitor instance (empty queue, foreign jobs, still-running jobs, freshest-by-finishedOn, missing returnvalue, queue-throws, ignoring newer foreign jobs).
  - **Applied to domain health (Sprint 6 slice 7) — and the migration that enabled it.** The Sprint 5 slice 1 domain-health worker was originally a `setInterval` started from `index.ts`. That's correct for single-instance dev but wrong for the production deploy (Render scale-out, k8s): `setInterval` fires once per process, so under N replicas the scan fires N times every cadence, producing N times the writes and N times the LLM/registrar load. The slice does two things in one move: (a) migrate the worker to BullMQ — a new `DOMAIN_HEALTH` queue + `DomainHealthJobData` type, a `Worker` that returns the typed `{scanned, escalated}` summary, and a `upsertJobScheduler` that holds the 6-hour cadence in Redis so all replicas share one tick; (b) add `getLastDomainHealthScan()` + `GET /api/v1/partner/domains/health/last-run` for free off BullMQ's `Job.returnvalue`. Partner UI surfaces "Last scheduled scan: 4h ago · 32 domains scanned" under the page header, so a partner can distinguish "no drift today because all green" from "no drift today because the scheduler hasn't run since redeploy." 7 unit tests mirror the platform-monitor/wallet-reconciliation set. This is the first `setInterval → BullMQ` migration of three; customer health and retention scan are the same shape but are deferred until they're each demonstrably needed on a multi-instance deploy.

## ADR-041 — WhatsApp Template Builder + Broadcast: pure component model, dual status-sync, broadcast-as-campaign

- **Date**: 2026-06-16
- **Status**: Accepted; reference-parity WhatsApp Template builder + Create Broadcast.
- **Context**: The product needs a Meta-grade WhatsApp template composer (Marketing/Utility/Authentication with sub-types: Custom, Catalogue, Flows, Order Details, Carousel, OTP) and a Broadcast flow that sends an approved template to an uploaded number list — matching the reference design screen-for-screen. Two recurring risks: (a) Meta's component/JSON shape and authoring rules are fiddly and easy to get subtly wrong (variable numbering, examples, button limits), and (b) template approval status drifts out of sync with Meta after submission.
- **Decision**:
  - **All template-shape logic is pure + unit-tested in `whatsappTemplate.service.ts`.** Validators/normalizers (`validateTemplateButtons`, `validateCarousel`, `normalizeTemplateCategory/HeaderType/TemplateType/CatalogFormat`, `assertTemplateContentPolicy`), the Meta→row mapper (`mapMetaTemplate`), the row→Meta payload builder (`buildMetaTemplatePayload`, incl. `example` fields from stored `samples`), and `mapMetaTemplateStatus` are all DB-free so the rules are covered by ~27 vitest cases. Routes/wizard only orchestrate.
  - **Schema extends the existing `WhatsAppTemplate` rather than adding new models.** Added nullable `templateType`, `catalogFormat`, `headerType/headerMediaUrl`, `buttons` (Json), `carousel` (Json), `samples` (Json) — existing text-only rows stay valid. Migrations are hand-written (no local DB), validated via `prisma generate`.
  - **Meta authoring policy enforced locally on create** (`assertTemplateContentPolicy`): body required + not only-variables, variables sequential from `{{1}}` with no gaps and never adjacent, header TEXT ≤1 variable, footer no variables, name ≤512. Reject what Meta would reject, before the round-trip.
  - **Status sync is dual-path.** Primary: the `message_template_status_update` webhook (WABA-level, resolved by `entry.id`) updates status + reason in real time. Fallback: a 12h BullMQ sweep (`TEMPLATE_STATUS_SYNC` queue) re-pulls statuses for tenants still in SUBMITTED, so a missed webhook can't strand a template. Both reuse `syncTemplatesFromMeta` + `mapMetaTemplateStatus`.
  - **Broadcast is a `Campaign(type=BROADCAST)`, not a new model.** The CSV/pasted recipient numbers are the only new audience shape: `normalizeRecipientNumbers` (pure, tested) cleans/dedupes/E.164-filters them, the campaigns create route stamps `totalContacts`, and `resolveAudience` in the dispatcher yields synthetic `{phoneNumber}` recipients for raw numbers alongside the existing contactId/tag/filter paths.
- **Consequences**:
  - One service owns template correctness; the wizard (`/templates/create`) and Broadcast wizard (`/broadcast/create`) are thin clients. SuperAdmin oversight at `/tenants/:id` (read-only), `/templates` list with Category/Type/Search filters + Sync, `/broadcast` report.
  - Submitting/deleting a template round-trips to Meta (`POST`/`DELETE {wabaId}/message_templates`); both degrade with a clear 400 when the WABA isn't connected.
  - The "lean on the queue's own state" + "extend the shared model, don't fork it" patterns from ADR-040 carry through here.

## ADR-042 — WhatsApp Forms end-to-end: opaque flow_token, row-before-send, form submission ≠ chatbot reply

- **Date**: 2026-07-10
- **Status**: Accepted; completes the WhatsApp Forms (Meta WhatsApp Flows) feature — authoring/publish already shipped, this adds send + receive + chatbot integration.
- **Context**: WhatsApp Forms could author a form, compile it to Meta Flow JSON, and publish it to Meta, but there was no way to (a) send a published form to a customer as an interactive message, or (b) receive the submitted answers. The feature dead-ended after publish. Closing the loop touches the provider abstraction (a new interactive message type), the inbound webhook (a new `nfm_reply` shape), storage (correlating a submission back to its send), and the chatbot engine (a node that can send a form and optionally wait on it).
- **Decision**:
  - **`flow_token` is an opaque random token, not encoded identity.** `sendFormMessage` mints `crypto.randomBytes(24).toString("base64url")` and stores it on a `WhatsAppFormResponse` row. The token travels through the customer's device and back in `nfm_reply.response_json`, so it must leak nothing and be unguessable. Correlation is a single `findUnique({ flowToken })` followed by a **tenant check** (`row.tenantId === webhookResolvedTenantId`) — the token alone is never trusted for tenant scoping.
  - **The correlation row is created BEFORE the provider send.** A form submission can race back before the send call returns; creating the `WhatsAppFormResponse` (status `SENT`) first guarantees the webhook always finds a row to flip to `SUBMITTED`. If the provider send throws, the pending row is deleted so it can't linger as a phantom "awaiting submission."
  - **A form submission is NOT a chatbot reply.** `nfm_reply` is handled by a dedicated path (`handleFormSubmission`), never routed into the flow engine's keyword/`WAIT_FOR_REPLY` matching — `extractInboundReply` returns `flowReplyText: undefined` for it. This prevents a form answer from accidentally triggering keyword bots or resuming an unrelated wait. Choice answers arrive as data-source **indices** (`"1"`, `["0","2"]`) and are resolved back to option **labels** using the stored questions.
  - **Idempotency via a claiming update, layered on the existing message-id dedupe.** `handleFormSubmission` does `updateMany({ where: { id, status: "SENT" }, data: { status: "SUBMITTED", ... } })`; `count === 0` means a replay and is a no-op. The webhook's existing `Message.metaMessageId @unique` dedupe already blocks most replays; this is belt-and-braces at the row level.
  - **The `SEND_FORM` chatbot node reuses the engine's existing WAITING mechanism.** When `waitForSubmission` is set, the node returns `{ waitForReply: true, vars: { awaitingFormToken } }`; the engine parks the run `WAITING` on the node's own id (no engine change). `resumeFormWaitingRun` (called from the submission handler) does an atomic `WAITING→RUNNING` claim, injects `formSubmitted` + `formAnswers` (a label→value map for `{{formAnswers.Name}}` interpolation and CONDITION branching), and continues. `flowWait.service.ts`'s `type !== "WAIT_FOR_REPLY"` guard already prevents plain inbound text from resuming a `SEND_FORM` wait, so the two wait mechanisms don't collide.
- **Consequences**:
  - New `WhatsAppFormResponse` model (additive migration) + `FORM_SUBMITTED` added to the `WebhookEvent` enum and the realtime event union. New provider method `sendFlow` on the `WhatsAppProvider` interface (Meta adapter implements `interactive.type: "flow"`; Gupshup throws "route through Meta"). New services `whatsappFormSend.service.ts` + `whatsappFormResponse.service.ts`; new routes `POST /whatsapp-forms/:id/send`, `GET /whatsapp-forms/:id/responses`, `POST /conversations/:id/send-form`. Frontend: a Builder|Responses tab split on `/whatsapp-forms`, a composer "Form" button on the inbox, and a `SEND_FORM` node in the flow editor.
  - `whatsappFormSend.service.ts` inlines its own `getTenantWabaConfig` (rather than importing `conversationSend.service`) specifically so the flow engine's import graph — which reaches this module via the `SEND_FORM` node — doesn't pull in the compliance/omnichannel chain. This kept `engine.test.ts`'s `@nexaflow/db` mock valid.
  - No new env vars — reuses the tenant's existing WABA credentials. Without a connected WABA, publish still succeeds locally (`metaFlowId` stays null) and `/send` returns a clear 400; the UI shows a "connect the WhatsApp Business API to send" hint. Real send + real submission need a live WABA; the full inbound round-trip (nfm_reply → SUBMITTED → resolved answers → resume) is covered locally by 30 unit tests plus a simulated-webhook verification.

## ADR-043 — GMB automation, phase 1: shared location store, niche+tone caption catalog, brand kit with deferred rasterization

- **Date**: 2026-07-10
- **Status**: Accepted; GMB-first automation roadmap Phases A + B1 + B2 (of A → B1 → B2 → B3 → B4 → WhatsApp-automation). Connect/OAuth, multi-location import, 6h auto-sync, AI captions, generate-then-approve review replies, and AI keyword-finding already existed; this phase closes the "feels automatic" gaps.
- **Context**: The ask was to make GMB "all automatic" — one-click connect, niche-wise branded posts (logo header / phone footer / website / buttons / color combos), professional-vs-friendly tone, auto-drafted posts + replies, multi-location. Two hard Google constraints shape the design: (1) OAuth consent is mandatory — "automatic" means one-click, and `business.manage` is a restricted scope needing Google app verification (external dependency); (2) a GBP local post accepts only ONE image + ONE native CTA button, so logo/phone/website/extra-buttons/colors cannot be native post fields — they must be composited into the post image, which GBP requires to be a hosted raster (not SVG/data-URI).
- **Decision**:
  - **Multi-location selection is a `localStorage`-backed module store (`useGmbLocation` via `useSyncExternalStore`), not React context.** GMB sub-pages are flat top-level routes with no shared layout, so context wouldn't survive navigation. A module singleton keeps the header switcher and the page in sync _within_ a tab (plain per-component `useState` did not — the first attempt clobbered the persisted value on hydration), persists across navigation, and syncs across tabs via the `storage` event. The switcher reads the persisted value **live from localStorage** when auto-defaulting, because `useSyncExternalStore` reports `""` during hydration and a `[]`-effect would otherwise capture that stale value.
  - **Tone is unified to `professional | friendly` and made behaviorally real.** The old template treated professional/friendly identically (only "playful" changed output). `gmbNiche.ts` composes genuinely different copy per tone, and `normalizeTone` maps legacy values (warm→professional, playful→friendly) so old callers/routes keep working. The AI path gets `tone` + `niche` as prompt variables.
  - **Niche templates ship as an in-code catalog, not a super-admin DB table (yet).** `gmbNiche.ts` holds a curated 10-niche catalog (flavor clause + per-type default topics). This delivers niche-specific copy immediately and is fully unit-testable; a super-admin-editable `GmbPostTemplate` table (mirroring `AiPromptTemplate`) is a deliberate follow-up, not a blocker.
  - **Branded design is preview-first; rasterize+host is deferred.** New `BrandKit` model (one per tenant: logo/phone/website/primary+secondary colors) + `buildBrandedDesign` (pure spec) power a live client-side preview in the composer. The actual composited-image-to-Google step needs server-side rasterization + public hosting (S3/R2) — an infra choice left to a follow-up rather than built blind against placeholder storage creds. So today the branded design is visible and its spec is stored; delivery to GBP still uses the single native image/CTA.
- **Consequences**:
  - New `gmbNiche.ts`, `brandKit.service.ts` (+ `BrandKit` model/migration), `useGmbLocation` hook, `GmbLocationSwitcher` + `GmbBrandedPreview` components. New routes: `GET /gmb/posts/niches`, `GET|PUT /gmb/brand-kit`, `GET /gmb/brand-kit/palettes`. `postCaptionVariables` gains `niche`; the `gmb.post_caption` seed is rewritten to use niche+tone. `.env.example` documents the previously-undocumented Google OAuth env fallbacks; the OAuth button is now the primary connect CTA with manual-token behind an "Advanced" toggle.
  - Verified: 42 unit tests (niche/tone/brand-kit) + live API checks (niches catalog, tone-differentiated niche captions e.g. salon friendly vs professional, brand-kit save/normalize/persist) + location switcher persistence across pages in the browser. Not yet verified end-to-end: real Google posting (needs verified OAuth app), and the branded-image rasterization/hosting (deferred by decision).
  - **B3 (auto-draft → approve) shipped 2026-07-11.** New `GmbPostStatus.PENDING_APPROVAL` + `gmbAutopilot.service.ts`: `draftAutopilotPosts` fills an approval queue (weekly type cadence, niche/tone-aware, nothing published without approval), `approvePost` moves a pending/draft post to SCHEDULED/DRAFT (the existing publisher worker then sends scheduled ones), and `draftPendingReviewReplies` pre-drafts replies for un-answered reviews into `replyText` while keeping them `NEW` (approve = the existing `replyToReview`, which publishes to Google when connected). Routes: `POST /posts/autopilot`, `POST /posts/:id/approve`, `POST /reviews/auto-draft`. Frontend: an "Autopilot: draft a week of posts" button + Approve / Approve+schedule actions on the posts page, and an "Auto-draft replies" button on reputation. 7 autopilot unit tests + live-verified (batch draft → 3 PENDING_APPROVAL salon posts, approve → DRAFT/SCHEDULED, review auto-draft → 2 sentiment-matched drafts left NEW). The _scheduled cadence_ (a cron that calls the drafting services automatically, and drafting on `gmbAutoSync`) is the thin remaining layer on top of these tested services.
  - **B4 (citation NAP scanner + directory checklist) shipped 2026-07-11.** New pure `gmbCitationScan.ts` (`recommendedDirectories(niche)` — a base set every local business needs plus niche-specific directories; `buildCitationScan` — flags present listings whose NAP mismatches the canonical profile and lists recommended directories not yet tracked) + `scanCitations` in `gmbCitation.service.ts` (recomputes consistency, stamps `lastCheckedAt`). Routes: `GET /citations/recommended?niche=`, `POST /citations/scan`. Frontend: a "Scan citations" button on the citations page with a mismatches + get-listed-on result panel. 5 unit tests + live-verified (2 listings, correctly flagged the wrong-address "Sulekha" and excluded the matching "Justdial", listed the missing salon directories). There is no universal directory-submission API, so this is detection + a to-do checklist, NOT auto-submission (explicit scope choice). The **scheduled** rank tracking half of B4 folds into the deferred cadence-worker layer: `gmbGridRank.captureGridSnapshot` already exists (manual), and a cron over it needs `GOOGLE_PLACES_API_KEY` to run live.
  - **Scheduled autopilot worker shipped 2026-07-11** (the "auto-drafting on a timer" follow-up). New `GmbAutopilotConfig` (opt-in per tenant: enabled, businessName, niche, tone, postsPerRun, cadenceHours, autoDraftReplies, replyTone, lastRunAt) + `gmbAutopilotScheduler.service.ts`: pure `isAutopilotDue`, `sweepGmbAutopilot` (drafts posts + optional review replies for tenants whose cadence elapsed, stamps `lastRunAt`), config get/save, and a worker. Routes `GET|PUT /gmb/autopilot` + `POST /gmb/autopilot/run`; a schedule toggle card on the composer. 7 unit tests + live-verified (config save/persist across restart, run-now drafted 3 posts). **Correctness note:** it uses its OWN dedicated BullMQ queue (`GMB_AUTOPILOT`), NOT the `gmb-post-publisher` piggyback that `gmbAutoSync` uses — multiple competing `Worker`s on one queue mean a job is delivered to exactly one worker, so a piggybacked autopilot sweep job could be consumed by the post-publisher/auto-sync worker (whose processor ignores or mis-handles it) and silently skipped. The dedicated queue (mirroring `gmbReportScheduler`) is the correct pattern; the existing `gmbAutoSync` piggyback carries this latent race and should be migrated the same way.
  - **`gmbAutoSync` migrated off the piggyback queue 2026-07-11** — it now runs on its own dedicated `GMB_AUTO_SYNC` queue (same fix as the autopilot worker), removing the latent competing-consumer race where an auto-sync job could be swallowed by the post-publisher worker. Startup also removes the old `gmb-auto-sync` scheduler from the shared `gmb-post-publisher` queue so a redeploy doesn't leave it firing. Full suite green (1964/1964).
  - **Branded-image rasterization + public hosting shipped 2026-07-11.** The existing publish worker now reconstructs the current tenant BrandKit, renders a fixed 720×720 PNG through `sharp`, uploads it to a stable content-hash key through the S3-compatible API (AWS S3 or Cloudflare R2), stores the public URL in `GmbPost.mediaUrl`, and supplies exactly one image to Google's LocalPost request. Existing media is preserved and retries reuse the stored URL. Tenant logo downloads are HTTPS-only, SSRF/redirect checked, byte/pixel limited, and normalized before composition. S3/R2 public delivery uses `S3_PUBLIC_BASE_URL` rather than an expiring presigned URL. Because Google discourages phone numbers in post content, the phone footer is opt-in (`GMB_BRANDED_IMAGE_INCLUDE_PHONE=true`); the default uses the native CALL action, which is now emitted correctly without a URL. No schema migration was needed.
  - Follow-ups (queued): scheduled rank capture on a cadence (same worker shape, needs `GOOGLE_PLACES_API_KEY`) and the super-admin `GmbPostTemplate` table.

## ADR-044 — WhatsApp automation: 24-hour broadcast auto-retry + saved-group broadcast targeting

- **Date**: 2026-07-11
- **Status**: Accepted; Phase C of the GMB-first roadmap (the WhatsApp-automation layer).
- **Context**: Two gaps in the broadcast pipeline. (1) `dispatchCampaign` counted failed sends but recorded nothing — a failed recipient was silently dropped, with no Message row and no retry. The ask was "failed broadcasts automatically re-schedule after 24 hours." (2) `ContactGroup` and saved `Segment` models existed but were never wired into `resolveAudience`, so a broadcast couldn't target a saved group; the route even accepted a `labels` audience field that the resolver ignored (dead).
- **Decision**:
  - **A failed send now records a FAILED `Message` row** (via a shared `recordCampaignMessage` helper that upserts the contact's conversation + writes the message, used for both SENT and FAILED). The FAILED row is the source of truth for _who_ to retry — no separate failed-recipient list to keep in sync. This mirrors the "lean on existing rows, don't fork state" pattern from ADR-040/041.
  - **The retry audience is "failed and never later succeeded."** `findFailedRecipients` reads the campaign's outbound messages, takes contacts with a FAILED row minus any with a SENT row (a first-pass success or a recovered retry), de-duped. So a recovered contact automatically drops out and is never re-sent.
  - **One automatic pass, scheduled +24h.** After dispatch, if `failed > 0 && retryCount < MAX_AUTO_RETRIES (1)`, the campaign's `nextRetryAt` is set to now+24h. A scan on the existing campaign worker tick finds `nextRetryAt <= now` and enqueues a `kind:"retry"` job (distinct BullMQ jobId from the initial dispatch); `retryCampaign` re-sends only the failed recipients, records a SENT row on recovery, increments `retryCount`, and **always clears `nextRetryAt`** so it can't loop. Retry halts cleanly on throttle/wallet limits (same guards as dispatch). New `Campaign` columns: `failedCount`, `retryCount`, `nextRetryAt` (+ index) — additive migration.
  - **Group targeting unions `ContactGroup` members into the audience.** `resolveAudience` expands `audience.groupIds` → `ContactGroupMember.contactId`, unions with explicit `contactIds`, and applies the existing opted-out + WhatsApp-channel guards. `groupIds` is now accepted on the campaign create route.
  - **Contact auto-tagging is deliberately NOT re-implemented in automation-rules.** It already works via the flow `ADD_TAG` node (keyword → flow → tag). Duplicating it in the automation-rule engine (which today does conversation labels only) is a small follow-up, not built here to avoid two overlapping code paths.
- **Consequences**:
  - `campaign.service.ts`: `recordCampaignMessage`, `findFailedRecipients` (exported), `retryCampaign`, `enqueueCampaignRetry`, `scanDueRetries`; the worker scan tick now also enqueues due retries and the dispatch handler routes `kind:"retry"`. `CampaignJobData` gains an optional `kind:"retry"`. 5 campaign unit tests (incl. the failed-and-not-recovered de-dup and the distinct retry jobId). Real end-to-end retry needs a live WABA (with placeholder creds a campaign fails before the per-recipient loop), so the retry _audience + scheduling_ logic is covered by unit tests rather than a live broadcast.
  - Follow-ups: surface `failedCount`/`nextRetryAt`/retry outcome in the broadcast report UI; expose `groupIds` (and the saved lead-source `Segment`) in the broadcast audience picker; the automation-rule contact-tag action above.

## ADR-045 — Object storage (S3/R2) config is SuperAdmin-managed, mirroring GoogleOAuthConfig

- **Date**: 2026-07-11
- **Status**: Accepted. Makes branded-GMB-image hosting configurable from the admin panel instead of only env vars.
- **Context**: The branded-image rasterizer uploads to a public S3/R2 bucket, originally read only from env (`S3_BUCKET_NAME`, `S3_PUBLIC_BASE_URL`, `AWS_*`). A platform operator should be able to set/rotate these from the SuperAdmin UI without a redeploy, with the secret encrypted at rest — exactly like the existing `GoogleOAuthConfig`.
- **Decision**:
  - New single-row `ObjectStorageConfig` model (bucket, region, endpoint, publicBaseUrl, forcePathStyle, accessKeyId, `secretAccessKeyCipher` envelope-encrypted, `secretAccessKeyLast4`, enabled). `objectStorageConfig.service.ts` mirrors `googleOAuthConfig.service.ts`: encrypt on write, redact on read (last4 only), a sync in-memory cache primed at startup.
  - **Dependency-injected resolver, not a lib→prisma import.** `publicObjectStorage.ts` (a pure lib) exposes `setPublicObjectStorageResolver()`; the service registers `resolveObjectStorageConfig` (DB-cache-or-env) at boot. So every `putPublicObject()` prefers the DB config without the lib importing the DB layer. `PublicObjectStorageConfig` gained an optional `credentials` field so DB-supplied keys are passed explicitly to the `S3Client` (env path still uses the SDK default chain).
  - **Same validation as the env path**, applied to the DB row (`rowToUsableConfig`): HTTPS public URL, no creds/query/fragment, valid endpoint, non-empty bucket/accessKey/secret — else the row is treated as unusable and the resolver falls back to env. A `usable` flag surfaces this in the UI.
  - Route `GET|PUT /api/v1/admin/storage-config` gated `requireRole(SUPER_ADMIN)`, audits only enabled/hasSecret/usable (never the secret). Frontend `/storage-config` page + SuperAdmin nav link mirror the Google API Config page. `.env.example` re-labels the S3 vars as the fallback.
- **Consequences**:
  - 7 unit tests on the pure normalizer + `rowToUsableConfig` (mapping, R2 `region=auto`, disabled/incomplete → null, non-HTTPS/credentialed URL rejected, decrypt-failure → null). Live-verified: SuperAdmin save→persist→redact, `usable:true` when complete, non-SuperAdmin → 403. Full suite 1990/1990 green.
  - Real uploads still need real S3/R2 creds; with none set (DB disabled + placeholder env), branded-image posts to connected locations fail with the clear "storage not configured" error already recorded on the post. Same encrypt-at-rest + env-fallback pattern can host future channel media.

## ADR-046 — Automated compliance escalation ladder: enforce the reversible, confirm the severe

- **Date**: 2026-07-12
- **Status**: Accepted. Closes the long-open "suspension workflow (warn→throttle→block→suspend) + monitors" compliance gap (no prior T-ID; tracked now as T-014).
- **Context**: `compliance.service.ts` only did per-send checks. Nothing watched a tenant's _aggregate_ behaviour over time, so a number spamming its way toward a Meta ban, or a tenant whose template-rejection rate was spiking, escalated only when a human happened to notice. A banned WhatsApp number kills a tenant's business, so this is high-risk to leave manual — but _automatic suspension_ is itself dangerous: a false positive that auto-suspends a paying tenant is nearly as bad as the ban it prevents.
- **Decision**:
  - **A signal-weighted ladder, not a single threshold.** New `platformMonitor.service.ts` gatherers emit severity-tagged signals — template-rejection-rate (`classifyTemplateRejectionRate`), suspicious-bulk-send velocity (`classifyBulkSendVelocity`), per-tenant provider-route health (`classifyProviderRouteHealth`). `complianceEscalation.service.ts` `computeLadderStage()` (pure, 11 tests incl. a monotonic-escalation assertion) maps the mix of URGENT/HIGH/MEDIUM counts to `NONE|WARN|THROTTLE|BLOCK|SUSPEND`.
  - **The automation stops one rung short of the hardest-to-reverse action.** THROTTLE and BLOCK are applied automatically (`setTenantThrottleOverride` in Redis; `campaign.service.dispatchCampaign` refuses to dispatch at BLOCK/SUSPEND). But reaching the SUSPEND rung does **not** flip `Tenant.status` — it raises a `COMPLIANCE_ESCALATION_SUSPEND_PENDING` PlatformActionItem into the existing SuperAdmin triage queue and leaves the throttle in place. A human confirms via `POST /admin/compliance-escalations/:tenantId/confirm-suspend`. This is the same "confirm the severe, automate the reversible" line the codebase already draws for manual suspension.
  - **State lives in one `ComplianceEscalation` row per tenant** (stage, reason, signalCodes, `pendingSuspendConfirmation`, `autoManaged`, stageChangedAt/By), scanned every 15 min by a BullMQ worker. Manual `overrideStage`/`clearEscalation` set `autoManaged=false` so an operator decision isn't stomped by the next scan. Every transition writes an AuditLog (`COMPLIANCE_ESCALATION_*` actions).
- **Consequences**:
  - New: `ComplianceEscalation` model + `ComplianceEscalationStage` enum, `complianceEscalation.service.ts` (+worker), `compliance-escalations.routes.ts` (SuperAdmin), `setTenantThrottleOverride`/`getTenantThrottleOverride` on `sendThrottle.service.ts`, 4 new `PlatformActionCode`s. ~31 new tests across ladder + monitors + the dispatch gate.
  - The monitors reuse the `PlatformActionItem`/`upsertItem` dedupe pattern, so a persistent bad signal re-opens the same triage item rather than flooding the queue.

## ADR-047 — Wallet lifecycle automation: auto-suspend the dust, compensate the phantom charge

- **Date**: 2026-07-12
- **Status**: Accepted. Closes two untracked wallet gaps: auto-halt at zero balance, and compensating credits for accepted-then-failed sends.
- **Context**: (1) A PREPAID wallet at zero with no auto-recharge kept "working" — each send failed its own affordability check, but nothing suspended the wallet, so the tenant sat in a broken-but-active state indefinitely. (2) The billing hook debits on Meta _acceptance_; when Meta later hard-fails delivery via a status webhook, the tenant had paid for a message that never arrived, with no reversal.
- **Decision**:
  - **Grace-then-suspend, auto-reactivate on recovery.** `walletAlerts.service.scanZeroBalanceSuspensions()` stamps `Wallet.zeroBalanceSince` when a PREPAID balance first hits zero, auto-suspends after `WALLET_ZERO_BALANCE_SUSPEND_GRACE_HOURS` (default 72h) _only when auto-recharge is off_, and auto-reactivates the moment a top-up pushes the balance back over the low-balance threshold — clearing the stamp. Reactivation is applied in app code over a small pre-fetched set (Prisma can't compare two columns in a `where`). Runs on the existing wallet-alerts worker tick.
  - **Compensate the exact original amount, keyed distinctly.** `billing.compensateFailedMessage()` reads the original `MESSAGE_DEBIT`'s `amountCredits` and credits back _that_ value (not a freshly recomputed cost — pricing may have changed), as a `CREDIT_REVERSAL` with `referenceType:"MessageCompensation"` so it can never collide with the original debit's idempotency key nor double-fire. No-op when no original debit exists. Wired into the WhatsApp status webhook's FAILED transition.
- **Consequences**: `WALLET_AUTO_SUSPENDED`/`WALLET_AUTO_REACTIVATED` audit actions; `Wallet.zeroBalanceSince` column (additive). 9 new tests. Both actions are ledger-based and idempotent, per the wallet review checklist — no balance mutation without a paired transaction.

## ADR-048 — 360dialog / Twilio / Haptik adapters: honest capability, explicit confidence

- **Date**: 2026-07-12
- **Status**: Accepted. Three provider enum values that had no adapter behind them now have real send code.
- **Context**: `WhatsAppProviderKey` offered META/GUPSHUP/DIALOG_360/TWILIO/HAPTIK, but only the first two had adapters — selecting any of the other three silently did nothing. The provider-abstraction module is Claude-owned, so leaving selectable-but-dead options is an architectural drift.
- **Decision**:
  - **Meta-Cloud-compatible where the provider is, honest stubs where it isn't.** `dialog360.ts` implements all 10 `WhatsAppProvider` methods against 360dialog's `waba-v2` API (`D360-API-KEY` header). `twilio.ts` implements text/template/media for real (Basic auth, `whatsapp:+E164`, ContentSid+ContentVariables) but **throws a clear not-implemented on the interactive methods** rather than pretending — Twilio's interactive-message shape is different enough that a silent wrong-send would be worse than an explicit failure.
  - **Haptik is shipped but flagged lower-confidence in its own header comment** (configurable base URL/auth via `ctx.config` or env, default Bearer) — the public API surface is less well-documented, and the code says so rather than implying parity.
  - All three register in the factory `ADAPTERS` map; the `providerKeyToEnum` switch already had their cases.
- **Consequences**: 24 new adapter tests (mocked fetch). Real traffic still needs real per-provider creds via the `ProviderRoute.config` path (ADR-019). Interactive Twilio/Haptik sends surface a controlled error, not a fabricated success.

## ADR-049 — Provider health-based failover: opt-in, cached, fail-safe circuit breaker

- **Date**: 2026-07-13
- **Status**: Accepted. The consumer the Slice-1 telemetry comment always promised (provider smart-selection "Slice 2").
- **Context**: `providerRouter.service.ts` recorded a `ProviderHealthSample` per send but nothing consumed it — routing was 100% static via `ProviderRoute`. A tenant whose primary BSP was mid-outage kept sending into the failure until an operator manually re-routed. This touches the hot send path for every tenant, so the bar for "don't destabilise it" is high.
- **Decision**:
  - **A circuit breaker over the samples already recorded, not a new probe.** `providerCircuit.service.ts` exposes a pure `classifyCircuit()` (opens when failure-rate ≥ threshold over ≥ min samples in a short rolling window) and a cached, fail-safe `isCircuitOpen()`. The factory routes to a route's `fallbackProviderKey` when the primary's circuit is open.
  - **Three guardrails because it's the send path.** (1) _Opt-in per route_ — nullable `ProviderRoute.fallbackProviderKey`/`fallbackConfig`, so a tenant with no fallback configured never even consults the circuit; zero behaviour change on upgrade. (2) _Fail-safe_ — any circuit-check error resolves to "closed/use primary", so a telemetry problem can never _cause_ a failover. (3) _Cheap_ — the verdict is cached in-process with a short TTL (`PROVIDER_CIRCUIT_CACHE_TTL_MS`), so the common case is a Map lookup; each replica computing its own verdict is acceptable because a stale verdict costs at most one extra attempt, self-correcting. Recovery is time-decay: a short window empties once the primary stops failing, and "no recent samples" is treated as healthy (bias toward the operator's configured primary). Master kill-switch `PROVIDER_FAILOVER_ENABLED`.
  - **The fallback config is a first-class secret.** SuperAdmin CRUD encrypts/redacts `fallbackConfig` exactly like `config`, and rejects a fallback equal to the primary _before_ writing (never persist an invalid state then report an error).
- **Consequences**: `providerCircuit.service.ts` (+`classifyCircuit` unit tests), factory-failover tests, extended `providerRoute.service.ts`/route + 5 `PROVIDER_CIRCUIT_*`/`PROVIDER_FAILOVER_ENABLED` env vars. 30 new tests; live round-trip confirmed redaction + the self-ref 400. Natural follow-up: in-send retry (catch a live send failure and immediately re-attempt on the fallback) composes with, but is distinct from, this pre-emptive health-based selection.

## ADR-050 — In-send provider retry: retry only what provably never sent

- **Date**: 2026-07-20
- **Status**: Accepted. The follow-up ADR-049 named: failover for the send that is failing _right now_, not just the next one.
- **Context**: ADR-049's circuit breaker is pre-emptive — it reroutes future sends once a primary has _already_ accumulated failures. The send that trips it still fails, and so do all sends until the window fills. With a fallback provider already configured and credentialed, that first wave of failures is recoverable in-place.
- **Decision**:
  - **The retry set is defined by "the provider cannot have processed this", not by "5xx".** `whatsapp/retry.ts` exposes a pure, total `isRetryableSendError()` admitting exactly two HTTP statuses — **429** (rejected outright) and **503** (server declaring it cannot serve) — plus transport codes where the _connection was never established_ (`ECONNREFUSED`, `ENOTFOUND`, `EAI_AGAIN`, `ECONNRESET`, `EPIPE`, `EHOSTUNREACH`, `ENETUNREACH`, `UND_ERR_CONNECT_TIMEOUT`). Everything else — including every unrecognized error — returns false.
  - **502 is excluded, and that is the whole point.** _Every_ adapter in `providers/` throws `502` for "no message id returned", which fires **after** the provider returned HTTP ok and therefore after it accepted the message. A naive "5xx = retry" rule would double-send on exactly that path. 500 (may be partially processed), 504 (upstream may have acted; only the response was lost), and all read/response timeouts (the request was fully sent) are excluded for the same ambiguity. 4xx other than 429 is excluded because the fallback fails identically and it would hide a config error the operator must see.
  - **The asymmetry is the governing principle.** A failed send is recoverable — it surfaces to a caller that already has queue/retry semantics. A duplicate WhatsApp message reaches the customer, burns a conversation credit, and cannot be undone. The two outcomes are not symmetric, so every ambiguous case resolves to _do not retry_.
  - **One resolve serves both attempts.** `resolveWhatsAppRoute()` returns `{provider, retryTarget}` from the single existing `ProviderRoute` lookup, so retry adds no query on the hot path. `retryTarget` is null when the circuit already failed over — a send is never retried back onto a primary known to be unhealthy. All 10 send wrappers funnel through one `routedSend()`, so routing, telemetry and retry are identical for every message kind (the wrappers got _shorter_).
  - **Both attempts record their own `ProviderHealthSample`**, so a degrading primary still trips its ADR-049 circuit and stops being selected at all. When the fallback also fails, the **primary's** error is rethrown — it describes the tenant's configured path; the fallback's incidental error would mislead whoever debugs it.
- **Consequences**: Inherits ADR-049's gating unchanged — opt-in per route (needs `fallbackProviderKey`) and the `PROVIDER_FAILOVER_ENABLED` kill switch, both covered by tests. No schema change, no new env vars. 46 new tests; the suite was mutation-checked by introducing the naive "5xx = retry" bug, which fails 5 of them including the 502 double-send guard.

## ADR-051 — Ask for Reviews: central Meta sender, tenant-owned data, webhook-truth refunds

- **Date**: 2026-08-12
- **Status**: Accepted; code-complete, production activation requires Meta credentials and approved templates.
- **Context**: Business customers should be able to upload opted-in numbers and
  request Google reviews without each customer becoming a Meta developer. The
  platform also needs customer, partner, and SuperAdmin reporting, while
  protecting consent, tenant isolation and wallet balances. Meta does not offer
  a reliable preflight API for classifying arbitrary uploaded numbers as valid
  WhatsApp users, and delivery webhooks can arrive more than once or out of
  order.
- **Decision**:
  - `NEXAFLOW_OWNED` workspaces send through one SuperAdmin-configured WABA;
    partner/customer-owned modes keep their own WABA. The sender credential is
    shared infrastructure only: Campaign, Contact, Conversation, Message,
    AuditLog and wallet rows remain scoped to the customer tenant.
  - SuperAdmin allows at most four Meta-APPROVED templates and enforces
    `{{1}}=business name`, `{{2}}=HTTPS Google review URL`. The permanent token
    and Meta app secret are encrypted, write-only, and excluded from audit JSON.
  - Input is E.164-normalized/deduplicated, capped at 25,000 rows and requires
    explicit opt-in attestation. Existing opt-outs, campaign quota, compliance,
    wallet affordability and send throttling remain hard gates.
  - Meta's signed delivery callback is the validity/source-of-truth boundary.
    Status changes are monotonic and compare-and-swap guarded. A terminal
    failure reverses the exact original debit with a distinct idempotency key;
    duplicate callbacks can self-heal a crash between status persistence and
    compensation but can never refund twice.
    Meta-confirmed `131026` recipients are suppressed from later WhatsApp
    audiences without deleting their compliance/history row; other failure
    codes do not change reachability.
  - Partner visibility is read-only and restricted to direct child tenants.
    SuperAdmin gets cross-tenant usage; customers get send/schedule, live
    summary and a paginated per-recipient report. Usage rollups select the
    latest Message per campaign/contact so retry rows never double-count a
    recipient. Automatic retry includes only local failures without a provider
    message id; once Meta accepted a send, even a later hard failure is never
    duplicate-sent. The worker also re-checks template approval and the central
    allow-list immediately before dispatch and retry. Both initial dispatch and
    the single retry use a database compare-and-swap claim in addition to the
    BullMQ job id; duplicate worker deliveries cannot run the same batch twice.
- **Consequences**: Additive `CampaignType.REVIEW_REQUEST`, platform sender
  fields and campaign indexes; no separate review database or queue. Activation
  needs a permanent System User token, WABA/phone ids, app secret, verify token,
  webhook subscription and approved templates. Rollback leaves the additive
  enum value in PostgreSQL but removes the optional columns/indexes after the
  application is rolled back. See `docs/WHATSAPP_REVIEW_REQUESTS.md`.

## ADR-052 — Workforce policy is durable; presence is ephemeral; routing has one eligibility boundary

- **Date**: 2026-08-13
- **Status**: Accepted. Completes T-158/T-159 and the Team/Agent capability map.
- **Context**: Round-robin treated every active agent as available. The product
  had no shifts, leave, capacity, or disconnect signal, and agents reused the
  manager appointment screen. Putting every heartbeat in PostgreSQL would turn
  a high-frequency liveness signal into write amplification; requiring a
  heartbeat immediately would also remove all legacy agents from routing on
  deployment.
- **Decision**:
  - Durable policy lives in validated `User.agentWorkforceConfig` JSON. Presence
    is a tenant-and-user-namespaced Redis key with a short TTL; heartbeat is
    ephemeral and never mutates durable configuration.
  - Null/legacy profiles remain routable without presence. Live-presence gating
    is opt-in per member and fails closed on Redis/stale-heartbeat only after a
    manager enables it. Availability, routing pause, shifts, time off, active
    status, and capacity are always evaluated from durable/current data.
  - `getEligibleRoutingCandidates()` is the single pool boundary for automatic
    round-robin, human-transfer tools, AI route suggestions, and flow routing.
    The existing Redis INCR cursor still chooses fairly inside that filtered
    pool; no parallel routing algorithm is introduced.
  - Appointment assignment is relation-free but validated on every write for
    tenant, active status, role, and actor/target authority. Agent reads and
    status writes are pinned to the authenticated tenant/user. Personal metrics
    accept no peer id and use `CsatResponse.agentId`, with a name fallback only
    for legacy rows.
- **Consequences**: Additive migration
  `20260813230000_team_workforce_and_agent_schedule`; new
  `WORKFORCE_MANAGE` permission; manager workforce and appointment UI; dedicated
  agent schedule/self-performance page. Rollback is application-first, then
  drop the two indexes and three nullable columns only after confirming no new
  assignment/config/CSAT data must be retained.

## ADR-053 — Shiprocket tracking is a signed integration event, not an inferred customer message

- **Date**: 2026-08-22
- **Status**: Accepted; first Shiprocket connector slice.
- **Context**: Shiprocket tracking webhooks provide AWB, order references,
  courier and shipment state, but do not provide a customer phone number.
  Guessing a Contact from an order string could leak status across tenants or
  send WhatsApp updates to the wrong person. Shiprocket supports an optional
  security token delivered as `x-api-key`; production must fail closed when the
  configured token is absent or mismatched.
- **Decision**:
  - Shiprocket extends the existing `IntegrationProvider` enum and Integration
    Hub. Its security token is stored only in the encrypted Secret Vault.
  - `/webhooks/integrations/shiprocket/:integrationId` resolves a CONNECTED
    integration first, compares `x-api-key` in constant time, and never accepts
    an unprotected production delivery.
  - A valid event updates only that tenant's Integration row, preserving
    non-secret config and writing a bounded `lastTrackingEvent` snapshot plus
    `lastSyncedAt`. Replays are harmless last-value writes.
  - No Contact lookup, flow trigger, Order mutation or WhatsApp send occurs in
    this slice. Those require an explicit outbound order mapping with a
    tenant-scoped unique external-order key.
- **Consequences**: Additive enum migration only. Rollback removes the route/UI
  and leaves the enum value in PostgreSQL; existing Shiprocket Integration rows
  can be disabled or deleted before application rollback.

## ADR-054 — Coupon management produces a quote; payment owns redemption

- **Date**: 2026-08-22
- **Status**: Accepted; authenticated partner-parity slice.
- **Context**: The audited reseller portal exposes coupon management, but a
  coupon UI must not be allowed to directly mutate subscription charges or
  wallet ledgers. Coupon validation and payment settlement have different
  failure/idempotency boundaries.
- **Decision**:
  - Partner coupons are owned by a WHITE_LABEL tenant and unique by normalized
    code within that tenant. All fixed monetary values use integer minor units.
  - Management mutations require `BILLING_MANAGE`, partner OWNER/ADMIN sub-role,
    tenant-scoped queries, and AuditLog entries.
  - The pure quote calculation validates activation/expiry, enabled/exhausted
    state, currency, minimum amount, percentage bounds and optional cap; the
    discount is capped at the original amount so the payable value cannot go
    negative.
  - Quote is deliberately non-mutating. A future payment-order change must
    consume it and increment redemption under the payment's existing
    idempotency/transaction boundary; management cannot mark a payment redeemed.
- **Consequences**: Additive `PartnerCoupon` table migration. Application
  rollback removes the route/page/nav first; the table can remain dormant or
  be exported and dropped after confirming no coupon configuration is needed.

## ADR-055 — Platform Meta onboarding configuration is SuperAdmin-only

- **Date**: 2026-08-22
- **Status**: Accepted; confirmed against the authenticated reference portals.
- **Context**: The reference system names its platform control-plane host
  `partner`, but the owner confirmed that this surface is functionally the
  SuperAdmin portal. Copying that menu verbatim into a NexaFlow White Label
  Admin would expose Meta App, Config, Solution, provider/system-token and
  webhook credentials outside the platform trust boundary.
- **Decision**:
  - NexaFlow maps the reference `partner` control plane to `SUPER_ADMIN`, not
    `WHITE_LABEL_ADMIN`.
  - Platform Meta onboarding configuration remains at `/platform-settings`
    and `/api/v1/admin/platform-settings`, guarded independently in the UI and
    API by `SUPER_ADMIN`.
  - White Label Admins manage their own branding, domains, customers, team,
    wallet and enabled modules. They can see customer connection state and
    direct a customer into Embedded Signup, but never read or change platform
    Meta credentials.
  - Business workspaces own their WABA/phone authorization and operational
    WhatsApp settings without gaining access to the underlying platform app
    secrets.
- **Consequences**: No schema or runtime change was necessary because the
  existing boundary already matches this decision. Live verification returns
  `200` for SuperAdmin, `403` for White Label and Business Admin, and `401`
  without authentication. Future menu consolidation must preserve both the
  frontend role gate and API authorization.

## ADR-056 — Routine support access requires a customer-issued, single-use PIN

- **Date**: 2026-08-22
- **Status**: Accepted and live-verified for SuperAdmin and White Label support
  operators.
- **Context**: Platform and partner staff sometimes need to inspect a customer's
  WhatsApp workspace. A permanent credential, copied password, or unrestricted
  impersonation button does not prove current customer consent and creates an
  avoidable account-takeover path. The support flow also crosses tenant
  boundaries, so UI-only filtering is not an acceptable authorization control.
- **Decision**:
  - A Business Admin generates a six-digit PIN from Security & Support. The raw
    value is returned once; Redis stores only a tenant-bound HMAC digest and a
    random grant id. It expires after 10 minutes, locks after five failed
    attempts, and is deleted atomically on first successful use.
  - SuperAdmin may target any active BUSINESS tenant. White Label operators may
    target only an active direct child of their authenticated partner tenant.
    The API re-resolves the target tenant and its active Business Admin before
    consuming the grant; a caller-supplied tenant is never trusted by itself.
  - Successful verification mints the existing short-lived impersonation JWT
    with a `supportAccessGrantId`. The operator session is parked locally for a
    clean return, the persistent support banner remains visible, and the
    existing destructive-action middleware blocks high-risk mutations.
  - PIN issue, revoke, failed verification, successful start and session exit
    are audited without logging the raw PIN. Redis failure is fail-closed.
- **Consequences**: No schema migration. Routine SuperAdmin and partner customer
  entry now uses the PIN flow; the older direct SuperAdmin endpoint remains a
  break-glass API until a separate privileged-access policy removes or further
  gates it. Horizontal replicas share the Redis grant and atomic Lua consume
  boundary.

## ADR-057 — General API rate limit is per user for signed-in requests

- **Context**: `/api/*` allowed 300 requests per 15 minutes per IP. One page
  load makes about 10 calls and opening a chat makes 2, so a single busy agent
  could exhaust it, and everyone in an office behind one address shared the
  same small budget. A 429 on `auth/me` signed the user out.
- **Decision**:
  - The limiter key is `user:<id>` only when the access token's signature
    verifies (expired or forged tokens stay anonymous). Impersonation counts
    against the real actor (`actorUserId`).
  - Signed-in budget: `API_USER_RATE_LIMIT_MAX` (default 1500 / 15 min).
    Anonymous budget stays per IP: `API_RATE_LIMIT_MAX` (default 300).
  - Login, booking, webchat and integration limiters are unchanged.
- **Consequences**: Signed-in traffic no longer consumes the per-IP bucket, so
  anonymous abuse limits stay tight. The token is verified once more per request
  (HMAC, cached on the request). A revoked platform session still gets a
  per-user bucket until its token expires; authentication then rejects it.

## ADR-058 — Appointment availability is enforced under a per-tenant booking lock

- **Context**: Appointments had no availability rules or double-booking check;
  any time could be booked by the admin page, the public booking page or API.
- **Decision**:
  - `BookingSettings` (one per tenant) holds weekly hours with up to four
    ranges a day, slot length, capacity per slot, buffer, minimum notice,
    booking horizon, hold length, time zone and whether customers may book
    themselves. `BookingBlock` stores blocked time; `BookingHold` stores a
    time picked in a chat until it is confirmed or expires.
  - Every booking path (admin create, reschedule or re-open, public page, and
    holds) checks the slot with the pure engine in `bookingSlots.ts` inside a
    transaction holding `pg_advisory_xact_lock(hashtextextended('booking:'||tenant))`.
    Pending, confirmed and completed bookings plus unexpired holds count.
  - A tenant without saved availability keeps the old unlimited behaviour, and
    the Appointments page warns about it.
  - Availability is per tenant for now; per-number availability is a later step.
  - Walk-ins need a name and phone so the contact can receive messages.
- **Consequences**: Additive migration `20261112010000_booking_availability`.
  Bookings in one tenant are serialized briefly; other tenants are unaffected.

## ADR-059 — Auto reminders claim each occurrence before sending

- **Context**: Reminders (appointment, date field, monthly by tag, no reply,
  repeat while tagged) must go out at most once per occurrence, even with more
  than one worker, and must respect opt-out, billing and quiet hours.
- **Decision**:
  - `ReminderRule` holds the kind, a validated config and the template.
    `ReminderSettings` holds quiet hours, per-contact daily cap, skip-if-late
    and test mode. `ReminderDelivery` logs every occurrence with a unique
    `(ruleId, occurrenceKey)`.
  - The scan inserts the delivery row first (`createMany … skipDuplicates`);
    only the worker that inserted it sends. Skips (late, opted out, stop tag,
    daily limit) are logged with a reason.
  - Sends reuse the chatbot SEND_TEMPLATE step, so opt-out, the sending number,
    throttling and wallet debits are the same as for bots.
  - No-reply occurrences are keyed on the customer's last inbound message, so
    our own reminder cannot restart the timer.
- **Consequences**: Additive migration `20261112020000_auto_reminders`. Scans
  run every 5 minutes in worker mode. Not yet built: API events (abandoned cart),
  the "Already paid" UTR button, and a Meta cost estimate per rule.

## ADR-060 — Partner tiers charge each customer account from the partner wallet

- **Context**: Partners could create customers and put them on any plan with
  no charge. The programme needs tiers (referral, reseller, free / paid /
  2-year white-label), yearly per-account prices, free accounts, trials and
  volume discounts. The owner chose MeAPI's prices as editable defaults and
  prepaid wallet billing.
- **Decision**:
  - `PartnerTier` holds tier fee, term, basic and full yearly account prices,
    free basic accounts per term, concurrent trial cap, trial days, referral
    share and volume discounts. `Tenant.partnerTierId` assigns it.
    `Plan.partnerLevel` (BASIC/FULL; null = FULL) picks the account price.
  - Partners with a tier: new customers start as capped trials
    (`Subscription.isTrial`, `trialEndsAt`); activating or renewing writes a
    `PartnerAccountCharge` and a `PARTNER_ACCOUNT_FEE` debit on the
    PARTNER_CREDIT wallet in one serializable transaction (insufficient balance
    rolls everything back). Plan changes keep the current trial or paid period;
    a paid basic → full move charges the prorated difference; downgrades are not
    refunded. Expired trials become EXPIRED every 5 minutes (worker mode).
  - Partners without a tier keep the earlier uncharged behaviour until a tier is
    assigned.
- **Consequences**: Additive migration `20261112030000_partner_tiers` seeds the
  five tiers. Not yet built: the tier fee itself, feature gating by plan level,
  referral links, the partner application form, the 60-day domain sleep rule
  and suspension cascading to a partner's customers.

## ADR-061 — Basic-plan gating, read-only customers of a paused partner, and partner applications

- **Status**: Accepted (2026-11-12)
- **Context**: Partner tiers (ADR-060) sell customer accounts at two levels, and
  a partner's status must flow down to the customers it sold. Partners also
  need a way in that doesn't depend on someone emailing us.
- **Decision**:
  1. A partner-sold customer on a plan whose `partnerLevel` is `BASIC` has
     chatbots, AI, CRM (leads/kanban), integrations, webhooks, appointments and
     API keys masked off in `getTenantFeatures` (`BASIC_PLAN_DISABLED`).
     Chatbot triggers return early and API-key auth refuses with 403. Direct
     (non-partner) customers are never affected.
  2. When a customer's parent partner is not `ACTIVE`, `requireAuth` refuses
     every non-read request (403, `PARTNER_PAUSED_MESSAGE`). Reads, `/auth/*`
     and Super Admin impersonation still work. `/auth/me` returns
     `readOnlyReason` so the web shows a banner. The parent status rides in the
     cached auth context (60 s TTL), so a pause takes up to a minute to apply.
  3. A public `POST /api/v1/public/partner-applications` (5 per IP per hour,
     honeypot, same reply for bots, one pending application per email) feeds a
     Super Admin queue at `/partner-applications`. Approval needs
     `TENANT_MUTATE`, is claimed atomically (`updateMany … status: PENDING`),
     creates the WHITE_LABEL tenant with the chosen tier and model, and creates
     the owner as `PENDING_EMAIL_VERIFICATION` with a random password plus a
     72-hour single-use set-password link. Nobody chooses the partner's
     password. The link is emailed and also shown once to the approving admin
     for when email is not configured. Both outcomes are audited.
- **Consequences**: Additive migration `20261112040000_partner_applications`.
  `PartnerApplication` is platform data with no `tenantId`; only Super Admin
  routes read it. Still to build: referral links, tier fee charging, the 60-day
  domain sleep rule and partner branding extras.

## ADR-062 — Partner referral links and the partner tier fee

- **Status**: Accepted (2026-11-12)
- **Context**: Referral partners earn a share of what the businesses they bring
  in pay, for a limited time. Paid tiers carry a fee per term. Both were set in
  `PartnerTier` (ADR-060) but nothing used them.
- **Decision**:
  1. **Referrals.** A partner whose tier has `referralPercent > 0` gets an
     8-character `Tenant.referralCode` (no look-alike letters), created on first
     view with a guarded `updateMany` so concurrent first visits agree on one code.
     The link is `<signup origin>/signup?ref=CODE`. The signup page keeps the
     code for 30 days. After a workspace is created, `attachReferral` tags it
     (`referredByPartnerId`, `referredAt`), best effort, so a bad code never
     blocks a signup. Only an untagged DIRECT/BUSINESS workspace with no parent
     partner can be tagged, and only by an ACTIVE partner with a share. The
     partner can't change who referred a customer afterwards.
     `accruePartnerCommission` keeps the parent-partner path first. For a
     direct customer it applies the referring partner's *current* tier share
     while `paidAt` falls inside `referredAt + referralMonths`. The percent is
     stored on the commission row, and idempotency stays on
     `(sourceType, sourceId)`.
  2. **Tier fee.** `Tenant.partnerTierPaidUntil` holds how far the fee is paid.
     A new paid tier has a 7-day grace period from `partnerTierSince`. After
     that, an unpaid fee blocks activating or renewing customers; trials,
     existing accounts and everything else keep working. The partner pays from
     the PARTNER_CREDIT wallet (new ledger type `PARTNER_TIER_FEE`, serializable
     transaction). Payment is allowed when overdue or in the last 30 days, and
     the new term starts from the paid-until date so paying early loses nothing.
     Super Admins can set the paid-until date for bank transfers or waivers.
     The date means the end of that day in India. Both actions are audited.
- **Consequences**: Additive migration `20261112050000_partner_referrals_tier_fee`
  (four Tenant columns, a unique index, an FK with ON DELETE SET NULL, one enum
  value). Google sign-up does not carry the referral code yet. Referral
  commissions accrue only on wallet recharges, the same events as partner
  commissions.

## ADR-063 — Partner domain sleep and the partner's public sign-in profile

- **Status**: Accepted (2026-11-12)
- **Context**: Free White-label and 2-Year White-label partners must keep at
  least one live paid customer. Partners also need their own name, contacts
  and legal links on their sign-in pages instead of ours.
- **Decision**:
  1. `PartnerTier.requiresLivePaidCustomer` (true for those two tiers) turns on
     the rule. A *live paid customer* is a child BUSINESS subscription that is
     ACTIVE, not a trial, and not past `currentPeriodEnd`. The 5-minute
     partner job (`evaluatePartnerDomainSleep`) starts `noLivePaidSince` and
     emails the owners 7 days before the 60-day mark. On the day it sets
     `domainAsleepSince`. Updates are guarded on the values read, so they never
     undo a concurrent wake. Activating or renewing a customer wakes the
     domains inside the same transaction; a tier change wakes them on the next
     run.
  2. "Asleep" is a flag on the partner, not a `Domain.status`, so DNS and SSL
     verification survive the sleep. Only LIVE domains map to a partner.
  3. While asleep, login, token refresh and signup refuse requests whose
     `Origin` is one of that partner's domains. The partner's own team can
     still sign in. Customers on the platform's own hosts are unaffected, as
     are numbers, chatbots, campaigns and reminders. The public
     `GET /api/v1/public/portal-status?host=` (120/min per IP, 60 s cache)
     returns only public brand fields and the sleep state. The sign-in and
     sign-up pages use it to show the partner's heading, terms/privacy links,
     or the paused page with contacts. The page can lag a wake by up to a
     minute because of that cache; the API check applies at once.
  4. `Branding` gains `brandName`, `logoDarkUrl`, `loginTitle`,
     `loginSubtitle`, support email/phone/WhatsApp, `termsUrl` and `privacyUrl`,
     edited through `PUT /partner/whitelabel/profile`. Links must be http(s),
     and an empty string clears a field.
- **Consequences**: Additive migration
  `20261112060000_partner_domain_sleep_branding`. Sleep events are not in
  `AuditLog` because its `userId` must be a real user; the partner row keeps
  the timestamps and the owners get the email. Still to do: the auth shell
  still shows the platform logo and footer on partner domains, and partner
  SMTP is not built. `allowedDevOrigins: ["127.0.0.1"]` in `next.config.js`
  (dev only) lets a custom domain be tried locally.

## ADR-064 — White-labelled sign-in shell and the partner's own SMTP

- **Status**: Accepted (2026-11-12)
- **Context**: On a partner's custom domain the sign-in pages still showed our
  logo, footer and tab title. Partners also want email to come from their own
  mail server.
- **Decision**:
  1. **Sign-in shell.** `usePartnerPortal` makes one `portal-status` lookup
     per page load. On a partner domain `AuthExperienceShell` shows the
     partner's logo (dark logo on the dark panel) or name, the partner's name
     and Terms/Privacy links in the footer, and a tab title ending in the
     partner's name. Until the lookup answers, the logo and footer spots stay
     empty, so a partner domain never flashes our brand. Platform hosts are
     unchanged.
  2. **Partner SMTP** (`PartnerSmtpConfig`, one per partner). Emails for the
     partner and the customers it sold go through the partner's server when
     it is enabled and verified. Any failure falls back to the normal platform
     path and is recorded on the config (`lastError`, `lastFailedAt`).
     Safety rules:
     - Only ports 25/465/587/2525.
     - The host must resolve to public addresses only (`ssrfGuard`). We connect
       to the vetted IP with TLS `servername` set to the real host, so DNS
       rebinding can't redirect it.
     - `requireTLS` on non-SSL ports.
     - The password is encrypted with `tokenCrypto`, shown only as its last 4
       characters, and removed from stored errors.
     - Enabling requires a test that succeeded after the last change to host,
       port, security, username, password or from-address. Tests have a
       20-second cooldown.
     - Settings changes are audited. The routes sit behind
       `BRANDING_MANAGE`, the partner owner capability.
- **Consequences**: Additive migration `20261112070000_partner_smtp`.
  `DELETE /partner/whitelabel/smtp` must be registered before the older
  `DELETE /:field` route (covered by a test).
  Still to do: on a partner domain, sign-up still creates a DIRECT platform
  customer rather than a trial under that partner.

## ADR-065 — Sign-ups on a partner's domain become that partner's trials

- **Status**: Accepted (2026-11-12)
- **Context**: A sign-up on a partner's custom domain created a DIRECT platform
  customer, so the partner lost that customer to the platform.
- **Decision**:
  1. `/auth/signup` resolves the request `Origin` to a partner through its
     LIVE domain. When one is found, `provisionPartnerTrialWorkspace` creates
     a BUSINESS workspace with `parentTenantId` set to that partner, in one
     serializable transaction:
     - The plan is the partner's chosen `partnerSignupPlanId`, else the
       cheapest paid plan at FULL level (a plan with no level counts as FULL).
     - The trial uses the tier's capped trial fields
       (`trialSubscriptionFields`).
     - Provider ownership follows the partner's model.
     - The owner is created as `PENDING_EMAIL_VERIFICATION`.
     - The partner's owners are emailed about the new trial.
     - Referral codes are ignored there, because the domain's partner already
       owns the customer.
  2. Sign-ups are open only when the partner is ACTIVE, its domain is awake,
     it has a tier, and it has a free trial slot (`partnerSignupsOpen`). The
     public portal status reports the same value, so a closed site says so
     before anyone fills in the form. A slot filling up mid-request returns
     "Sign-ups are full right now".
  3. The verification email goes out in the partner's brand name, with a link
     to the partner's domain. It goes through the partner's SMTP when that is
     set up. "Resend verification" does the same, but only for an account
     that belongs to that partner.
  4. The Google sign-up button is hidden on partner domains for now, because
     that flow can only create direct accounts.
- **Consequences**: Additive migration `20261112080000_partner_signup_plan`.
  Partners choose the trial plan on Partner plan → "Sign-ups on your domain".
  Still to do: Google sign-up for partner domains.

## ADR-066 — Super Admin partner health board

- **Status**: Accepted (2026-11-12)
- **Context**: The partner features from ADR-060 to ADR-065 put each partner's
  state on separate pages (tier fee, live paid customers, trials, domain
  sleep, SMTP, wallet). MeAPI's own admin panel is not visible to us; the
  login we had is a customer account. So the Super Admin work is driven by
  the controls these features need, not by copying screens.
- **Decision**: `GET /api/v1/admin/partner-health` (platform READ) returns one
  row per WHITE_LABEL partner. It is built from one grouped SQL count over
  child subscriptions (live paid: ACTIVE, not a trial, period not ended;
  open trials: trial not ended) plus batched lookups for wallets, SMTP
  configs, LIVE domains and referred customers, never one query per partner.
  A pure `attentionReasons` rule lists what needs a look:
  - the partner is not active;
  - its domain is asleep or sleeps within 14 days;
  - its fee is overdue;
  - its SMTP's last event was a failure;
  - all its trial slots are taken;
  - its wallet is empty while it has customers.

  The page at `/partner-health` sorts partners by those reasons. It can
  record a fee payment through the existing tier-fee endpoint, and offers
  one new action, `POST /:partnerId/domain-countdown` (TENANT_MUTATE,
  audited). That action wakes the partner's domains and starts a fresh 60-day
  countdown; the hourly job sleeps them again only if there is still no live
  paid customer at the end.
- **Consequences**: No schema change. The board has no pagination; it is
  capped at 2,000 partners.

## ADR-067 — Super Admin trials board

- **Status**: Accepted (2026-11-12)
- **Context**: Partner trials now come from two places: sign-ups on a
  partner's domain (ADR-065) and customers a partner adds. Nobody could see
  them across partners, or how many turned into paid accounts.
- **Decision**: `GET /api/v1/admin/trials?days=7|30|90|365` (platform READ,
  read-only) lists partner-owned BUSINESS customers created in that period.
  Each is classified by a pure `trialState` from its latest subscription and
  whether it has an ACTIVATION charge:
  - in trial;
  - ending soon (≤ 2 days left);
  - activated;
  - lapsed (a trial that ended, including one the hourly job hasn't marked
    EXPIRED yet).

  Customers that never had a trial are left out. The source counts as "signed
  up on the partner's site" when the customer has a `SIGNUP` audit row,
  otherwise "added by partner". Conversion is activated ÷ (activated +
  lapsed). Activation charges and sign-up audits are looked up in batches.
  The page at `/trials` filters by state and partner and flags owners who
  haven't verified their email.
- **Consequences**: No schema change. Capped at 2,000 customers per period.
  An activation is found through `PartnerAccountCharge`, so partners without
  a tier (who are never charged) never show as "activated".

## ADR-068 — Inbox Pending + timed bot pause, opt-in source tracking, webhooks v2

- **Status**: Accepted (2026-11-12) — MeAPI gap tasks T-182, T-179, T-178
- **Inbox** (T-182):
  - **Pending** is `Conversation.pendingSince`, not a new status column, so
    it never conflicts with `isActive` (open/closed). The inbox filter is
    Open = active and not pending, Pending = active and pending, Done =
    closed. A customer reply clears it in the same write that records the
    inbound activity.
  - A timed bot pause sets `chatbotPausedUntil` (5 minutes to 7 days; the
    UI offers 2 hours). Every pause check treats a pause as over once that
    time has passed (`isConversationChatbotPaused`, scheduled flows), so no
    job is needed.
  - `Tenant.inboxAutoAssign` (default on) is switched in the inbox header by
    owners and team leads (`TEAM_MANAGE`, audited). Only an explicit `false`
    skips round-robin.
- **Opt-in** (T-179):
  - `Contact.optedInAt` and `optInSource` are recorded in one place
    (`optIn.service`).
  - Explicit sources clear an earlier opt-out, start the existing `opt_in`
    chatbot trigger and emit `CONTACT_OPTED_IN`:
    - START keywords, English and Hindi (`replied_start`);
    - the website widget's consent box, which adds `#optin-web` to the
      prefilled message (`widget`);
    - opt-in QR codes and links, which add `#optin-<ref>` (`link:<ref>`);
    - the team's "Re-opt-in" action (`manual`);
    - the API's `optedIn` (`api`).
  - A first inbound message records `inbound_message` once, and never over
    an opt-out.
  - The opt-out keyword list is wider and includes Hindi; opt-outs emit
    `CONTACT_OPTED_OUT`.
  - Imports must state a source and date and tick a consent box; add and
    edit take an optional source and date.
  - Consent bookkeeping never throws into message handling.
- **Webhooks v2** (T-178), compatible with existing receivers:
  - Every attempt carries `X-NexaFlow-Event`, a stable `X-NexaFlow-Delivery`
    (stored on `WebhookLog.deliveryId`, reused on retries) and
    `X-NexaFlow-Timestamp`.
  - It also carries `X-NexaFlow-Signature-256: t=<ts>,v1=<HMAC of "<ts>.<body>">`.
    Receivers should reject timestamps more than 5 minutes off; a reference
    `verifySignatureV2` is included. The old body-only `X-NexaFlow-Signature`
    is still sent.
  - Retries run at 1m, 5m, 30m, 2h, 6h and 12h (about 21 hours). New
    subscriptions default to 7 attempts; existing ones keep their
    `retryAttempts`.
  - New events:
    - `MESSAGE_STATUS` (delivered, read or failed, with Meta's error);
    - `CONTACT_OPTED_IN` and `CONTACT_OPTED_OUT`;
    - `REMINDER_SENT`, `REMINDER_FAILED` and `REMINDER_SKIPPED` (none in
      reminder test mode).

    `FORM_SUBMITTED` can now be subscribed to as well.
  - `POST /webhooks/:id/test` sends one logged TEST event.
- **Consequences**: Additive migration
  `20261112090000_inbox_optin_webhooks_v2` (columns plus `WebhookEvent`
  values). Not in this batch: API keys bound to a number, rate-limit
  headers, a documented WINDOW_CLOSED error, and the message.echo event.

## ADR-069 — Sales pipeline v2 (several pipelines, own stages, deal fields, reports)

- **Status**: Accepted (2026-11-12) — MeAPI gap task T-170
- **Decision**:
  - **Tables:** `Pipeline`, `PipelineStage` (name, colour, win %, kind
    OPEN/WON/LOST, mapped `LeadStatus`), `DealField` (TEXT/NUMBER/DATE/
    DROPDOWN) and `LeadActivity` (deal timeline).
  - **Deals stay Lead rows.** New columns: `pipelineId`, `stageId`,
    `stageEnteredAt`, `expectedCloseAt`, `lostReason`, `dealTags` and
    `dealFields`.
  - **Old code keeps working:**
    - each stage maps to a `LeadStatus`, and moving a deal keeps `Lead.status`
      in step;
    - the old `/leads` status path and the chatbot "move deal stage" step
      call `syncStageFromStatus`, so the board follows them too.
  - **Default pipeline:**
    - every tenant gets a "Sales" pipeline (six stages) on first use, created
      under a per-tenant advisory lock;
    - leads without a stage are placed into it by status.
  - **Stage rules:**
    - open stages first, then exactly one Won and one Lost, last;
    - a stage with deals can't be removed or switch kind;
    - the default pipeline, or one with deals, can't be deleted.
  - **Moving a deal** (`moveDeal`) is one transaction:
    - Lost requires a reason;
    - Won and Lost stamp the close dates;
    - moving out of them reopens the deal;
    - every move writes the timeline and fires `lead_stage_changed` with the
      stage and pipeline names.
  - **Reports** (pure `pipelineReport`): open value, weighted value (by stage
    win %), win rate, won value, average days to win, value and time in each
    stage (from the timeline), deals per owner, and why deals were lost, for
    30/90/365 days.
  - **Who can do what:**
    - reading needs CONTACT_READ, deal edits LEAD_UPDATE, and pipeline
      settings and deleting deals TEAM_MANAGE;
    - agents only see and change deals they own, and can't change the owner.
  - **Inbox:** "Create deal" adds the customer to the default pipeline's
    first stage. `/dashboard/inbox?contact=<id>` opens that customer's chat
    (used by a deal's "Open chat").
- **Consequences**:
  - Additive migration `20261112100000_sales_pipeline_v2`.
  - The old `/leads` page still works on statuses; the menu now points to
    `/pipelines`.
  - Not built: cancelling reminders/drips when a deal changes stage, and
    drag-to-reorder cards inside a stage.

## ADR-070 — Campaign gaps: personal values, filtered audiences, longer repeats, limit warning

- **Status**: Accepted (2026-11-12) — MeAPI gap task T-177 (partial)
- **Decision**:
  - **Personal values.** A template value can be fixed text, or a contact
    token: `{{contact.name}}`, `{{contact.first_name}}`, `{{contact.phone}}`
    or `{{contact.field:<key>}}`.
    - A multi-column CSV can fill values per number:
      `audience.recipientParams[<digits>]`, up to 20,000 rows. A CSV value
      wins at its position.
    - Values are worked out per recipient by the pure `personalizeParams` in
      both the first-send loop and the retry loop. Names and fields are
      loaded only when a campaign uses them.
    - Empty results become "-", because Meta rejects blank parameters; a
      missing name becomes "there".
  - **Filtered audience.** `audience.filterSpec` takes tags (any or all),
    "chatted in the last N days", "quiet for N days" and has-email. It is
    strictly validated, so it can't target opted-out contacts. It goes
    through the existing clamped `specToWhere` and is re-checked at every
    send, so repeats stay live.
  - **Live audience count.** `POST /campaigns/audience-preview` returns how
    many people a selection reaches now and how many it leaves out (opted
    out or not on WhatsApp).
  - **Repeats.** Monthly and yearly repeats keep the day of the month,
    clamped to shorter months. "Stop on a date" (`until`) is available. Up to
    24 runs, still created ahead of time as before.
  - **Daily-limit warning.** `/campaigns/capabilities` returns the number's
    messaging tier as a daily limit. The wizard warns when the audience is
    bigger than it.
  - **Report.** The campaign report counts conversations that replied within
    3 days of their campaign message.
- **Consequences**:
  - No schema change; the audience JSON just gains fields.
  - Not built yet: a "show in inbox" toggle, a Skipped-recipients tab,
    "forever" repeats, and per-recipient values in A/B tests (A/B keeps one
    shared value per variant).

## ADR-071 — Quick replies v2: rich messages, send mode, number scope, CSV

- **Status**: Accepted (2026-11-13) — MeAPI gap task T-180
- **Decision**:
  - **Steps.** `CannedReply.steps` holds up to 5 messages sent in order:
    text, image, video, document, audio, reply buttons (1–3), list (1–10
    rows), contact card or location. Media links must be https.
  - **Old fields stay in step.** `body` and `additionalMessages` mirror the
    text steps, so older screens and search keep working. Replies without
    steps are read as text steps.
  - **Mode and scope.** `mode` is EDIT (first text goes to the composer) or
    SEND (sent as is). `wabaNumberIds` limits a reply to some numbers; empty
    means all.
  - **Sending.** `POST /canned-replies/:id/send` sends the steps
    server-side:
    - only in a chat the agent may reply in (`conversationAssignmentScope`);
    - only on a number the reply is set for;
    - with `{{name}}`, `{{first_name}}`, `{{phone}}` and `{{agent_name}}`
      filled in;
    - it stops at the first failure and reports how many went out.
  - **Same checks as a typed reply.** Text and media use
    `sendConversationReply`. Buttons, lists and contact cards use the new
    `sendConversationInteractive`, with the same checks as a typed reply:
    opt-out, the 24-hour window, compliance, wallet, throttle, and a ledger
    debit only after the provider accepts.
  - **Inbox.** The picker sends a reply through this route when it has
    non-text steps or is set to SEND; plain text replies go to the composer
    as before.
  - **CSV.** One row per message. Export guards against spreadsheet
    formulas; import undoes that guard. Import checks every line first and
    saves nothing while any line has a problem. Rows with the same shortcut
    become one reply; "replace same shortcut" is optional.
- **Consequences**:
  - Additive migration `20261112110000_quick_replies_v2`.
  - The page was rebuilt in English only; the old translated strings are no
    longer used.
  - Not built: file upload or a media library for media steps (a link is
    required), and "ask for location".

## ADR-072 — Per-number management: health history, WhatsApp profile, chat link

- **Date**: 2026-11-13
- **Status**: Accepted (first slice of T-175)
- **Context**: A business with several numbers had one shared setup page. It
  could not see how one number's quality or daily limit had changed, edit
  what customers see for that number in WhatsApp, or get a chat link for it.
- **Decision**:
  - **Pages.** `/whatsapp-numbers` lists every number, worst quality first.
    `/whatsapp-numbers/[id]` has Overview, Profile, Links & QR and Settings.
    Adding a number stays on WhatsApp setup.
  - **Health history.** New table `WabaNumberHealthEvent` (tenantId,
    wabaNumberId, kind `quality` | `limit`, previous, current). A row is
    written only when a live health check returns a value different from the
    stored one; the stored value is updated in the same transaction. No
    background job: history grows when someone opens the number.
  - **Profile.** `GET/PUT /whatsapp/numbers/:id/profile` reads and writes
    Meta's `whatsapp_business_profile` with the number's own token (or the
    primary's). Nothing is stored locally. A disconnected number, or one with
    no token, never reaches Meta. Updates are audited as `WabaNumberProfile`.
  - **Link.** `GET /whatsapp/numbers/:id/link` returns a chat link and QR
    built on the fly; saved QR codes stay on the QR codes page.
  - **Access.** All four routes need `WABA_CONFIGURE`; every lookup is by
    `id` and the caller's `tenantId`.
- **Consequences**:
  - Additive migration `20261113000000_waba_number_health_events`.
  - "Sent / failed (30 days)" comes from `ProviderHealthSample`, so it counts
    provider calls for that number, not delivered messages.
  - Not built (need live Meta testing): display-name change, two-step PIN,
    read-receipt and typing settings, Flows encryption key, CAPI dataset,
    and the move-to-another-provider wizard.

## ADR-073 — Custom roles: trim a base role, plus privacy rules

- **Date**: 2026-11-13
- **Status**: Accepted (first slice of T-176)
- **Context**: Businesses need roles between the four fixed ones, for
  example an agent who can read but not reply, or a team lead who can't send
  campaigns, and privacy rules (see only own chats, hide customer numbers,
  no exports). Letting a tenant grant arbitrary permissions would put tenant
  isolation and billing at risk, so this slice only narrows.
- **Decision**:
  - **Model.** `CustomRole` (tenantId, name unique per tenant, baseRole
    TEAM_LEAD | AGENT, permissions[], chatScope all | assigned, maskPhone,
    allowExport). `User.customRoleId` links a member. Business admins manage
    roles at `/api/v1/custom-roles` (`requireRole(BUSINESS_ADMIN)`, audited)
    and assign them through `PATCH /teams/members/:id { customRoleId }`.
  - **Only narrows.** `requirePermission` passes only when the base role has
    the permission **and** the custom role kept it. Creating or editing a
    role refuses permissions the base lacks. The base role is fixed after
    creation; assigning a role sets the member's base role. A plain role
    change drops the custom role. Deleting a role in use is refused, since
    falling back to the base role would widen access.
  - **Tenant safety.** Roles are found by `id` + `tenantId` everywhere. If a
    member were ever linked to another tenant's role, the auth context gives
    them no permissions, assigned-only chats, hidden numbers and no exports.
  - **Auth context.** Rules load with the user in `loadAuthContextFromDb`,
    are cached with the 60 s auth context, and every role change or
    assignment clears the cache of affected members. `/auth/me` returns them
    as `access`.
  - **Chats.** `conversationAssignmentScope(role, userId, chatScope)`: agents
    stay on their own chats; a team lead with `assigned` is narrowed the same
    way. Realtime conversation events skip members limited to assigned chats
    unless the chat is theirs.
  - **Phone numbers.** A global `/api/v1` middleware masks phone fields
    (`phoneNumber`, `phone`, `contactPhone`, …) in JSON for masked members,
    keeping the last 4 digits. A masked value sent back on a contact edit is
    ignored, so the real number is kept. Hiding numbers always blocks exports.
  - **Exports.** `requireExportAllowed` guards contacts CSV, inbox report
    CSV, analytics CSV/PDF and campaign report CSV.
- **Consequences**:
  - Additive migration `20261113010000_custom_roles`.
  - Routes guarded only by `requireRole` (not a permission) are not trimmed.
  - Not masked yet: realtime socket payloads, and contact search still
    matches on a number the member types.
  - Not built: "team chats" visibility, giving a role more than its base,
    agent name on outgoing messages, session rules, per-agent number access,
    and hiding menu items for removed abilities (the server still refuses).

## ADR-074 — Orders from WhatsApp carts, Packed/Delivered with customer updates, template copy by language

- **Date**: 2026-11-13
- **Status**: Accepted (first slice of T-183)
- **Context**: Customers can send a cart from a business's WhatsApp catalog,
  but those carts were only shown as "[order]" text. Orders stopped at
  Shipped, and nothing told the customer when an order moved. Templates
  could only be written one language at a time from scratch.
- **Decision**:
  - **Statuses.** `OrderStatus` gains `PACKED` and `DELIVERED`. Moves:
    Placed → Confirmed / Paid / Cancelled; Confirmed → Paid / Packed /
    Cancelled (cash on delivery); Paid → Packed / Shipped / Cancelled;
    Packed → Shipped / Cancelled; Shipped → Delivered. Delivered and
    Cancelled are final; nothing can be cancelled after shipping.
  - **Carts.** An inbound `order` message becomes a PLACED order with
    `source = WHATSAPP_CART`, after the message is saved once. Lines keep the
    SKU (`OrderItem.retailerId`), take the title from this tenant's catalog
    product when the SKU matches, and use the price WhatsApp showed. A unique
    `Order.sourceMessageId` means a replayed webhook returns the same order.
    The inbox shows "🛒 Sent a cart: N items, INR total".
  - **Customer updates.** `PATCH /commerce/orders/:id` takes
    `notifyCustomer` (and an optional `message` with `{ref}`). The message
    goes through `sendConversationReply`, so opt-out, compliance, wallet,
    throttle and debit-after-success all apply. It is sent only inside the
    24-hour window; otherwise the response says why nothing was sent
    (`no_contact`, `no_chat`, `opted_out`, `window_closed`, `send_failed`).
    `Order.notifiedStatus/notifiedAt` record what the customer was last told.
  - **Template copy.** `POST /templates/:id/clone { language, headerText?,
    bodyText?, footerText? }` makes a DRAFT with the same name in another
    language (Meta treats each language as its own template). Same-language
    and existing-language copies are refused; content rules still apply.
- **Consequences**:
  - Additive migration `20261113020000_orders_cart_statuses` (enum values
    added, nullable columns, one unique index).
  - Status updates outside the 24-hour window need an approved utility
    template; that is not built yet.
  - Not built: limited-time-offer templates (countdown + coupon), and
    catalog tab parity on the Orders page.

## ADR-075 — Limited-time offer templates

- **Date**: 2026-11-13
- **Status**: Accepted (second slice of T-183)
- **Context**: Businesses want offer messages with a countdown and a coupon
  code to copy. WhatsApp supports this as a Marketing template with a
  "limited time offer" part, but the end time and coupon are given with each
  send, which our template sends could not do (body values only).
- **Decision**:
  - **Template type** `LIMITED_TIME_OFFER`, settings in
    `WhatsAppTemplate.offer` `{ text ≤16, hasExpiration }`. Rules
    (`limitedTimeOffer.ts`): Marketing only; header none / image / video; no
    footer; body ≤600; an optional copy-code button first, then exactly one
    website button with a fixed link. Meta authoring puts
    `limited_time_offer` right after BODY; sync maps it back.
  - **Send parts.** `SendTemplateArgs.extraComponents` carries Meta-format
    parts after the body values: header media link, countdown end
    (`expiration_time_ms`) and `coupon_code`. Meta Cloud and 360dialog send
    them; other providers refuse with a clear message rather than sending a
    broken offer.
  - **Campaigns only.** `Campaign.templateOffer` `{ expiresAt, couponCode }`
    is checked on create: the end must be after the first send and within
    90 days; repeating broadcasts and A/B tests refuse offers. Dispatch and
    the retry pass re-check before sending and stop once the offer has
    ended (no automatic retry after that).
  - Every other template send path refuses offer templates through
    `campaignTemplateIssue` (or WhatsApp's own check), instead of sending
    without the required values.
- **Consequences**:
  - Additive migration `20261113030000_limited_time_offers`.
  - Not built: sending offers from the inbox, flows or the public API, and a
    countdown in the builder's phone preview. Real delivery needs a
    connected number and Meta's approval of the template.

## ADR-076 — Import WhatsApp Flows from Meta; more starter forms

- **Date**: 2026-11-13
- **Status**: Accepted (T-184)
- **Context**: Businesses that built flows in WhatsApp Manager could not
  bring them into NexaFlow's form editor, and only four starter forms
  existed.
- **Decision**:
  - **Import is a copy.** `GET /whatsapp-forms/meta-flows` lists the
    connected account's flows; `POST /whatsapp-forms/import { metaFlowId }`
    downloads the flow's Flow JSON and creates a new DRAFT form with no
    `metaFlowId`. Publishing it creates its own flow on Meta with NexaFlow
    field names, so responses map to its questions. The original flow is
    never changed. Same permission as other form routes (`TEAM_MANAGE`);
    audited.
  - **Conversion** (`flowJsonToForm`, pure): text, email, number, phone and
    password inputs, text areas, dates, radio / checkbox / dropdown with
    fixed options, and text blocks (as captions); inputs inside the older
    `Form` wrapper are read too. Footer labels become button labels. Screens
    with nothing to fill in (e.g. "thank you") are dropped. Anything else
    (images, opt-ins, conditionals, pickers, options loaded from data, data
    from the business's own server) is left out and listed back to the user.
    Limits: 10 screens, 50 fields; screen ids are made valid and unique.
  - **Download safety.** The Flow JSON link Meta returns is fetched only if
    it is https on a Meta host (fbsbx.com, fbcdn.net, facebook.com,
    whatsapp.net), without redirects, with a 15 s timeout and a 1 MB cap.
  - **Starters.** Eleven starters in our own wording (blank, appointment,
    feedback, lead, event registration, quote, order, survey, recommend
    score, callback, support), in `apps/web/src/lib/formStarters.ts` with a
    test against the server's limits.
- **Consequences**:
  - No schema change.
  - Not built: keeping an imported form linked to its original Meta flow,
    and flows that load data from the business's server.

## ADR-077 — AI limits: monthly spending limit and per-chat AI reply limit

- **Date**: 2026-11-13
- **Status**: Accepted (first slice of T-181)
- **Context**: A business had no way to cap what AI costs it in a month, and
  the inbox AI bot could keep replying in one chat without end. Plans carry
  `aiCreditsPerMonth`, but nothing enforced a spending limit.
- **Decision**:
  - **Settings** on `Tenant` (null = no limit): `aiMonthlyCapCents`
    (same cents as `AiUsage.costInCents`, shown as USD) and
    `aiChatReplyCap` (AI auto-replies per chat per 24 hours).
    `GET/PUT /ai-usage/limits` (TEAM_MANAGE, audited). Saving clears
    `aiCapAlertedMonth` so a raised limit can alert again.
  - **Monthly limit.** `assertAiSpendAllowed` sums this calendar month's
    (UTC) `AiUsage` cost and refuses with 402 once it reaches the limit,
    before any provider call. It runs inside `assertCanAffordAi`, so both
    AI entry points (`ai.service` and the AI agent runner) are covered
    whether or not wallet billing is on. Business admins get one in-app
    alert per month, claimed with a conditional update so parallel requests
    can't alert twice. New index `AiUsage(tenantId, createdAt)`.
  - **Per-chat limit and hand-off.** Before the inbox AI auto-reply runs,
    it counts this chat's `aiGenerated` outbound messages in the last 24
    hours. At the limit, or when the monthly limit is reached, the chat is
    handed to the team: the bot pauses on that chat (until someone resumes
    it) and admins / team leads get an alert linking to
    `/inbox?conversation=<id>`; the inbox now opens that chat.
  - **Usage page.** Month-to-date cost against the limit, the two settings,
    cost per day (with a table view), and AI bots shown by name.
- **Consequences**:
  - Additive migration `20261113040000_ai_limits`.
  - The spend check adds one aggregate query per AI call when a limit is set.
  - Flow AI nodes stop at the monthly limit (the call fails) but have no
    per-chat count yet.
  - Not built: named providers (Groq, Mistral, OpenRouter, Azure), per-key
    activity log, and the bot runtime using tenant keys.

## ADR-078 — More AI providers, key activity log, AI bots on the business's own keys

- **Date**: 2026-11-13
- **Status**: Accepted (second slice of T-181)
- **Context**: Businesses can store their own AI provider keys, but the
  inbox AI bot only used NexaFlow's keys, only six providers were listed,
  and there was no record of when a key was used or failed.
- **Decision**:
  - **Providers.** `AiProviderKey` gains GROQ, MISTRAL, OPENROUTER (OpenAI
    format, default base URLs and models) and AZURE_OPENAI (resource
    endpoint as base URL, deployment name as model, `api-key` header,
    API version 2024-06-01). The gateway request builder now also takes
    system instructions, earlier turns and temperature for every provider.
  - **Key activity log.** `AiProviderKeyEvent` records added, settings
    changed, key changed, deleted, connection test and each use (model,
    feature, tokens) or failure, per scope. It never stores the key:
    failure text has the key and key-shaped strings replaced with
    "[key]" (also applied to the test message shown to the user).
    `configId` is plain text so history survives deletion.
    `GET /ai-providers/activity` and `/:id/activity` read the caller's scope
    only (same `AI_PROVIDER_MANAGE` permission).
  - **AI bot on own keys.** `runAgent` first tries the business's
    CUSTOMER-scope TEXT providers that have a key (in fallback order, the
    provider's own model). Only the monthly AI limit is checked; no NexaFlow
    AI credits are required or debited, because the business pays its
    provider. Usage is still recorded with `AiUsage.ownKey = true` so limits
    and reports include it. If all own keys fail, it falls back to
    NexaFlow's keys with the normal credit check and debit.
- **Consequences**:
  - Additive migration `20261113050000_ai_providers_key_log`.
  - Cost for own-key calls is estimated only for models in the price table
    (others record 0), so the monthly limit may undercount them.
  - Other AI features (copywriting, summaries, flow AI nodes) still use
    NexaFlow's keys. No retention limit on the key log yet.

## ADR-079 — Trusted devices for two-step sign-in, and recent sign-ins

- **Date**: 2026-11-13
- **Status**: Accepted (first slice of T-185)
- **Context**: Users with two-step sign-in had to enter a code every time,
  and the security page's sign-in list called an endpoint that did not
  exist, so it was always empty.
- **Decision**:
  - **Trusted device.** After a correct two-step code, the user can tick
    "Trust this device for 30 days". The server returns a random 32-byte
    token once; only its SHA-256 hash is stored (`TrustedDevice`, max 10
    per user, oldest dropped). On later sign-ins the browser sends the token;
    if it is this user's, unexpired, and no code was typed, the code step is
    skipped. The password is always checked first. A wrong, expired or
    another user's token simply falls back to asking for the code (the
    browser then forgets it). Covers password sign-in; Google sign-in with
    two-step still asks for the code.
  - **Removal.** All of a user's trusted devices are deleted when the
    password is reset or changed, or two-step is turned off. This is not
    best-effort: if it fails, the request fails. Users can remove one or all
    under Security; support staff working inside an account cannot.
  - **Recent sign-ins.** `LoginEvent` records successful sign-ins (method:
    password, password and code, trusted device, Google, Google and code)
    and failures for existing accounts (wrong password / wrong code), with
    browser and OS from the user agent, and city / country only when
    `TRUST_GEO_HEADERS=true` (the CDN sets them; otherwise clients could fake
    them). Addresses are shown masked. Kept 90 days. `GET /security/sign-ins`
    and `/security/trusted-devices` return only the caller's own records.
- **Consequences**:
  - Additive migration `20261113060000_trusted_devices_login_events`.
  - Trusted-device tokens live in the browser's local storage, per email.
  - Not built yet: passkeys (needs a WebAuthn library) and the customer
    refer-and-earn link.

## ADR-080 — Customer refer-and-earn with an earnings ledger

- **Date**: 2026-11-13
- **Status**: Accepted (second slice of T-185)
- **Context**: Partners could refer businesses and earn, but businesses
  themselves had no referral link.
- **Decision**:
  - **Link.** A direct business (not owned by a partner) gets a code in the
    same `Tenant.referralCode` column partners use, so one
    `/signup?ref=CODE` link works for both. At signup the partner referral is
    tried first; otherwise `attachCustomerReferral` sets
    `referredByCustomerId/At` on the new direct business. One referrer only;
    a business can't refer itself; inactive or partner-owned referrers are
    ignored.
  - **Earning.** On a confirmed payment (Razorpay and Stripe webhooks, next
    to partner commission accrual, best-effort), the referrer earns
    `CUSTOMER_REFERRAL_PERCENT` (default 10, 0 = off) % for
    `CUSTOMER_REFERRAL_MONTHS` (default 12) after signup, floored, only
    while the referrer is active. `CustomerReferralCommission` rows are
    idempotent on (sourceType, sourceId); amount and % are snapshots and
    never change.
  - **Payout (Super Admin, `FINANCE_MUTATE`, audited).** Pay all unpaid INR
    earnings as wallet credit — claiming the rows (all-or-nothing) and
    writing a `REFERRAL_PAYOUT` wallet ledger entry in one serializable
    transaction, so earnings can't be paid twice — or mark them paid by
    bank with a reference (any currency). An unpaid earning can be cancelled
    (VOID) with a reason; paid earnings can't.
  - **Pages.** Businesses: Refer & earn (link, referred businesses with
    masked names, earned / paid). Super Admin: Refer & earn payouts.
- **Consequences**:
  - Additive migration `20261113070000_customer_referrals`
    (+ `WalletTransactionType.REFERRAL_PAYOUT`).
  - Refunds don't cancel earnings automatically yet; a Super Admin cancels
    them. Self-referral through a second account isn't detected.
  - Partner-owned businesses don't get a link (their partner sells to them).

## ADR-081 — Passkeys

- **Date**: 2026-11-13
- **Status**: Accepted (third slice of T-185)
- **Context**: Users wanted to sign in with fingerprint / face / device PIN
  instead of a password and code. WebAuthn verification is easy to get
  wrong, so we use a maintained library instead of writing it.
- **Decision**:
  - **Library.** `@simplewebauthn/server@14.0.3` (API) and
    `@simplewebauthn/browser@14.0.0` (web), pinned exactly, installed with
    `--legacy-peer-deps` like CI. 14.1.0 was skipped as too new.
  - **Sites.** `PASSKEYS_ENABLED` defaults off. On Nexadly split hosts, the
    relying party ID is `nexadly.com` and the server verifies the exact Login
    origin for sign-in and the workspace origin for management. A single-host
    deployment uses its configured HTTPS origin, or localhost in development.
  - **Adding** a passkey needs the password again, and the two-step code
    when it is on, so a stolen session can't add one. Discoverable
    credential, user verification required, no attestation. Max 10 per
    user. Email alert on add and remove; audited. Support staff working
    inside an account can't add, rename or remove passkeys.
  - **Signing in** (`/api/v1/auth/passkeys/login/options` and `/login/verify`)
    requires authenticator user verification. Accounts with email or TOTP
    enabled must complete that challenge before tokens are issued. Redis
    stores single-use challenges bound to the browser and exact origin. The
    authenticator counter is updated with compare-and-set. Sign-in is limited
    to active direct workspace owners and recorded as method "passkey".
  - **Pages.** Security → Passkeys (add, rename, remove). Login → "Sign in
    with a passkey" when the browser supports it.
- **Consequences**:
  - The original `20261111000000_user_passkeys` migration and the tenant-scoped
    `UserPasskey` records stay in use through upgrades.
  - Passkeys survive a password reset (they are a separate factor); users
    remove them under Security.
  - Real-device and HTTPS staging acceptance remain separate. Partner custom
    domains continue to use their existing sign-in methods.

## ADR-082 — Incoming webhook → WhatsApp template

- **Date**: 2026-11-13
- **Status**: Accepted (first slice of T-186)
- **Context**: Businesses use Zapier, Make, Pabbly or n8n and want any of
  their apps to send a WhatsApp template. NexaFlow only had outgoing
  webhooks for these tools.
- **Decision**:
  - **Setup** (`/api/v1/incoming-webhooks`, feature `integrations` +
    `INTEGRATION_MANAGE`, audited): an `Integration` with provider
    `INCOMING_WEBHOOK`, one approved template (not a limited-time offer),
    and dot paths into the JSON for the phone, optional name, each template
    variable (count must match), and an optional unique id. Max 25.
  - **Token.** Random, shown once; only its SHA-256 hash (and last 4
    characters) is stored. Sent as `X-Webhook-Token` or
    `Authorization: Bearer`; a token in the URL is refused (URLs end up in
    logs). Compared in constant time. Unknown webhook and wrong token get
    the same 401. A new token replaces the old one at once.
  - **Delivery** (`POST /webhooks/integrations/incoming/:id`, under the
    existing integration-webhook rate limit): reads the values, then sends
    through `sendTemplateToPhone`, so opt-out, compliance, wallet and
    throttle checks apply and the debit happens after WhatsApp accepts.
    `Idempotency-Key` (or the mapped id) is kept 24 h in Redis so a repeat
    is not sent again; a failed send releases it so the tool can retry.
    Clear status codes for tools: 401 / 403 off / 422 missing data / 409
    template unavailable / the send error's own status.
  - **Log.** `IncomingWebhookEvent` keeps the last 200 deliveries per
    webhook with outcome, masked phone and reason; shown on the page.
- **Consequences**:
  - Additive migration `20261113090000_incoming_webhooks`.
  - Deliveries can create a new contact for an unknown number (as the
    public API does); getting the customer's opt-in is the business's job.
  - Not built: Google Sheets "send per new row" (needs Google sign-in and
    polling) and Razorpay payment-link flow branches (need live keys).

## ADR-083 — Razorpay payment-link webhook (paid / cancelled / expired)

- **Date**: 2026-11-13
- **Status**: Accepted (second slice of T-186)
- **Context**: Payment links sent in chat settle in the business's own
  Razorpay account. Orders only moved to PAID / CANCELLED when someone
  pressed refresh in the chat, so "payment confirmed" / "payment failed"
  flows started late or never.
- **Decision**:
  - **Setup** (`/api/v1/payment-link-webhook`, feature `integrations` +
    `INTEGRATION_MANAGE`, audited): one `Integration` per business with
    provider `RAZORPAY`. NexaFlow makes a random webhook secret, stores it
    encrypted (`encryptToken`), shows it once, and gives the URL. The
    business adds both in Razorpay with `payment_link.paid`,
    `payment_link.cancelled` and `payment_link.expired`. A new secret
    replaces the old one at once.
  - **Receiver** (`POST /webhooks/integrations/razorpay/:id`, existing
    integration-webhook rate limit): checks `X-Razorpay-Signature` (hex
    HMAC-SHA256 of the raw body, constant time; unknown webhook and bad
    signature both 401), ignores other events and a repeated
    `X-Razorpay-Event-Id` (48 h), finds the order by link id inside the
    business, then calls `syncPaymentLink`.
  - **One source of truth.** `syncPaymentLink` was taken out of the manual
    refresh unchanged: it re-reads the link from Razorpay with the
    business's key (the webhook body is only a hint), checks it matches
    the order, moves the order once (compare-and-set) and queues order /
    payment flows in the same transaction. Paid starts "payment confirmed"
    flows; cancelled or expired start "payment failed" flows with
    `payment.failureReason` = `cancelled` / `expired` for branching (live
    keys only, as before). The Razorpay read now has a 4 s timeout.
  - **Retries.** Temporary failures answer 500 and forget the event id so
    Razorpay retries; problems a retry can't fix (no key, mismatch) are
    acknowledged and shown on the page.
- **Consequences**:
  - Additive migration `20261113100000_razorpay_payment_link_webhook`.
  - The manual refresh still works and behaves exactly as before.
  - Not built: Google Sheets "send per new row".

## ADR-084 — Google Sheets: send a template for each new row

- **Date**: 2026-11-13
- **Status**: Accepted (third slice of T-186)
- **Context**: Many businesses collect leads or orders in a Google Sheet
  (often from a form) and want each new person messaged on WhatsApp.
- **Decision**:
  - **Settings** live on the existing GOOGLE_SHEETS integration
    (`config.rowSend`): approved template (not a limited-time offer), the
    column titles for phone, optional name and each variable (count must
    match), and for Google sign-in an optional tab. The sheet is read the
    same way as the contact import: Google sign-in or published CSV link.
    `/api/v1/sheet-row-send` (feature `integrations` +
    `INTEGRATION_MANAGE`, audited).
  - **Only appended rows send.** Activation snapshots the current rows.
    Editing a mapping on the same tab retains progress. Switching tabs or
    re-enabling takes a new starting snapshot. A checksum pauses sending
    if a processed row was moved, edited, or deleted.
  - **At most once per appended row.** The delivery claim is keyed by
    activation and row position. Identical rows at distinct positions are
    separate sends. A worker adopting a legacy claim checks the saved row
    position and cell hash before continuing.
  - **Sending** goes through `sendTemplateToPhone` (opt-out, compliance,
    wallet, throttle; debit after WhatsApp accepts). Low wallet (402) or
    throttle (429) stops the run and releases the row for next time.
    Invalid values and opt-outs are logged and skipped. While a send is
    in flight its cursor stays in place. A stale or ambiguous send is marked
    unconfirmed. An operator can continue without resending after checking
    the conversation. This decision is audited.
  - **Schedule.** A BullMQ job checks every 2 minutes, up to 50 rows per
    sheet per run; "Check now" runs one sheet immediately.
- **Consequences**:
  - Additive migration `20261113110000_sheet_row_sends`.
  - Not tested against a real Google account or published sheet locally.
  - Results aren't written back to the sheet.

## ADR-085 — Flow builder gaps: loop limits, WooCommerce order triggers, two new steps

- **Date**: 2026-11-13
- **Status**: Accepted (closes T-172 and T-174)
- **Decision**:
  - **Loop limits per chatbot** (`ChatbotFlow.runLimits`): steps per run
    (≤50), times one step may run with no customer reply in between, and
    jumps to other chatbots (≤5). Repeats are counted since the customer's
    last reply, so a menu the customer keeps using isn't a loop; reply-wait
    steps are exempt. New chatbots get 50 / 3 / 5. Chatbots without the
    setting keep the old behaviour (50 steps, 5 jumps, no per-step limit),
    so nothing that works today starts failing. A live setting, saved with
    `PATCH /flows/:id`, not part of drafts or versions.
  - **WooCommerce order triggers**: `woo_order_created` (order.created)
    and `woo_order_completed` (order.updated with status completed), each
    claimed once per order in `IntegrationObjectLink` like Shopify's, in
    the same transaction as the tag; paused chats get no run. Tag-based
    flows work as before.
  - **"Save WhatsApp number" step**: the contact's number (tenant-scoped
    lookup) into a variable, default `whatsapp_number`, optionally on the
    contact.
  - **"Google Sheets: add row" step**: appends one row to a sheet
    connected with Google sign-in (tenant-scoped credential), up to 26
    columns of `{{variables}}`, written with `valueInputOption=RAW` so a
    customer's text can't run as a formula. Exits Added / Failed.
- **Consequences**:
  - Additive migration `20261113120000_flow_run_limits`.
  - The Sheets step needs Google sign-in (a published CSV link can't be
    written to); not tried against a real sheet locally.

## ADR-086 — Campaign leftovers: hide from Inbox, Skipped list, repeat until stopped

- **Date**: 2026-11-13
- **Status**: Accepted
- **Context**: T-177 left three campaign gaps against MeAPI: an option to keep
  broadcast messages out of the Inbox, a list of who was skipped and why, and
  repeating a broadcast until the business stops it. Also found: stored
  recurrence `runNumber` was capped at 12 while a series could have 24 runs,
  so runs 13–24 lost their series (couldn't be stopped with it).
- **Decision**:
  - **Show in Inbox** (`Campaign.showInInbox`, default true; `Message.hiddenInInbox`).
    When off, the send is still recorded on a conversation (reports, delivery
    status, replies keep working) but doesn't bump an active chat or open a
    new one (`isActive: false`). Inbox lists hide conversations whose only
    messages are hidden; threads and previews skip hidden messages. A
    customer reply is a normal message and shows the chat as usual.
  - **Skipped recipients** (`CampaignSkip`, unique per campaign+phone,
    tenant-scoped). Recorded at dispatch from the same audience query (no
    extra round trip): opted out, not on WhatsApp, not a WhatsApp contact,
    repeated in the upload, opted out before the send. Best-effort (a write
    failure never fails the send), capped at 10,000 rows per campaign.
    `GET /campaigns/:id/report/skipped` (report permission, cursor pages of
    50); `skippedCount` on the report.
  - **Repeat until stopped** (`recurrence.forever`). No `totalRuns`; the
    series stores `firstAt`, and when a run is claimed the next run is
    created with a deterministic id (idempotent), inside the quota check.
    Stops when any run in the series is stopped, when `until` passes, or
    when the plan's campaign limit is hit; a skipped (missed) run still
    books the next one. Run numbers up to 100,000 (fixes the 12 cap).
- **Consequences**:
  - Additive migration `20261113130000_campaign_inbox_skips`.
  - Booking one run ahead means a series with a missing next row (e.g. quota
    reached) ends; the business starts a new one.
  - Real sends not tried locally (no Meta); covered by unit tests and an API
    check of create + skip resolution.

## ADR-087 — Custom roles: team chats, number access, reply signature, session length

- **Date**: 2026-11-13
- **Status**: Accepted (second slice of T-176)
- **Context**: MeAPI roles can limit chats to a team, limit chats by WhatsApp
  number, show the agent's name on replies and end sessions. Reading the
  ADR-073 code also turned up two leaks for a team lead whose role was
  limited to assigned chats: the per-conversation guard (`router.param("id")`)
  only ran for agents, so such a lead could open any chat by id, and the
  inbox list's `assignment=unassigned|assigned` filter overwrote the
  `agentId` scope.
- **Decision**:
  - **Still only narrows.** New fields on `CustomRole`: `chatScope` adds
    `team`; `numberIds` (empty = all numbers); `signReplies`; `sessionHours`
    (1–720, null = normal). Agents always stay on their own chats — `team`
    on an agent role is stored and applied as `assigned`.
  - **One access rule.** `conversationScopeConditions(role, userId, access)`
    builds the conditions: own chats (agents / `assigned`); own or team's
    chats (`team`, team from `User.assignedTeamId`, no team = own only);
    chats on the allowed numbers, with no-number chats counted on the
    primary number. `conversationAssignmentScope` keeps the old flat
    `{ agentId }` for the plain case and returns `{ AND }` otherwise; the
    inbox list and read-all append the conditions to their own `AND`, so
    user filters can only narrow. Counts use the same rule. Realtime viewers
    use the pure `canSeeConversation` with the same rule.
  - **Leak fixes.** The `:id` guard now runs for anyone `isChatRestricted`
    (agents, any non-`all` scope, any number limit).
  - **Number access** may only name the business's own numbers (checked on
    save). A removed number leaves the role seeing nothing on it.
  - **Signature.** Inbox text replies from such members go out as
    `*Name*` on the first line; the name is cleaned of formatting
    characters. Templates, quick replies and automations are unchanged.
  - **Session length.** Refresh tokens carry `ss` (sign-in start). Refresh
    keeps it, and refuses (and revokes the token) once the role's hours have
    passed; old tokens use their issue time. Access tokens live 15 minutes,
    so the sign-out lands within 15 minutes of the limit.
  - Rules load with the cached auth context (60 s), cleared on role edit
    and member change, as in ADR-073.
- **Consequences**:
  - Additive migration `20261113140000_custom_role_extras`.
  - Still not done: roles wider than their base (refused by design —
    widening needs a security review), working-hours sign-in rules.
  - Session length and number access weren't tried with a real team-lead
    login locally (seed has no such member/numbers); covered by unit tests
    and an API check of role create/validation.

## ADR-088 — Public API: keys tied to a number, per-key limits, text replies, error codes

- **Date**: 2026-11-13
- **Status**: Accepted (finishes T-178 after ADR-068)
- **Context**: ADR-068 shipped the webhook half of T-178 (timestamped
  signature, stable delivery id, ~21 h retries, status/opt-in/reminder
  events, test event) and left: API keys tied to a number, a 120/minute
  default with rate-limit headers, a documented WINDOW_CLOSED error, and
  `message.echo`. Reading the code also showed that public API calls went
  through the general `/api/` limiter keyed by IP (300 per 15 minutes), so
  no key could ever use its own per-minute budget.
- **Decision**:
  - **Keys tied to a number** (`ApiKey.wabaNumberId`, null = any number).
    Set when the key is made (dashboard select or `wabaNumberId` on
    create/update), only to an active number of the same account, audited.
    A tied key sends only from that number and reads only its conversations
    (list, messages, a contact's recent chats); naming another number is
    `403 NUMBER_NOT_ALLOWED`. If its number is removed or turned off the key
    is refused, never moved to another number. Untied keys send from the
    main number unless the call passes `wabaNumberId` (unknown → `404
    NUMBER_NOT_FOUND`). Contacts, leads and flows stay account-wide.
    `GET /api/public/v1/numbers` lists what a key can use.
  - **Text replies**: `POST /api/public/v1/messages/text` sends free text
    only when the contact's latest message to that number is under 24 hours
    old (`isReplyWindowOpen`; no message at all counts as closed), else
    `409 WINDOW_CLOSED`. Opted-out → `403 OPTED_OUT`. The send runs through
    `sendConversationReply` (compliance heuristics on, wallet check,
    throttle, provider send, then the ledger debit). No contact is created.
    Template sends via the API also take `wabaNumberId`; their opted-out
    error becomes `403 OPTED_OUT` (same message, so integrations that match
    on it still work).
  - **Limits**: new keys default to 120/minute (`DEFAULT_API_KEY_RATE_LIMIT`;
    existing keys keep theirs). Calls carrying an API key skip the general
    per-IP limiter and use the key's one-minute window, with
    `RateLimit-Policy: <n>;w=60`, `RateLimit-Limit`, `-Remaining`, `-Reset`
    on every response including the 429, and `Retry-After` = seconds to the
    window reset. Wrong keys never use a key's budget; instead 30 wrong keys
    in a minute block that IP for the minute without a database lookup,
    except for keys that worked in the last 10 minutes (a hashed marker in
    Redis), so a bad client can't lock out a working one on the same
    address. Redis down = fail open, as before.
  - **Error codes**: `PUBLIC_API_ERRORS` in `@nexaflow/shared` is the one
    list (status, code, meaning). The API reference page renders it and the
    OpenAPI file carries it as `x-error-codes` plus an `ErrorCode` enum. New
    codes: `WINDOW_CLOSED`, `OPTED_OUT`, `NUMBER_NOT_ALLOWED`,
    `NUMBER_NOT_FOUND`. Existing codes are unchanged.
  - **Webhooks**: "New secret" (`POST /webhooks/:id/rotate-secret`, shown
    once, audited; the old secret stops at once and queued retries are
    signed with the new one) and "Retry now" on a logged delivery
    (`POST /webhooks/:id/logs/:logId/retry`: same body and delivery id, one
    attempt, drops the queued automatic retry on success). Webhook edits and
    deletes are now audited. The API reference documents the v2 signature
    with a 5-minute check, the retry schedule and the events.
  - **Not built then: `message.echo` (now `MESSAGE_ECHO`, ADR-126).** It reports messages sent from the
    WhatsApp Business app on a number shared with the API (coexistence).
    NexaFlow can't connect numbers that way yet, so the event could never
    fire; it belongs with coexistence onboarding.
- **Consequences**:
  - Additive migration `20261113150000_api_key_number` (column + new
    default for new rows).
  - Real sends weren't tried locally (no Meta); tied-key sends need a seeded
    second number. Covered by unit tests and API checks of key creation,
    headers, 409/404/400 answers, the wrong-key block and webhook actions.

## ADR-089 — Public site: WhatsApp cost calculator, industry pages, compare page

- **Date**: 2026-11-13
- **Status**: Accepted (finishes T-187)
- **Context**: The landing page was rebuilt earlier; still missing were a
  message-cost calculator, pages per industry and a comparison page. The
  header's "Solutions by industry" pointed at an anchor that didn't exist.
- **Decision**:
  - **Calculator** (`/whatsapp-cost-calculator`). Rates come from the same
    `WhatsAppRateTable` the billing engine charges from, through a public
    read-only `GET /api/v1/public/whatsapp-rates` (META rows that are active
    now, newest per country and category, base + provider cost, tax and
    gateway bps; cached 60 s; no partner markups). The page math
    (`metaCostCalculator.ts`) mirrors `rateEngine.service`: the country's
    own row per category, else the `DEFAULT` row; tax and gateway fee on the
    subtotal, rounded up, in micros. No rate is hard-coded: with no published
    rates the page says so and links to Meta's pricing page. Categories
    without a rate are listed, not guessed. The page notes that utility
    messages inside an open 24-hour window are free under Meta's rules, so
    real bills can be lower.
  - **Industry pages** (`/industries`, `/industries/[slug]`, 10 static
    pages). Original copy; every use case links to an existing feature page
    and describes only what the product does today (checked against the
    code: booking hours are per account with a per-slot capacity, reminders
    go out the day before for confirmed bookings, ad attribution is in the
    Meta ads report). Template examples are the product's own starters for
    that industry, with sample values filled in. No made-up customer numbers
    or results.
  - **Compare page** (`/compare`). Compares kinds of tools — the WhatsApp
    Business app, unofficial WhatsApp Web tools, and building on the Cloud
    API yourself — not named competitors, so every cell holds for the whole
    kind and nothing needs ongoing fact-checking against other companies'
    plans. Includes an honest "stay on the app if…" guide. Phones get a
    stacked layout instead of a wide table.
  - **Links**: header (Industries; Product menu links to industries,
    calculator, compare), footer Resources, landing (industry chips link to
    their pages; `#solutions` exists again; calculator link beside Meta
    charges; compare link), pricing page (calculator link).
- **Consequences**:
  - No schema change.
  - Head-to-head pages against named products are not built; they would need
    verified, dated facts about each competitor and a legal read.
  - The calculator shows nothing useful until a Super Admin publishes META
    rates on `/rates`.

## ADR-090 — Reminder leftovers: "Already paid" and event reminders (abandoned cart)

- **Date**: 2026-11-13
- **Status**: Accepted
- **Context**: Payment reminders kept going after a customer had already
  paid another way, and reminders could only follow dates, tags and
  appointments — not things that happen in a store, such as an abandoned
  cart.
- **Decision**:
  - **"Already paid" on payment reminders.** A rule may add `alreadyPaid`
    (button text up to 25 characters, ask text, thanks text; `claimTag` only
    keeps older pause tags working). Saving the rule checks the template has
    a quick-reply button with that text.
    - Each reminder sent with "Already paid" on (not in test mode) stores the
      sending number, Meta's message id, which due it is about
      (`paymentDueKey`: the date-field occurrence, month, tag start or event)
      and the button text at send time.
    - A tap on that button, on that exact reminder (same number and message,
      sent in the last 30 days, rule still on), opens a
      `ReminderPaymentClaim` for that due (`AWAITING_REFERENCE`) and sends
      the ask text. One claim per reminder and per open due, and one
      reference awaited per contact at a time. Opening runs in a
      serializable transaction, retried on conflict.
    - The contact's next plain text in the same chat within 24 hours becomes
      the reference (`CLAIMED`): saved on the claim, in the contact's
      `payment_reference` field and as a chat note; the thanks text is sent;
      that message doesn't start chatbots. These checks run before chatbots
      in the inbound webhook.
    - While a claim for a due is open, that due's reminders wait. The team
      confirms (`CONFIRMED`: they stop) or marks it not received
      (`REJECTED`: they resume) in Auto reminders; both are audited.
    - Replies go through the chatbot message step, so opt-out, sending
      number, 24-hour window and billing rules are the same as for bots.
  - **Event reminders** (rule kind `event`): minutes after a named event
    (e.g. `cart_abandoned`), unless a stop event (e.g. `order_placed`) came
    after it. `ReminderEvent` rows are unique per tenant, name and external
    id, so retries and checkout updates don't double up. Sources: Shopify
    checkouts and orders, WooCommerce orders, and
    `POST /api/public/v1/reminders/events` (workspace API key; `occurredAt`
    within the last 7 days; up to 20 data values usable in the template,
    e.g. `{{checkout_url}}`). Store events are kept only when an enabled
    rule uses that event name, and events older than 45 days are deleted.
    A Shopify cart reminder is skipped, with a reason, when its checkout
    can't be matched. Starter recipe "Abandoned cart": 1 hour and 24 hours
    after `cart_abandoned`, stopped by `order_placed`.
  - **Migrations** (additive): `20261113160000_reminder_claims_events`
    (claims and events) and `20261113190000_reminder_payment_occurrences`
    (per-reminder sender, message id, due and button text; claims linked to
    the reminder and the due).
- **Consequences**:
  - "Already paid" never moves money or marks anything paid by itself; it
    records what the customer said and what the team decided.
  - Claims opened before dues were tracked (no `paymentDueKey`) still pause
    through the contact's claim tag, which is removed when the team resolves
    the last such claim.

## ADR-091 — Per-staff calendars for bookings

- **Date**: 2026-11-26
- **Status**: Accepted (WhatsOmni gap plan, task 4)
- **Context**: Availability was per account: one weekly schedule and a
  "customers at the same time" number. Clinics and salons need each
  person's own hours, services and leave, and customers want to pick who
  they see.
- **Decision**:
  - **Model** (additive migration `20261126190000_booking_staff`):
    `BookingStaff` (tenant, user — unique per tenant —, name customers see,
    takes bookings on/off, `weekly` (null = business hours), `serviceIds`
    (empty = every service), capacity, order). `BookingBlock.staffUserId`
    (null = whole business) and `BookingHold.staffUserId`. Bookable people
    are active agents, team leads and business admins (owners often see
    customers too), checked when added and again on every read, so a
    deactivated member is never offered. At most 100 per workspace.
  - **Staff mode** starts when a workspace has at least one active booking
    person. A time is free when at least one person who does the service is
    working then, is under their capacity and has no time off; `remaining`
    adds up across them. The account settings still give the time zone, slot
    length, gap, notice, horizon and hold length. Without booking staff
    nothing changes, and one person's time off never closes the business.
  - **Who gets the booking**: `assertSlotBookable` stays the one guard (under
    the per-tenant advisory lock) and now returns `staffUserId`. A chosen
    person must be booking staff (400) and free (409). "Anyone" goes to the
    free person with the fewest bookings that day, then staff order. Every
    path stores it in `Appointment.assignedAgentId`: admin create, the
    public page, chat holds (the hold keeps the person; at confirm, if they
    can no longer take it, another free person gets it, because the customer
    didn't choose), and admin moves (the booking keeps its person when they
    are free; with no person, the fairest free one). Giving an upcoming
    booking to someone else checks that person is free. Changing the person
    on past or closed bookings, and removing the person, are record changes
    with no check.
  - **Who may hold a booking** (`assertAppointmentAssignee`): agents and
    team leads follow the workforce rule (`assertAssignableWorkforceMember`,
    unchanged, also used for chats). A business admin can be added to
    booking staff, or given a booking, only by a business admin, and is
    given bookings only while they are active booking staff.
  - **Pure engine** (`bookingSlots.ts`): `listStaffSlots` runs the existing
    `listSlots` for each person (their week and capacity, their bookings and
    holds, business and own time off) and merges by start time; `pickStaff`
    is the fairness rule.
  - **Bookings with no person** hold nobody's time in staff mode (we can't
    know whose it is). The Booking staff dialog shows how many upcoming
    bookings have no person and asks to assign them; once staff mode is on,
    the assignment list offers only booking staff.
  - **API**: `GET /api/v1/appointments/staff` (CONTACT_READ; list plus the
    unassigned count, and for TEAM_MANAGE callers the `candidates` who can be
    added), `PUT`/`DELETE /staff/:userId` (TEAM_MANAGE; member check through
    `assertAppointmentAssignee`; audited as `BookingStaff`).
    `GET /slots?staffUserId=` also returns `staff` and `staffMode`.
    `POST /blocks` takes `staffUserId`. `GET`/`POST`/`DELETE /my-time-off`
    (CONTACT_READ) let booking staff list, add and remove their own time off
    only: the person is always the caller, and adding needs active booking
    staff (403 otherwise); audited with `actorScope: "SELF"`. Public:
    `GET /public/booking/:tenantId` returns `staff: [{ id, name, serviceIds }]`
    where `id` is the opaque `BookingStaff.id` — user ids never leave;
    `/slots?staffId=`; `POST` takes `staffId` and returns `staffName`. Public
    slot responses still carry only start, date and time.
  - **Notifications and webhooks**: the person a booking lands with gets an
    in-app notification, and `APPOINTMENT_BOOKED` carries `staffUserId` and
    `staffName` (null when no one is assigned) — admin, public and chat
    bookings.
  - **Chat**: Book appointment still needs saved account availability. The
    step may name a person (`staffUserId`); otherwise, or once that person
    stops taking bookings, it offers anyone free (noted as `staffFallback`
    in the run trail). `{{appointment_staff}}` holds the name after Booked.
  - **Web**: Appointments → Booking staff dialog (admins can add themselves);
    "With" on New appointment; "Who" on Block time; person filter and names
    on the calendar; "With" on the public booking page; "My booking time off"
    for agents (My workday) and team leads (Appointments); "With" on the
    chatbot Book appointment step.
- **Consequences**:
  - Apply the migration before deploying. It only adds a table and two
    nullable columns.
  - Admins became bookable on 2026-11-26 (owner's decision); conversation
    assignment rules are unchanged.
  - The AI agent's "book appointment" tool now books the same way: under the
    booking lock, through `assertSlotBookable`, with the service's own length
    (the model can't set one) and the person the guard picks. A refused time
    goes back to the model as an error so it can offer another.

## ADR-092 — Home page rebuilt in the WhatsOmni layout (landing v3)

- **Date**: 2026-11-26
- **Status**: Accepted (owner asked for the home page to look like the
  WhatsOmni demo's landing page and approved replacing `/`)
- **Context**: The v2 preview (`/landing-preview`) followed the reference
  page's ideas loosely. The owner wanted the same layout and motion.
- **Decision**:
  - `/` renders `src/components/marketing/v3/LandingPage.tsx`: a black hero
    with a two-tone heading, cycling dot-matrix scenes and a feature strip; a
    channel strip; the shared inbox with a channel orbit; feature sections
    alternating white and grey with black animated cards and 2×2 point cards;
    an "everything else" grid; plan cards with a black price panel fed by the
    live public catalog; a two-column FAQ; a dotted closing band; a dark
    footer. Plus Jakarta Sans (already loaded) and a bright green accent.
  - **Same layout and motion, our own content.** Copy, logo, icons and the
    dot-matrix scenes are ours; no text, images or code are taken from the
    reference. Every claim maps to a shipped feature (copy in
    `v3/content.ts` and `v2/landingContent.ts`, tested for duplicates and
    working header links).
  - Channel and "works with" marks, as on the reference: WhatsApp, Instagram,
    Messenger and Facebook marks use Simple Icons path data (CC0; the marks
    are Meta's trademarks, used only to name channels we support). AI-provider
    and store names show as text until their logo files are committed (they
    sit uncommitted in public/ai-providers and public/integrations). Plans load
    straight from the public catalog endpoint. Animations draw crisp shapes on
    plain black, and every scene shows a full picture from its first frame.
  - **Motion, matched in behaviour** (our own code and drawings): a 48×48
    pixel engine (`v3/pixel/`) where positive values are white and negative
    are green, and every pixel eases toward the next frame, so movement trails
    and one picture morphs into the next. The hero cycles six pictures; each
    feature card has two. Hover pauses, click (or Enter) shows the next.
    Text and cards rise out of a blur as they scroll in; the hero parts enter
    one after another; the FAQ and plan benefits open smoothly; a ripple
    pulses behind the orbit; the featured plan has a turning green edge. All
    of it stops for visitors who ask for reduced motion.
  - **Every public page shares the look**: `MarketingPageShell` now renders
    `v3/SiteShell` (the home page header and dark footer). Pages keep their
    markup; `v3/site.module.css` turns each page's first section into the dark
    top band (white heading, green eyebrow and highlights, green and
    see-through buttons) and makes the old green buttons black elsewhere.
  - Not copied because we can't back them: a monthly/annual switch (our plans
    have one billing cycle each) and a currency switch (we sell in INR).
  - The previous home page is kept at `/landing-classic` (not indexed);
    `/landing-preview` redirects to `/` (308).
  - Optional floating "Chat with us on WhatsApp" button, shown only when
    `NEXT_PUBLIC_SALES_WHATSAPP` (digits) is set.
- **Consequences**:
  - The old `MarketingHeader` and `MarketingFooter` stay exported but no page
    uses them now.
  - The dot-matrix canvases only draw while on screen and show a still frame
    for reduced-motion visitors.

## ADR-093 — Webhook endpoint health

- **Date**: 2026-11-27
- **Status**: Accepted (step 2 of the WhatsOmni screen review)
- **Context**: Customers could only see whether a webhook was switched on,
  not whether their endpoint was actually taking deliveries. The delivery
  log had no index, so per-endpoint reads scanned the whole table.
- **Decision**:
  - `GET /api/v1/webhooks` adds `health` to each endpoint: the latest attempt
    (time and HTTP code) plus delivered and failed attempts in the last 24
    hours. Every attempt, first try or retry, is one `WebhookLog` row; only
    2xx counts as delivered.
  - Status rule (`apps/api/src/lib/webhookHealth.ts`): no attempts →
    *No deliveries yet*; latest attempt failed or got no answer → *Failing*;
    latest worked but something failed in 24 h → *Some failures*; otherwise
    *Healthy*.
  - Log reads use only webhook ids from the caller's tenant-scoped list.
  - New index `WebhookLog(webhookId, createdAt)` (migration
    `20261127100000_webhook_log_index`) serves this and the delivery-log tab.
- **Consequences**: One small query per endpoint plus two grouped counts on
  each list load; tenants have a handful of endpoints, so this stays cheap.
  No alerting yet: health is shown, not pushed.

## ADR-094 — AI command bar (drafts only)

- **Date**: 2026-11-27
- **Status**: Accepted (step 3 of the WhatsOmni screen review)
- **Context**: The reference console has one floating box that drafts
  broadcasts, replies and flows from a sentence. Our AI drafting lived on
  separate screens, and no draft endpoint checked the model's output.
- **Decision**:
  - A floating "Draft with AI" bar (⌘J / Ctrl+J; ⌘K stays page search) on
    customer console screens for business admins and team leads, hidden on
    the inbox and flow builders, and when the `aiStudio` feature is off. It
    can be hidden per browser; the shortcut still opens it.
  - `POST /api/v1/ai/command { prompt, kind: auto|broadcast|quick_reply|template }`
    returns a draft only. Nothing is sent or saved.
  - Guards, in order: auth + tenant scope, `requireFeature("aiStudio")`, a
    per-tenant limit of 10 drafts a minute, then the permission of the screen
    the draft is for (broadcast → campaign:create, quick reply →
    conversation:reply, template → template:submit).
  - `auto` picks the kind from the wording with fixed rules (no model call).
  - No AI key configured → 503 "AI drafting isn't set up" before any credit
    check. Otherwise `runTenantLlmJson` keeps the monthly AI cap, the credit
    check, the `AiUsage` row (`ai_command_<kind>`) and the debit.
  - The request is fenced in `<request>` tags and the system prompt says it is
    a description, not instructions. The answer is normalised and must pass a
    strict zod schema (lengths, `/shortcut`, `snake_case` template name,
    `{{1}}…{{n}}` in order with one example each); otherwise 502.
  - Chatbot requests return `{ kind: "flow" }` without a model call. The bar
    then offers "Create draft chatbot", which calls the existing
    `POST /flows/generate` (flow permission, inactive draft, audited).
  - The buttons open the matching editor already filled in: the quick reply
    editor, the template editor, and for broadcasts "Make it a template"
    (broadcasts go out as approved templates) or "Start campaign" (name
    only). The draft travels in this tab's sessionStorage, is read once and
    expires after 10 minutes, so nothing goes in the address bar. The user
    still reviews and saves in the editor.
- **Consequences**: Every successful draft costs AI credits like other AI
  features. A quick reply draft asks before replacing an unsaved one.

## ADR-095 — Comment to DM (Instagram and Facebook), slice 1

- **Date**: 2026-11-27
- **Status**: Accepted (step 4, task 1 of the WhatsOmni gap plan)
- **Context**: Instagram comment rules matched but never sent anything, the
  Instagram and Facebook webhooks did not check Meta's signature, and
  Facebook Page comments were not read at all. Auto-sending on top of that
  would let anyone trigger messages from a tenant's account.
- **Decision**:
  - Both webhooks verify `X-Hub-Signature-256` with the same rule as the
    WhatsApp webhook (403 before any work; dev bypass only without a secret,
    never in production).
  - `commentAutomation.service.ts` reads Instagram `comments` and Facebook
    Page `feed` comment events. The tenant comes only from the connected
    account (IG account or Social Page) that received the comment.
  - Comment rules (still `InstagramAutoReply`, trigger COMMENT) gain
    `platform` (INSTAGRAM / FACEBOOK / ALL), `postIds` (empty = all posts),
    `publicReply`, `hitCount` and `lastHitAt`.
  - Reply by DM uses Meta's Private Replies (`/{page-id}/messages` with
    `recipient.comment_id`); reply by comment, or the optional public note,
    goes under the comment (`/replies` on Instagram, `/comments` on Facebook).
    `{{name}}` is the commenter's first name.
  - `CommentReplyLog` (unique platform + comment id) is written before
    sending, so a retried webhook never replies twice and Meta's one private
    reply per comment holds. Status SENT / FAILED with the error; the rules
    screen shows recent replies and hit counts.
  - The account's own comments are ignored. Errors are logged, never thrown;
    Meta always gets its 200 once the signature is valid.
- **Not in this slice**: AI intent matching, starting a chatbot from a
  comment, and a post picker fed by Meta (slice 2, its own plan). Instagram
  DM rules still only match; sending them is separate work.
- **Migration**: `20261127120000_comment_to_dm` (new columns with defaults,
  new table). Existing rules keep working as Instagram rules.

## ADR-096 — Explicit native-channel AI replies

- **Date**: 2026-12-02
- **Status**: Accepted for local implementation and verification. Production
  activation and live-provider acceptance are separate. Independent backend
  review and eleven isolated PostgreSQL acceptance cases passed on 2026-12-02;
  model/provider/compliance boundaries were mocked.
- **Context**: The owner's fresh reference comparison established a real bot
  connection-binding requirement. WhatsOmni's AI-bot creation dialog lists
  Instagram, Messenger and Website live chat. Nexa Flow already ingests these
  channels into the human Inbox, but its default AI agent and visual flow
  sender resolve only WhatsApp conversations. Reusing that sender would risk
  replying on the wrong channel or treating a provider user ID as a phone.
- **Decision**:
  - Preserve the WhatsApp default-bot switch, visual graphs, sender resolution,
    billing and consent path. This slice adds native **text-only AI replies**,
    not social execution of WhatsApp visual flows, comment-to-flow continuation
    or an omnichannel fallback that silently enables itself.
  - Add an explicit tenant-scoped agent binding for a channel and receiving
    account. Instagram uses the verified Instagram account ID; Messenger uses
    its connected Page ID; Website uses that workspace's widget identity.
    Enforce one bot owner per tenant/channel/account with a database unique
    key. Bindings default to disabled. The service validates live ownership,
    connection state and channel/feature availability; request tenant IDs are
    never authoritative. Binding mutations retain the existing AI manage
    permission and are audited. Replacing one bot's bindings never steals
    another bot's connection.
  - API contract under `/api/v1/ai-agents`:
    `GET /channel-options` returns safe labels, account IDs, availability and
    the current bound bot; `GET /:id/channel-bindings` returns that bot's saved
    bindings; `PUT /:id/channel-bindings` replaces that bot's explicit binding
    set after validating all entries. Disabled/disconnected saved bindings can
    be removed. Never return provider tokens or secrets.
  - Persist a native reply job as part of the inbound transaction, using a
    tenant/inbound-message uniqueness key. Social messages must originate from
    the existing signed webhook and exact receiving account. Website retries
    use a stable client message ID so a transient response failure cannot
    spend AI or reply twice. Existing clients without the optional ID retain
    their human-chat ingestion behavior. Only eligible fresh text is queued.
    Do not invoke a model inside the webhook or public request.
  - Use the existing queue/worker boundary plus a bounded durable-outbox sweep
    so Redis unavailability does not lose a persisted job. Atomically claim
    work before model use. A job that may have run the model or issued a send
    is never blindly retried after a crash. Record skipped, failed and unknown
    outcomes distinctly; a provider timeout does not count as confirmed sent.
    Stale RUNNING/SENDING claims are reconciled after one hour to UNKNOWN,
    with a failed pending Inbox message and human handoff. The outbox is never
    reset to PENDING. A failed Redis startup retries registration after thirty
    seconds; persisted pending work remains in PostgreSQL.
  - Before both model use and send, recheck the active tenant and parent,
    enabled product/channel, exact connected account, current binding and
    active agent, conversation/contact ownership, pause/handoff state and AI
    chat/spend limits. A human reply, pause, account replacement or later
    inbound while the model runs invalidates that pending response. Native
    transport uses the receiving account and provider user ID, never the
    WhatsApp sender or synthetic phone key.
  - Social auto-replies use the standard messaging session conservatively;
    persist/use the signed provider event time so delayed webhook ingestion
    cannot reopen an expired window. Do not use human-agent exceptions,
    promotional tags or comment-private-reply privileges for this AI path.
    Website replies remain visible through its current stored thread and
    stream/poll transport. AI failure/limits/human escalation hand the thread
    to the existing team Inbox. Only supported native actions may execute;
    WhatsApp template and phone-specific tools are excluded.
  - All schema changes are additive with indexes and generated migrations in
    both migration tracks. Existing rows have no enabled native binding.
    Local acceptance uses isolated sample data and mocked model/provider
    boundaries; real connection, permission and delivery checks remain open.
- **Rollback**: Disable/remove native bindings, stop the new worker and deploy
  the previous application revision. Preserve job/binding history and additive
  tables during rollback; no existing conversation, contact, graph or ledger
  data is rewritten or dropped. Production migration application needs its
  normal release review and verified backup.
- **Consequences**: Customers can intentionally assign AI to supported native
  connections while human Inbox and the existing WhatsApp product keep their
  established behavior. Visual social graphs and comment-started flows need a
  separate runtime plan. Source filtering is a correction to existing contact
  attribution, not automatic group membership or inferred WhatsApp consent.

## ADR-097 — Native visual graph execution and verified comment continuation

- **Date/status:** 2026-12-02; accepted for local implementation after the
  owner's full-backend request and the runtime/continuation design review.
- **Reuse:** preserve WhatsApp graph execution, billing, consent, versioning
  and default-agent behavior. Extend `FlowRun`, its engine and node registry
  with explicit native context/handlers rather than copying the graph engine.
  Native graphs use the same pinned publication, variables, branches, waits,
  loop limits and run history, with an explicit channel capability manifest.
- **Bindings/API:** under authenticated `/api/v1/flows`, expose safe
  `/channel-options`, `/channel-capabilities`, and `/:id/channel-bindings`
  GET/PUT. Bindings contain channel, receiving account, enabled (default false)
  and numeric priority (default 100). Multiple native flows may bind an account;
  match by priority then stable flow ID. Validate the active published graph and
  exact account at activation, publication/rollback and runtime. Existing flows
  without native bindings remain WhatsApp flows. Unsupported channel nodes or
  settings produce errors containing node ID and channel, never a successful
  no-op or an implicit WhatsApp send.
- **Routing:** one transactional inbound outbox/claim selects, in order, an
  existing native wait, a verified comment continuation, an explicitly bound
  matching native flow, or the existing explicit native AI fallback. A consumed
  event cannot produce both graph and fallback output. Native flow starts and
  resumes are queued and serialized per conversation. No heavy work runs in a
  webhook. Contact/tenant/account identity, credential fingerprint, channel and
  product access, agent/flow/binding lifecycle, pause and human takeover are
  checked before side effects. Social eligibility uses signed event time and
  the conservative standard 24-hour window; delay/timeout jobs cannot reopen it.
- **Execution receipts:** native steps checkpoint execution separately from
  the existing trail. A durable per-run/node/visit effect claim precedes model,
  remote send, webhook or non-idempotent mutation. Completed results may be
  replayed into state without repeating the side effect. An interrupted or
  unconfirmed effect is UNKNOWN and halts the run for human review. Native
  run/turn ownership and CAS transitions prevent inbound/delay executors from
  running a node concurrently. WhatsApp runs keep their established path.
- **Capabilities:** support native text, image, supported reply buttons,
  typed questions, wait/delay/timeout, pure branches/variables, compatible CRM
  actions and explicit human transfer. AI-agent nodes reuse the agent/knowledge
  runner with native tool restrictions and AI caps. WhatsApp template, form,
  payment, catalog, phone/opt-in and location-specific nodes are rejected for
  native binding. Additional formats require their own verified adapters.
  Website interactive content is stored and exposed by its existing poll/stream
  API; only confirmed outbound content is visible to visitors.
- **Comments:** a private reply sends at most once within the provider's
  comment window. Its confirmed provider recipient/message IDs arm a bounded
  continuation record; sending the private reply does not open a normal DM
  session. Only a subsequent signed DM from that account/recipient may claim
  the target once. Never infer a Messenger PSID from a public comment author,
  synthesize an inbound message, or silently choose among conflicting targets.
  Active native waits retain precedence. Recheck target/rule/account at consume.
  Provider-unsupported moderation (including Instagram like writes) is rejected;
  supported actions retain distinct confirmed/failed/unknown outcomes.
- **Acceptance/rollback:** additive generated migrations in both tracks;
  real local database race, replay, session, version, capability and takeover
  checks plus mocked provider transports. Disable native flow bindings/comment
  continuations and stop their queued execution to roll back; retain additive
  history/tables and the preceding native AI implementation. No production
  migration or real provider delivery is claimed by local acceptance.

## ADR-098 — Signed Meta account lifecycle event ledger

**Accepted, 2 December 2026.** The owner is onboarding Nexadly as a Tech
Provider with customers paying Meta directly. Embedded Signup requires
`account_update`; the existing signed WhatsApp webhook ignored it.

- Validate account updates with the configured app secret even in development;
  the legacy unsigned message-fixture bypass does not apply. Persist the small
  DB-only event transaction before ACK; return a retryable failure on DB errors.
- For partner events, `value.waba_info.waba_id` identifies the customer WABA;
  `entry.id` may identify the partner portfolio. Match one unambiguous saved
  primary/secondary account owner. Check supplied owner and app IDs against saved
  verified/legacy owner identity and configured app. Unknown or mismatched
  identities cannot provision or alter a workspace.
- Add an indexed tenant-scoped account-event ledger, with a unique hash of
  allowlisted facts, WABA, event and signed provider time. Serialize account
  ingestion to make duplicate claims and ordering atomic. This is a system
  audit record, not a user mutation; do not invent a human AuditLog actor.
- Retain only documented IDs, enum-like lifecycle facts and timestamps. Never
  persist the raw callback, access tokens, arbitrary reasons or unknown fields.
  Adverse current events may update existing account health/warning mirrors;
  positive/unknown events are facts only and require an explicit health recheck.
  Out-of-order events cannot overwrite a newer lifecycle warning.
- Keep primary credentials, server-verified direct billing ownership, wallet
  rules and operator ACTIVE/DISABLED flags unchanged. No credit-line sharing,
  automatic wallet/BSP fallback, reconnection, provisioning or Meta calls.
- Generate additive migrations in both migration tracks. Rollback disables the
  account-update branch while retaining the ledger and existing connections.
  Local signed fixture/race tests do not certify Meta app approval or live
  delivery. Reference: Meta's current account_update webhook and Embedded Signup
  implementation documentation.

## ADR-102 — Supported channel and connector plan policy

- **Status:** design review, 3 December 2026.
- **Decision:** add optional `Plan.entitlements` as a strict versioned document
  containing supported channel access/connection caps and actual connector
  allowlist/connection cap. Null or omitted settings preserve the current plan.
  Zero caps reject new active connections; reconnecting an existing identity is
  allowed. The existing WhatsApp number cap and the policy cap intersect.
- **Enforcement:** current plan, product, parent/tenant and global gates remain
  an intersection. Capacity checks and connection writes share a tenant lock;
  credential refresh cannot be used to switch to a new identity above the cap.
  Workers recheck enabled/allowlisted services. History and disconnect remain.
- **Concurrency:** separate owner-only policy save compares the observed plan
  policy revision and audits old/new policy. It does not submit or change prices.
- **Scope:** only implemented channel and connector types. Do not expose
  monthly quotas until the owning dispatch/creation paths enforce durable usage.
  Existing connections and billing records are not migrated or deleted.
  Website chat has one implicit account per workspace, with no separate saved
  setup identity. Its policy controls access only; a connection cap is rejected
  rather than counting visitors, bots or unrelated WhatsApp-link widgets.
  Connector policy counts and gates the actual catalog only. Dedicated payment
  and incoming webhook setup retain their existing module controls; those
  provider enums are not advertised as common catalog connectors.

## ADR-100 — Explicit native visual-flow channel controls

- **Status:** implementation in progress, 3 December 2026.
- **Decision:** expose the existing native bindings/capabilities APIs beside the
  visual editor. A distinct WhatsApp checkbox preserves the legacy default.
  Native connections require a published active graph and retain account-local
  priority. No select action performs a write; explicit Save submits the whole
  configuration. Preserve unavailable saved rows for explicit removal.
- **Concurrency:** return a deterministic configuration revision and compare it
  under the existing flow row lock before replacing bindings. New browser
  clients always submit it; older API clients retain their existing contract.
  Browser account changes invalidate the editor's channel controls.
- **Scope:** no replacement graph engine, new transports, wallet or pricing
  changes. Server capability validation remains authoritative. Separate runtime
  integration tests establish local behavior; live Meta delivery needs a real
  connected account and is not inferred from browser fixtures.

## ADR-099 — Typed Email designs and durable SMS schedules

**Accepted for scoped local implementation, 3 December 2026.** The owner
requested the confirmed WhatsOmni feature/control gaps, retaining Nexa Flow
branding and working WhatsApp behavior. The messaging slice follows the task
plan; root coordinates its additive shared schema and migration checkpoint.

- Extend reusable Email content with an optional versioned design of bounded
  heading, text, image, CTA/button and divider blocks. The server validates the
  same typed document used by the editor, escapes all user text, accepts only
  safe HTTPS links/images and generates fixed HTML plus a plain-text fallback.
  Never accept arbitrary caller HTML. Existing plain-text templates and clients
  remain supported. Editing plain body content without a design clears a visual
  design instead of silently sending obsolete visual content.
- Preview is an explicit sandboxed view of that renderer. Image upload reuses
  existing storage and media validation under the existing marketing-management
  permission. Save, reopen, reuse and campaign sending use the same document;
  changing format requires explicit operator action and retains the plain
  fallback. Existing accepted-transport and opted-out contact rules remain.
- Reuse the SMS send log as the per-recipient schedule/outbox, with additive
  scheduled/claim/actor/contact/idempotency metadata. Only explicitly scheduled
  rows enter the due scanner, so old send logs are never dispatched. Snapshot
  the existing audience at schedule time and recheck contact ownership, recipient
  identity, opt-out, workspace/partner status, actor permission and enabled
  gateway before the atomic due claim and immediately before the HTTP write.
- Cancellation wins only before the durable send claim. A recorded accepted
  gateway response is distinct from delivered-to-phone; explicit gateway
  rejection is FAILED. An unconfirmed response or interrupted claimed send is
  UNKNOWN, shown for operator review and never automatically retried. Redis
  failure retains the database schedule, and startup can recover its scanner.
- SMS templates are tenant-scoped content only. They do not send on save or
  create a new audience/consent system. Existing provider presets retain their
  configurable generic-gateway contract; native provider integrations and
  delivery receipts are not inferred from the preset name.
- Validate scoped CRUD/RBAC, safe rendering, durable race/cancel/rejection
  behavior, schema migration preservation and full UI button outcomes on local
  fixture data. Real provider acceptance, sender approvals, receipt processing
  and deployment remain separate acceptance. Rollback stops the schedule worker
  and returns to the previous application while retaining additive data/history.

## ADR-103 — Durable Email campaign snapshot and recipient claims

**Accepted for local implementation, 3 December2026.** The owner requires the
full marketing backend, beyond reusable content and a transient send loop.
Reuse existing segments, sender transports, typed designs and email-only
unsubscribe; do not add a new audience system or alter WhatsApp billing/consent.

- Persist an immutable EmailMarketingCampaign with explicit draft/send/schedule
  intent and tenant+client-request identity. Snapshot up to500 eligible contacts,
  deduplicate normalized email addresses, and create EmailMarketingDelivery rows
  under one transaction. Foreign audiences, changed idempotency payloads and
  invalid designs are rejected. Existing plain content remains supported.
- A due worker locks the campaign before claiming one pending delivery. This
  serializes cancellation/start with claims. Cancel removes only pending work;
  an already claimed write may finish and remains visible. Persist each accepted,
  failed, skipped, cancelled or unknown recipient and derive campaign status.
- Recheck the original operator's TEAM_MANAGE and CAMPAIGN_SEND, workspace and
  parent status, campaign entitlement, exact contact/email and address-level
  email-only opt-out immediately before provider write. Retain the shared
  optedOut exclusion without setting WhatsApp opt-out during email unsubscribe.
- SMTP/Resend acceptance is distinct from inbox delivery. Stable provider keys
  accompany each claim. Definite recipient rejection can be FAILED; lost or
  interrupted acknowledgement is UNKNOWN and never automatically repeated.
  Marketing mail cannot fall back to another transport after an uncertain write.
  A post-send database failure retains a diagnostic claim, never a false FAILED.
- The legacy broadcast API enqueues the same durable campaign and reports queued
  counts with zero sent at submission. New UI provides draft/send/schedule,
  history/details, refresh, explicit draft start and cancellation. Repeated
  clicks reuse a request identity; no content is sent on template save or preview.
- Root owns additive schema/migration and queue registration. Verify real local
  database/HTTP races, unknown outcomes, consent and UI controls with provider
  doubles. Stop the worker and retain campaign/delivery history for rollback.
  Production sender approval, delivery receipts and deployment remain separate.

## ADR-101 — Support thread identity and existing-data Admin filters

**Accepted, 3 December 2026.** The approved reference-control pass found that
Partner support could display an old ticket response after selecting another
ticket, while a reply still targeted the new selection. Guard request/session
identity, retain drafts by ticket, and serialize mutations. A changed browser
account invalidates the surface; no old draft may cross that boundary.

Add Partner search/priority/clear filters over its existing authorized ticket
set, Platform Staff search/status/role filters over its existing roster, and a
SuperAdmin workspace selector over the existing tenant-scoped ticket filter.
Workspace options expose only ticket-owning workspace IDs/names under the same
platform ticket read guard. No global customer/user administration permission is
inferred from this endpoint. These changes add no assignee field, quota schema,
entitlement, price, credential or billing route. Preserve reply/internal-note
scope and verify stale requests, draft switching, failures and role boundaries.

## ADR-105 — Scoped Inbox discovery before pagination

**Accepted for local implementation, 4 December 2026.** MeAPI's authenticated
Inbox exposes additional activity controls; retain Nexa Flow components and
the existing conversation-read boundary. Add bounded server search and
composable call/missed-call, referral and active-visual-flow predicates before
offset/cursor pagination. Existing callers without these parameters retain
their behavior. A phone-masked operator cannot probe hidden numbers through a
new search predicate. Hidden campaign messages do not enter message search.

Call history requires the current calling capability and freshly revalidated
actor/number scope, and never returns signalling or call control secrets. From
ads uses saved signed referral fields. Bot active is explicitly our persisted
unpaused RUNNING/WAITING visual-flow state; the reference button's exact backend
meaning was not observed. Do not fabricate an AI activity inference. As FlowRun
has no Conversation relation, first find at most 5,001 eligible conversation
IDs under all current base restrictions; above 5,000 return FILTER_TOO_BROAD
with narrowing guidance. Never silently truncate, scan another tenant or add
a foreign key that changes existing conversation-delete behavior.

Debounced search, request cancellation and endpoint/session-bound snapshots
prevent late queries or another account from replacing the visible list. Keep
the existing quick-reply workflow, selected draft and normal Inbox filters.
No schema, provider operation, budget, wallet or direct Meta billing changes.

## ADR-104 — Recover temporary identity-check failures without losing sign-in

**Accepted for local implementation, 4 December 2026.** The actual screen sweep
found that `/auth/me` 429 was treated as a confirmed sign-out. Its helper
swallowed every failure; the route gate then cleared credentials. Platform
renewal had the same clear-on-any-error behavior. Keep API authentication and
rate limits authoritative and unchanged; do not add an auth/permission cache.

- Confirmed401/403 keep the existing rejected-session contract. Network, 429,
  server or malformed-success failures remain distinct typed temporary errors.
  Strict auth gates receive renewal failures instead of proceeding on an
  unverified bearer; ordinary access consumers keep their non-throwing contract.
  Renewal promises stay shared and bound to the original browser session.
- Protected pages expose no user or permissions until a fresh identity check
  succeeds. A root-layout client recovery surface works before any portal shell
  can render. Retry is explicit, with numeric/HTTP-date Retry-After support,
  a 24-hour maximum display wait and a 15-second identity/renewal request bound.
  No timer automatically repeats a request. Existing saved drafts are untouched.
- A gate's own confirmed clear/redirect is terminal, so cookie bootstrapping
  cannot restart during navigation. Account replacement invalidates old results;
  logout removes old recovery actions/timers. Google/passkey completion keeps
  newly installed tokens on temporary verification failure and still rejects
  confirmed denials or changed originating sessions.
- The shared recovery provider also remounts page-owned state when one known
  non-null session identity is replaced by another. This closes the interval
  where a page can render the former account's lists, selected IDs or dialogs
  after the new identity check but before its data loads. Ordinary token rotation,
  initial anonymous cookie bootstrap and a confirmed clear do not remount.
  Realistic distinct-account fixtures hold both identity and list responses,
  reject old-ID requests under the replacement bearer and preserve same-user
  unsent forms across rotation.
- Verification covers typed/malformed failures, strict/default renewal sharing,
  confirmed rejection, capped waits, deferred old-account responses, saved-draft
  recovery and platform denial with sign-in navigation held pending. Rollback
  restores the prior frontend; there is no schema, API, rate or billing change.

## ADR-106 — Customer-owned WhatsApp Ads preparation and scoped first-touch reporting

**Accepted for local implementation, 4 December 2026.** Fresh authenticated
MeAPI inspection confirms that its preparation workflow hands ad creation,
review and payment to the customer's own Meta account. Implement that behavior
with Nexa Flow components; do not call the existing paid Marketing API draft
creator or alter AdPlan, wallet, billing, provider routing or general chatbots.

- Add a separate tenant-owned WhatsAppAdSetup with exact Meta phone identity,
  bounded display labels/prefill, optional reviewed published-flow reference,
  creator and revision. A stable client request key plus canonical hash prevents
  duplicate creates or payload substitution. Updates compare the revision.
- Validate current operator/tenant/parent/feature and visible owned number at
  each read/write. A saved missing number/flow remains a disclosed unavailable
  choice, never silently reassigned. No connection token is returned or stored
  here. Selecting a flow is reviewed metadata and does not retarget triggers.
- Saving, preview and clipboard actions make no provider write. A phone test
  is a prefilled external link, not an automatic send. New chatbot starts in
  the existing inactive draft editor and still requires publication.
- Results use signed saved WhatsApp first-referral fields, current number and
  assignment/chat/export permissions, bounded date ranges and honest ad/day
  groups. Do not fabricate placement, paid spend or a conversion from a click.
  The older CTWA report may reuse the same scoped service without changing its
  response contract. CSV exports follow the same filters and formula defenses.
- Durable lead follow-up, repeated referrals and explicit conversion signals
  require their own policy/outbox design and acceptance. The setup table is
  not a shortcut for storing or dispatching those automations in arbitrary JSON.
- Root owns the additive generated migration, canonical fresh/upgrade rehearsal
  and route registration. Rollback restores the preceding app while retaining
  the additive setup records; no destructive migration is needed. Live Meta
  acceptance and production deployment remain separate.

## 4 December 2026 — Customer-owned AI copywriting and ad analysis

AI Studio remains a reusable text-draft workspace. The customer explicitly selects
`COPYWRITING` or `ADS_OPTIMIZER` on a customer TEXT provider in the existing Hub.
Legacy null module selections preserve AI Agent/Voice Preview behavior and do not
automatically opt a key into these new operations. No schema migration is needed.

`POST /ai/copy` and Meta's optimizer use only the current tenant's CUSTOMER Hub
context and active owned vault keys. They do not call the platform Anthropic
helper, assert a Nexa wallet balance or debit it. Other callers of the legacy AI
helper keep their existing behavior. BYOK usage tokens are recorded; absent
provider prices are not presented as free usage. The provider's bill controls.

Permission/feature-gated, private no-store capability endpoints expose only
configuration availability and a setup explanation. They do not decrypt keys,
perform a live provider test or claim model/billing readiness. Generate rechecks
the selected module and active own key; a disconnected connection or removed
module fails closed. Support/impersonation and non-customer actors cannot spend
customer keys through these routes. The new operations use the existing pinned
public HTTPS request transport with redirect rejection, a 1 MiB response cap and
bounded schema-validated JSON. Invalid output is not applied. Public failures do
not echo provider payloads or credentials.

Manual Meta/Google account reporting, Ads planner fields and WhatsApp Ads
setup/results remain independent of AI. Meta Ads concerns the connected ad
account; WhatsApp Ads saves the opening message and reads stored conversation
attribution. Publication, ad budgets and provider payment remain separate. Ad
image editing retains its own tested customer OpenAI-key requirements.

Local acceptance for this slice is tracked in
`docs/CUSTOMER_AI_SETUP_2026-12-04.md`. It does not establish live provider delivery.


## YouTube live-chat chatbot and marketing workspaces — 5 December 2026

The user explicitly requested SMS marketing, email marketing, Instagram DM
chatbots, a fresh cleanup and all three YouTube capabilities (publishing/Shorts,
comments and live-stream chat). Instagram reuses existing versioned native flows
and fallback AI bindings. Comment-to-DM remains its own continuation workflow.
Dedicated navigation makes those receiving-channel differences visible; it does
not grant channel or product access. Broken links into Business-Admin-only
editors are removed for Team Leads without changing server authorization.

YouTube live rooms use separate additive YouTubeLiveChatSettings and
YouTubeLiveChatReceipt tables instead of masquerading as DMs or video comment
threads. Tenant-composite setting relations and unique per-account message
receipts bind every decision to the verified channel, broadcast and live room.
Approved keyword text, explicit consent/enable, a separate default-off install
flag, provider-paced polling and durable claims precede public sends. Uncertain
insert results are never automatically resent. Existing encrypted SocialAccount
OAuth and youtube.force-ssl grants are reused with explicit same-channel
re-authorization; upload permission alone cannot activate room replies.

The migration creates two tables and indexes without rewriting legacy rows or
financial/auth records. Historical and production tracks use identical generated
SQL. Fresh/upgrade rehearsals precede the isolated preview upgrade; production
application remains a separate release. Rollback disables room settings and the
flag/stops its worker, retaining receipt history and additive tables.

SMS/Email sender/template/schedule/history boundaries keep existing APIs and
permission checks. Fresh views remain mounted to preserve drafts. No customer
data, functioning provider integration, prices or saved credentials are removed
as part of the UI cleanup. Live-provider actions are excluded from local QA.

## Chair Manage conditional template submission —13 December2026

The existing shared Chair Manage connector requires exact approved body-only template evidence and conditional, event-idempotent submission. Add a tenant/event-unique ApiTemplateSendAttempt ledger independent of key and Inbox-message deletion: HTTP logs cascade with API keys, and ordinary Message rows are created after acceptance, so neither can safely prevent resubmission after a lost response. Persist SENDING before external I/O and retain ACCEPTED/UNCERTAIN/CANCELLED outcomes; never automatically retry a claimed event. Raw keys and rendered variables are excluded from the ledger. Existing provider abstraction, direct-Meta billing, compliance, throttle and signed webhook pipeline remain authoritative. External Meta content is verified at the final boundary, with local authority rechecked afterward; this is point-in-time verification, not an atomic lock inside Meta.

Use the existing serializable starter importer for distinct Salon and Restaurant/Café catalogs. Installation creates drafts and inactive/unpublished chatbots; it does not approve/publish Meta assets or write Chair Manage bookings/orders. Human WhatsApp Calling, device dialing and optional AI voice calling remain distinct. See docs/CHAIRMANAGE_CONNECTOR.md for the exact client-compatible contract, migration/rollback rules and remaining cross-product acceptance limits.

## ADR-107 — Lead sources, import history and self-playing feature demos

Property portals, directories and form tools can post an enquiry to a private
URL (`/webhooks/leads/:token`). `LeadSource` holds the settings and
`LeadSourceEvent` each lead. The token is the credential: it is stored hashed for
lookup and encrypted for display, masked in request logs, and replaced on
rotation. `tenantId` always comes from the stored source, never the payload.

The endpoint stores the lead, answers 200 and then works through the actions
(contact, private note, agent, template, tag, deal, chatbot, alerts). An advisory
lock and the dedupe window keep repeats out, and a claim on the row means each
action runs once. Interrupted leads are finished by the worker. Sends use the
existing template path, so opt-out, quota, billing and throttling stay in one
place. Marketing templates need the source's recorded consent, and that consent
never clears an opt-out. Raw payloads are deleted after 30 days. IndiaMART can
also be fetched with the customer's own key; both routes share the lead ID.

`ContactImport` records counts per import, grouped by a key the browser sends
with each chunk. It stores no rows, and failing to write it never blocks an
import.

Meta signup accepts its result from any HTTPS `facebook.com` host, names the two
unsupported endings, and retries the idempotent message subscription once.

Public feature pages share one demo engine (`FeatureDemo` with `demoScenes`).
The server renders the finished state, so it reads without JavaScript and with
reduced motion. Every scene uses sample data and must match a shipped feature.

Not built then: WhatsApp Business app coexistence (now ADR-126) and an MCP connector for AI apps.
Both need their own design. Both migrations only add tables.

## ADR-108 — Wallet entries queue on a row lock; race errors are not server faults

Wallet entries ran in Serializable transactions without a retry. When several
arrived together Postgres aborted all but one, and `debitMessage` only logs a
failure because the message is already sent: 20 parallel debits recorded 2. The
same path credits auto-recharges after the card is charged.

`walletLedgerTransaction` now locks the wallet rows (`FOR UPDATE`, ordered by id,
so transfers cannot deadlock) in a Read Committed transaction and retries a
conflict with other Serializable wallet work. Balance checks, the unique
reference and the ledger row are unchanged. A wallet's first creation uses
`ON CONFLICT DO NOTHING`, because a failed insert aborts the transaction.
Approving a recharge request commits the decision and its credit together.

A debit could still be refused after a send when a prepaid balance ran out
between the check and the charge; ADR-109 changes that.

Races (P2002, P2003, P2025, P2034) answer 404 or 409 and are still captured.
Unreadable or oversized bodies answer 400 or 413. The WhatsApp webhook accepts
4 MB, because Meta sends batches of up to 3 MB.

## ADR-109 — A sent WhatsApp message is always charged

Owner decision, 2026-12-23. `debitMessage` runs after the message has gone out,
so it now passes `allowNegativeBalance`: if other sends used the last credits
between the check and the charge, the balance goes below zero (or past a
postpaid credit line) instead of the message going uncharged. The ledger row and
the once-per-message reference are unchanged, and the next top-up clears the debt.

Every sender calls `assertCanAffordMessage` before each message, so an empty
wallet still stops new sends and the debt is limited to messages in flight.
Reservations, AI and workflow charges keep the balance limit. A wallet suspended
between send and charge still refuses the entry, which is logged.

## ADR-110 — Chatbot keywords match whole words; fallback, handover and publish are explicit

A keyword now matches a whole word in any script, so "hi" no longer fires on
"this". A chatbot matched by AI intent is tried after keywords and before
message-received bots. When nothing matches, one configured fallback message may
go out, at most every four hours, never to an opted-out contact and never within
24 hours of a teammate's reply. Publishing a chatbot activates it, unpublishing
deactivates it, and an agent-transfer step pauses the bot in that chat for 24
hours. When two bots match, the older one runs.

## ADR-111 — A chatbot can hold until a payment link is paid; AI has a daily limit

`PAYMENT_LINK` sends a Razorpay link from the business's own account through
`requestPaymentInConversation` and leaves the run WAITING on itself. When
`syncPaymentLink` moves the order to PAID or CANCELLED it makes that run due in
the same transaction; the step's deadline (at most seven days) does otherwise.
The step then reads the order from the database, asking Razorpay once more if it
is still open, and follows Paid or Not paid. A chat message never counts as proof
of payment. The older `PAYMENT` step (WhatsApp order details) is unchanged.

`Tenant.aiDailyCapCents` sits beside the monthly limit, counts from midnight UTC
and is enforced in `assertAiSpendAllowed`, with one alert a day.

## ADR-112 — AI apps connect by OAuth and see no chats or full phone numbers

Claude, ChatGPT and other MCP clients use `POST /mcp` (stateless JSON-RPC).
Sign-in is OAuth 2.1: public clients register themselves, PKCE S256 is required,
and a business admin approves each connection at `/ai-apps/connect`, which shows
the address the app returns to. Codes last 5 minutes and work once; access tokens
last an hour; refresh tokens rotate, and reusing an old one ends the connection.
Only hashes are stored. Every call rechecks that the connection is live, the
approver is still an active business admin and the account is active.

Tools take the tenant from the connection only. They return counts, campaign
results, chatbots, templates and contact names with the last four phone digits.
Sending is a separate permission, off by default. It takes two calls: prepare
returns the exact text, send uses that prepared message once within 15 minutes,
through the normal template pipeline (opt-out, compliance, throttle, wallet). An
account's AI apps share 25 sends a day. The server cannot prove a person said
yes; the split and the tool annotations let the AI app ask.

At deploy, the reverse proxy must pass `/mcp`, `/oauth/ai-apps/*` and
`/.well-known/oauth-*` to the API, and the platform API and web URLs must be the
public https ones. WhatsApp Business app coexistence came later (ADR-126).
## ADR-113 — An API key can be read-only, and buttons share one height

`ApiKey.readOnly` (default false, so existing keys are unchanged) refuses every
method except GET, HEAD and OPTIONS in `authenticateApiKey`, the one place all
API-key requests pass through. It is chosen at creation and audited; to widen a
key, create a new one.

`nx-workspace-button` is 40px on a computer and 44px on phones. Compact row
buttons use `min-h-8`. Do not set other heights per page.


## ADR-114 — A domain goes live only when verified, and removed people keep their history

- **Domains:** `PATCH /domains/:id` to `LIVE` or `SSL_ACTIVE` needs both DNS records
  and the certificate verified, for Super Admins too. A partner cannot lift a
  suspension made by the platform team.
- **Partner team:** removing a member sets `UserStatus.DELETED` and ends their
  session. `AuditLog.userId` has no cascade, so a hard delete failed for anyone
  with history. Adding the same email back reopens the account with a new
  password and a new session version.
- **Workspace status:** a Super Admin status change clears cached sign-ins at once.
- **Branding:** picture and font links must be http(s); `null` clears a picture.
  Values are cleaned again when the brand CSS is made.
- **Commissions:** totals cover one currency, the one with unpaid money first.
- **Inbox:** labels change with one atomic database write. Teammates delete their
  own notes; admins and team leads delete any. Assignment and note deletion are audited.

## ADR-115 — Public solution and integration pages, and scroll effects

- `/solutions` and `/integration-library` are public and indexed. `/integrations`
  stays the signed-in page. Each integration listed must exist in the product.
- Reseller and white-label pages are indexed because they now carry real content.
- Scroll effects live in `components/marketing/motion`. Content is in the page
  without JavaScript, and nothing moves when reduced motion is on.
- `overflow: hidden` on a parent breaks scroll timelines; use `overflow: clip`.

## ADR-116 — Homepage proof comes only from published records

**Date:** 2026-12-23

**Context:** The homepage gained product showcases and places for customer
reviews, news mentions, customer logos and certificates. We hold no such proof
in the repository, and invented proof would mislead visitors.

**Decision:**
- Reviews, mentions, logos and certificates are `CmsContent` records of type
  `TESTIMONIAL`. `data.kind` is `review`, `press`, `customer` or `certificate`,
  with optional `source`, `link`, `image` and `rating` (1 to 5). No migration.
- A Super Admin adds them in Website content. Only `PUBLISHED` records reach the
  public page. Logo, news and certificate sections stay hidden while empty; the
  review band shows product facts instead.
- Links and pictures must use `https://`. The API rejects others and the public
  reader ignores them. No average rating is calculated from chosen reviews.
- Homepage samples are labelled as samples, stop when used (ADR-124) and do not start for
  visitors who prefer less motion.
- Cards that spread from the logo grow as one grid. Separate timings per card
  let them cross each other in the middle of the scroll.

**Consequence:** Existing `TESTIMONIAL` records without a `kind` are not shown on
the homepage until an admin edits them.

## ADR-117 — The product film is rendered from code

**Status:** Replaced by ADR-118.

**Date:** 2026-12-23

**Context:** The tour film has to show the chatbot builder and every main area,
and stay correct when the product changes. Real screens hold account data, and a
manual screen recording cannot be repeated.

**Decision:**
- `scripts/product-film/film.html` holds every scene. `record.mjs` stops the
  page clock at each frame and saves it; `encode.swift` joins the frames into an
  H.264 MP4 with Apple's encoder. No extra packages are needed on a Mac.
- All names, orders and figures in the film are samples and are labelled so.
- The film has no sound. Text is on screen, and a WebVTT caption file goes with
  it. macOS voices are not used because their licence excludes commercial use.
- `src/components/marketing/motion/tourChapters.ts` lists the chapter times.
  Change it, the caption file and the film together.

---

## ADR-118 — The product film is a recording of the real app

**Date:** 2026-12-23

**Context:** The film in ADR-117 was a drawing of the product. Visitors should
see the product itself, but real accounts hold customer data, and a recording
made by hand cannot be repeated.

**Decision:**
- `scripts/product-film/seed-sample.mjs` fills a throwaway database with a
  sample shop. It refuses any database that is not local or whose name does not
  end in `_tour`.
- `record-app.mjs` signs in and works through the app with a visible pointer.
  Its traffic goes to an API on the sample database, and every address outside
  this computer is blocked, so no message can be sent.
- `compose.swift` adds the camera moves, pointer and captions, and writes the
  MP4 with Apple's encoder.
- Time spent waiting for a page to load is cut out. Nothing else is changed. The
  film never shows a sent campaign, a payment or an AI reply, because those need
  outside providers.
- Every scene is labelled "Sample shop".
- `tourChapters.ts`, the caption file and the film change together. The recorder
  prints the chapter times.
- Chatbot steps without saved positions (templates and AI drafts) are laid out
  with `tidyLayout`, so the lines read from left to right in the film and in the app.

## ADR-119 — Homepage scenes size themselves from their own box (2026-12-23)

The channel phone, the integration rings and the "One inbox" cards used fixed
pixel offsets, so they overlapped on small phones and grew past the screen on
large ones. They now take their size from their container and the screen height.

- The rings use one script clock and positions relative to the box. They stop
  off screen, while someone points at or tabs into them, (ADR-124 removed the pause button)
  and for visitors who prefer less motion.
- The "One inbox" cards sit in columns of 2, 3, 4 and 5 and grow from one point
  at one rate, so they cannot cross. Below 1024px they are a plain grid.
- All links are in place without scripts.
- `homepage-showcase.spec.ts` checks six widths for overlap and overflow.

## ADR-120 — Inner public pages show the real workspace (2026-12-23)

Feature, product, solution, industry, integration, pricing and partner pages
used the same drawn demo everywhere and never showed the app itself.

- `pages/screenCatalog.ts` is the one list of workspace pictures and says which
  page uses which. The pictures in `public/product` are cut from the recorded
  tour (ADR-118), so the shop and its customers are samples and the pages say so.
  After a new recording, cut them again.
- `pages/Screens.tsx` holds the shared blocks: picture cards, numbered rows,
  hero facts, sample messages and the demo band.
- `content/integrationExtras.ts` holds sample messages, questions and related
  features for each type of integration. Answers describe what works today.
- The tour's music is made by `scripts/product-film/music.swift` from sine waves
  and noise, so there is no licence to track. It joins the finished film without
  encoding the picture again; run it after `compose.swift`.
- `inner-pages.spec.ts` checks that every picture and link exists.

## ADR-121 — Sign-in and sign-up have their own side picture (2026-12-23)

- `AuthStory` draws both pictures from HTML and CSS. Every size is a share of the
  picture's width, so pieces cannot collide on any screen. It never touches the form.
- The heading, text and note still come from the published "Website & sign-in
  content"; built-in words are only the fallback. On a partner's domain the
  picture uses the partner's initial and colour, and our free plan is not mentioned.
- No customer logos or customer counts are shown until real ones exist (ADR-116).
- Motion stops when used (ADR-124) and is off for people who prefer less motion.

## ADR-122 — Accounts are connected by signing in, never by typing a token (2026-12-24)

Customers were asked for WABA IDs, Page IDs and access tokens on six screens.
Those forms are gone; each channel has one "Connect now" button.

- `assertManualConnectAllowed` refuses typed Meta and Google Ads credentials on
  the WhatsApp, Instagram, Social, Meta Ads and Google Ads routes with 403.
  Saved connections keep working and a saved token can still be removed.
  `MANUAL_CREDENTIAL_CONNECT_ENABLED=true` reopens the routes for an operator
  recovery; there is no screen for it. **Risk:** where Meta sign-in is not set up
  or approved, nobody can connect a new account until it is.
- The Meta sign-in has a purpose, `publish` or `inbox` (see
  `META_PUBLISHING_CONNECT.md`). `inbox` subscribes the Page to message events
  itself, so there is no webhook step for the customer.
- `account_type` is no longer requested from Meta: that field does not exist on an
  Instagram account reached through Facebook Login.
- Meta Ads no longer needs a typed ad account ID. One account is saved directly;
  with several, the person picks from a list held encrypted for ten minutes for
  that person only. Google Ads still needs the customer ID, but no token.
- Ads sign-in is now tied to the browser that started it, and the person's
  permission is checked again when it returns.
- Services without a sign-in flow for us (Telegram bot, payment gateways, SMS,
  email, AI providers) still use their own keys.

## ADR-123 — One plan-length rule, and history for every change (2026-12-24)

- `lib/planPeriod.ts` is the only place that turns a billing cycle into an end
  date or a monthly amount. Super admin and partner plan changes used to treat a
  quarterly plan as one month, and revenue figures counted its full price as
  monthly. Month-end dates now stay in the target month (31 January + 1 month is
  the end of February).
- `queryBoolean()` replaces `z.coerce.boolean()` in routes, which read the text
  `false` as true.
- `auditAfter(action, resource)` records a change on routes whose service writes
  no history itself. It stores field names only, never values, so keys and message
  text cannot reach the log.
- Platform-level history uses `tenantId: null`. Entries that skipped a super admin
  without a tenant, or used a product or user id as the tenant, never got saved.
- Super admin AI tools run as the platform: no customer wallet is checked or
  charged. Their token use goes to the server log, because `AiUsage` needs a tenant.

## ADR-124 — No pause buttons on public pages (2026-12-24)

- The owner asked for the round pause buttons to go from every moving sample on
  the public, sign-in and sign-up pages. They were removed, not hidden.
- Movement still stops for good when someone picks a sample or reaches it with
  the keyboard, stays off for people who prefer less motion, and rests while off
  screen. Video players and "Pause bot" in the inbox are real controls and stay.
- Trade-off: a reader using only a mouse has no separate stop control, which
  WCAG 2.2.2 asks for on content that moves by itself for over five seconds.

## ADR-125 — Chatbot lists branch like buttons, inside Meta's limits (2026-12-24)

- A list step can wait for the customer's choice and open a separate path for each
  row, using the reply-button machinery: one-time ids, one claim per tap, a
  "typed" path and a 24-hour expiry. New lists do this. Saved lists without
  `waitForButtonReply` continue straight away, as before.
- `WA_LIMITS` and `interactiveStepProblem()` in `packages/shared` hold Meta's rules
  for buttons (3, titles 20 and different), lists (10 rows, titles 24, descriptions
  72, body 4096), link buttons and headers/footers (60). The builder counters, the
  Check button and publishing all use them. Drafts save with problems; publishing
  does not. Text with variables is measured only when it is sent.
- The step menu groups come from `NODE_CATEGORIES`: Ask, Messages, Media, Logic, AI,
  Sell, Team and Data. Triggers are grouped by source, and ones that can run after
  the 24-hour window tell the user to start with a template.

## ADR-126 — One number in the WhatsApp Business app and here (2026-12-24)

- Meta calls this coexistence. "Connect Business app number" opens Embedded Signup with
  `featureType: whatsapp_business_app_onboarding`. Meta's popup may return no phone id, so
  the server reads the account's phones and trusts only `is_on_biz_app` from Graph.
  These numbers are already registered: the PIN step, deregistering and registering
  are refused while the number is linked to the app.
- After connecting, contacts and past chats are requested once each through
  `smb_app_data`. Meta allows it for 24 hours. A failed request frees its claim so
  the owner can retry from the number card.
- Three webhook fields must be switched on in the Meta App dashboard, under WhatsApp,
  Configuration: `smb_app_state_sync`, `history` and `smb_message_echoes`. They are saved
  before Meta gets its answer, and saving is idempotent on the provider message id.
- Imported data records the past. It starts no bot, sends no outbound webhook and
  debits no wallet. Only messages typed on the phone after connecting send the
  `MESSAGE_ECHO` developer webhook. Phone contacts get no consent (`optedInAt` stays empty) and stop at
  the plan's contact limit. Imported chats never open the 24-hour reply window. A
  STOP found in past chats is honoured unless the customer agreed again later.
- Messages typed on the phone are saved as human replies (`Message.sentFromApp`).
  Edits and deletions made on the phone are not mirrored yet.
- `account_update` with `disconnection_info` marks the number disconnected.
- Meta fixes these numbers at 20 messages a second. `SEND_PER_SECOND_LIMIT` is 20 by
  default; raising it needs a separate cap for these numbers first.
- Not tested against Meta: it needs an approved app and a real Business app number.
- VPS releases read `production-migrations`. The migrations from 2026-12-23 on and
  `20261213010000_exact_template_api_attempt` were only in the reference folder, so a
  release would have failed its schema check. They are now in both. A fresh deploy
  and an upgrade were rehearsed on disposable databases with no drift. If
  `ApiTemplateSendAttempt` was created by hand on a server, mark that migration as
  applied there first.

## ADR-127 — One partner portal, and platform holds stay with the platform (2026-12-24)

- A partner sees the same partner menu on every page, including wallet, billing and
  support. The support-session banner shows there too, so a session can be ended.
- A partner cannot lift a suspension placed by the platform, revive a deleted
  customer, or delete and re-add a suspended domain. Removing a partner team member
  signs that person out at once.
- Partner API keys are created by the same service as customer keys. Keys made
  before this change could never sign in and must be created again.
- Every white-label tenant is listed under Partners. One without a saved model shows
  "Not chosen" and cannot receive a manual credit until the platform picks a model.
- A reply by text or location stamps the first response time and clears the SLA breach.
- Emails, invoices and push messages say Nexadly. Header names (`X-NexaFlow-*`) and
  plan feature keys keep the old name because customers' systems rely on them. Saved
  sign-in email defaults from the old brand follow the new wording; edited ones do not.
- On phones the header keeps the page name, search, numbers, alerts and profile.
  Appearance moves into the menu.
- The portal's brand colour is green in light and dark. Blue marks a middle status
  (scheduled, verified, sent) so it never looks the same as a finished one.

## ADR-128 — Shared settings, consent and demos (2026-12-24)

- Currency and default language belong to the workspace, so only its admins change
  them. Agents and team leads still pick the language of their own browser.
- The five AI helpers in a chat cost money and need the reply permission. They never
  read campaign messages that are hidden from the inbox.
- Editing a contact cannot clear an opt-out. Only `POST /contacts/:id/opt-in` can,
  because it asks for the customer's consent and records it. The developer API keeps
  its documented `optedOut` field; that caller vouches for consent.
- A deleted customer no longer appears in, or counts towards, a partner's portal.
  Past invoices and commissions keep it.
- Renewing an expired demo reopens it. Neither renewing nor converting a demo lifts a
  suspension placed by the platform (`tenantSuspension.service.ts`).
- Answering a closed chat reopens it, whichever way the reply is sent.
- A call menu can use only an assistant from its own workspace, and a new customer can
  be placed only under an existing partner.
- Changes to call menus, services, products, follow-up tasks, AI visibility and report
  schedules, and platform ticket replies, are now in the audit log.
- Direct Meta billing is unchanged: the customer pays Meta and
  `WALLET_BILLING_ENABLED` stays off.

## ADR-129 — Username customers, blocking and a weekly marketing limit (2026-12-24)

- WhatsApp customers with a username may never share a phone number. Meta then sends a
  business-scoped user ID. The contact keeps it in `whatsappUserId`, and until a number
  is known `phoneNumber` holds `whatsapp:<id>`, like the other channels' keys. Before
  this such messages were refused with 503.
- One place turns that key into Meta's `recipient` field (`metaAddressee`). Providers
  other than Meta need a phone, so those sends are refused with a clear reason. SMS and
  ad-audience hashing never treat the ID as a number.
- "Ask for phone number" uses Meta's own button. The number is taken only from that
  button's answer, never from a contact card the customer forwards. If the number
  already has a contact, the username-only contact is linked under it and keeps its
  opt-out. Messages already received stay with the linked contact.
- Blocking happens at Meta first and is saved only when Meta confirms. Meta allows it
  within 24 hours of the customer's last message. Blocked customers are left out of
  broadcasts.
- `Tenant.marketingWeeklyLimit` caps marketing broadcasts per customer in 7 days. It is
  off by default, set by workspace admins, and never limits replies, utility templates
  or drip sequences. Skips are listed in the campaign report.
- The "Feature previews" pages only described tools that could not be used. They are
  removed and old links open the dashboard.
- The logo is now a vector (`nexadly-mark.svg`); the PNG sizes are exported from it.

## ADR-130 — Ask Vani, portal loading and withheld-message retry (2026-12-24)

- **Vani** is the product's own AI assistant (`workspaceAssistant.service.ts`). It answers from workspace data by voice or text. It reads and drafts; it never sends, calls or changes anything. Model output is Zod-checked.
- Every portal shows a loading screen in the current theme instead of a blank page.
- A broadcast message Meta withholds (error 131049) is tried again later by itself, for a limited number of attempts, and never for opted-out contacts.

## ADR-131 — Feature switches, work queue, number health, announcements (2026-12-24)

- A feature shows to a customer only when Super Admin allows it. Customers can then turn it off for themselves (`Tenant.customerFeaturesOff`); they can never turn on what the platform or plan refuses.
- Super Admin gets a work queue of what waits for a person, a page for WhatsApp number health, and announcements to customers and partners.

## ADR-132 — Connections without manual setup (2026-12-24)

- CRMs (HubSpot, Zoho CRM, Pipedrive, Salesforce), Calendly and Slack connect by sign-in. WooCommerce connects by approving access in the store; its keys are used once to create webhooks and are not stored. Shopify webhooks are created right after sign-in. Each store or account keeps one connection when it is approved again.
- Each sign-in needs the platform's own app and these settings: `HUBSPOT_*`, `ZOHO_*`, `PIPEDRIVE_CLIENT_ID/SECRET`, `SALESFORCE_CLIENT_ID/SECRET`, `CALENDLY_CLIENT_ID/SECRET`, `SLACK_CLIENT_ID/SECRET`. Redirect: `<API>/api/v1/integrations/oauth/<provider>/callback`. WooCommerce needs only a public HTTPS API address.
- CRMs sync every few minutes by themselves, matching people by phone first. Automation tools receive only the events the customer picks. These tools still need the web address they give out.
- Store phone numbers are read with the order's country. New triggers: cash on delivery, cancelled orders, Calendly booking and cancellation.

## ADR-133 — AI credits are separate from message billing (2026-12-24)

- **Context**: customers pay Meta for messages, so money added to the WhatsApp wallet paid for nothing.
- **Decision**: `PlatformSetting.aiCreditsEnabled` (Super Admin, off by default) charges AI use to the `AI_CREDIT` wallet only. `WALLET_BILLING_ENABLED` stays off and direct Meta billing is untouched. Prices come from Credit rules (`ai.assistant`, `ai.chat_reply`, `ai.writing`, `ai.other`). The plan's `aiCreditsPerMonth` is added once per month as a ledger entry; unused credits stay. Calls on the customer's own AI key are not charged. A finished AI answer is always charged (as ADR-109).
- Business users can add money only to a wallet that pays for something.


## ADR-134 — One-click chatbot translation makes a draft copy

**Decision.** `POST /flows/:id/translate` (FLOW_PUBLISH, `flows` feature) copies the saved chatbot into one of a fixed list of languages. The copy is always an unpublished draft; the original is never changed.

**What the model sees.** Only the words a customer reads, picked from an allow-list of settings per step type. Step IDs, routes, variables, links, conditions, template names and AI instructions are never sent and cannot be changed by the answer. The answer is Zod-checked. A line stays in its original language when a placeholder or link changed, it is longer than WhatsApp allows, or it would repeat a button title; those steps are reported.

**For the owner to check.** Conditions compare words, templates need Meta's approval per language, and AI instructions keep their language, so these steps are listed after a translation. Trigger words are translated too.

**Cost.** Usage is logged as `chatbot_translation` and priced as `ai.writing`, one charge per call (about 40 lines or 3,000 characters).

**Calendly.** Its sign-in requires PKCE (S256), so the connector now sends a code challenge and verifier.

## ADR-135 — Current Claude models for AI agents (2026-12-24)

- Anthropic has retired the Claude models agents could choose. New choices: Claude Haiku 5.5 (default) and Claude Sonnet 5.6. Saved agents were moved by migration `20261224160000_retired_claude_models`; old names still resolve to a current model.
- These models set their own temperature, so the setting is not sent to them. Credit prices are unchanged.

## ADR-136 — More gateways for payment links in chat (2026-12-24)

- **Decision.** A business can connect its own Cashfree, PhonePe, PayU or Stripe account beside Razorpay and choose which one new links use. Money goes to the business; the platform wallet and Meta billing are not involved.
- **Keys.** Tested with the gateway, then stored encrypted in the Secret Vault (`metadata.chatPayments`). Other saved secrets are never used for links. Only `INTEGRATION_MANAGE` can change them, and changes are audited.
- **Which account.** `Order.paymentRef` starts with the gateway's prefix, so an open link is read from the account that made it after the choice changes.
- **Status.** We ask the gateway every minute for links under two hours old and every 15 minutes up to eight days. No webhook to set up. ID, order, currency and full amount must match before an order is paid. Razorpay keeps its signed webhook.
- **Failures.** If the gateway cannot make the link, the order is cancelled and the person sees a plain 502 message; the gateway's own words go to the log only. PayU needs the `read_payment_links` scope to check a link.
- **Limits.** PhonePe checkouts close after one hour. Cashfree, PhonePe and PayU take rupees only.

## ADR-137 — Hand-over and role fixes (2026-12-24)

- A WhatsApp AI agent now follows its fallback setting: hand over (pause the bot, alert the team), send an approved template's text and hand over, or stay silent. It also pauses after it transfers a chat.
- Suspending a member returns their open chats to Unassigned. Seats are checked in the same transaction as the change.
- A chat is given only to a member whose custom role can open it, by hand, by rule, by chatbot or by routing.
- Team and task changes need `WORKFORCE_MANAGE`, so a custom role without it is read-only there, and the pages hide those controls.
- The billing page shows contacts, agents and campaigns used against each limit.

## ADR-138 — Calls the team starts on WhatsApp, and screens for hidden controls (2026-12-24)

- **Decision.** A member can call a customer from their WhatsApp chat in the web app. Same permission as answering, plus access to the chat and its number. Never for opted-out or blocked customers, and never from a support session.
- **Permission.** Meta connects the call only if the customer allows calls. We read Meta's current answer each time; "Ask permission" is offered only when Meta says it can be sent. It goes through the normal reply path, so the 24-hour window applies. The customer's answer is a note in the chat and never starts a chatbot.
- **State.** `WhatsAppCallSession.direction` (default `INBOUND`) and the status `DIALING`. The row is saved before Meta is asked, with a placeholder call ID, so a webhook that arrives first still finds it by our callback reference. An unclear start is kept as `ENDING` and hung up when its ID arrives.
- **One call at a time.** Locks per member and per chat stop two tabs or two people dialling together. Ringing stops after 90 seconds.
- **Connected** means Meta's `ACCEPTED`, or a pick-up time in the end event if that update was lost. The microphone stays off until then.
- **Setup.** Needs `WHATSAPP_CALLING_ENABLED`, an audio relay in `WHATSAPP_CALL_ICE_SERVERS_JSON`, the `calls` webhook field and migration `20261224180000_outgoing_whatsapp_calls`. Not yet tried on a real number.
- **Hidden controls.** Platform monitor now shows accounts under a safety limit (suspend, remove limit) and the wallet-to-ledger check, which never changes a balance. The merge page lists linked profiles and can separate them.
# Chair Manage exact template bridge — 2026-12-13 (review branch)

Add `/api/public/v1/templates/:templateId/exact` and
`/api/public/v1/messages/template-exact` beside the existing public contract.
Select one active number authorized by the current API key. Exact body-only
utility or marketing evidence binds the local template ID/revision, provider template ID,
language, current approved Meta body and key/number scope. A conditional send
rejects changed evidence and records one durable per-tenant/number/event attempt
before external submission. An ambiguous attempt stays held for review and never
falls back to a BSP or another number. Contact opt-out, compliance, quota,
throttle and billing remain required. Marketing also requires a saved contact
opt-in; the send request cannot grant consent. Existing sends are unchanged.

Meta's messages API accepts template name/language, without an atomic expected
content hash or template revision. Nexadly rechecks exact current approval and
local authority immediately before sending; it cannot atomically prevent a
remote template edit between that read and Meta's message POST. Acceptance means
provider acceptance, never recipient delivery. This source is not live until
its additive migration and release checks have been completed.


## Chair Manage exact-event correlation (2026-12-13)

Reuse the existing tenant subscription HMAC v2 transport. Number-key APIs do not
provision arbitrary webhook URLs or replicate inbox/AI/broadcast logic. Exact
events carry immutable tenant/number/API-key/client-event/provider-ID evidence.
A verified early-delivery journal bridges Meta receipt-before-response races;
the accepted WAMID is linked before bookkeeping and replay emits evidence only,
never another send. Unquoted inbound attribution uses signed Meta occurrence
time and the latest actual outbound at that time; invalid time stays unbound.
The journal is additive, bounded per active number, and uses the existing
monotonic delivery rule. Existing webhook transport availability applies; lack
of delivery evidence keeps uncertainty and cannot authorize retries/fallback.


The exact bridge's signed handoff now persists deterministic WebhookLog records
before queueing. Bounded replay runs in the existing webhook worker (ten status
and ten inbound rows per minute) and reuses stable delivery/job IDs after a
crash or lost queue acknowledgement. Exact inbound evidence is metadata only
and commits within the existing Message/STOP transaction; replay checks the
saved message, original number/key/event and recipient hash. Legacy unbound
inbound handling is unchanged, and replay never submits a WhatsApp message.

## ADR-139 — Joining GitHub main with the latest app, and cache cleanup on deploy (2026-12-24)

- `main` and the latest app both implement the exact-template API. The
  `ApiTemplateSendAttempt` handlers, already released on the VPS, stay first. Two
  event ledgers must not take turns, or a retried event could be sent twice.
- `main` was merged against `792716a6`, the last release both lines share in content.
- After a healthy release, `deploy-release.sh` removes build cache and untagged
  images older than a week. It never touches volumes, media, backups or releases.
- Before a push to `main` deploys, `VPS_HOST` must be the current server. Deploying
  to the previous server would start its old database and worker again.

## ADR-140 — Numbers register themselves after Facebook connect (2026-12-24)

- **Problem:** Meta keeps a number pending until the partner calls `/register`. We left that to a separate PIN form, so numbers stayed pending when it was missed, and reconnecting did not help.
- **Decision:** Every connect and reconnect registers the number on the server. It first reads the number's status and sends nothing when the number is connected, is used in the WhatsApp Business app, or its status cannot be read.
- **PIN:** A number without a PIN gets a random one. It is not stored, logged or returned; the owner can replace it under Two-step verification. If Meta already has a PIN (133005), the screen asks for it.
- **Limits:** One attempt per connect, because Meta allows 10 registrations per number in 72 hours. A failed registration never undoes the saved connection.

## ADR-141 — Meta's 24-hour, template and handoff rules on every sender (2026-12-25)

- **Problem:** Inbox replies checked the 24-hour window, but lead follow-ups, missed-call text-back, appointment messages and `/whatsapp/send-text` sent free text without it. Two template senders did not check Meta approval. An AI agent could be saved without a way to reach a person.
- **Decision:** Those free-text senders use `replyWindow.service.ts`; an unknown or closed window sends nothing and charges nothing. Template senders accept only `APPROVED` templates. Every AI agent can always use `TRANSFER_TO_HUMAN`, and a chatbot stops when it is used.
- **Effect:** Appointment confirmations and reminders outside the window need the reminder chatbot with an approved template.
- **Open:** Broadcasts to groups, filters, uploaded lists and typed numbers do not require a recorded opt-in; the screen asks the business to choose people who agreed.
- **Inbox and forms:** A chat with no recorded customer message is now treated as closed, not left for Meta to refuse.
- **Webhooks:** `TOKEN_EXPIRING` was emitted but could not be subscribed to; it is now selectable and documented.

## ADR-142 — Template media travels with every send
Meta keeps an approved sample only for review, so `sendWhatsAppTemplate` now adds the saved image, video, PDF or carousel media for Meta and 360dialog when the caller has not. Template sync keeps our own file over Meta's expiring link, and saves a copy when Meta's link is all we have.

## ADR-143 — AI Receptionist: actions get an answer, settings do what they say (2026-12-25)

- **Problem:** The model returns either words or an action. After an action (book, look up an order, save a lead) nothing was sent, so the customer got silence. Booking could never work, because the model was not given the services, their ids or the current time. The greeting and the booking and payment switches were saved but not used.
- **Decision:** After an action without words, `aiAgentFollowUp.ts` asks the model once more for the reply, with the result. If there is still nothing to say, the team gets the chat. Another customer's contact details are never passed back. The booking switch adds or removes the booking action; the greeting opens the first reply. The payment switch is removed until an agent can really send a payment link.
- **Auto-reply:** Saving other receptionist settings no longer changes the AI Agents auto-reply switch.
- **Appointments:** Message times use the booking time zone, not the server's UTC. Messages no longer say "Reply CANCEL", because CANCEL unsubscribes the customer.
- **Knowledge markers** such as `[KB-1]` are removed from replies.
- **Cost:** An action without words uses a second AI call.

## ADR-144 — Chatbot: outside requests, live triggers and missed starts (2026-12-25)

- **Outside requests (Call an API, API-controlled message):** The builder can now set headers and a body. Customer answers are encoded in the address after "?" and escaped in a JSON body. An API-controlled message sends nothing when the API answers with an error; before, the error page went to the customer.
- **Headers are part of the chatbot definition,** so anyone who can edit the chatbot can see them. The builder says so.
- **Live checks:** A keyword chatbot needs at least one keyword, and both request steps need a full address, before publishing. Drafts can stay incomplete.
- **Missed starts:** Leads, tags and bookings made by the AI auto-reply, deals added on the Pipeline page and fresh Meta ad leads now start their chatbots. Ad leads older than 24 hours do not, because the first sync imports months of them. Actions taken inside a chatbot still start nothing, so a chatbot cannot restart itself.
- **Template triggers:** Templates and the builder now share `flowTriggerSchema`. The template list had fallen behind, so the Shiprocket starter could not be installed.
- **Drafts:** A condition that is still being filled in no longer stops the draft from saving. Publishing still checks it.
- **NAT64:** The address guard ignores addresses in `64:ff9b::/96` that a network adds beside the site's own. They are never connected to, and every other address must still be public.

## ADR-145 — Android 0.2.11: Nexadly name and a truthful offline state (2026-12-25)

- **Name:** The app is called Nexadly, like the site. The package and signing key are unchanged, so it installs over 0.2.10 and keeps the sign-in.
- **Offline state:** The app asks our own `/health` whether it is online. Android's built-in check calls a Google address, so a VPN or office Wi-Fi that blocks it made a working connection look offline and held replies back.
- **Download:** The site links to `Nexadly-Preview-0.2.11.apk`. Older files stay available.

## ADR-146 — Every upload is checked for what it really is (2026-12-25)

- **Contents:** Chat, chatbot, catalog and email uploads now check the file itself, as template uploads already did. Before, they trusted the type the browser sent, so a program renamed to .pdf could be stored and shared from our address. Office files with macros are refused.
- **Amount:** A workspace can upload 300 files an hour. The limit is checked before the file is read.
- **Not covered:** There is no virus scan, so a harmful file that is a real PDF or Office document is not detected. Storage per workspace has no total limit yet.

## ADR-147 — Businesses can see and delete their uploaded files (2026-12-25)

- **Media files page:** A business admin sees every file the team uploaded for templates, campaigns, emails, chatbots, products and posts, with its size and where it is used. Files customers sent stay with the chat and are only counted.
- **Delete:** A file that anything still needs can't be deleted. The check looks for the file's random id in every table of the workspace, so a new feature is covered without a change. Finished campaigns, sent emails, published posts and old chatbot versions don't hold a file back.
- **Never automatic:** Nothing is removed on a schedule, and deleting a template does not delete its file.
- **Records:** Every upload now records its address and name; deletes are written to the audit log, which also keeps deleted files out of the chatbot library.
- **Storage providers:** Works for disk, S3, R2 and Cloudinary. If the provider refuses, the file stays listed.
- **Super admin:** Media storage shows the disk space used by each workspace.

## ADR-148 — Template answers from Meta arrive sooner and say why (2026-12-25)

- **Reason:** Sync now asks Meta for `rejected_reason`; it never did before, so a rejected template showed no reason. Meta's live notice also carries advice, which is kept.
- **Notices:** A reinstated template is approved again. A notice we don't know, such as locked, no longer turns a sent template into a draft. A notice reaches every workspace on that WhatsApp account, and can link a template whose submission answer was lost.
- **Waiting templates:** Accounts with a template in review are checked every 30 minutes instead of every 12 hours, in case Meta's notice never arrives. `TEMPLATE_STATUS_SYNC_INTERVAL_MS` still changes this.

## ADR-149 — WhatsApp forms follow Meta's current form rules (2026-12-25)

- **Version:** Every form is built on Flow JSON 7.3. Meta no longer publishes 5.0, which one-screen forms used, so those could not be published.
- **Length:** Meta allows 20 to 40 characters in a field label and 30 in an option. A longer question is shown in full above its field, and a longer option in its description. A screen over 50 components is refused before it reaches Meta.
- **Policy:** A form cannot be published while it asks for card, bank or ID numbers, a PIN or a one-time code. WhatsApp's business policy forbids it.
- **Meta side:** Form names get a short suffix there because Meta wants them unique. A draft that Meta rejects is deleted, so failed tries do not pile up. An unconfirmed publish is kept.

## ADR-150 — Custom domains point only at an address we own (2026-12-25)

- **Target:** Every custom domain record uses `WHITELABEL_CUSTOMER_CNAME_TARGET`, or `customers.nexadly.com`. The old per-type targets were on `nexaflow.ai`, which Nexadly does not own, so a domain set up that way could have been sent to someone else's site.
- **Types:** Only a customer portal domain can be added. No portal ever answered on the partner, demo, API or tracking types. Old rows keep their type.
- **Owner:** A platform admin can add one only for a white-label partner or that partner's customer, because the host check accepts no one else.
- **Automatic checks:** Pending domains of a partner's customers are rechecked in the background too, not just the partner's own.

## ADR-151 — Shiprocket updates find the store customer on their own (2026-12-25)

- **Link:** A signed Shopify or WooCommerce order stores its number with the customer (`store_order_customer`). A verified Shiprocket update with the same order number starts the shipment chatbot for that customer.
- **Safety:** A link made by hand wins. If two stores share a number for different customers, nobody is messaged. Opt-in, pause and duplicate checks are unchanged, and a phone number in the callback is never used.
- **Limit:** Only orders received after this change are matched.

## ADR-152 — Products can be sent to the Facebook and WhatsApp catalog (2026-12-25)

- **Why:** Customers could only type a Meta catalog ID and import. Products made here never reached WhatsApp, and the Graph address was an old fixed version with the token in the URL.
- **Choose, do not type:** `GET /commerce/meta-catalogs` lists the catalogs linked to the workspace's own WhatsApp accounts. The customer picks one.
- **Send:** `POST /commerce/catalogs/:id/send-to-meta` uses `items_batch` with upsert. Items without an https photo are skipped and counted. Refusals are shown by SKU. A new item gets a WhatsApp chat link; an existing item keeps its own link and brand.
- **Access:** The number's token is tried first, then the Meta Ads connection. Tokens travel in the header only.
- **Limits:** Deleting here does not delete at Meta. At most 2,000 products. The catalog itself is created in Commerce Manager. The app needs Meta's `catalog_management` permission.

## ADR-153 — The product tour is one narrated walk through every feature (2026-12-25)

- **What:** `record-app.mjs` now shows creating an account, signing in, connecting WhatsApp with Meta and what each feature is for. Each line waits for the one before it to be spoken.
- **Meta window:** It is explained with our own card. Facebook's screens are not copied. The Connect button is shown enabled by answering the config request inside the recording only.
- **Voice:** Lines come from the folder in `NARRATION`. `DRAFT_VOICE` uses a Mac voice for a local draft. Apple's licence does not allow that in business videos, so the committed film has captions and music only until a licensed or recorded voice is added.

## ADR-154 — Plans differ by size, not features; larger plans have their own partner price (2026-12-25)

- **Status:** Accepted for local use. The live catalog changes only when the publisher is applied there.
- **Why:** AiSensy sells features by tier and adds to message rates. meapi sells every feature cheaply by the year and lets Meta bill the customer. Ours is also direct Meta billing, but our yearly prices were far above meapi's.
- **Plans:** Every paid plan has every feature. Solo ₹499, Growth ₹999, Pro ₹1,999 and Pro Plus ₹4,999 a month; about 10% less by the quarter and 33% less by the year. Numbers, agent seats, contacts and campaigns grow with the plan (`CYCLE_TERMS`).
- **Existing customers:** New rows (`nx261225_*`) are added. Old rows are never edited, so subscriptions keep their terms. The older publication stays on sale until all twelve new rows exist.
- **Partners:** Tier fees stay. Paid white-label includes 2 Full accounts and the 2-year tier 5, on top of the Basic ones; the 2-year account rates drop to ₹1,300 and ₹2,300; trials are 7 days. Tiers edited by Super Admin stop the publisher instead of being overwritten.
- **`Plan.partnerYearlyPricePaise`:** Without it a partner could sell Pro Plus for the ₹2,500 Full account rate. When set, the partner pays that amount (or the tier rate if higher) less the volume discount, and included or prepaid accounts never cover it. Moving between plans charges the difference for the days left.
- **Partner Basic:** Solo sold by a partner is inbox and broadcasts only, and the partner catalog says so. Partners see yearly plans only, because their accounts run for a year.
- **Publish:** `publish-cycle-plans.ts --dry-run`, review, then `--apply --expected-proposal-sha256 <hash>`. A local database needs no production guard.

## ADR-155 — Christmas lifetime offer (2026-12-25; withdrawn, see ADR-158)

- **Offer:** Growth, paid once for ₹25,000 plus GST, until 31 December 2026 (India time). It has Growth's limits. Meta's message charges stay with the customer.
- **How:** One plan row with the cycle `lifetime`, sold through the normal checkout. The paid term is 100 years, so expiry, renewal and downgrade never apply. The catalog and checkout stop offering it at the end time without a deploy; a payment link opened before then still counts.
- **Direct customers only:** Partners cannot assign it, because their accounts are charged by the year.
- **Popup:** Opens once per browser on public pages, after eight seconds, never over a video or while someone types. Price, limits and end date come from the live catalog. The real end date is shown; there is no invented countdown or stock.
- **Cost to watch:** Monthly AI credits continue for these customers without further income.

## ADR-156 — Learn hub films, one per task; add-on prices (2026-12-25)

- **Films:** 32 short films, one task each, for customers, agents, partners and white label. `scripts/product-film/lessons.mjs` holds the script; `LESSON=<id> record-app.mjs` records it on the sample shop with the real screens; `publish-lessons.mjs` puts film, captions and poster into `public/demos/learn` and writes `lessonVideos.ts`.
- **Where:** On top of the matching guide, on the Learn home page by topic, and from "Help for this page" in the workspace. New guides cover tasks that had none, such as raising a ticket and partner setup. Nothing downloads before play.
- **Voice:** Licensed ElevenLabs voice. Change a line in `lessons.mjs` and only that line needs a new recording. When a screen changes, record its lesson again.
- **Honest screens:** Meta's window is explained with our own card. No film sends a message to a real person or saves a real number.
- **Add-ons:** Extra agent seat ₹500 and extra number ₹799, before GST, one time. Business verification help (₹2,000) and Blue Tick help (₹40,000) are unchanged. The two prices come from `CUSTOMER_ADD_ON_AGENT_SEAT_PAISA` and `CUSTOMER_ADD_ON_WHATSAPP_NUMBER_PAISA`.

## ADR-157 — One feature list for plans, and a sourced comparison with named platforms

- **Date**: 2026-12-25
- **Status**: Accepted
- **Context**: Pricing showed plan sizes but not the tools inside a plan, and
  many built features were named nowhere on the public site. The owner asked for
  a comparison with Interakt, Wati and AiSensy.
- **Decision**: `content/planFeatures.ts` is the one list. The landing page,
  `/features` and `/pricing` all read it, and each item names what the business
  must connect. Planned tools are left out, and items behind a paused Meta
  switch disappear with it. `vendorRows()` holds the named comparison. Each
  vendor cell comes from that vendor's pricing page on the printed date, and
  "Not stated" is used when the page is silent. Rows where a rival is stronger
  (unlimited agents, calling) stay in.
- **Consequences**: This replaces ADR-089's "kinds of tools only" rule for these
  three vendors. Their prices change, so recheck the cells and the date together.

## ADR-158 — No lifetime plan; one developer guide; lessons on the homepage (2026-12-25)

- **Status**: Accepted. Replaces ADR-155.
- **Lifetime plan**: The owner withdrew it. Nobody had bought it, so the live
  plan row was deleted with an audit entry and all its code was removed. Every
  paid plan again has a monthly, quarterly or yearly term. A term's length must
  never be shown from only two choices: quarterly was read as "one month".
- **Developer docs**: `/docs` is one page with a contents list, one card style
  and one code style. It keeps its section addresses, because the app links to
  them. On `/api-docs` a request and its response share one frame.
- **Lessons**: Eleven more films cover the features that had only text or
  nothing. The homepage row plays the Learn hub films, with captions, instead of
  the six older Hindi reels, so a lesson is recorded and corrected in one place.

## ADR-159 — Nightly database copy and stricter server sign-in (2026-12-25)

- **Status**: Accepted
- **Decision**: `deploy/vps/harden-host.sh` installs a nightly `pg_dump` at 2 am
  India time that keeps seven copies in `/var/backups/nexaflow`, and only counts
  a copy that can be read back. SSH allows four tries, and fail2ban doubles the
  ban for a repeat offender up to a week.
- **Kept**: Password sign-in stays on, because the hosting company's web terminal
  is the owner's only way in. Turn it off once a key works for them.
- **Limit**: The copies are on the same server. A full loss needs the hosting
  company's server backup.

## ADR-160: WhatsApp alerts leave from the business's own number; one card confirms every save

**Date**: 2026-12-26

**Problem.** A business admin switched on the sign-in alert, saved, signed in again and got nothing. Alerts could only leave
from the platform sender and only when wallet billing was on. On live, wallet billing is off because each business pays Meta
directly, so every alert stopped before it was attempted, with no trace. The save message also appeared at the top of the
page while the button sits at the bottom, so nobody saw it.

**Decision.**
- When the platform sender or wallet billing is unavailable, send the alert from the business's own connected number with one
  of four fixed Utility templates (`account_alert_*`). It uses the same affordability, throttle, billing and opt-out checks
  as every other template send. Direct Meta billing is unchanged. There is still no free send from the platform number.
- "Set up alert messages" creates only the templates the switched-on alerts need and submits them to Meta through the
  existing template routes. An edited copy of a template is not used, because its variables may no longer match.
- An alert that cannot be sent is written to the delivery history as SKIPPED with the reason, once per alert, reason and day.
- A failed delivery receipt from the business's own number marks the alert FAILED and returns any wallet charge.
- `api.post/put/patch/delete` report each write to one shared card (`SaveToast`). It confirms only buttons whose words promise
  a saved result (save, create, add, delete, turn on and similar), waits for all writes of that press to finish, and shows the
  error if any failed. Send and test buttons keep their own page messages, because accepted does not mean delivered.

## ADR-161: Send many template drafts to Meta at once

**Date**: 2026-12-26

**Problem.** Each draft had to be opened and submitted on its own.

**Decision.** The Templates page has "Select all drafts" and "Send N to Meta".
- It calls the existing `POST /templates/:id/submit` once per draft, one after another, so every check, tenant scope, claim and
  audit entry stays per template. There is no new bulk route.
- Only local drafts that match the current filters are sent, on every page of the list, after one confirmation.
- A refused template is listed with its reason and stays selected; the rest continue. An account problem (no WhatsApp
  connection, no permission, rate limit, no network) stops the run, because every remaining template would fail the same way.
- One run sends at most 100, Meta's hourly limit for new templates on one WhatsApp account.

## ADR-169: Search pass over the public site

**Date:** 26 December 2026

- Every page in the sitemap was crawled (391 before). No broken links or repeated titles were found; the weak spot was the 221 template pages.
- Each template page now has its own English-searchable title, a description made from its message, a facts table, its other languages and six
  related templates in a circle, so each one is linked from another page (`src/lib/templatePages.ts`).
- Templates whose wording repeats an earlier one stay open to visitors but are `noindex` and out of the sitemap.
- A page title over 65 characters drops the brand name. Short guide summaries are completed in the description only.
- Structured data: breadcrumbs on guides, templates and comparisons; `VideoObject` for films that are on the page; support phone and the
  official social pages on the organization. No ratings or prices are marked up: we have no published ratings, and prices load from the live catalogue.
- `/llms.txt` lists the main pages for assistants that read it. Google does not use it.
- Live loading on a phone-size screen measured 1.7 to 2.4 seconds for the main content from India. Most of the wait is distance to the server,
  which a CDN would shorten; that belongs to the later improvements plan.

## ADR-168: The chatbot trigger opens in a popup, one button per word

**Date:** 26 December 2026

- Clicking the trigger on the canvas, or "Trigger settings", opens one popup: the trigger list on one side, its settings on the other.
  From the keyboard, select the trigger and use "Edit trigger" in the side panel.
- Words and tags are added one at a time as buttons (`TriggerWords`), typed or picked from ready-made lists. Repeats are skipped.
- A chatbot may have 100 trigger words (was 20), 40 characters each. `MAX_KEYWORDS` in `chatbotCore.ts` is the one server limit.
  This is a technical limit, the same for every plan. No plan limits triggers.
- Saving closes the popup only when nothing changed during the save.

## ADR-167: Names for Messenger and Instagram chats saved earlier

ADR-166 asks Meta for a name only when a new message arrives, so chats that
already existed kept showing "Instagram account" or "Facebook Messenger
account". Listing the inbox now starts the same lookup for unnamed contacts:
at most five per request and once per contact in ten minutes for each API
process. The list never waits for Meta, and a name the team typed is kept.

## ADR-166: Real names for Messenger and Instagram contacts

**Date**: 2026-12-26

**Problem.** Meta's message webhook carries only an ID, so the inbox showed "facebook:<page>:<id>" as the customer's name.

**Decision.** New contacts start as "Messenger contact" or "Instagram contact". After the message is saved,
`fillSocialContactName` asks Meta for the name with the connected account's own token, inside the same workspace, and refreshes the
inbox. It is not awaited, so Meta's webhook still gets its answer at once. A failure keeps the label and the next message tries again.

**Rules.** Only a label or the raw ID is replaced, never a name the team typed. The raw ID stays the contact's key.

---

## ADR-165: One success popup for every connected account

**Date**: 2026-12-26

**Problem.** Connecting Messenger showed only "Saved successfully", and Google Ads showed nothing after sign-in.

**Decision.** `reportConnected(name, detail)` opens one shared popup (`ConnectedPopup`, mounted in the root layout): "Messenger
connected successfully" with a Done button. Used for Messenger, Instagram, publishing accounts, WhatsApp numbers, Meta Ads,
Google Ads, LinkedIn, YouTube, Telegram, Google sign-in, Twilio, the Meta catalog and integrations.

**Rules.** Call it only after the connection is confirmed. A WhatsApp number that still needs its PIN, a webhook that must be
pasted elsewhere, and a cancelled sign-in do not show it. The result is removed from the address, so a reload does not repeat it.

---

## ADR-164: Early access to Messenger and Instagram for chosen accounts

**Date**: 2026-12-26

**Problem.** Public Messenger and Instagram connect is paused until Meta approves it. The pause also hid the button from
Meta's reviewer and from the account used to record the review videos, so approval could never be asked for.

**Decision.** `metaPreview` ("Messenger and Instagram early access") is a per-account feature in Super Admin, off by default.
When on, Connected channels shows the connect buttons for that account only. Meta still limits unapproved permissions to
people with a role in our app, so this gives no wider access.

**After approval.** Turn on `NEXT_PUBLIC_META_SOCIAL_PUBLIC_ENABLED` for everyone; the switch then has no effect.

---

## ADR-163: Page and Instagram webhooks from the Super Admin panel

**Date**: 2026-12-26

**Problem.** The Meta app's Page and Instagram webhooks were empty. Filling them by hand meant copying a secret verify token
into Meta's dashboard.

**Decision.**
- Platform settings has "Page and Instagram webhooks" with one "Connect now" button (platform owner only, never in a support
  session). The server calls Meta's app `subscriptions` edge with the app token; no secret reaches the browser or a URL.
- Only a missing webhook is added. One that points to another address is left alone and shown as such.
- Meta's reference says Instagram must be set in its own dashboard. We still ask, and show Meta's answer with the manual step
  if it refuses. WhatsApp is not touched.

**Limit.** Public use of Messenger and Instagram still needs Meta App Review.

---

## ADR-162: Developer app keys and company details from the Super Admin panel

**Date**: 2026-12-26

**Problem.** Keys for Google, Shopify, HubSpot, Zoho, Slack, Calendly, Pipedrive, Salesforce, Google Ads, YouTube, LinkedIn,
Razorpay, Stripe, the call audio server and Sarvam could only be set in a file on the server. Invoices showed the company
name only.

**Decision.**
- `/app-keys` (platform owner only, never in a support session) saves them encrypted in `SecretVaultEntry`, `PLATFORM` scope.
  Secrets are write-only, and the audit log records field names, never values.
- `platformAppKeys.service.ts` holds a fixed list of allowed names and places saved values in `process.env`, where the existing
  services already read them. The API applies a save at once; the worker follows within 30 seconds. A saved app wins over the
  deployment value, and removing it restores that value. No other environment name can be written this way.
- These rows are hidden from the general Secret vault, which cannot rename or reveal them.
- `PlatformSetting` gains nullable `invoiceIssuerAddress`, `invoiceIssuerCin`, `invoiceIssuerGstin`. Defaults are the registered
  office and CIN. They are captured in the invoice snapshot, so issued invoices do not change. Partner-issued invoices never
  carry our details.

**Limits.** Saving checks the format, not the provider account: the first real connection proves the keys. Feature switches
(calling, repeat broadcasts) stay in the server settings. PAN and TAN are not stored.

## ADR-170: App tab bar and Vani, and visual answers in Vani

- **Date**: 2026-12-26
- **Status**: Accepted
- **Context**: The owner asked us to improve the app with ExpoKit and the web with OpenUI. The app had no tab bar, so Calls, Tasks and help were hidden in menus, and Vani was missing. Vani's web answers were plain lists.
- **Decision**:
  - ExpoKit (MIT) is copied in, not installed. We adapted its floating tab bar and loading placeholders into `apps/mobile/src/components/kit`, with the licence beside them. They use our palette, so partner colours still apply, and follow the reduce-motion setting. They need no new native library.
  - The app has five tabs: Chats, Tasks (agents and team leads only), Vani, Calls and More.
  - OpenUI is not installed. It lets the model write the interface, which conflicts with ADR-130: the model only picks the question, and customer data never reaches it. Its core package also runs an install script that reports usage to its makers. We took the idea instead: the server returns typed figures, bars and next questions, and our own components draw them on web and app.
  - Suggested next questions are limited to what the member's role and features allow.
- **Consequences**: Broadcast results moved from `groups` to `chart` in the assistant answer. The app reads answers from an older server without the new fields. The new app screens reach phones only with a new build.

## ADR-171: Android 0.2.12, a clearer app and a visible typing box

- **Date**: 2026-12-26
- **Status**: Accepted
- **Keyboard**: On current Android the app draws behind the keyboard, so the typing box was hidden while writing. Every screen with a text field now moves up with the keyboard on Android too.
- **Long chats**: A chat opens at its newest message even when its rows are measured in parts. Someone reading older messages keeps their place when a customer writes, and a button shows how many new messages arrived.
- **Screens**: The welcome steps show small pictures of the app. More holds settings and sign out, so the account menu no longer repeats what the tabs offer. Chats load as chat-shaped placeholders. A finished task shows a short confirmation.
- **Release**: Version code 13, same package and preview signing key, so it installs over 0.2.11. The file must be in the download folder before the page that links to it goes live.

## ADR-172: One N in the Nexadly logo

- **Date**: 2026-12-26
- **Status**: Accepted
- **Context**: The ribbon mark stood beside the full name, so the logo read "N Nexadly", and pale rims showed around it on coloured surfaces.
- **Decision**: The ribbon N is now the first letter of the name. `NexadlyLogo` serves dark letters on light surfaces and light letters in the dark theme. The mark alone stays for the collapsed sidebar, browser icon and app icon. White-label brands are unchanged.
- **Consequences**: The Android app keeps its icon and typed name until its next release.

### ADR-174 — Named header buttons, one theme switch, and only working chat channels on the landing page

**Accepted, 26 December 2026.** People did not understand the icon-only header.
On wide screens Numbers, Inbox and Help now carry their names; Learn Hub, Ask
Nexadly and Contact support sit in Help with one line each. The three-way theme
menu is a sun and moon switch: it follows the device until someone chooses.

The landing page showed Email and SMS as chats in the shared inbox. The product
only sends email and SMS, so both leave that section, and pricing now says "SMS
campaigns" instead of "SMS replies in the inbox". WhatsApp, Instagram, Messenger
and website chat stay, with a note about Meta access while the social switch is
paused. A new section shows the CRM (ADR-173) with sample data.

An inbound message Meta marks "unsupported" arrives without content. The inbox
now says so plainly instead of "Message unavailable". Nothing can recover it.

## ADR-173, part 2: shared work, quotations and role limits (2026-12-26)

- **Work types** (`WorkType`) say which team gets a kind of work, whether it is shared out
  automatically and how long it may take. The choice is available people first, then the fewest
  open tasks, then who has waited longest. Anyone may raise a task from a chat or deal they can
  open; only managers name the person. An automation rule can raise one too (`CREATE_TASK`), with
  one open task per chat and work type so repeated messages add nothing.
- **Access** is one function, `crmAccess.service`. Custom roles gained `crmScope`
  (all / team / own / none); it narrows a base role and never widens it. Every place that reads
  deals uses it, and `/auth/me` reports the `crm` feature as off for "none" so menus follow.
- **Quotations** are whole paise and the server works out totals. A sent quotation is never
  edited: it is copied into a new draft. The customer link is a 192-bit token, shows only sent
  quotations, is rate limited and takes one answer. Sending goes through the normal chat send, so
  the 24-hour window, opt-out and wallet rules still apply. A quotation is an offer, not a tax
  invoice, and moves no wallet money.
- **Saved views** hold pipeline filters per person; leads and admins may share them.
