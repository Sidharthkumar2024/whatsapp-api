# TASKS.md

## Authorized release work — 20 November 2026

1. **Partner/Agent/mobile UI:** published and deployed; production Web build and
   274 browser checks passed (one credential-dependent skip).
2. **Partner account commerce and integrations:** source implemented with
   isolated database, role/tenant and browser checks; combined release build and
   deployment pending. Includes retail/wholesale isolation, owner merchant
   settings, immutable invoices, prepaid account bundles, opt-in unpaid-account
   lifecycle, exact Shiprocket bindings and Inbox payment actions. All new money
   and suspension rollout switches remain off until configured and accepted.
3. **Learn and calling:** Learn content/layout complete locally. Signed-in
   calling comparison complete for observed controls; actual WebRTC/native
   incoming calling is separate implementation and live-provider acceptance.
   AI Meta Ads is deferred, and Meta onboarding remains paused.

Current evidence and external gates: [remaining-work record](docs/PENDING_WORK_2026-11-20.md).

---

The single, ordered backlog. Edit this file as work moves.

- **Active** = currently being implemented or in PR. Limit: 3.
- **Next up** = top of the queue, planned and Codex-ready (full plan in `docs/`).
- **Backlog** = identified but not planned yet.
- **Done** = shipped; collapsed monthly.

Each task carries: priority (P0 critical / P1 default / P2 nice-to-have),
blueprint reference, scope (S/M/L), and acceptance criteria.

---

## Active

- **Chair Manage exact template API bridge (2026-12-13)** — isolated branch;
  additive number-scoped template evidence and conditional/idempotent send API.
  Preserve the existing public send API. Bind the exact saved template ID,
  language, local revision and current Meta approved content to the selected
  active number and API key; one durable attempt precedes external submission.
  Reuse contact opt-out, compliance, billing, throttle and message recording.
  No automatic retry/failover of uncertain sends. Schema migration is additive.
  Acceptance: tenant/number/key isolation, stale proof/revocation, concurrent
  identical requests, changed duplicate payload and timeout fixtures; isolated
  SQL claim proof and type/schema checks. No live sends or deployment from this
  task. Meta has no atomic content-hash precondition on its message POST; the
  service refreshes approval before sending and documents that remote limit.
  The same additive bridge now includes number/key/client-event correlation on
  the existing signed MESSAGE_STATUS/MESSAGE_RECEIVED subscriptions. A bounded
  early Meta receipt journal bridges status-before-response/Message races;
  WAMID linkage precedes bookkeeping, and replay never resubmits a message.
  Unquoted reply attribution uses validated signed Meta occurrence time, never
  the later ingestion time. Acceptance includes early receipt replay, concurrent
  monotonic SQL updates, missing/foreign quote and delayed inbound fixtures.
  DB-first deterministic signed log enqueue plus bounded existing-worker replay
  covers crash/queue gaps; exact inbound metadata commits atomically with the
  existing Message/STOP transaction. No duplicate raw reply or extra consumer.

- **T-160 — Android/iOS release upgrade and inbox-only mobile app** —
  **Priority P0, Scope L, blueprint Phase 11.** Upgrade the isolated Expo
  workspace from the release-blocked SDK 49/RN 0.72 graph to the current
  supported Expo toolchain using Continuous Native Generation, configure both
  Android and iOS application identities/EAS profiles, and preserve the
  existing JWT + tenant-scoped API contracts. Per the 2026-08-20 product scope
  decision, mobile is intentionally an inbox-only operator app: secure auth,
  chat search/filtering, WhatsApp-style timelines, emoji, gallery/camera,
  documents, replies, reactions, copy, AI suggestions, foreground notification
  UX, offline-safe text outbox, accessible loading/empty/error states and shared
  NexaFlow visual tokens. Business dashboards, leads, tasks, appointments,
  contacts, team and settings remain web-only.
  No schema change is planned. Existing API routes remain the service boundary;
  mobile must never accept a tenant id from local input. Acceptance: mobile
  TypeScript and Expo Doctor pass, production dependency audit has no
  high/critical advisories, Android/iOS EAS configuration resolves without
  secrets in source, and core navigation/API parsing has focused tests. Store
  signing, APNs/FCM credentials and physical-device delivery remain external
  release gates and must be reported honestly.
  **Code-complete 2026-08-20:** the inbox-only mobile surface and release config
  are implemented; mobile type-check, ESLint, seven chat/outbox tests, Expo
  Doctor 21/21, API build and Android/iOS/Web bundle export pass. Local API auth
  and tenant-scoped inbox retrieval were verified for business-admin and agent
  roles against an isolated seeded database. Reverified 2026-08-26 on current
  Expo 57 patches: all 21 Doctor checks, native/web exports and tests pass; the
  production audit has no high or critical finding. Store release remains
  externally gated by signing, APNs/FCM credentials, physical-device delivery,
  privacy/store metadata and Apple/Google review.
  **2026-11-09 scope update:** Android and iOS now include My tasks for agents
  and team leads. Existing assignments can be viewed and progressed in the app;
  task creation and assignment are managed on the web. The task flow passed
  browser checks against test responses and local API checks with a real
  PostgreSQL database. Native JavaScript exports passed. Device builds and
  push acceptance remain open.

- **T-156 — WhatsApp Ask for Reviews activation** — code-complete on 2026-08-12:
  centrally managed Meta sender, up to four approved templates, customer
  upload/paste + send/schedule UI, signed live delivery/read/failure reporting,
  exact-credit reversals, SuperAdmin oversight, and partner child-workspace
  reporting. Completed appointments can also queue one delayed approved
  template, but only when the public booking captured purpose-specific review
  consent; the appointment-to-campaign link is idempotent. Production activation is configuration-only: apply the additive
  migration, then enter the Meta WABA/phone/token/app-secret/webhook token and
  select approved templates in SuperAdmin Platform Settings.
- **T-157 — Server Security Center + paid WhatsApp operational alerts** —
  code-complete on 2026-08-12. SuperAdmin Platform Health now reports real
  host/container RAM, process memory, disk, uptime, runtime, Postgres/Redis,
  realtime clients, secret/config posture, failed-login clusters and aggregated
  rate-limit evidence. Customers can opt into paid login, inbound-reply and
  weekly/monthly report-ready WhatsApp alerts. Each event has a unique delivery
  key, separate approved UTILITY template, serializable wallet reservation and
  exact idempotent rejection/failure compensation. Production activation still
  requires the additive migration, wallet billing, the central Meta sender and
  three approved templates. Host-wide SSH/firewall/CVE visibility requires an
  external VPS agent and remains deliberately outside the web process.
  Release verification on 2026-08-13: API/Web builds and isolated Docker images
  pass, 1,994/1,994 tests pass, focused API/Web production audits have zero
  high/critical advisories, and notification/payment ledger replay tests pass.
  The legacy Expo mobile workspace still has high/critical transitive advisories
  and is blocked from mobile release until its dedicated major upgrade.

---

## Platform scope change — GMB removed, now WhatsApp-only (2026-08-11)

The Local SEO (GMB / Google Business Profile) product was fully removed to make
this a **pure WhatsApp platform**. Scope of the change:

- **Backend**: deleted all `gmb*` services/routes (~62 files) + 4 GMB workers;
  removed the GMB-only Google API Monitor and the GMB-derived public Store
  Locator; dropped `GMB_MANAGE` permission and the `local_seo` product SKU;
  decoupled `index.ts`, `admin-ai-prompts`, and `partnerOverview` (dropped the
  `gmbOrgs` metric).
- **Web**: deleted 13 `gmb-*` page dirs, 6 `Gmb*` components + `useGmbLocation`,
  the Google API Monitor and Store Locator pages, and all GMB nav/marketing/i18n
  entries. The final `gmb-admin/*` and `/google-config` compatibility routes
  were retired on 2026-08-30 and now resolve through the standard 404 surface.
- **Backend/database**: removed 19 `Gmb*` models + 14 enums + `GoogleApiLog` from the
  Prisma schema. Migration `20260811000000_remove_gmb`. Applied to a **working
  copy** `nexaflow_wa`; the original `nexaflow_dev` is untouched. The last
  `business.manage` OAuth config API/model was retired on 2026-08-30; its
  encrypted row is preserved under a rollback-only table name by migration
  `20260830100000_retire_google_business_profile_config`.
- **Stale GMB backlog items below are obsolete** (T-150 GBP Pub/Sub, T-154 GBP
  Mode B, remaining Adgrowly/GMB mockups, `GOOGLE_PLACES_API_KEY`).
- **UI replacement completed 2026-08-21:** the public landing/auth experience,
  SuperAdmin/Business shared shell, Team Lead reporting, Agent workspace/inbox,
  Partner/white-label shell, and Android/iOS inbox app now use one NexaFlow SaaS
  design system (ink/indigo product chrome, WhatsApp green for live/positive
  states). The six supplied Adgrowly HTML files were treated only as visual
  references; no GMB product surface or retired feature was reintroduced.

Current honest gaps are maintained in
`docs/PANEL_FEATURE_AUDIT_2026-08-13.md`: all 61/61 panel capability groups are
closed code-side, including Team/Agent 12/12. Production Meta/payment
credentials, DNS/SSL propagation, mobile signing, physical-device delivery and
app-store review remain external release gates rather than missing UI or
backend features.

---

## What's left — consolidated feature plan (2026-07-17)

The single honest list of remaining work, after the full audit + build-out of
July 2026. Everything not listed here is shipped.

### A. Blocked on a decision or external credentials (owner: you)

- **Live payments activation** — the Razorpay/Stripe integration is fully coded (real gateway HTTP clients in `apps/api/src/lib/{razorpay,stripe}.ts`, webhook wallet-credit, and `autoRecharge.service.ts` charging a saved token/method with idempotent credit). It runs in stub-mode only until you supply `RAZORPAY_KEY_ID`/`RAZORPAY_KEY_SECRET` (or `STRIPE_SECRET_KEY`) and card-on-file tokens per wallet. **Config, not code.**
- **T-022 Postpaid cycle invoicing (money path)** — read-only usage statement is live; the invoice-generation/payment-reset path needs 3 decisions: cycle anchor (calendar vs per-tenant rolling), whether invoice issuance or payment resets the balance, and non-payment handling (auto-suspend vs overdue-monitor only).
- **T-040 Real SSL provisioning** — needs a Cloudflare-for-SaaS account + API token; building another stub is prohibited by the review checklist.
- **Live-data config** — populate keys the platform already manages (config gaps, not code gaps). SuperAdmin-managed with envelope-encrypted-at-rest storage: Google login SSO (`/google-login-config`), Ads OAuth (`/ads`), SMTP (`/smtp-config`), object storage (`/storage-config`), AI provider keys (`/secret-vault` + `/ai-providers`), Meta app secret (`/platform-settings`), payment gateways (`/billing`). Google Business Profile OAuth is intentionally absent. Env-only bootstrap keys: `JWT_SECRET`, `TENANT_TOKEN_ENCRYPTION_KEY`, `SENTRY_DSN`.

