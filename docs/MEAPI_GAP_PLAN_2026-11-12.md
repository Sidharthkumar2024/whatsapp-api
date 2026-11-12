# MeAPI → NexaFlow gap plan (12 Nov 2026)

**Inputs**
- Signed-in crawl of the MeAPI owner panel, every page, tab, dialog and row action, read-only:
  [research/meapi-panel-crawl-2026-11-12.md](./research/meapi-panel-crawl-2026-11-12.md)
- Public site, pricing, partner programme: [research/meapi-public-features.md](./research/meapi-public-features.md)
- 156 help/doc pages, flow triggers, API and webhooks: [research/meapi-panel-and-api.md](./research/meapi-panel-and-api.md)
- Code-verified status of each capability in NexaFlow (below). Earlier parity docs:
  [MEAPI_FEATURE_PARITY.md](./MEAPI_FEATURE_PARITY.md), [MEAPI_SIGNED_IN_PORTAL_AUDIT.md](./MEAPI_SIGNED_IN_PORTAL_AUDIT.md).

**Ground rules for this work**
- We match **capabilities and workflows**. We do **not** copy MeAPI's text, brand, logo, page design or
  template wording. The landing page, help copy and starter content are written fresh in NexaFlow's voice.
- Every task below goes through the CLAUDE.md review checklist: tenantId from JWT, `requirePermission`,
  ledger-based money, `assertCanSend()`/`recordSend()`, opt-out respected, `logAudit` on mutations, Zod on
  LLM output, no live Meta/Anthropic calls in tests.
- Not inspected: MeAPI's agent-login view and partner panel (separate logins). Partner-side gaps below
  come from their public partner pages only.

## Already at parity (no work)

Inbox basics (assigned/unassigned, mark unread, notes, labels, 24-hour composer gating, follow-up
reminder from chat), campaigns A/B and retargeting, template create/sync/carousel, contact import with
preview, segments, custom fields, flow simulator, versions + rollback, draft vs publish, AI knowledge
base with hybrid search, bot playground, drip sequences, team round-robin, webhook delivery log, TOTP,
Ctrl-K search, theme toggle, support tickets, usage vs plan limits.

## Gaps, grouped into Codex-ready tasks

Priority reflects customer-visible value and dependency order. Each is one PR; split further if a PR
would exceed a 15-minute review.

| Task | Area | What is missing in NexaFlow today | Scope |
|---|---|---|---|
| T-167 | Appointments engine | Per-number weekly availability with split hours, slot length, capacity per slot, buffer, minimum notice, booking horizon, slot hold, time zone, block time/holidays, walk-in, Day/Week calendar | L |
| T-168 | Flow step: Book appointment | Chatbot step that offers free slots, holds one, confirms without double-booking, supports reschedule/cancel branches. Depends on T-167 | M |
| T-169 | Auto reminders module | Rule model + scheduler, recipes (appointment, payment due with "already paid" + reference, EMI, renewal, birthday/anniversary, monthly-by-tag, no-reply follow-up, abandoned cart, after-visit feedback, tag-driven document pending), global quiet hours, per-contact daily cap, skip-if-late, test mode, log, reports, Meta cost estimate, inbox "Remind…" uses it | L |
| T-170 | Sales pipeline v2 | Multiple pipelines, configurable stages (name, colour, win %), Won/Lost pinned with required reason, custom deal fields, owner/status/tag filters, List + Reports views, "Create deal" from inbox panel | L |
| T-171 | Flow nodes, batch 1 (messaging) | Audio, sticker, location, contact card, ask for location | M |
| T-172 | Flow nodes, batch 2 (logic/data/team) | Ask question with validation + retries, set variable, set/remove tag, update contact, save WA number, go to step, A/B split (sticky), weighted randomizer, business-hours check, add note, notify agent, set chat status, move deal stage, assign to team/next free, HTTP request with response mapping + error path, Google Sheets add row | L (split in two PRs) |
| T-173 | Flow editor tools | Undo/redo, copy/paste, auto-layout, explicit Check button, per-step stats keyed by node id, find step | M |
| T-174 | Flow triggers | Contact date field (recurring), no-reply trigger, payment failed, Woo events (not tag-only); per-chatbot loop caps (steps per run, repeats, jumps) | M |
| T-175 | Per-number management | `/whatsapp-numbers/[id]` page with Overview / Profile / QR & links / Connection / Settings / Move-Disconnect; quality history ("was X"), list sort by quality/status, full business-profile edit, display-name change flow, read-receipt policy, typing indicator, PIN set, Flows encryption key, CAPI dataset, move wizard with exports | L (split) |
| T-176 | Custom roles + privacy | Role model with per-module permissions (ready-made locked roles + copy), configurable chat visibility, phone masking (also blocks export), export block, agent name on outgoing messages, session rules, per-agent number access | L |
| T-177 | Campaign gaps | Multi-column CSV with column→variable mapping, rule-based filtered audience in the wizard, monthly/yearly + end-date recurrence, 24-hour tier warning, "show in inbox" toggle, Skipped tab, replies-within-3-days metric | M |
| T-178 | Developer webhooks v2 | Signature over `timestamp.body` with timestamp + stable delivery-id headers and 5-min tolerance, ~21 h retry schedule, events message.status / message.echo / contact.opted_in / contact.opted_out / reminder.*, test event, API key bound to a default number, documented error codes incl. 409 WINDOW_CLOSED, default 120 req/min | M |
| T-179 | Opt-in capture | Contact opt-in source + date, widget consent checkbox, wa.me opt-in marker that records opt-in and starts the opt-in flow, QR colour/size/PNG, per-number QR | M |
| T-180 | Quick replies v2 | Rich message types (image, document, buttons, list, contact card, location), number scope, edit-before-send vs send-as-is per reply, CSV import/export | M |
| T-181 | AI governance | Monthly spend cap + per-conversation reply cap with handoff and alert, Groq/Mistral/OpenRouter/Azure as named providers, usage by provider/model/bot, per-key activity log, bot runtime uses tenant keys | M |
| T-182 | Inbox polish | Pending conversation status, timed bot pause (2 h), auto-assign switch in inbox header | S |
| T-183 | Templates + commerce | Limited-time-offer template, catalog + multi-product templates, clone template to another language, order statuses Packed/Delivered with customer notification on change | M |
| T-184 | WhatsApp Flows | Import from Meta, starter catalog to ~10 forms (our own wording) | S |
| T-185 | Account security + referral | Passkeys (WebAuthn), trusted devices (30 d), sign-in location, customer referral link with commission ledger | M |
| T-186 | Integrations | Google Sheets "send template per new row", incoming webhook → send template directly, Razorpay payment-link webhook with paid/failed/expired flow branches | M |
| T-187 | Public site | Meta conversation-cost calculator, industries pages, compare page, new landing sections covering the above — original copy and design | M |

## Suggested order

1. T-182, T-179, T-178 (small, unblock compliance and API trust).
2. T-167 → T-168 → T-169 (bookings + reminders are MeAPI's strongest workflow).
3. T-170, T-177, T-180.
4. T-171 → T-172 → T-173 → T-174 (builder parity).
5. T-175, T-176 (large, touch auth and Meta).
6. T-181, T-183, T-184, T-185, T-186, T-187.

Max 3 active at once (TASKS.md rule). Each task needs its feature plan section (schema, routes + RBAC,
events/jobs/idempotency, edge cases, tests) written before Codex starts.
