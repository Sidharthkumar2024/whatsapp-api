# Calling and commerce automation review — 20 November 2026

Read-only product/source review with focused existing tests. No Meta onboarding, credentials, live call, merchant payment, provider webhook registration or store settings were changed. Public MeAPI documentation is a functional reference; this is not a claim of authenticated pixel parity or permission to reproduce proprietary code.

The matrix below records the initial audit. The separately authorized Shiprocket implementation completed afterwards is described in the addendum and [setup guide](SHIPROCKET_AUTOMATION.md).

## Signed-in reference observation

The coordinating agent inspected the authenticated MeAPI Calling and Integrations pages on this date. It confirmed the number-level enable status, call-button visibility, unattended-call choices, any-time/business/custom hours, searchable timezone, two daily time ranges, holiday limit, everyone/team/chosen-agent routing and owner ringing control. Unsaved selections were reloaded; no call or calling-setting write was made. The account's call history was empty, so actual microphone/audio behavior was not demonstrated.

Its Razorpay integration showed key ID, key secret, webhook secret and Save & test requiring completed fields. Setup listed paid/expired/cancelled link events plus failed payments; the chatbot payment-link step exposed result branches. Shopify and WooCommerce cards were observed; no Shiprocket card was observed. These signed-in observations supplement the linked public guide and do not establish live-provider acceptance.

## Calling: real capability versus demonstration

MeAPI's published calling guide describes incoming browser audio, per-number/team routing, hours and holidays, simultaneous ringing with first-answer ownership, and call history/reporting. Its Android app can also handle incoming calls with the phone locked. Those are substantive calling capabilities beyond an enable switch. [MeAPI calling guide](https://meapi.in/learn/inbox/whatsapp-calling/), [MeAPI feature overview](https://meapi.in/features/whatsapp-business-calling/).

| Capability | Nexa Flow current source | Remaining work |
| --- | --- | --- |
| Number calling on/off | `numberCallingSettings()` writes then rereads the selected number's Meta `/settings` calling status. Routes require `WABA_CONFIGURE`; provider ownership comes from the number resolver. | Live acceptance needs an eligible number and real provider credentials. Do not imply audio readiness from an enabled setting. |
| Incoming WhatsApp audio | **Not implemented in reviewed paths.** The signed Meta receiver only processes `field === "messages"`. No Meta call-event state machine or browser WebRTC session handling was found. | Call-event subscription/verification, durable call session and provider action handling; actual audio transport and microphone controls. |
| Calling demo | Numbers → Calling shows a clearly labelled simulation using component state. Its own copy says no audio or WhatsApp connection is used. | Keep simulation isolated from live call status. It does not prove an answered call. |
| First agent to answer; team routing | No WhatsApp call claim/ring routing was found. Existing chat assignment is not call ownership. | Atomic answer claim, number/role visibility, team/selected-agent routing, presence, cancellation on competing clients and timeout recovery. |
| Hours, holidays and unavailable handling | Not represented in the number calling API; its request accepts only `enabled`. | A validated per-number schedule/timezone policy with explicit outside-hours and no-answer behavior. |
| Call history and reports | Existing `/calling` pages/services use virtual-number/Twilio telephony and IVR. This is a separate provider implementation. | Dedicated WhatsApp call identity/provider attribution, conversation events, answered/missed/declined outcomes, duration and number-scoped reports. |
| Native incoming calls | Mobile has messaging push/deep-link handlers, but no native WebRTC/call UI module was found. The public Android preview disables native push. | Native call transport and OS call lifecycle, permissions, background/locked-device delivery and physical-device tests. iOS has separate signing and native lifecycle gates. |