### B. Buildable next (no blockers, in rough value order)

1. No unblocked WhatsApp-first core gap remains in this queue. The remaining
   buildable enterprise scope is provider recovery, automated settlement/tax
   reconciliation, governed backup/DR/deploy operations, granular SuperAdmin
   operator roles/seats and broader connector/omnichannel depth; see the panel
   audit for the ordered list.

_Shipped 2026-08-11 (this session):_ unified **`partner-portal`** (all 14 tabs wired to live partner APIs), business **Support workspace** (`/dashboard/support` + `/api/v1/support-tickets`, IDOR + note-isolation tested), the last two inbox tools — **follow-up composer** and **send WhatsApp Form** — now live in `WhatsAppInbox`, and **T-042** the white-label **sandboxed portal-preview iframe** on the theme builder. All prior GMB / GBP backlog (Adgrowly/GMB mockups, T-150/T-152/T-154, `GOOGLE_PLACES_API_KEY`, GBP write-gating, the "Google Business Profile — Phase 2" section, and the GMB entries in the Done log below) is **obsolete** — the product was removed (see the scope-change note above).

_Shipped 2026-08-13:_ team-first business member lifecycle (`/api/v1/teams/members*`) with secure invite activation, seat enforcement, role/status/primary-team controls, audits, DB-authoritative role changes, polished `/settings/teams` UI, responsive agent navigation, own-task/own-lead scoping, and an actionable agent lead board. See `docs/PANEL_FEATURE_AUDIT_2026-08-13.md`.

_Shipped 2026-08-13:_ **T-158/T-159** workforce and agent workday completion: audited availability/capacity/shift/time-off controls, optional Redis-TTL live presence, eligibility filtering before round-robin and AI routing, same-tenant appointment assignment, agent-only schedule mutation, self-only response/resolution/CSAT metrics, and responsive manager/agent UI. Migration: `20260813230000_team_workforce_and_agent_schedule`.

_Shipped 2026-08-21:_ full WhatsApp-only SaaS UI system pass across landing,
start/auth screens, SuperAdmin, Business Admin, Team Lead, Agent, Partner/
white-label, and the Expo Android/iOS inbox. Shared design tokens and shells
preserve the existing route/RBAC/feature-flag contracts; this visual completion
was capability-neutral at that point; the 2026-08-26 functional pass reduces
the honest portal gaps from 13 to 10.

### C. Deferred by design (do not start without a trigger)

- **T-110/T-111/T-112/T-114** — partitioning, cold archival, OpenSearch, wallet sharding: gated on the `prisma migrate` mode-swap and real 1M-scale load.
- **T-120 OpenTelemetry** — team-deferred; Sentry + Prometheus suffice.
- **T-155 Lodging / Business Calls APIs** — niche verticals, on customer demand.
- **Installable-agent marketplace** — greenfield; flow-template + product marketplaces are live.

---

## Next up

Follow the [MeAPI feature comparison and completion checklist](docs/MEAPI_FEATURE_PARITY.md)
for the current order: portal acceptance and remaining workflow triggers,
Android and iOS device acceptance, then the Shopify Admin app. Keep tests that
use local fixtures separate from live Meta, Shopify and payment evidence.

### MeAPI gap batch (planned 2026-11-12) — see [docs/MEAPI_GAP_PLAN_2026-11-12.md](docs/MEAPI_GAP_PLAN_2026-11-12.md)

Match capabilities, never MeAPI's copy, branding or design. Each task needs its
feature-plan section (schema, routes + RBAC, jobs/idempotency, edge cases,
tests) before Codex starts. Order: T-182, T-179, T-178 → T-167, T-168, T-169 →
T-170, T-177, T-180 → T-171–T-174 → T-175, T-176 → rest.

**Batch 1 (T-182, T-179, T-178) is Codex-ready:** full plan in
[docs/plans/MEAPI_BATCH1_PLAN.md](docs/plans/MEAPI_BATCH1_PLAN.md). One PR each, in that order.

- **T-167 — Appointment availability engine** — P1, L. Per-number weekly hours with split ranges, slot length, capacity, buffer, min notice, horizon, slot hold, time zone, block time/holidays, walk-in, Day/Week views. Acceptance: no double-booking under concurrent holds (test), tenant + number scoped.
- **T-168 — Flow step: Book appointment** — P1, M. Depends on T-167. Offer free slots, hold, confirm, reschedule/cancel branches.
- **T-169 — Auto reminders module** — P1, L. Rules, 10 recipes, quiet hours, per-contact daily cap, skip-if-late, test mode, log, reports, cost estimate; sends via `assertCanSend()`, respects opt-out; idempotent per (rule, contact, occurrence).
- **T-170 — Sales pipeline v2** — P1, L. Multiple pipelines, configurable stages (colour, win %), required lost reason, custom deal fields, filters, List/Reports, create deal from inbox. Migration from `LeadStatus` enum must be lossless.
- **T-171 — Flow nodes: audio, sticker, location, contact card, ask for location** — P1, M.
- **T-172 — Flow nodes: logic/data/team batch** — P1, L (two PRs). **Done 2026-11-13 (last pieces in ADR-085: save WhatsApp number, Google Sheets add row).** Validated question, set variable, tag remove, update contact, go to step, sticky A/B, weighted randomizer, hours check, note, notify, chat status, move deal stage, team assign, HTTP mapping + error path, Sheets row.
- **T-173 — Flow editor tools** — P2, M. Undo/redo, copy/paste, auto-layout, Check button, per-node stats.
- **T-174 — Flow triggers + loop caps** — P1, M. **Done 2026-11-13 (ADR-085: WooCommerce order triggers, per-chatbot loop limits).** Contact date field, no-reply, payment failed, Woo events; caps on steps/repeats/jumps per run.
- **T-175 — Per-number management page** — P1, L (split). **Local implementation 2026-11-13:** list, detail, quality history, profile, chat QR, bulk health, business verification, extra-number connect and refresh, webhook subscription retry and registration. Live Meta acceptance, Coexistence, provider migration, read receipts, typing policy, Flows key, CAPI dataset and PIN change remain open.
- **T-176 — Custom roles + privacy controls** — P1, L. **Slice 1 done 2026-11-13 (ADR-073): roles that trim Team lead/Agent, assigned-only chats, phone masking, export block. Slice 2 done 2026-11-13 (ADR-087): team chats, per-role number access, name on replies, session length; fixed assigned-scope leaks.** Remaining: Per-module permissions, visibility scope, phone masking + export block, agent signature, session rules, per-agent number access. Security review required.
- **T-177 — Campaign gaps** — P1, M. **Done 2026-11-13 (ADR-070, ADR-086): show-in-inbox toggle, Skipped list, repeat until stopped.** CSV column→variable mapping, rule audience, monthly/yearly/end-date recurrence, tier warning, show-in-inbox, Skipped tab, 3-day replies.
- **T-178 — Developer webhooks v2** — P0, M. **Done 2026-11-13 (ADR-068, ADR-088); `message.echo` waits for coexistence onboarding.** `timestamp.body` HMAC + delivery-id, ~21 h retries, status/echo/opt-in/opt-out/reminder events, key bound to number, WINDOW_CLOSED 409, 120/min default. Keep old signature header during a deprecation window.
- **T-179 — Opt-in capture** — P0, M. Contact opt-in source/date, widget consent, wa.me opt-in marker → opt-in flow, QR colour/size/PNG, per-number QR.
- **T-180 — Quick replies v2** — P1, M. Rich types, number scope, per-reply send mode, CSV import/export.
- **T-181 — AI governance** — P1, M. **Slice 1 done 2026-11-13 (ADR-077): monthly spending limit, per-chat AI reply limit with hand-off and alerts, usage by day and bot.** **Slice 2 done 2026-11-13 (ADR-078): Groq/Mistral/OpenRouter/Azure, key activity log, AI bot on own keys.** Remaining: other AI features (copy, summaries, flow AI nodes) on own keys, per-chat count for flow AI nodes, prices for more models, key log retention.
- **T-182 — Inbox polish** — P1, S. Pending status, 2 h bot pause, inbox auto-assign switch.
- **T-183 — Templates + commerce** — P2, M. **Slice 1 done 2026-11-13 (ADR-074): carts become orders, Packed/Delivered with customer updates, copy template to another language.** **Slice 2 done 2026-11-13 (ADR-075): limited-time offer templates sent from campaigns.** Remaining: offer sends from inbox/flows/API, status updates outside the 24-hour window (needs an approved utility template). Catalog/MPM templates already existed.
- **T-184 — WhatsApp Flows import + starters** — P2, S. **Local implementation 2026-11-13 (ADR-076):** import from the connected Meta account as a draft copy, page through Meta results, show omitted fields and offer 11 starters. Live Meta import remains open.
- **T-185 — Passkeys, trusted devices, referral** — P2, M. **Slice 1 done 2026-11-13 (ADR-079): trusted devices (30 days) and recent sign-ins.** **Slice 2 done 2026-11-13 (ADR-080): customer refer-and-earn with earnings ledger and Super Admin payouts.** **Slice 3 done 2026-11-13 (ADR-081): passkeys.** Remaining: auto-cancel referral earnings on refunds, passkeys on partner custom domains. Security review required.
- **T-186 — Integrations: Sheets per-row send, webhook → template, Razorpay link webhook** — P1, M. **Slice 1 done 2026-11-13 (ADR-082): incoming webhook → template with token, mapping, de-duplication and delivery log.** **Slice 2 done 2026-11-13 (ADR-083): Razorpay payment-link webhook updates orders and starts paid / failed (expired, cancelled) flows.** **Slice 3 done 2026-11-13 (ADR-084): Google Sheets send per new row.** Remaining: write results back to the sheet (optional).
- **T-187 — Public site: cost calculator, industries, compare, landing refresh** — P2, M. Original copy and design only. **Done 2026-11-13 (ADR-089); named-competitor pages not built.**

