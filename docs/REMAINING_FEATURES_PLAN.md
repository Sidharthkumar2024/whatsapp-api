# Remaining Features Plan — by portal

_Snapshot after the omnichannel + commerce + CRM + GMB build-out. The
competitive roadmap (WhatsApp parity vs AiSensy/WATI/Interakt/DoubleTick +
GMB parity vs Birdeye/Podium/LocalFalcon) is **built**. What follows is the
genuinely-remaining work — mostly polish, infra, and a few deferred slices —
not net-new modules._

**Confidence key:** ✅ certain (explicitly deferred this build) · 🔎 verify
before building (may be partially/fully done — check the code first, this repo
has a habit of already having things).

---

## USER SIDE — Business / Customer (BUSINESS_ADMIN, TEAM_LEAD)

Already shipped: inbox (omnichannel: WhatsApp + IG + FB + web chat), broadcasts,
retargeting, drips, chatbot/flow builder, AI agents, AI Receptionist, commerce
bot, payments-in-chat, contacts/segments/CDP, GMB suite (reviews, grid rank,
posts, insights, citations, store locator, AI visibility), NPS, integrations
(Shopify/Woo/Sheets/Zapier + HubSpot/Zoho CRM), multi-number, missed-call
text-back, templates, QR/forms/widgets.

**Remaining:**
1. ~~**Live web-chat transport**~~ ✅ **DONE** (`2b747d8`) — the widget now
   streams agent replies instantly over **SSE** (native EventSource, zero
   dependency) backed by a per-session **Redis pub/sub** channel
   (multi-replica correct); the 4s poll is retained as a fallback. Verified
   live end-to-end. (Optional extra: typing indicators.)
2. **Instagram / Facebook connect wizards** ✅ — today the account/page is
   linked via existing settings and the **webhook is pasted manually** into the
   Meta app. Add a guided OAuth connect (Embedded-Signup-style) that also
   subscribes the webhook automatically. _M_
3. **Mobile app parity — voice notes & attachments** 🔎 — the roadmap's mobile
   Slice 5 (voice notes, media attachments in the mobile inbox). _M_
4. **Omnichannel outbound media** 🔎 — IG/FB replies currently send text; add
   image/attachment sends on those channels. _S_
5. **Contact-level channel identity merge** 🔎 — a person who reaches you on
   WhatsApp *and* Instagram is two contacts today (phone vs. synthetic id).
   Optional: a "merge/link identities" tool so one customer = one profile. _M_

---

## ADMIN SIDE — SuperAdmin (Platform)

Already shipped: Tenants, Partners, Commissions + payout console, Pricing
Defaults, Plans & Billing, Products/marketplace, Health, Monitor, Recharge
requests, Payments, WhatsApp/Currency rate engines, Languages, Number
migrations, Compliance, Audit Logs, Customer Data, AI Providers.

**Remaining:**
1. **Message-table partitioning (T-110)** ✅ — the one true infra item.
   Range/hash-partition `Message` (and probably `AuditLog`) for scale. **Tier-3
   migration** — needs an explicit rollback plan, a maintenance window, and a
   live DB to validate. Blocked on the migrate-baseline squash. _L_
2. ~~**Platform AI copilots (T-053)**~~ ✅ **LARGELY EXISTS** — verified:
   `platformMonitor.service` runs a daily scan gathering **compliance** signals
   (grouped `ComplianceCheck` → action items) plus revenue-adjacent
   intelligence (churn risk, credit-line overdue, AI-spend spikes, WABA
   quality). Any remaining gap is incremental, not a missing module.
3. ~~**Plan/packaging editor**~~ ✅ **EXISTS** — verified: `/plan-pricing` edits
   plan pricing via `PUT /admin/plan-pricing`. (Optional nicety: authoring new
   bundles/credit-packs from scratch vs. editing existing.)
4. **Managed-services ops console** 🔎 — the customer-facing Managed page +
   engagements model exist; verify there's an **admin** queue to assign/track
   managed-service work. _S_

---

## PARTNER SIDE — White-label (WHITE_LABEL_ADMIN)

Already shipped: Dashboard, Customers, Demos, Commissions, Wallet, Proposals,
Products, Support tickets, Team, Branding & theme, Domains, whitelabel, channels.

**Remaining:**
1. **Partner role split — Owner / Admin / Staff (T-030b)** ✅ — partner users
   are one role today; add sub-roles + permission scoping within a partner. _M_
2. ~~**Branding preview sandbox (T-042 partner)**~~ ✅ **ALREADY EXISTS** —
   verified: `/partner/theme` has a live CSS-variable preview of the draft
   branding. No action.
3. **Cross-customer analytics rollup** 🔎 — a partner-level usage/revenue
   dashboard across all their customers. _M_

---

## AGENT SIDE

Already shipped: inbox, assignment/routing, SLA timers, canned replies, notes,
labels, AI reply suggestions, sentiment, kanban, follow-ups.

**Remaining:**
1. **Agent "My Queue" home** ✅ **DONE** (`89f587d`) — `/agent/home` with workload
   tiles (open / awaiting-reply / SLA-breached) + most-urgent threads; now the
   agent default landing.
2. **Mobile voice notes/attachments** — same as User-side #3. _M_

---

## CROSS-CUTTING / ENGINEERING (CTO_PIPELINE follow-ups, task #39)

1. **Snyk scan** — needs `SNYK_TOKEN`. (Trivy fs scan is already wired.) _S_
2. **Coverage-threshold gates** — add `@vitest/coverage-v8`, enforce 95% on
   payments/auth/wallet, 80% elsewhere. _S_
3. **Live migration-drift check** — `prisma migrate diff` against a shadow DB in
   CI. _S_
4. **Flip `quality.yml` unit-tests to blocking** once the first Linux CI run is
   green; mark it a required status check in branch protection. _XS_
5. **Soft-delete decision** — adopt `deletedAt` on sensitive tables vs. keep
   hard-delete + AuditLog. Architectural call, not code yet. _decision_

---

## Suggested order

1. **Verify pass** on the 🔎 items (a day) — several may already be done; don't
   rebuild.
2. **Quick wins:** Agent My-Queue, web-chat socket, IG/FB outbound media,
   branding preview, quality.yml → blocking.
3. **Medium:** IG/FB connect wizards, platform AI copilots (missing two),
   partner role split, coverage gates.
4. **Heavy / gated:** T-110 partitioning (needs approval + window), identity
   merge, cross-customer analytics.

Effort key: XS < S < M < L.