Do not hard-code the competitor's eligibility or pricing wording as a Meta contract. Meta's public platform overview confirms calling is a Cloud API capability, but the detailed calling reference returned HTTP 429 during this review. Reverify current Meta eligibility, event schema, actions and commercial terms before implementing that transport. [Meta platform overview](https://developers.facebook.com/documentation/business-messaging/whatsapp/overview).

## Commerce and payment capability matrix

MeAPI's public guides describe per-store signed webhooks, selected approved templates and variable mappings, delayed checkout recovery, and Razorpay links with payment-result automation. [Shopify reference](https://meapi.in/learn/integrations/shopify/), [WooCommerce reference](https://meapi.in/learn/integrations/woocommerce/), [payment-link reference](https://meapi.in/learn/commerce/payment-links/).

| Flow | Existing Nexa Flow behavior | Gap to close |
| --- | --- | --- |
| Shopify order events | Raw-body HMAC; OAuth store-domain binding; `orders/create`, `orders/paid`, `orders/fulfilled` and verified failed order transactions. Stable receipts and flow runs are written together. Fulfillment/payment-failure sends require recorded consent. | Connect and register actual store subscriptions, then approve/publish selected messages. Pack import alone performs none of those actions. Convenient direct event→template mapping still needs a clear setup flow if desired instead of chatbot configuration. |
| Shopify abandoned checkout | Checkout create/update creates a pending recovery candidate. The reminder worker rechecks the same checkout and current phone with Shopify and checks opt-in before sending; matching order events stop recovery. | Store permissions/protected customer data and provider registration must be accepted on a real store. No blanket automatic activation should bypass these checks. |
| WooCommerce order events | Signed `order.created`/`order.updated`; order-created/completed triggers; tag triggers and order events; once-per-order claims and chatbot-pause checks. | Default pack chatbots notify the internal team; they do not automatically send every imported buyer-facing template. Configure/publish the desired buyer journeys. |
| WooCommerce abandoned checkout | The catalog has a marketing draft and generic external-event reminder support. The order webhook handler records placed/completed events, not an abandoned-checkout candidate. | A verified checkout/cart event source and completion cancellation are needed. Do not treat every pending/failed order as an abandoned cart without an explicit configured policy. |
| Shiprocket tracking | Verifies the configured `x-api-key`, persists the latest tracking snapshot and can enqueue the workspace's selected WhatsApp notification recipient alert. | No buyer/contact mapping, per-status customer template dispatch, shipment chatbot trigger or full tracking history was found. The route currently acknowledges processing exceptions with HTTP 200/`handler_error`; use durable ingestion/retry before claiming reliable shipment automation. |
| Razorpay tenant payment links | Per-tenant encrypted merchant key, conversation payment-link create/refresh APIs, WhatsApp send-window eligibility, signed tenant webhook, link re-fetch and exact order/amount/currency/full-capture validation. `payment_confirmed` or terminal cancelled/expired `payment_failed` flows can be scheduled transactionally, with duplicate status claims prevented. | Current shared Inbox and Orders pages have no payment-link creation/action UI. Add the visible amount/description, send and status actions using existing APIs and assignment/number access boundaries. |
| Razorpay link-result branching | Existing webhook accepts `payment_link.paid`, `.cancelled` and `.expired`; live keys and a bound chat are required for published payment triggers. Partial/non-captured payments do not become paid. | A reusable flow node that creates a Razorpay link, waits and resumes the same graph on paid/expired/cancelled is not present. The current `PAYMENT` node sends Meta `order_details` with a WhatsApp payment configuration; it is a distinct mechanism. |
| Failed payment attempts | Shopify has a specific verified transaction-failure trigger. The Razorpay tenant-link receiver does not handle `payment.failed`. | If adding attempt failures, verify their relationship to the saved link/order and distinguish a retryable failed attempt from an expired/cancelled link. Do not cancel an otherwise payable order merely because one attempt failed. |

Razorpay's own link event list distinguishes paid, partially paid, cancelled and expired states. Preserve that distinction instead of interpreting any webhook as final payment. [Razorpay link webhook events](https://razorpay.com/docs/webhooks/payment-links).

## What one-click import currently means

The source catalog contains **43 editable draft starters**:

| Pack | Templates | Chatbots | Forms | Total |
| --- | ---: | ---: | ---: | ---: |
| Shopify | 7 | 5 | 4 | 16 |
| WooCommerce | 6 | 4 | 4 | 14 |
| Shiprocket | 6 | 3 | 4 | 13 |

The selection dialog can import the whole pack or selected items. Stable tenant-specific IDs, serializable transactions and retry handling reuse earlier imports. Templates are `DRAFT`; chatbots are `isActive:false, isPublished:false`; forms are editable drafts. Import does not connect a store, register its provider webhooks, approve templates, publish forms, activate chatbots or start messaging.

Shopify includes two template-sending chatbots (fulfillment and verified payment failure), plus internal notifications/support. WooCommerce includes internal new/completed-order notifications and keyword support. Shiprocket's three chatbots are keyword-based support intake, not shipment-event automations. Label these distinctions in setup/results so a user can finish activation deliberately.

## Recommended implementation order

1. **Finish the existing merchant/payment path first.** Add Inbox/Orders payment actions and clear key/webhook readiness. Keep amount and order identity server-authoritative. Add replay, permission, closed-window and provider-failure browser coverage, then implement the Razorpay link-and-wait flow node with durable paid/terminal-failure resume.
2. **Make store activation reviewable.** After draft import, show connection status, webhook topics, selected sender, approved template/variables and an inactive/published state per journey. Provide a test event with an explicit test recipient. Never show "automation active" for draft-only imports.
3. **Complete shipment automation.** Establish a tenant-owned AWB/order→contact mapping, durable status-event storage/deduplication, retry handling, status filters, consent/template rules and paused-chat behavior. Then enable the selected Shiprocket customer journeys.
4. **Close WooCommerce cart recovery separately.** Define the verified checkout source, due time, cancellation rule and opt-in mapping before enabling its draft reminder.
5. **Build WhatsApp audio as its own release.** Start with verified call events and session lifecycle, atomic answer claim and browser audio; add routing/hours/history next. Only after browser acceptance add native Android ringing/background behavior, then the signed iPhone implementation. Use mocked provider contracts until eligible Meta access exists, and keep live availability off until actual call acceptance passes.

## Verification evidence

Existing focused tests ran on the current checkout with Node 24.11.1: **188 tests passed in 9 files** (`integrationEvents`, integration-event routes, commerce starter catalog/import routes, payment-in-chat, payment-link webhook, reminders, number management and Twilio telephony). Test outcomes use mocked provider responses. They establish the covered code behavior, not external account setup, live WhatsApp audio, real shipment delivery or a captured merchant payment.

Log: `/private/tmp/nexa-calling-commerce-focused-tests.log`. No new product implementation or provider side effect was performed for this audit.

## Source pointers

- Calling: `apps/api/src/routes/whatsapp.routes.ts`, `services/numberManagement.service.ts`, `routes/calling.routes.ts`, `services/telephony.service.ts`; `apps/web/app/whatsapp-numbers/[id]/page.tsx`; `apps/mobile/src/lib/push.ts`.
- Store events: `apps/api/src/routes/integration-events.routes.ts`, `services/integrationEvents.service.ts`, `services/reminder.service.ts`; `docs/SHOPIFY_CONNECTOR.md`.
- Draft import: `packages/shared/src/commerceStarters.ts`; `apps/api/src/services/commerceStarterImport.service.ts`; `apps/web/app/dashboard/integrations/CommerceStarterPack.tsx`.
- Merchant payment: `apps/api/src/services/{paymentInChat,paymentLinkWebhook}.service.ts`, `routes/conversations.routes.ts`, `services/flow/nodes.ts`; `apps/web/src/components/WhatsAppInbox.tsx`, `apps/web/app/commerce/orders/page.tsx`.

## Implementation addendum — Shiprocket

After the audit, the user-authorized Shiprocket gap was implemented without a schema change. An authenticated shipment-binding UI now selects an existing tenant order and its accessible WhatsApp conversation/number; it requires the merchant order reference and exact AWB. Customer status flows require a matching binding, verified callback, active connection, available automation, recorded WhatsApp opt-in and an unpaused chat. A stable per-integration shipment/status receipt and published flow runs are saved together under a serializable transaction. Duplicate status variants are reused; a temporary processing failure returns 503 for retry. Unlinked callbacks retain tracking/account-alert behavior without customer messaging.

A generic status template and inactive status-message chatbot were added to the Shiprocket starter pack. The total catalog is now **45 drafts**: Shopify 16, WooCommerce 14, Shiprocket 15 (7 templates, 4 chatbots, 4 forms). The original 43-draft table above is the pre-change audit baseline. Store/order importing, actual provider configuration, template approval and publication remain separate steps; live shipment sends were not exercised.

Verification of this follow-up: **126 focused API/shared-source tests passed in 6 files**, including identity/tenant/chat boundaries, opt-in, disabled automation, pause handling, status replay, transactional queueing and retryable HTTP failures. **Two browser checks passed** for real order/chat dropdown selection, link/unlink, failed-save recovery and a 375px dialog. API TypeScript passed. Shared source was aliased directly in the focused run so the newly added 45-draft catalog was tested rather than an older compiled package. No live customer message was sent.


## Implementation addendum — browser and Android foreground Calling

The initial audit above predates the separately authorized Calling release. The reviewed source now has a dedicated WhatsApp call lifecycle, signed durable ingestion, exact tenant/number/WABA bindings, first-answer claim ownership, encrypted short-lived signalling, browser WebRTC audio, explicit microphone/mute/hangup controls and bounded recent history. A matched terminal event can reconcile an existing call after disablement without accepting a new call. Support sessions cannot receive or control calls.

A versioned per-number policy adds Any time / Business hours / Custom ranges, timezone, local closed dates, selected team or members, member availability, personal ring preference and opt-in browser sound. Provider save/recheck preserves unrelated settings and existing holiday overrides; uncertain changes retain restrictions rather than silently granting access. Closed dates are local and do not invent a remote full-day holiday configuration. Presence recovery is conservative and an unknown connection does not trigger an automatic decline.

The standalone Android 0.2.1 preview has native foreground audio controls, session-safe requests, panel presence and a scoped active-call fallback beyond the bounded list. Personal ring-off suppresses notifications without removing otherwise permitted manual answering. The same preview signing certificate and both existing ABIs are retained. Production Calling remains off: actual Meta/provider audio, device installation/audio acceptance, locked/background ringing and iPhone native signing/distribution remain separate gates. The demo remains a separate simulation. [Implementation and contract](WHATSAPP_CALLING.md), [exact native artifact and checks](MOBILE_RELEASE_REVIEW_2026-11-20.md).

Inbox Razorpay amount/description review, send and status actions were also added after the initial matrix. The same-graph Razorpay link-and-wait node and a verified WooCommerce abandoned-checkout source remain separate enhancements. Draft imports do not imply provider connection, approved templates, publication or live messaging. Current combined source/migration/browser evidence and deployment/provider distinctions are recorded in [the release checklist](PENDING_WORK_2026-11-20.md).