### T-080 — Automation-first Compliance Firewall ✅ shipped (2026-05-30)

- **Priority**: P0
- **Blueprint**: Automation-first PDF — Compliance Firewall
- **Scope**: M — Prisma `ComplianceCheck`, mode config, tenant-scoped review API, worker enforcement, direct-send enforcement, and `/compliance` dashboard.
- **Shipped**:
  - Heuristic + optional AI checks with 24h tenant/scope/content cache.
  - Modes: MANUAL logs only, ASSISTED requires override for REVIEW and hard-blocks BLOCK, AUTOPILOT allows PASS only.
  - Enforcement in campaign dispatch, drip steps, conversation/direct replies, and direct template sends.
  - RBAC + feature flag: `COMPLIANCE_REVIEW` and `complianceFirewall`.
- **Follow-ups**: route-level integration tests and a richer template approval workflow can land after the next API test harness pass.

### T-052 — AI Agent Builder ✅ shipped (runtime + UI)

- Slice 1 (schema + service + CRUD API + RBAC) shipped 2026-05-23 (ADR-025).
- Slice 2 (`aiAgentRunner.service.ts` + `POST /:id/test` endpoint) shipped 2026-05-23 (ADR-026).
- Slice 3 (`AI_AGENT` flow node + `aiAgentTool.service.ts` dispatch for all 7 tools) shipped 2026-05-23 (ADR-027).
- Slice 4 (`AiAgent.isDefault` + `Tenant.aiAgentAutoReply` + inbound-routing fallback + `/settings` + `/set-default` / `/clear-default` endpoints) shipped 2026-05-23 (ADR-028).
- Frontend shipped 2026-06-01:
  - `/ai-agents` and `/dashboard/ai-agents` builder with CRUD, lifecycle, set-default, auto-reply, tool allowlist, KB scope, provider/model presets, and test-drive panel.
  - Flow Builder `AI_AGENT` node config panel with active-agent picker and reply/reason/tool variable controls.
- Follow-up: add richer visual flow templates that chain `AI_AGENT` → `MESSAGE` automatically.

### T-051 — AI Knowledge Base ✅ shipped (slice 1 + embedding/retrieval)

- Slice 1 (CRUD + lifecycle) shipped 2026-05-22; embedding + retrieval landed in the same release (`knowledgeBaseEmbedding.service.ts`).
- Schema `KnowledgeBase` + CRUD API + RAG hook for AI agents

### T-060 — Event-driven flow triggers ✅ shipped (2026-05-20)

- **Priority**: P1
- **Blueprint**: Claude FINAL PDF — Workflow triggers
- **Scope**: M — `flowTrigger.service.ts`; triggers `lead_created`, `tag_added`, `appointment_booked`, `message_received`; wired from leads/contacts/appointments/WhatsApp inbound.
- **Follow-up**: T-060b — Flow create/edit UI trigger dropdown + tag filter helper text.

### T-061 — Workflow action nodes SEND_TEMPLATE + CREATE_LEAD ✅ shipped (2026-05-20)

- **Priority**: P1
- **Blueprint**: Claude FINAL PDF — Workflow action nodes
- **Scope**: S — runtime handlers + FlowEditor palette hints.
- **Follow-up**: T-062 logic nodes (WAIT_FOR_REPLY, SWITCH, FILTER); see `docs/WORKFLOW_BUILDER_PLAN.md`.

### T-004 — Meta Embedded Signup ✅ shipped

- **Priority**: P1
- **Blueprint**: §5.1
- **Scope**: L — shipped in two slices:
  1. ~~Backend code-exchange + token encryption + WABA subscribe~~ ✅ (T-004a, ADR-021)
  2. ~~Frontend Connect-with-Meta button + FB SDK lazy load + popup handler~~ ✅ (T-004b)
- **Follow-ups (queued, not blocking)**: token-expiry refresh job; re-subscribe button on settings page; business-profile sync during onboarding.

### T-005 — Provider Abstraction Layer ✅ fully shipped

- **Priority**: P1
- **Blueprint**: §5.3 + ADR-007 (superseded by ADR-017..ADR-020)
- **Scope**: L — shipped in five steps:
  1. ~~Interface + Meta adapter~~ ✅ shipped (T-005a, ADR-017)
  2. ~~`ProviderRoute` table + tenant-aware factory~~ ✅ shipped (T-005b, ADR-018)
  3. ~~Gupshup adapter (first BSP)~~ ✅ shipped (T-005c)
  4. ~~Per-tenant config from `ProviderRoute.config` (decrypted + ctx-bound)~~ ✅ shipped (T-005d, ADR-019)
  5. ~~SuperAdmin CRUD for `ProviderRoute` (encrypt on write, redact on read)~~ ✅ shipped (T-005e, ADR-020)

### T-090 — Currency foundation + ledger snapshots ✅ shipped (2026-06-04)

- **Priority**: P0
- **Blueprint**: Final Complete Currency/Language PDF §7
- **Scope**: M — Currency master list, customer/partner currency defaults, and immutable currency snapshots for wallet ledger + invoices.
- **Shipped**:
  - `Currency`, `CustomerCurrencySetting`, `PartnerCurrencySetting`, `WalletCurrencyLedger`, and `InvoiceCurrency` Prisma models + migration.
  - Launch currencies seeded: INR, USD, CAD, AED, GBP, EUR, AUD, SGD.
  - SuperAdmin `/api/v1/admin/currencies` APIs for currency master and customer/partner settings with audit logging.
  - Tenant-scoped `/api/v1/currency-settings` preference API and dashboard shell currency switcher shipped 2026-06-04.
  - Wallet credits/debits now write a `WalletCurrencyLedger` snapshot in the same serializable transaction as the balance update.
  - Invoice creation now writes an `InvoiceCurrency` snapshot in the same transaction as the invoice row.
- **Follow-ups**: exchange-rate sync worker, wallet/invoice display conversion, and language foundation (`Language`, `TranslationKey`, RTL).

### T-092 — Language foundation + translation job ledger ✅ shipped (2026-06-04)

- **Priority**: P0
- **Blueprint**: Final Complete Currency/Language PDF §9
- **Scope**: M — Language master list, customer/partner language defaults, portal translation keys, and durable translation job queue rows.
- **Shipped**:
  - `Language`, `TranslationKey`, `PortalTranslation`, `CustomerLanguageSetting`, `PartnerLanguageSetting`, and `TranslationJob` Prisma models + migration.
  - Launch languages seeded: English, Hindi, Urdu, Bengali, Arabic, French, Spanish, German, Punjabi, Tamil, Telugu, Marathi, Gujarati.
  - RTL metadata for Urdu and Arabic, with pure helper coverage for language code normalization and direction detection.
  - SuperAdmin `/api/v1/admin/languages` APIs for language master, customer/partner defaults, portal translations, and translation-job creation with audit logging.
- **Follow-ups**: customer language switcher UI, translation worker execution, per-template/campaign/chatbot translated artifact tables, and partner/customer portal localization.

---

## Backlog (planned but not Codex-ready)

### New product surfaces (per FINAL Architecture PDF, 2026-05-18)

The FINAL PDF locks in four surfaces we hadn't tracked as explicit slices. None are blocking the current scale plan; they queue behind T-004 / T-005.

- T-141 **Developer / API Portal** — SDK/docs and richer sandbox polish remain; usage chart + OpenAPI JSON are shipped (T-141A/B/C).
- T-143 **Mobile app** — superseded by T-160 and the 2026-08-20 inbox-only scope: `apps/mobile/` contains login, chat inbox and conversation UI only; CRM/workday surfaces are intentionally web-only. Remaining release gates are FCM/APNs/signing and the recorded dependency-audit decision.

### Compliance + safety

- T-010 Tenant suspension at request layer — ✅ already enforced in `requireAuth` auth-context cache
- T-011 SSRF protection on flow WEBHOOK node — ✅ shipped (`ssrfGuard.ts`)
- ~~T-012 Per-account login throttle~~ ✅ shipped as **T-091** (see Done, June 2026)
- ~~T-013 Encrypt `Tenant.wabaAccessToken` at rest~~ ✅ shipped as **T-094** (see Done, June 2026)
- T-014 Automated compliance suspension ladder (WARN→THROTTLE→BLOCK→SUSPEND) + template-rejection-rate / suspicious-bulk-send / provider-route-health monitors — ✅ shipped 2026-07-12: `ComplianceEscalation` model, `complianceEscalation.service.ts` (15-min BullMQ scan), `platformMonitor.service.ts` gatherers, `campaign.service.ts` dispatch gate. SUSPEND requires SuperAdmin confirmation (`compliance-escalations.routes.ts`) — never fully automatic.

### Wallet

- T-020b Low-balance email alerts (in-app banner shipped on dashboard)
- T-021 Auto-recharge config — ✅ shipped pre-existing (`autoRecharge.service.ts`, `customerWalletSettings.service.ts`)
- T-022 Postpaid credit line with billing cycle — **partial**:
  - ✅ Credit-line limit enforcement (`assertCanAffordMessage` POSTPAID path), `CreditLine` model + `creditLine.service.ts`, overdue-line monitor (`classifyCreditLineOverdue`).
  - ✅ Read-only cycle-usage statement shipped 2026-07-13: `postpaidStatement.service.ts` (`computeCycleBounds` + `getPostpaidCycleStatement`) + `GET /api/v1/wallets/postpaid-statement`, summing the current calendar-month metered debits per postpaid wallet from the existing ledger. Pure reporting, no money mutation. 8 tests; live-verified.
  - ⏳ **Still open — needs product decision before the money path is written** (billing correctness = a CLAUDE.md-protected area): auto-generate an Invoice for a cycle's accrued usage + reconcile payment→balance reset. Open questions: (1) calendar-month vs rolling anchor per tenant; (2) does issuing the invoice reset the wallet balance, or does _payment_ reset it; (3) auto-suspend on non-payment past dueDate, or leave to the overdue monitor (already built). The read-only statement above is the foundation this will build on.
