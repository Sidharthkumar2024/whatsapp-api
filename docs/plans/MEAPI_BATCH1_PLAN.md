# Batch 1 feature plan — T-182, T-179, T-178 (12 Nov 2026)

Source gap list: [../MEAPI_GAP_PLAN_2026-11-12.md](../MEAPI_GAP_PLAN_2026-11-12.md). One PR per task, in the
order **T-182 → T-179 → T-178**. Each PR runs the CLAUDE.md review checklist. No live Meta calls in tests.

Facts from the current code that shape these plans:
- `Conversation` has `isActive` (Open/Done) and `chatbotPaused Boolean` with no expiry
  (`services/chatbotPause.service.ts`). `isConversationChatbotPaused()` and `flowSchedule.service.ts:21`
  read the flag directly.
- New inbound conversations are **always** auto-assigned with `pickNextAgent(tenantId)`
  (`services/whatsappInboundConversation.service.ts:81`, `channelIngest.service.ts:96`).
- `Contact` has `optedOut/optedOutAt` only. Opt-out is written directly in **10 files** and opt-in
  restored in ~10 more. There is no single consent service.
- Outbound webhooks (`services/webhook.service.ts`): the first delivery runs **inline** in the
  caller's process; signature is `sha256=HMAC(secret, body)` with no timestamp; retries are
  1 m / 5 m / 30 m / 2 h (~2.6 h); payload `{event, tenantId, occurredAt, data}`. Events are a
  Prisma enum of 9. Routes are guarded by `WABA_CONFIGURE` + `requireFeature("webhooks")`.
- `ApiKey` has no sending number; `rateLimit` defaults to 1000/min. The public API has no
  documented 24-hour-window error.
- `QrCode.phoneNumber` and `ChatWidget.phoneNumber` are free text, not linked to `WabaNumber`;
  QR output is SVG only. Both are guarded by `TEAM_MANAGE`.

---

## T-182 — Inbox polish (S)

### Behaviour
1. **Pending status.** A third conversation state meaning "waiting on the customer". Open → Pending
   by an agent; any inbound customer message moves Pending → Open automatically. Done is unchanged.
2. **Timed bot pause.** "Pause bot" offers 2 h (default), 8 h, 24 h, or until resumed. The pause
   ends by itself when the time passes.