- ~~T-023 Daily reconciliation worker — recompute balance from ledger sum, alert on drift~~ ✅ already shipped pre-existing (`walletReconciliation.service.ts`: ledger-sum + last-snapshot drift checks, `RECONCILIATION_DRIFT` audit rows, read-only by design, 6h BullMQ scan, last-run inspection) — was listed here stale
- ~~T-023b Auto-suspend wallets stuck at zero balance~~ ✅ shipped 2026-07-12: `walletAlerts.service.ts` `scanZeroBalanceSuspensions()` (72h grace via `WALLET_ZERO_BALANCE_SUSPEND_GRACE_HOURS`, auto-reactivate on top-up)
- ~~T-023c Compensating credit for accepted-then-hard-failed sends~~ ✅ shipped 2026-07-12: `billing.service.ts` `compensateFailedMessage()`, wired into the WhatsApp status-webhook FAILED transition

### Partner Portal (blueprint §1.2, §7)

- T-030b Partner role split (Owner / Admin / Staff enum) — optional; WHITE_LABEL_ADMIN + TEAM_LEAD used for now
- ~~T-031 Partner commissions schema + payout report~~ ✅ already shipped pre-existing (`PartnerCommission` model, `partnerCommission.service.ts` accrue→summary→list→mark-paid, `partner-commissions.routes.ts`, `/partner/commissions` + `/partner-commissions` pages) — was listed here stale
- T-033 Partner team management — partial: team list/invite shipped (T-030); richer role/seat management still open
- ~~T-034 Demo workspace template + expiry + conversion (§11)~~ ✅ already shipped pre-existing (`DemoTenant` model, `demo.service.ts` + `demoExpiry.service.ts` + `demoConversion.service.ts`, `demo.routes.ts`, `/partner/demos` page) — was listed here stale
- ~~T-043 Partner-facing module enable/disable matrix~~ ✅ already shipped pre-existing at `/partner/products` — was listed here stale

### White-label polish (blueprint §1.3, §4, §8)

- T-040 Real SSL provisioning (Cloudflare for SaaS)
- ~~T-041 Custom email sender domain UI~~ ✅ already shipped pre-existing (`apps/web/app/partner/whitelabel/page.tsx` email-sender section) — was listed here stale
- T-042 Branding preview mode (sandboxed iframe of the real customer portal) — partial: an inline color/logo mockup preview shipped 2026-07-12 on `/partner/whitelabel`; a real sandboxed iframe of the live portal is still open

### AI (blueprint §6)

- T-050b Remaining AI workflow nodes — ✅ shipped (RECOMMEND, CHURN_PREDICT, ROUTE_BEST_AGENT)
- T-053 SuperAdmin AI — largely shipped pre-existing: Platform Monitor (`platformMonitor.service.ts` + summary LLM), Revenue Intelligence (`revenueAutopilot.service.ts`), Support Copilot (`aiSupportResolver.service.ts` / `supportTicket.service.ts` / `callAssistant.service.ts`), Compliance Auditor (compliance escalation + `compliance.service.ts`). Any remaining is polish, not greenfield.
- T-054 Partner AI — largely shipped pre-existing: Sales Proposal Generator (`proposal.service.ts`), Demo Builder (`demo.service.ts` engine). Partner Assistant chat surface is the thinnest piece.
- ~~T-055 Template AI generator + approval predictor~~ ✅ already shipped pre-existing (`ai.service.ts` `generateWhatsAppTemplate` + `predictTemplateApproval`) — was listed here stale

### Enterprise / scale (blueprint §14 Phase 6)

Detailed plan lives in [`docs/SCALE_PLAN_1M.md`](docs/SCALE_PLAN_1M.md).
Tasks below are sequenced; do not jump ahead without finishing the prior phase.

**Phase A — Worker fleet + DB pool (50k concurrent / 200 MPS)** ✅ code complete; load test pending

Phase A is shipping code complete; a live k6 run against staging is the
remaining gate before Phase B opens. See `apps/load/README.md`.

**Phase B — Auth + Redis + send throttle hardening (100k concurrent / 400 MPS)** ✅ code complete; load test pending

A live k6 run at 100k concurrent / 400 MPS is the remaining gate before Phase C opens.

**Phase C — Real-time inbox + read replicas (100k concurrent WS)** ✅ code complete; load test pending

A live WS load run at 100k concurrent and an inbox-poll k6 scenario against a replica setup are the remaining gates before Phase D opens.

**Phase D — Storage partitioning + cold path (sustained 1M)** 🟡 planned + T-113 shipped

Detailed plan in [`docs/PHASE_D_STORAGE_PLAN.md`](docs/PHASE_D_STORAGE_PLAN.md). Migration-mode swap from `prisma db push` → `prisma migrate` is the prerequisite for T-110/T-111/T-112.

- T-110 Declarative monthly partitioning for `Message`, `AuditLog`, `AiUsage`, `WebhookLog` — needs migration-mode swap first
- T-111 Cold-storage archival for messages > 30 days (depends on T-110)
- T-112 OpenSearch index for contact + message full-text search; replace `contains` queries
- T-114 Wallet sharding strategy (plan-only — implement only if Phase C load shows real contention)

**Phase E — Observability + chaos (production-ready 1M)** 🟡 T-121/T-122/T-123/T-124 shipped; T-120 deferred

- T-120 OpenTelemetry traces (Next → API → DB → Redis → workers → Meta) — deferred until span data becomes load-bearing; Sentry traces + Prometheus give us enough for now

**Non-scale enterprise**

- T-062 Scheduled report exports — on-demand CSV + PDF shipped 2026-06-02 (`/dashboard/analytics` + `/api/v1/analytics/export.csv|pdf`); scheduled email delivery shipped 2026-06-03 (`/api/v1/analytics/report-schedule` + BullMQ worker)

### Google Business Profile — Phase 2 (see docs/GOOGLE_GBP_INTEGRATION.md)

- T-150 Notifications API + Pub/Sub consumer — event-driven review/location sync (topic → secure consumer → queue sync job); polling stays as fallback. Needs a real GCP Pub/Sub topic + service account.
- T-151 Verifications API — status display + strictly customer-initiated verification requests (never background; policy).
- T-152 Place Actions API — sync booking/appointment/order links from the existing landing-page booking to the GBP profile.
- T-153 Q&A API — questions inbox + AI-drafted answers, approval-first like reviews.
- T-154 Mode B: partner-owned Google Cloud project credentials (agency model) alongside the platform project (Mode A).
- T-155 Lodging + Business Calls APIs (niche verticals; only on customer demand).

### Tests

- ~~T-070 E2E test for auth flow~~ ✅ shipped 2026-07-12 (see Done)
- ~~T-071 E2E test for send-throttle + wallet debit~~ ✅ shipped 2026-07-12 (see Done) — `sendThrottle.service.ts` already had full coverage; the real gap was the wallet-debit ledger side
- ~~T-072 Integration test for flow runtime~~ ✅ already shipped pre-existing (`flow/engine.test.ts`) — was listed here stale

---

## Done (recent)

- ✅ **T-166 Core portal gap closure — defaults, campaign experiments, coupon
  checkout and partner capabilities** — persisted contact/conversation defaults
  now apply at the database boundary while explicit values win; campaign A/B
  experiments have deterministic allocation, results and audited winner
  selection; partner coupon quotes are reserved/redeemed/released inside the
  idempotent Razorpay/Stripe payment lifecycle and preserve paid/discount/credit
  snapshots through refunds; and Owner/Admin/Staff capabilities are enforced
  endpoint-by-endpoint and mirrored in partner navigation. The same pass adds
  cross-tenant SuperAdmin support and platform-staff invite/resend/suspend/
  reactivate operations. Additive migrations:
  `20260826100000_custom_attribute_defaults`,
  `20260826110000_campaign_ab_lifecycle`, and
  `20260826120000_coupon_checkout_redemptions`. Verification: 250 API files /
  2,115 tests, shared/API/web builds, 189 web routes, mobile lint/type/tests,
  Expo Doctor 21/21, and Android/iOS/Web exports pass.

- ✅ **T-165 Customer-approved support PIN and WhatsApp UI standardization** —
  Business Admins can issue/revoke a six-digit, 10-minute, HMAC-only Redis PIN;
  it locks after five failures and is atomically consumed on first success.
  SuperAdmin can open any active business, while White Label staff are limited
  server-side to direct child tenants. Both enter an audit reason and receive a
  short-lived protected impersonation session with persistent compact banner,
  destructive-action blocking, and role-correct return path. Customer settings,
  partner customer list, SuperAdmin tenant detail and inbox controls use the
  shared NexaFlow SaaS button/input/icon system. Eight focused PIN tests plus the
  existing 21 impersonation tests pass; both operator flows were live-verified,
  including consumed-PIN replay rejection. No schema migration.

- ✅ **T-164 Local five-role completion audit and seed entitlement repair** —
  reconciled all fetched GitHub branches and kept the current WhatsApp-only
  source line because the phase branches are older and already superseded;
  created `codex/saas-portal-completion`; ran the API, web, Expo web,
  PostgreSQL, Redis and Elasticsearch locally; authenticated and inspected
  SuperAdmin, White Label, Business, Team Lead and Agent navigation plus the
  mobile inbox/composer. Fixed the idempotent panel seed so a demo partner gets
  all globally enabled `PartnerProductAccess` rows, restoring the 20 hidden
  Business product menus. DB/Web/Mobile type checks, 31 focused API tests,
  seven mobile tests, smoke health and diff checks pass. No schema change.
  Remaining-scope and estimate report:
  `docs/SAAS_COMPLETION_AUDIT_2026-08-22.md`.

- ✅ **T-163 SuperAdmin / white-label onboarding boundary verified** — the
  authenticated reference `partner` host was audited route-by-route and is now
  explicitly classified as its platform SuperAdmin control plane, not a
  White Label Admin. NexaFlow already enforces the required boundary twice:
  `/platform-settings` authenticates only `SUPER_ADMIN`, and
  `/api/v1/admin/platform-settings` applies auth, tenant scope, and
  `requireRole(SUPER_ADMIN)`. Live RBAC verification: SuperAdmin `200`, White
  Label Admin `403`, Business Admin `403`, unauthenticated `401`. White-label
  operators retain customer/team/wallet/domain/brand/module operations and may
  monitor customer connection state, but platform Meta App/Config/Webhook
  credentials never enter their navigation or responses. No schema change.
- ✅ **T-162 Partner coupon management + safe quote engine** — added a
  tenant-scoped Partner Coupon workspace matching the useful reseller feature
  observed in the authenticated parity audit: percentage/fixed offers, minimum
  amount, optional percentage cap, activation window, usage type/limit,
  effective status, search, enable/disable, and delete. Writes require partner
  billing permission plus OWNER/ADMIN sub-role and are audited. Fixed amounts
  use integer minor units; the quote engine rejects inactive/expired/exhausted,
  currency-mismatched, and below-minimum uses and never returns a negative
  payable amount. Seven focused tests and a live create → quote → disable →
  delete API/DB round trip pass. T-166 completes redemption with pending-capacity
  reservation, verified-capture redemption, failure/stale release and
  refund-safe wallet accounting. Migration: `20260822100000_add_partner_coupons`.
- ✅ **T-161 Shiprocket tracking connector** — added Shiprocket to the tenant
  Integration Hub, encrypted its webhook security token through the existing
  Secret Vault, exposed a provider-specific setup URL in the Business UI, and
  added a public `x-api-key`-verified tracking receiver. Valid deliveries store
  a bounded latest-event snapshot plus `lastSyncedAt` on the tenant-scoped
  Integration row; invalid/inactive/cross-tenant deliveries cannot mutate it.
  The provider payload has no customer phone, so this slice deliberately does
  not guess a contact or auto-message a recipient. Order/contact correlation
  remains a separate outbound-order-sync follow-up. 21 focused integration
  tests, API/Web type checks, Prisma validation, and a live API→DB round trip
  pass. Migration: `20260822080000_add_shiprocket_integration`.
- ✅ **T-158/T-159 Team/agent completion** — workforce roster and controls, presence/shift/time-off/capacity-aware routing, manager appointment assignment, dedicated agent schedule, safe appointment progression, and self-only performance metrics. Additive migration; focused and full-suite coverage; desktop/mobile browser verification.

Collapsed at the end of each calendar month.

### July 2026