3. **Auto-assign switch in the inbox header.** Workspace-level on/off for assigning *new* inbound
   conversations. Default **on** (today's behaviour). Team-level `allowAutoAssign` still applies.

### DB (one migration, additive, no backfill risk)
- `Conversation.pendingAt DateTime?`. Pending ⇔ `isActive = true AND pendingAt IS NOT NULL`.
  Keeping `isActive` untouched avoids touching the dozens of existing `isActive` filters.
  Index `@@index([tenantId, isActive, pendingAt])`.
- `Conversation.chatbotPausedUntil DateTime?`. Paused ⇔ `chatbotPaused AND (chatbotPausedUntil IS NULL OR chatbotPausedUntil > now())`.
- `Tenant.inboxAutoAssign Boolean @default(true)` (or the existing tenant settings JSON if one is
  already used for inbox settings; record the choice in DECISIONS.md).

### API + RBAC
- `PATCH /conversations/:id/status` body `{ status: "open" | "pending" | "done" }` —
  `requirePermission(CONVERSATION_REPLY)` + `conversationAssignmentScope` (agents only on their chats).
  Done also clears `pendingAt`. `logAudit("conversation.status_changed")`.
- `GET /conversations?status=open|pending|done` — new filter; keep `isActive` param working.
- Existing pause route accepts `{ paused: boolean, durationMinutes?: 15..1440 }` (Zod); stores
  `chatbotPausedUntil`. Response includes `chatbotPausedUntil`. Audit as today.
- `PATCH /inbox/settings { autoAssign: boolean }` — `requirePermission(TEAM_MANAGE)`;
  `GET` readable with `CONVERSATION_READ`. `logAudit("inbox.auto_assign_changed")`.

### Service changes
- `isConversationChatbotPaused()` and `flowSchedule.service.ts` use the "paused" predicate above —
  put it in one exported Prisma `where` helper so the two sites cannot drift.
- Lazy expiry only — no cron. A paused-until in the past behaves as not paused everywhere.
- Inbound handler: on a customer message for a Pending conversation, clear `pendingAt` in the same
  transaction that updates `lastInboundAt`.
- `whatsappInboundConversation` + `channelIngest`: call `pickNextAgent` only when
  `tenant.inboxAutoAssign` is true; otherwise leave unassigned.

### Web
- Inbox status tabs Open / Pending / Done; Pending chip on rows; status control in the thread header.
- Pause menu with durations; panel shows "Bot paused until 14:30" and Resume.
- Auto-assign switch in the inbox list header, visible to users with `TEAM_MANAGE`.

### Edge cases
- Pause expires while a flow is WAITING: runs were already aborted when paused; expiry does not
  resurrect them (document it).
- Reopening a Done chat via inbound clears `pendingAt` too.
- Auto-assign off + AI agent handoff (`aiAgentTool.service.ts:198`): handoff still assigns —
  it is an explicit action, not inbound auto-assign.

### Tests
- Status transitions incl. inbound Pending → Open; agent cannot change another agent's chat.
- Pause predicate: null until, future until, past until; flow scheduler skips only active pauses.
- Auto-assign off → new inbound conversation has `agentId = null`; on → unchanged behaviour.
- Tenant isolation on every new query (wrong tenant → 404).

---

## T-179 — Opt-in capture (M)

### Behaviour
1. Every contact records **how and when** they agreed to receive messages: source
   (`MANUAL`, `IMPORT`, `WIDGET`, `WA_LINK`, `QR`, `FORM`, `API`, `INBOUND_KEYWORD`, `RESTORED`),
   timestamp, and an optional reference (widget id, QR id, import job id).
2. **Website widget consent checkbox** (optional per widget, with tenant-defined label). When ticked
   the prefilled message carries a consent marker; when the customer sends it, opt-in is recorded
   with source `WIDGET` and the widget id.
3. **Opt-in link / QR.** A wa.me link or QR can be marked "opt-in". Its prefilled text carries a
   marker; the inbound message records opt-in with source `WA_LINK`/`QR` and starts the published
   `opt_in` flow trigger once.
4. **QR output**: colour, size (256–1024 px), PNG download in addition to SVG.
5. **Per-number links**: QR codes and widgets reference a `WabaNumber` instead of free text.

Consent is only ever recorded from a message **the customer sends from their own number**. A marker
never opts in a different number, and nothing on a web page can opt a number in without that message.

### DB (one migration)
- `Contact.optInStatus` enum `UNKNOWN | OPTED_IN | OPTED_OUT` default `UNKNOWN`; backfill
  `OPTED_OUT` where `optedOut = true`. Keep `optedOut` as the send-time gate this PR (compatibility);
  a later PR can drop it.
- `Contact.optInSource ConsentSource?`, `Contact.optInAt DateTime?`, `Contact.optInRef String?`.
- New `ContactConsentEvent` (append-only audit of every change): `id, tenantId, contactId, action
  (OPT_IN|OPT_OUT), source, ref, wabaNumberId?, messageId?, actorUserId?, createdAt`;
  `@@index([tenantId, contactId, createdAt])`. No updates or deletes.
- `ChatWidget.wabaNumberId String?` (FK, tenant-checked), `consentLabel String?`.
- `QrCode.wabaNumberId String?`, `isOptIn Boolean @default(false)`, `color String @default("#000000")`.
- Keep `phoneNumber` columns for existing rows; new rows derive the phone from the number.

### Central consent service (the key design point)
- New `services/contactConsent.service.ts` with `recordOptIn(...)` and `recordOptOut(...)` that
  update `Contact` and write a `ContactConsentEvent` in **one transaction**, plus `logAudit` when a
  user acts. All 10 opt-out writers and the opt-in restore paths are migrated to it **in this PR**,
  so audit history is complete. Search terms: `optedOut: true`, `optedOut: false`.
- Opt-out always wins at send time; recording opt-in never bypasses `assertCanSend()`.

### Marker handling (inbound)
- Marker format: `#optin-<shortId>` where `shortId` is the QR/widget's own public id
  (e.g. `#optin-q7f3k2`), plus a generic `#optin` for tenant-wide opt-in links.
- In the inbound WhatsApp handler, after idempotency on the provider message id: detect a marker
  at the end of the text; resolve `shortId` **within the receiving tenant only**; call `recordOptIn`;
  emit the `opt_in` flow trigger once per consent event. Unknown or foreign ids: ignore and do not
  error. Store the message text unchanged, and show a "Consent recorded" badge in the inbox.
- A contact who previously sent STOP and now sends an opt-in marker: record `OPTED_IN` with
  source `WA_LINK`/`WIDGET` (it is the customer's own affirmative message). Log both events.

### API + RBAC
- `GET /contacts/:id/consent` — history; `CONTACT_READ`.
- `POST /contacts/:id/consent { action, source: MANUAL, note }` — `CONTACT_CREATE`; source is
  forced to `MANUAL` (users cannot claim `WIDGET`/`QR`). Audit.
- Contacts list/filter by `optInStatus`; CSV export includes source + date; CSV import accepts an
  optional consent column mapped to source `IMPORT`.
- QR + widget routes: accept `wabaNumberId` (validated `tenantId` match), `isOptIn`, `color`,
  `consentLabel`. `GET /qr-codes/:id/png?size=` returns PNG. Guards stay `TEAM_MANAGE`.
- Public widget config/JS: include `consentLabel`; the checkbox only changes the prefilled text.
  Public endpoints keep their rate limiter; no PII in the public config.

### Web
- Contact panel and table: consent badge (Opted in · source · date) and history drawer.
- Widget editor: number picker, consent checkbox label, preview.
- QR page: number picker, opt-in toggle, colour, size, PNG/SVG download.

### Edge cases
- Marker in a group/forwarded message: only WhatsApp `text` and button-reply bodies from the
  contact count.
- Marker repeated: one consent event per message id; flow trigger fires only on an actual
  state change to `OPTED_IN`.
- Number deleted: QR/widget keeps working via stored phone until edited; show a warning.
- Merge contacts (`mergedIntoId`): the surviving contact keeps the latest consent event; history
  of both stays.

### Tests
- `recordOptIn`/`recordOptOut` write contact + event atomically; opt-out still blocks sends.
- Inbound marker → opt-in for the right tenant; marker id from another tenant → ignored.
- STOP then marker → opted in, two events, flow triggered once.
- Manual consent route cannot set a non-MANUAL source.
- Existing STOP/UNSUBSCRIBE tests pass unchanged after the refactor.
- PNG endpoint returns `image/png`, respects size bounds, tenant-scoped.

---

## T-178 — Developer webhooks v2 (M)

### Behaviour
1. **New signature**, sent alongside the old one during a deprecation window:
   - `X-NexaFlow-Event: message.status`
   - `X-NexaFlow-Delivery: <uuid>` — stable across retries; receivers dedupe on it.
   - `X-NexaFlow-Timestamp: <unix seconds>`
   - `X-NexaFlow-Signature-V2: sha256=HMAC(secret, timestamp + "." + body)` — receivers reject if
     the timestamp is more than 5 minutes old.
   - Keep `X-NexaFlow-Signature` (body-only) until a date set in DECISIONS.md, then remove.
2. **Payload v2** `{ id: deliveryId, event, created_at, api_version: "2026-11", data }`.
   Subscriptions created before this PR keep v1 payloads until the tenant switches
   (`Webhook.payloadVersion`), so no integration breaks silently.
3. **Retries for about 21 hours**: 1 m, 5 m, 30 m, 2 h, 6 h, 12 h (7 attempts total). After the
   last failure, mark the delivery dead and auto-disable the subscription after N consecutive
   dead deliveries, with an in-app notice.
4. **No inline delivery.** `emitWebhookEvent` only persists a `WebhookDelivery` and enqueues;
   the BullMQ worker does every attempt. This removes outbound HTTP from request paths.
5. **New events**: `message.status` (sent/delivered/read/failed with error code),
   `message.echo` (sent from the WhatsApp Business app on a coexistence number),
   `contact.opted_in`, `contact.opted_out` (from T-179's consent service), `webhook.test`.
   Reminder events are added with T-169.
6. **Send test event** button and **Redeliver** on any logged delivery.
7. **API keys bound to a default sending number** (`ApiKey.wabaNumberId`), optional `channel_id`
   override per request, validated against the tenant.
8. **Documented errors** on the public API, including `409 WINDOW_CLOSED` for free-form sends
   outside the 24-hour window, `403 CHANNEL_NOT_ALLOWED`, `402 SUBSCRIPTION_EXPIRED`,
   `429 RATE_LIMITED` with `Retry-After`. Default per-key limit becomes **120/min** for new keys;
   existing keys keep their stored value.

### DB (one migration)
- `enum WebhookEvent`: add `MESSAGE_STATUS`, `MESSAGE_ECHO`, `CONTACT_OPTED_IN`,
  `CONTACT_OPTED_OUT`. (Map to dotted names in the payload; keep Prisma enum style.)
- `Webhook.payloadVersion Int @default(1)`; new subscriptions created with `2`.
  `Webhook.consecutiveFailures Int @default(0)`, `disabledAt DateTime?`, `disabledReason String?`.
- `WebhookLog` gains `tenantId` (backfill from webhook), `deliveryId String @unique`,
  `status (PENDING|SUCCEEDED|FAILED|DEAD)`, `durationMs Int?`. Index
  `@@index([tenantId, webhookId, createdAt])`. Retention: 30 days (cleanup job).
- `ApiKey.wabaNumberId String?` (FK); `rateLimit @default(120)` (affects new rows only).

### Services
- `emitWebhookEvent(tenantId, event, data)` → insert one `WebhookLog` per matching subscription
  (status PENDING, deliveryId uuid) → enqueue job with `jobId = deliveryId` (idempotent enqueue).
- Worker: load log **by id and tenantId**, skip if webhook missing/disabled, sign with fresh
  timestamp, SSRF guard as today, 8 s timeout, store status/duration/response (truncate 2 KB),
  never log the secret or full headers.
- Status events: emit from the Meta status webhook handler after the message row update commits;
  key the emit on (provider message id, status) so Meta retries do not double-emit.
- Echo events: emit only for coexistence `smb_message_echoes` already ingested.
- Public API: compute the window from `Conversation.lastInboundAt` for the target number; reject
  free-form types with 409 before calling the provider. Template sends unaffected.
  Opted-out contacts → 403 `CONTACT_OPTED_OUT` (already enforced by `assertCanSend`; just map the code).

### API + RBAC
- Existing webhook routes keep `WABA_CONFIGURE` + `requireFeature("webhooks")`.
  Add: `POST /webhooks/:id/test`, `POST /webhooks/:id/deliveries/:deliveryId/redeliver`,
  `POST /webhooks/:id/enable`, `PATCH /webhooks/:id { payloadVersion }`, `POST /webhooks/:id/rotate-secret`
  (returns the new secret once; audit). All `logAudit`.
- API keys: create/edit accept `wabaNumberId` (tenant-checked); `API_KEYS_MANAGE`.
- Public API: `channel_id` must belong to the key's tenant, else 403 `CHANNEL_NOT_ALLOWED`.

### Web
- Webhook page: event checkboxes with descriptions, payload version switch with a migration note,
  Send test, delivery log with status/duration/response and Redeliver, secret rotate, disabled banner.
- Developer docs page: signature verification samples (Node, PHP, Python) using our own code,
  event payload examples, error code table, rate limits.
- API keys: number picker.

### Edge cases
- Secret rotated while retries are pending: retries sign with the current secret (documented).
- Receiver returns 410 Gone → stop retrying that delivery immediately.
- Clock skew: timestamp is generated at each attempt, not at event time.
- Very large payloads: cap body at 256 KB; message bodies longer than the cap are truncated with
  a flag rather than dropped.
- Status events for a message sent outside NexaFlow (no row): do not emit.

### Tests
- Signature V2 matches a reference implementation; old header still present on v1 and v2.
- Retry schedule and DEAD transition; auto-disable after N dead; 410 stops retries.
- Enqueue idempotency: same deliveryId enqueued twice → one job.
- Status emit idempotent across duplicate Meta callbacks.
- Public API: free-form outside window → 409 `WINDOW_CLOSED`; template → 202; foreign `channel_id` → 403.
- Worker never reads a log from another tenant.
- No real network: `deliver()` is mocked.

---

## Docs to update in the same PRs
- `docs/DECISIONS.md`: Pending-as-`pendingAt`; lazy pause expiry; central consent service and
  marker format; webhook signature v2 + deprecation date; removal of inline delivery.
- `docs/SECURITY.md`: consent recording rules; webhook signing and replay window.
- `docs/ARCHITECTURE.md`: webhook delivery pipeline diagram.
- `.env.example`: none expected (no new secrets).