- ✅ **T-152 GBP Place Actions** (Adgrowly GMB Panel — "Place Actions API") — `GmbPlaceAction` model (Book / Appointment / Reserve / Order / Dining, one link per type via `@@unique([locationId, actionType])`) + `gmbPlaceAction.service.ts`. Pure `isValidActionUrl` (absolute **https only** — rejects http/ftp/javascript:) and `buildBookingUrl` (`<WEB_URL>/book/<tenantId>`), so Book/Appointment pre-fill from the tenant's **own booking page in one click**. `PUT /place-actions` upserts on the unique and re-flags `publishedToGoogle:false` when a URL changes; `/suggest`, list, toggle, delete alongside. Self-contained `GmbPlaceActionsPanel` (own location picker) on `/gmb-locations`. 16 tests; **live-verified**: suggest (dev http flagged invalid) → http rejected 400 → https saved → list → delete. Google write gated like reviews/Q&A.
- ✅ **In-send provider retry** (ADR-050 — the follow-up ADR-049 named) — a send that fails _right now_ is immediately re-attempted on the route's fallback provider, instead of waiting for the circuit breaker to reroute the _next_ one. The design question was which failures are safe to retry, and the answer is **not** "5xx": every adapter throws `502` for "no message id returned", which fires _after_ the provider accepted the message — a naive 5xx rule would double-send on exactly that path. Pure, total `isRetryableSendError()` admits only **429/503** plus transport codes where the connection was never established; 500, 502, 504, all read timeouts, and non-429 4xx are excluded as ambiguous or fallback-identical. The governing principle is asymmetry: a failed send is recoverable upstream, a duplicate WhatsApp message reaches the customer and cannot be undone — so every ambiguous case resolves to _don't retry_. `resolveWhatsAppRoute()` now returns `{provider, retryTarget}` from the **same single** `ProviderRoute` lookup (no extra query on the hot path), with `retryTarget` null when the circuit already failed over so a send is never retried back onto a known-unhealthy primary. All 10 send wrappers funnel through one `routedSend()` — they got _shorter_ — and both attempts record their own health sample, so a degrading primary still trips its circuit. When the fallback fails too, the **primary's** error surfaces. Inherits ADR-049's opt-in gating + `PROVIDER_FAILOVER_ENABLED` kill switch. No schema change, no new env vars. 46 tests, **mutation-checked**: introducing the naive "5xx = retry" bug fails 5 of them including the 502 double-send guard.
- ✅ **T-151 GBP Verifications** (Adgrowly GMB Panel — "Verifications API") — new `GmbVerificationRequest` model (method PHONE_CALL/SMS/EMAIL/POSTCARD, state PENDING/VERIFIED/FAILED/CANCELED) + `gmbVerification.service.ts`. **Strictly customer-initiated by design**: every request carries a non-null `requestedByUserId` and there is _no_ code path that creates one without a signed-in user (the route passes `req.userId`; the service throws 403 on a missing user — the single enforcement point of the policy, defended by a test that asserts the DB is never even touched). Pure `canRequestVerification` gate (blocks when already Google-verified or one request in-flight) and `isGoogleVerified` (exact-match, **not** substring — `"UNVERIFIED"` contains `"VERIFIED"`, a bug caught + fixed by its own test). Routes `/api/v1/gmb/verifications` (`/status`, POST, `:id/complete`, `:id/cancel` — tenant-scoped, audited). Self-contained `GmbVerificationPanel` on `/gmb-locations` ("You start it — we never trigger verification on your behalf"). 12 tests; **live-verified end-to-end**: status (unverified, 4 methods) → request (PENDING, `submittedToGoogle:false`) → second request blocked → complete (VERIFIED) → re-status (verified, correctly refuses re-request). Google `verify`/`completeVerification` calls gated on a live connection like reviews/Q&A/Place Actions. **This completes the GBP API suite from the spec** (only Pub/Sub T-150 + Mode B T-154 remain).
- ✅ **T-153 GBP Q&A** (Adgrowly GMB Panel — "Q&A API") — new `GmbQuestion` model + `gmbQuestion.service.ts`, mirroring the reviews pipeline: sync/log a public question → **AI-drafted answer** (pure `buildAnswerDraft` fallback; degrades to a template when `ANTHROPIC_API_KEY` is a placeholder) → **owner approval** → answer saved. Approval-first, never auto-posted (Google policy + the review-reply default); the Google Q&A _write_ is honestly gated (`publishedToGoogle:false`) pending a live connection. Routes `/api/v1/gmb/questions` (list/summary/create/draft-answer/answer/status/delete — tenant-scoped, audited, new `ANSWER` audit action). Self-contained `GmbQaPanel` on `/gmb-reputation` (purple via the `.gmb-suite` override). 13 tests; **live-verified end-to-end**: log → AI draft (template fallback naming the business) → approve (ANSWERED) → summary → delete.
- ✅ **CI unbroken — Docker images now actually publish** — CI had been red on _every_ commit (including pre-session `b846f41`), so no `ghcr.io` image had ever been built. Root-caused from the real CI logs and fixed 3 issues: (1) both Dockerfiles ran `npm ci` before copying the Prisma schema, but `packages/db`'s `postinstall: prisma generate` needs it → npm ci failed; now the schema is copied into the deps layer first (verified: both `docker build` exit 0 locally). (2) Quality Gate's `prisma validate` errored on an undefined `DATABASE_URL` in the env-less type-check job → placeholder added. (3) `--coverage` crashed the v8 profiler natively on the runner (SIGABRT); the gate now runs plain `vitest run` (tests pass), coverage demoted to a `continue-on-error` informational step. Post-fix CI: Docker (api+web), Quality Gate, Web E2E all **green**. Remaining red: the "Deploy to Vercel" job references a nonexistent `vercel/action` AND needs `VERCEL_*` secrets — left for the owner (broken action + outward-facing production deploy).
- ✅ **Inbox power tools ported into the WhatsApp layout** — the AI tools from the previous card-grid inbox now live in a **contact-details side panel** (`ⓘ` in the thread header): sentiment (also as a header chip), summarize, extract-lead, route-to-best-agent, and internal notes (add/delete). Same endpoints and payload shapes as before — no API change. Surfaced the way WhatsApp surfaces contact info and the Adgrowly Business Panel mockup surfaces its "AI summary / Convert to lead" card. Switching conversations clears every per-contact result (stale AI output attributed to the wrong customer would be worse than showing nothing); AI failures surface in the panel and never block the thread or the notes. Live-verified: note persisted server-side with the right author then deleted via the UI path; with a placeholder `ANTHROPIC_API_KEY` the tools degrade to a clear "not configured" message with the panel intact; full light/dark. Still to port: follow-up composer + send-form (tracked in the plan).
- ✅ **GMB competitor battle map** (Adgrowly GMB Panel design) — the last remaining feature from the GMB mockup. Reuses the _same_ per-point Places responses the rank check already consumes, so a per-rival heat-map costs **zero extra API calls** and can never disagree with the grid beside it. Pure `buildBattleMap()` keys rivals by Places `id` (falling back to a normalized name) so a renamed/reformatted listing isn't double-counted, ranks them by grid coverage then mean rank (the businesses actually contesting the area, not one-off blow-ins), excludes our own listing, and caps to the top 5 to bound row size. Stored in `GmbRankGridSnapshot.battleMap` (additive, nullable — legacy/manual snapshots read back as an empty map). UI on `/gmb-ranking`: a You/rival toggle that swaps the heat-map to the selected rival's ranks (index-aligned with the same lattice) and recomputes avg-rank/top-3/coverage for them. 8 new tests incl. index alignment across failed points, id-keying, duplicate-listing guard, and the coverage-over-rank ordering rule.
- ✅ **GMB local leaderboard** (Adgrowly GMB Panel design) — the grid scan's centre-point Places response now doubles as an ordered "Local leaderboard" (top 10 businesses, tenant's own flagged `isYou`) at **zero extra API cost**: same request, same field mask (Essentials tier — deliberately no rating field, which would bump the billing SKU per point). Stored as `GmbRankGridSnapshot.competitors` (additive JSON column, null on legacy/manual captures), returned from capture + latest-snapshot reads, rendered under the grid heat-map on `/gmb-ranking` with the "You" row highlighted. Pure `buildLocalLeaderboard()` + 4 tests. Remaining sibling feature: competitor battle map (per-competitor grid overlay) — needs per-point competitor capture, deferred.
- ✅ **GMB rank-drop alert rules** (Adgrowly GMB Panel design — "Create alert rule") — new `GmbRankAlertRule` model + `gmbRankAlert.service.ts`: pure `shouldTriggerRankAlert()` with crossing-only semantics (fires on OK→BAD, stays quiet while bad, re-arms on recovery), tenant-scoped CRUD, and `evaluateRankAlerts()` hooked fire-and-forget into both snapshot write paths (`gmbRanking.recordSnapshot` + the grid capture's centre-point snapshot) so alerting can never break a rank check. Optional best-effort email via the shared `sendEmail` (failure still records the trigger). Routes under `/api/v1/gmb/rank-alerts` (GMB_MANAGE, audited); "Rank alert rules" card on `/gmb-ranking` (create form + rule list with Active toggle, last-sent, delete). 17 tests; live-verified end-to-end: #4→#23 fired, #23→#30 did NOT re-fire, recover-to-#2-then-#15 re-fired.
- ✅ **Adgrowly design system applied** — Business Panel (warm cream + forest green + Newsreader serif, via the `--nx-*` token remap + AppShell reskin) and the purple/cool-gray "GMB Suite" sub-theme scoped to all `/gmb*` routes (`.gmb-suite` on the shell's main + emerald→purple CSS overrides). WhatsApp-style two-pane Inbox with light/dark toggle (`WhatsAppInbox.tsx`).
- ✅ **Provider smart-selection "Slice 2" — health-based failover** — the consumer the Slice-1 telemetry comment always promised. New `providerCircuit.service.ts` reads the `ProviderHealthSample` rows already recorded per send and computes a per-(tenant, provider) circuit verdict (pure `classifyCircuit()` + cached, fail-safe `isCircuitOpen()`). The whatsapp factory (`getWhatsAppProvider`) now routes to a route's configured `fallbackProviderKey` when the primary's circuit is open. Opt-in per route (nullable `ProviderRoute.fallbackProviderKey`/`fallbackConfig` → zero change for existing tenants), master kill-switch `PROVIDER_FAILOVER_ENABLED`, and fail-safe (any telemetry error keeps the primary — a monitoring problem can never _cause_ a failover). SuperAdmin CRUD (`provider-routes.routes.ts` + `providerRoute.service.ts`) accepts/encrypts/redacts the fallback config exactly like the primary and rejects a fallback equal to the primary before writing. 30 new tests (11 pure circuit, 8 factory-failover, 3 route-service, + updated mocks); live round-trip verified secrets redact and the self-ref guard returns 400. Env: `PROVIDER_CIRCUIT_{WINDOW_MINUTES,MIN_SAMPLES,FAILURE_THRESHOLD,CACHE_TTL_MS}`.
- ✅ **T-070 Auth flow E2E test** — `auth.routes.e2e.test.ts`: real Express app + real HTTP (native `fetch`, no supertest) + real JWT/bcrypt, mounting the actual router and error-handler middleware over an in-memory fake Prisma store. Walks signup → verify-email → login → refresh (rotation + old-token revocation) → logout, plus T-091 lockout, validation, and duplicate-signup edge cases. 5 tests.
- ✅ **T-071 Wallet-debit path test** — `billing.walletDebit.test.ts`: `assertCanAffordMessage`/`debitMessage` — PREPAID/POSTPAID limits, suspended-wallet refusal, idempotent MESSAGE_DEBIT ledger keying, never-throw-after-send contract. 13 tests. (`sendThrottle.service.ts` already had full coverage — this closed the actual gap on the debit side.)
- ✅ **Tier 5 — Partner/white-label polish** — `/partner/whitelabel` rewritten: real branding form (logo/favicon/colors/font) wired to `GET/PUT /api/v1/partner/whitelabel`, a live inline color/logo preview panel, and a real domain-status section (`GET /api/v1/domains?portalType=PARTNER`) replacing a fake `setTimeout` verify flow.
- ✅ **Tier 4 — Provider/BSP depth** — real adapters for 360dialog, Twilio, and Haptik (`services/whatsapp/providers/{dialog360,twilio,haptik}.ts`), registered in the provider factory; per-tenant provider-route health monitor (`gatherProviderRouteHealthSignals`/`classifyProviderRouteHealth` in `platformMonitor.service.ts`, distinct from the pre-existing platform-wide `PROVIDER_HEALTH_DEGRADED` gatherer).
- ✅ **Tier 3 — Wallet lifecycle automation** — `walletAlerts.service.ts` `scanZeroBalanceSuspensions()` (auto-suspend PREPAID wallets stuck at zero past a configurable grace period, auto-reactivate on top-up) and `billing.service.ts` `compensateFailedMessage()` (credits back the exact original debit when Meta hard-fails a message post-acceptance, wired into the WhatsApp status webhook).
- ✅ **Tier 2 — Compliance suspension workflow + monitors** — `ComplianceEscalation` model + `complianceEscalation.service.ts`: signal-weighted WARN→THROTTLE→BLOCK→SUSPEND ladder (15-min BullMQ scan), new `platformMonitor.service.ts` gatherers (template-rejection-rate, suspicious-bulk-send-velocity, provider-route-health), `campaign.service.ts` dispatch gate refusing sends at BLOCK/SUSPEND. SUSPEND always requires SuperAdmin confirmation via `compliance-escalations.routes.ts` — never fully automatic, matching the existing manual-suspend design.
- ✅ **Tier 1 — Integrations Hub UI + small fixes** — `apps/web/app/dashboard/integrations/page.tsx` rewritten from a placeholder into a full connector grid/connect-modal UI over the pre-existing 12-connector backend; `aiAgentTool.service.ts` `lookupOrder()` wired to the real `order.service.ts` (was hardcoded `found: false`); `reportsOverview.service.ts` `pendingCount()` computed via `$queryRaw` (was a hardcoded `0`); `/partner/dashboard` now shows an explicit "showing placeholder data" banner on API failure instead of silently rendering fabricated numbers.
- 🧹 **TASKS.md staleness cleanup** — corrected several IDs that were marked open despite being shipped (T-012/T-013 duplicated as T-091/T-094; T-051/T-052 double-listed in both Next Up and Backlog; T-032 a literal duplicate of T-031; T-041 and T-043 already built; T-072 already covered by pre-existing `flow/engine.test.ts`). Root cause: `docs/BLUEPRINT_PHASE_AUDIT.md` was found ~510 commits stale during this pass — treat it as unreliable until it's re-run.

### June 2026

- ✅ **WhatsApp Template Builder (reference parity)** — 2-step Create Template wizard for all 3 categories and every sub-type (Custom, Catalogue, Flows, Order Details, Carousel, OTP) with live phone preview, Meta authoring-policy enforcement, and sample/example values. Full Meta lifecycle: submit → status sync (webhook + 12h fallback worker) → delete. List page with Category/Type/Search filters + Sync Templates; SuperAdmin per-tenant oversight on `/tenants/:id`. Pure, tested shape logic in `whatsappTemplate.service.ts` (~27 cases). See ADR-041.
- ✅ **WhatsApp Create Broadcast** — 5-step wizard (Name → Recipients CSV/paste → Message Template → Advanced → Send/Schedule) on `Campaign(type=BROADCAST)`; `normalizeRecipientNumbers` cleans/dedupes raw numbers, the dispatcher sends to them, and `/broadcast` lists broadcasts with delivery stats. Full message preview (header/body/footer/buttons). See ADR-041.
- ✅ **Live pricing comparison** — `/pricing` now renders both pricing cards and the comparison table from the public `/api/v1/pricing/plans` catalog. SuperAdmin plan edits in `/billing` now flow through to displayed prices, limits, and feature availability instead of leaving a static comparison table behind.
- ✅ **Partner commercial controls** — SuperAdmin can now set a white-label partner's commercial model (`RESELLER`, `BRING_YOUR_OWN_META`, `HYBRID`) and margin flag during tenant creation or from the tenant detail page. The tenant PATCH route now only accepts partner economics fields for WHITE_LABEL tenants, keeping direct/business tenants clean.
- ✅ **SuperAdmin billing partner economics** — `/api/v1/admin/billing` now monthly-normalizes active MRR, splits direct vs partner MRR, and returns partner-by-partner plan distribution/profit. `/billing` renders the live partner economics table so platform billing and partner portal numbers can be checked from one admin screen.
- ✅ **Partner dashboard live plan economics** — `/api/v1/partner/dashboard` now rolls up active child subscriptions from the SuperAdmin-managed `Plan` table, normalizes annual plans into monthly MRR, applies partner margin, and returns live plan distribution. `/partner/dashboard` no longer displays mock license allocation or simulated 15% profit when no subscription data exists.
- ✅ **Customer wallet usage graph** — `GET /api/v1/customer/wallets/usage` returns a dense 7/30/90-day debit series grouped into messaging, AI, workflow, and other; `/wallets` now renders a business-admin usage card with stacked daily bars and category totals. Pure aggregation tests cover category mapping, date-window clamping, dense buckets, credit-row exclusion, and total consistency.

### May 2026

- ✅ **T-052 AI Agent Builder slice 4** — `AiAgent.isDefault` flag (one-per-tenant invariant via transactional demote-others-then-promote-self), `Tenant.aiAgentAutoReply` master switch, `aiAgentInbound.service.maybeRunDefaultAgentReply` reuses the MESSAGE-node send gauntlet (throttle + wallet + WABA + opt-out + token decrypt), 10-variant `reason` union for observability, last-resort routing (keyword flow → message_received flow → AI auto-reply), tool dispatch is fire-and-forget during inbound to keep reply latency low, new `/api/v1/ai-agents/settings`, `/:id/set-default`, `/:id/clear-default` endpoints. 22 new tests; 20/20 files, 156/156 tests green. See ADR-028.
- ✅ **T-052 AI Agent Builder slice 3** — `AI_AGENT` flow node (writes reply to var, dispatches tool calls, routes on `result.reason` with single `escalated` branch synonym `fallback`), `aiAgentTool.service.ts` dispatcher for 7 tools (CREATE_LEAD/ADD_TAG/BOOK_APPOINTMENT/TRANSFER_TO_HUMAN/SEND_TEMPLATE/LOOKUP_CONTACT/LOOKUP_ORDER) with defense-in-depth allowlist enforcement, schema-field name forgiveness (`description||notes`, `scheduledAt||startAt`), and controlled not-implemented for unmapped surfaces. 27 new tests; 19/19 files, 134/134 tests green. See ADR-027.
- ✅ **T-052 AI Agent Builder slice 2** — `aiAgentRunner.service.ts` (stateless `runAgent` → `{reply, toolCalls, citations, escalated, escalationBehavior, reason, modelUsed, providerUsed}`), KB grounding looped across multiple `knowledgeScope.categories`, cross-vendor provider fallback (configured-but-wrong key swaps to the other provider rather than 500-ing), wallet debit only on successful LLM response, permissive tool-JSON extraction (fenced + bare), `POST /api/v1/ai-agents/:id/test` endpoint for operator persona iteration. 15 new tests; 17/17 files, 107/107 tests green. See ADR-026.
- ✅ **T-052 AI Agent Builder slice 1** — `AiAgent` Prisma model (status DRAFT/ACTIVE/DISABLED/ARCHIVED, fallback ESCALATE/SEND_TEMPLATE/SILENT), `aiAgent.service.ts` with provider+model allowlist enforced at write-time, `/api/v1/ai-agents` CRUD + lifecycle endpoints (publish/disable/archive/delete) behind `aiAgents` feature flag + new `AI_AGENT_MANAGE` permission. KB-scope is a JSON column (no join table for 1–4 agents × ~30 entries). 15 new service tests; 16/16 files, 92/92 tests green. See ADR-025.
- ✅ **T-051 AI Knowledge Base** — schema (KnowledgeBaseEntry + category/status enums), CRUD + lifecycle service, `/api/v1/knowledge-base` routes, `KNOWLEDGE_BASE_MANAGE` permission, `knowledgeBase` feature flag, `/knowledge-base` dashboard page. Embedding service (`knowledgeBaseEmbedding.service.ts`) with OpenAI + local-hash fallback, BullMQ worker, retrieval helper wired into AI nodes for grounding. SSRF guard utility shared between webhook nodes + future KB ingest URLs.
- ✅ **T-011 SSRF guard** for flow WEBHOOK nodes — blocks private IPs, localhost, metadata hosts; DNS verify with timeout.
- ✅ **T-060b Flow trigger UI** — dropdown + keyword/tag editor on `/flows` detail panel.
- ✅ **T-050b AI workflow nodes** — `AI_RECOMMEND`, `AI_CHURN_PREDICT`, `AI_ROUTE_BEST_AGENT`.
- ✅ **Business profile manager** — `PATCH /whatsapp/config/profile` pushes about/vertical to Meta; edit form on `/whatsapp-settings`.
- ✅ **T-020 wallet low-balance alert** — `GET /wallets/alerts` + dashboard banner.
- ✅ **Developer API usage chart** — `GET /api-keys/usage-summary` + 7-day bar on `/developer`.
- ✅ **T-030 Partner portal** — `/api/v1/partner/*` (dashboard, customers CRUD, team list/invite) + `/partner/*` UI (dashboard, customers, team). WHITE_LABEL_ADMIN lands on `/partner/dashboard`.
- ✅ **T-140 Agent portal** — `/agent/inbox`, `/agent/leads`; API auto-scopes conversations/leads to assignee for `AGENT`; `AgentShell` nav.
- ✅ **T-050 / T-062 workflow nodes** — `AI_CLASSIFY_INTENT`, `AI_SUMMARIZE`, `AI_EXTRACT_DATA`, `AI_TRANSLATE`, `AI_COMPLIANCE_CHECK`, `WAIT_FOR_REPLY`, `SWITCH`, `FILTER` + inbound resume via `flowWait.service.ts`.
- ✅ **T-142 Marketplace templates** — `FlowTemplate` model, seed (6 industries), `GET/POST /api/v1/flow-templates`, install UI on `/flows`.
- ✅ **T-060 Event-driven flow triggers** + **T-061 SEND_TEMPLATE / CREATE_LEAD nodes**. `flowTrigger.service.ts` fires flows on `lead_created`, `tag_added`, `appointment_booked`, and `message_received` (after keyword pass). New workflow nodes registered in runtime + FlowEditor hints. See `docs/WORKFLOW_BUILDER_PLAN.md` and `docs/CLAUDE_FINAL_PDF_GAP_MATRIX.md`.
- ✅ **T-004 Meta Embedded Signup**. New `Tenant.metaBusinessId` column; `services/metaSignup.service.ts` exchanges the FB.login code at `oauth/access_token`, subscribes the WABA to our app, and persists the long-lived token via the T-094 envelope-encryption path. New `POST /api/v1/whatsapp/embedded-signup` route (gated by `WABA_CONFIGURE`) wires that into the request layer with audit logging that masks the token. Frontend `/whatsapp-settings` adds a "Connect with Meta" button above the manual form — lazy-loads the FB SDK, opens the Embedded Signup popup, joins the `WA_EMBEDDED_SIGNUP` `MessageEvent` payload with the FB code + business id, and POSTs to the backend. Gracefully degrades when `NEXT_PUBLIC_META_APP_ID` / `NEXT_PUBLIC_META_EMBEDDED_SIGNUP_CONFIG_ID` aren't set. 5 new service tests; 49/49 green. Live smoke verified: 400 "not configured" without `META_APP_*`, 400 validation on malformed body, 401 unauthenticated, 200 path is gated behind real Meta credentials. See ADR-021.
- ✅ **T-005e SuperAdmin CRUD for `ProviderRoute`**. New `/api/v1/admin/provider-routes` route group (SuperAdmin only) — list / create / patch / delete. `config` is JSON.stringified + envelope-encrypted on write via `tokenCrypto.encryptToken`; responses return only `configPreview` with masked values. New `PROVIDER_ROUTE_MANAGE` permission (auto-granted to SUPER_ADMIN). Audit log captures every mutation with `configKeys` but no values. Nav entry added under Platform → Provider Routes; admin page at `/provider-routes` with create form + toggle-active + delete. 7 new service tests; 44/44 total green. Live smoke verified: encrypt-in-DB, mask-on-list, 409 on duplicate, 403 on non-admin, audit trail intact. See ADR-020.
- ✅ **T-005d Per-tenant config from `ProviderRoute.config` via `SendContext`**. `WhatsAppProvider` methods now accept an optional `ctx: SendContext` carrying the decrypted, JSON-parsed route config. Factory does the decrypt (via `tokenCrypto.decryptTokenIfNeeded` — legacy plaintext passes through) + binds it onto a closure-wrapped adapter, so call sites don't change. Gupshup adapter prefers `ctx.config` over env; partial config falls through to env. 4 new unit tests + 2 new factory tests. See ADR-019. T-005e (SuperAdmin CRUD UI that encrypts on write) is the natural follow-up.
- ✅ **Login UX hardening**. The login page now maps `ApiClientError.code` to specific user-facing copy (`INVALID_CREDENTIALS`, `TOO_MANY_REQUESTS`, `EMAIL_NOT_VERIFIED`, `FORBIDDEN`), and surfaces a "Can't reach the server" message — not a credential error — when fetch itself fails. Adds a contextual hint below the main message for the throttled and unverified cases. Closes the bug where every failure looked like a wrong password.
- ✅ **T-005c Gupshup adapter (first non-Meta BSP)**. `services/whatsapp/providers/gupshup.ts` implements the `WhatsAppProvider` interface against Gupshup's form-encoded `/wa/api/v1/msg` + `/wa/api/v1/template/msg` endpoints; registered in the factory's `ADAPTERS` map. Credentials read from `GUPSHUP_API_KEY` / `GUPSHUP_APP_NAME` / `GUPSHUP_SOURCE` env (per-tenant config from `ProviderRoute.config` follows as T-005d). 4 unit tests with mocked fetch + a new factory test for Gupshup routing. 33/33 tests pass.
- ✅ **T-005b ProviderRoute table + tenant-aware factory**. New `ProviderRoute` model + `WhatsAppProviderKey` enum (META / GUPSHUP / DIALOG_360 / TWILIO / HAPTIK). `getWhatsAppProvider({tenantId, phoneNumberId?})` consults the table: phone-scoped row → tenant default → Meta fallback. All 7 send sites now pass `tenantId`; existing tenants see zero routing change (no rows = Meta). 5 new factory unit tests cover the lookup matrix. See ADR-018.
- ✅ **T-005a Provider abstraction (Meta-only baseline)**. New `services/whatsapp/` with `WhatsAppProvider` interface + `metaProvider` adapter + `getWhatsAppProvider()` factory. Old `services/whatsapp.service.ts` becomes a thin re-exporter — every existing send-path caller keeps working unchanged. ADR-017 documents the contract. 23/23 tests still pass; live API boots + shuts down clean. Unblocks T-005b (`ProviderRoute` table) and T-005c (Gupshup adapter).
- ✅ **T-124 Chaos drill runbook**. `docs/CHAOS_DRILL_RUNBOOK.md` — 5 scenarios (kill worker, kill replica, kill Redis shard, saturate Anthropic, cold-cache restart) with expected behavior + page-if thresholds. Staging-only; quarterly cadence.
- ✅ **T-123 Synthetic checks**. `apps/load/scenarios/synthetic-checks.js` — k6 script that probes `/live`, `/api/v1/health`, `/api/v1/ready` (verifies postgres+redis), public booking, and the login pipeline (deliberately bad password → canonical 401). Designed for cron from any external runner (Cloudflare Workers, Datadog, GH Actions). k6 exits non-zero on regression.
- ✅ **T-122 RED metrics via prom-client**. `nexaflow_http_requests_total`, `nexaflow_http_request_duration_seconds`, `nexaflow_http_request_errors_total` labeled by `{method, route, status_class}`; default Node.js + process metrics also exposed. Route labels use Express's matched-route path with a cardinality-strip fallback that requires BOTH letters and digits so words like "conversations" stay verbatim while CUIDs/UUIDs collapse to `/:id`. Exposed at `GET /api/v1/admin/metrics` (SuperAdmin only). Verified live with 8+ request samples.
- ✅ **T-121 Sentry integration**. `lib/observability.ts:initSentry()` wires `@sentry/node` v8 when `SENTRY_DSN` is a live URL; no-ops on placeholder / unset. Error handler forwards 500-class to `captureException`; `unhandledRejection` + `uncaughtException` also captured. `SENTRY_TRACES_SAMPLE_RATE` default 0.1. `sendDefaultPii: false` — request bodies never leave the box.
- ✅ **T-113 CDN cache headers**. `next.config.js` declares `Cache-Control` for `/_next/static` (immutable, 1y), `/_next/image` (1d + SWR 7d), the marketing root (s-maxage 5min + SWR 1d), and public image/text files (1h + SWR 1d). Dashboard pages stay uncached. The CDN itself (Cloudflare / Vercel) is operationally configured; this is the origin-side contract.
- ✅ **Phase D storage plan**. Consolidated `docs/PHASE_D_STORAGE_PLAN.md` covering T-110 monthly partitioning (rollout order, SQL skeleton, partition-maintenance worker design), T-111 cold-storage archival, T-112 OpenSearch search, and T-114 wallet sharding. Implementation gated on a migration-mode swap from `db push` to `prisma migrate` (separate small task).
- ✅ **Bug-fix pass on Phase A-C work**. realtime.ts cast-LHS → canonical assignment; conversations cursor pagination dropped a dead null branch and now treats a null cursor.lastMessageAt defensively as `now()`; apiKeyAuth.ts notes the missing per-key rate-limit enforcement so the next reader sees the gap.
- ✅ **T-141C Developer/API Portal OpenAPI spec**. Added authenticated `/api/v1/api-keys/openapi.json` for the tenant-facing public API and `/developer` buttons to download/view the spec using the logged-in JWT.
- ✅ **T-141B Developer/API Portal API usage logs + sandbox endpoint**. Added `ApiRequestLog`, API-key auth middleware using stored hashes, `/api/public/v1/status` key-authenticated sandbox endpoint, last-used updates, per-request logging, and recent-call viewer in `/developer`.
- ✅ **T-141A Developer/API Portal API key management**. Added tenant-scoped `/api/v1/api-keys` create/list/update/revoke routes behind `developerPortal` + `api_keys:manage`, a `/developer` Business Admin UI, one-time plaintext secret reveal, SHA-256 stored hashes only, audit logs for create/update/delete, and unit tests for key generation/hash/list/revoke behavior.
- ✅ **T-103 `useInbox` hook: WS subscribe + polling fallback**. New `apps/web/src/hooks/useInbox.ts` owns fetch + Socket.io subscription + 15s polling fallback when WS is offline. The inbox page exposes a "Live"/"Polling" pill so operators can see realtime state at a glance. Re-fetches on `message:received`, `message:sent`, `conversation:updated`, `conversation:assigned`.
- ✅ **T-102 Cursor pagination on /conversations**. Base64-url `{lastMessageAt, id}` composite cursor; `?cursor=...` skips the O(N) `skip/take` + `COUNT()` path. Legacy `?page=X` still works, response includes both forms during the transition. Bad cursors → 400. Verified live.
- ✅ **T-101 Read-replica routing via `prismaRead`**. New client in `@nexaflow/db` reads from `DATABASE_URL_READ` when set, aliases to the primary otherwise. `/conversations` list, `/analytics`, and `/admin/audit-logs` route through the replica.
- ✅ **T-100 Socket.io realtime layer**. `/realtime` endpoint, JWT-authenticated via `authService.verifyAccessToken` + the T-090 auth-context cache. Per-tenant rooms auto-joined; per-conversation rooms opt-in via `conversation:subscribe`. `@socket.io/redis-adapter` for cross-replica fan-out. Inbound webhook + agent reply both emit. Verified live: valid JWT connects in 13ms, missing/invalid rejected explicitly.
- ✅ **T-094 Envelope-encrypt `Tenant.wabaAccessToken` at rest**. AES-256-GCM with a per-record DEK encrypted under a KEK derived from `TENANT_TOKEN_ENCRYPTION_KEY` via HKDF. On-disk format `v1:<base64>`, version-prefixed for future KMS swap. Backwards compatible — legacy plaintext is passed through and re-encrypted on next write. 4 new unit tests; closes the WABA-token plaintext debt in SECURITY.md.
- ✅ **T-093 Send throttle per-WABA-phone-number**. Adds a second sliding-window check keyed by phone-number id; `SEND_PER_PHONE_PER_SECOND_LIMIT` default 80. Wired through all 6 send paths.
- ✅ **T-092 Redis Cluster behind `getRedis()`**. Cluster transport via `REDIS_CLUSTER_URLS`; tenant-scoped keys hash-tagged so multi-key ops stay on one slot. New `pingRedis()` replaces the cluster-incompatible `redis.ping()` in readiness checks.
- ✅ **T-091 Per-account login throttle (5 fails / 15 min)**. Email is sha256-hashed before being used as a Redis key. Pre-check happens before bcrypt so locked-out attackers can't burn CPU. Closes the per-account throttle debt in SECURITY.md.
- ✅ **T-090 Redis-cached auth context (sub-ms re-validation)**. requireAuth now consults a 60s Redis cache of `{userStatus, role, tenantId, tenantStatus, revokedAt}` and rejects suspended users/tenants without a DB hit on the hot path. Verified live: cache miss = 45ms, cache hits = 4–6ms.
- ✅ **T-087 k6 load harness in `apps/load/`** — 3 scenarios (`auth-burst`, `inbox-poll`, `webhook-storm`) with thresholds aligned to the Phase A target (50k concurrent / 200 MPS).
- ✅ **T-082..T-086 Remaining workers → BullMQ**. Appointment, flow, SLA, webhook retry, and lead follow-up workers all migrated off `setInterval` polling. Scan-style workers (appointment / flow / sla / lead-followup) use repeatable scan jobs every 30–60s; the webhook retry worker uses BullMQ-native `attempts` + a custom backoff strategy preserving the existing 1m/5m/30m/2h schedule. Flow worker uses `updateMany where status=WAITING` to atomically claim runs across replicas. `/admin/queues` reports depth for all 6 queues. See ADR-015.
- ✅ **T-081 PgBouncer + `DATABASE_URL_POOLED`**. `edoburu/pgbouncer:v1.24.1-p1` added to docker-compose on `:6432` in transaction mode. `packages/db/src/index.ts` reads `DATABASE_URL_POOLED || DATABASE_URL` at runtime; schema's `env("DATABASE_URL")` continues to drive `prisma migrate`. Backwards compatible — dev keeps working without the pool. See ADR-016.
- ✅ **T-080 Campaign worker migrated to BullMQ**. `dispatchCampaign(id)` is now a queue job; a repeatable `scan` job runs every 30s and enqueues due `SCHEDULED` campaigns with `jobId: dispatch:<id>` for natural dedup. Producer side covered by 2 unit tests; live boot verified the scheduler registers in Redis (`bull:campaign-dispatch:repeat:scan`) and shutdown drains cleanly in <1s. Added `GET /api/v1/admin/queues` for depth visibility. Bull v4 dep dropped (it was unused). See ADR-015.
- ✅ **T-003 Inbound WhatsApp webhook idempotency + signature verification**. `Message.metaMessageId` is unique, webhook raw body is preserved, `X-Hub-Signature-256` is verified with constant-time HMAC when `META_APP_SECRET` is configured, production fails closed without a real secret, duplicate provider message ids skip all downstream side-effects, and duplicate-key races return `null` instead of re-processing.
- ✅ **T-002 Wallet debits wired into AI calls** (shared `callLlmJson()` pre-checks via `assertCanAffordAi`, logs `AiUsage`, then debits idempotently via `debitAi(AiUsage.id)`). Supports global `AI_CALL_COST_CREDITS` and per-feature overrides like `AI_CALL_COST_CREDITS_CAMPAIGN_AUTOPILOT`. Tests cover success debit, provider failure no-debit, and feature override pricing.
- ✅ **T-001 Wallet debits wired into 7 WhatsApp send paths** (whatsapp routes ×2, conversation reply, campaign worker, appointment worker, lead follow-up, flow MESSAGE node). Feature-flagged via `WALLET_BILLING_ENABLED` (default off). Idempotent via unique index on `WalletTransaction(walletId, referenceType, referenceId)`. Pre-check returns 402; campaign worker treats 402 as PAUSED. See ADR-013.
- ✅ Domain Connection: schema, API, DNS verification, `/domains` page (blueprint §4)
- ✅ Wallet + Transaction schema + service skeleton (blueprint §3.5)
- ✅ Outbound webhooks: signed delivery + retry worker + 7 event types (blueprint §6.4)
- ✅ Visual flow editor (React Flow) with 9 node types + drag-add palette + JSON config drawer
- ✅ Flow runtime: engine, DELAY worker, audit trail, keyword trigger on WhatsApp inbound
- ✅ Conversation labels + SLA worker + first-response timer (blueprint §6.1 inbox)
- ✅ Canned replies + internal notes
- ✅ Send-rate throttle (per-second + monthly quota) (blueprint §13)
- ✅ Opt-out: STOP keyword handler + re-opt-in UI with consent warning
- ✅ Appointment booking: services, public booking page, reminders, confirmations
- ✅ AI Campaign Autopilot: end-to-end (audience filter, message variants, send time, follow-up sequence)
- ✅ AI Smart Segmentation, Lead Scoring, Reply Suggestions, Sentiment, Copy Generator
- ✅ Per-tenant feature flags (11 keys) + SuperAdmin toggle UI + nav-level hiding
- ✅ Tenant CRUD + branding (logo, colors, custom CSS) + Subscriptions view
- ✅ SuperAdmin: platform health, billing overview, audit logs page
- ✅ Auth foundation: signup, login, refresh, email verify, password reset, auto-resend on unverified signup
- ✅ Multi-tenant Prisma schema + Express API + Next.js scaffold
- ✅ Documentation infrastructure: CLAUDE.md, CODEX.md, docs/{ARCHITECTURE,DECISIONS,SECURITY,ROADMAP}.md, TASKS.md

---

## Rules for this file

1. **One task per line item.** No combined work.
2. **Active is capped at 3.** Anything more means context loss.
3. **Codex picks from "Next up" only.** If a task isn't there with a plan, ping Claude.
4. **Mark done with the date** in the May 2026 / June 2026 section.
5. **Move items between sections** in the same PR that ships the work.


### Inbound WhatsApp browser calling — isolated preview (20 Nov 2026)

- [x] Flag-off API/browser inbound audio slice, signed durable webhook ingestion, exact number/WABA binding, explicit answer permission and per-tab atomic ownership.
- [x] Encrypted expiring SDP, fresh member/tenant/custom-role guards, support-session exclusion, provider-confirmed acceptance, cleanup and truthful missed/declined/unconfirmed outcomes.
- [x] Local focused API/database and real browser WebRTC tests; see `docs/WHATSAPP_CALLING.md` for evidence and activation limits.
- [ ] Independent source integration/release review, live Meta eligibility/subscription/audio acceptance and native Android/iPhone physical-device acceptance.
- [x] Separate default-off number-policy follow-up: hours/timezone, local closed dates, scoped team/member routing, verified Meta settings save/recheck, personal ring preference and explicit tab ringtone.
- [ ] Live provider acceptance for remote holiday-closure semantics and full calling reports; native physical-device calling remains separate.
