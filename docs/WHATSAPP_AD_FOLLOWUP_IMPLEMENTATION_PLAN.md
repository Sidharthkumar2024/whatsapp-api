# WhatsApp Ads lead follow-up — implementation plan

4 December 2026. **Next-slice design only.** No runtime, schema, provider action
or UI is implemented by this document. The frozen Ads preparation build still
returns `capabilities.followUp: false`. Selecting a flow in ad setup remains
metadata; it never changes its trigger, publishes it or enables a bot.

## Existing hooks and limits

| Concern | Exact source hook | Reuse / required change |
| --- | --- | --- |
| Signed acquisition and receiving identity | `routes/whatsapp.routes.ts` webhook POST, `resolveInboundNumber`, referral parsing; `whatsappInboundConversation.service.ts::findOrCreateInboundWhatsAppConversation` | Accept a real ad referral (`source_type=ad` or CTWA click ID) on a strictly verified callback. Persist the actual receiving number, WABA/phone identity and provider message ID; never enroll from a stored first-attribution snapshot or typed prefill text. |
| Replay and STOP | `whatsappWebhook.service.ts::createInboundMessageOnce`, `hasProcessedMetaMessage`; `optIn.service.ts::isOptOutKeyword`, `handleInboundOptIn` | The unique Message provider ID and transactional STOP/contact write are useful. Add an idempotent durable follow-up event in the same transaction, including duplicate-repair handling. A normal opt-in must not restart a stopped enrollment. |
| Existing automation competition | `flow/flowTrigger.service.ts::dispatchInboundMessageFlows`, `dispatchFlowTriggers`; `chatbotPause.service.ts::setConversationChatbotPause`; `aiLimits.service.ts::handChatToTeam` | Preserve keyword/ad-referral ordering. The follow-up worker must not start the setup's metadata flow. An active bot or human handoff blocks competing follow-up; use an explicit recorded stop reason rather than two engines replying to the same turn. |
| Human messages | `conversationSend.service.ts::sendConversationReply`, `sendConversationLocation`, `sendConversationInteractive`; `conversationTemplate.service.ts::sendInboxApprovedTemplate`; `whatsappFormSend.service.ts::sendFormMessage`; `inboxCommerce.service.ts::sendInboxCommerce` | Existing `isHumanInboxReply`/`inboxHumanReply` marks text/media, rich replies, forms, templates and catalog sends. Add a shared durable takeover/stop hook at their final authorized human-send boundary; do not detect human takeover from arbitrary outbound or bot messages. Preserve a confirmed-human-message reconciliation scan. |
| Manual opt-out | `routes/contacts.routes.ts` and `routes/public-api.routes.ts` contact update branches (`body.optedOut === true`) | Write a consent-stop signal with the same contact update transaction. Worker always rechecks consent, even if a signal hook was missed. Re-consent does not silently revive old jobs. |
| Free-form send | `conversationSend.service.ts::checkConversationReplyEligibility`, `sendConversationReply`, `beforeWhatsAppSend`; `lib/whatsappReplyWindow.ts::isReplyWindowOpen` | Reuse compliance, exact-number sender, throttle and billing checks, but not the current post-provider Message insertion as a durable outbox. For new automation require a known, nonfuture signed inbound timestamp; the legacy assertion permits a missing timestamp and is insufficient by itself. |
| Approved late template | `conversationTemplate.service.ts::prepareApprovedTextTemplate` and its returned `verify` callback; `listApprovedTextTemplates` | Reuse exact approved text-template/parameter validation and Meta verification. Do not call the manual Inbox send helper unchanged: it is verified-primary only, marks the send human and uses the MANUAL delivery-fee source. |
| Sender and payment | `wabaNumber.service.ts::resolveSendIdentity`; `whatsapp/metaBilling.ts::resolveWhatsAppMessageBilling`; `whatsappAdsAccess.service.ts::whatsappAdsActor`, `assertWhatsAppAdsActorUnchanged`, `adsSenderRevision` | Reuse fresh actor, feature and opaque credential-generation checks. The direct Meta billing predicate currently matches only the verified primary credentials. Nonprimary automation needs a separately reviewed direct-billing/template-account extension; it cannot fall into legacy wallet routing. |
| Quiet time | `businessHours.service.ts::getBusinessHours`, `isValidTimezone`, `getZonedDayMinute`; `reminderRules.ts::windowDecision`; `bookingSlots.ts::localDateOf`, `zonedToUtc` | Reuse validated IANA timezone and local-time calculations. Persist a dedicated ad-policy sending window; do not overwrite appointment/reminder settings or use Business Hours' unknown-timezone fail-open behavior. Test DST and overnight windows. |
| Durable jobs | `nativeAiReply.service.ts::deliverNativeReply`, `nativeAiReply.worker.ts::reconcileStaleNativeAiReplies`, `scanNativeAiReplies`; `inboxCommerce.service.ts::sendInboxCommerce`; `sheetRowSend.service.ts` unconfirmed-claim handling | Reuse the design: persist a claim before provider write; stale SENDING becomes UNKNOWN and requires review. These are channel/feature-specific implementations, not an existing generic WhatsApp Ads outbox. |
| Receipt updates | `routes/whatsapp.routes.ts::processDeliveryStatus`; `whatsappDeliveryStatus.service.ts::resolveDeliveryStatus` | Preserve verified WABA/phone match and out-of-order receipt handling. Update an associated delivery by stored provider ID; a foreign receipt cannot confirm it. No provider ID means UNKNOWN cannot be resolved merely by searching text. |
| Worker lifecycle | `lib/queue.ts::makeBullJobId`, queue registry/connection/worker tracking; `index.ts::startWorkers` and shutdown | Add one dedicated bounded outbox scanner/worker with start/stop hooks in worker/all mode. Redis is a wake-up aid; PostgreSQL owns intent and claims. Existing queue defaults retry jobs three times, so database state must make repeated jobs no-ops after claim. |
| Trusted purchase / trial | `integrationEvents.service.ts::applyShopifyEvent`, `handleShopifyEvent`, `handleWooEvent`; `order.service.ts::setOrderStatus` | Signed/verified paid/completed commerce transitions can emit a deduplicated purchase-stop signal after contact/store ownership checks. `orders/create`, a cart, an arbitrary CRM WON tag and a link click are not proof of payment or a trial. There is no existing ad-trial conversion source. |

**Ingress prerequisite:** the current ordinary-message path sends HTTP 200 before
`createInboundMessageOnce`; it then skips all downstream effects for a duplicate
provider ID. A fire-and-forget enrollment hook after that call can lose a lead
forever. Extract an idempotent persistence stage for enabled follow-up numbers
and await Message + follow-up event/stop persistence **before ACK**. On write
failure return 503. Preserve existing ordinary side effects after commit; on
replay repair a missing event for the owned existing Message before returning.
Do not change the Inbox's original content or fabricate an inbound Message.
Legacy unsigned development-message acceptance must never enroll or stop this
automation: use the strict configured-secret verification already used for
account lifecycle facts (`nodeEnv: "production"`) and retain source provenance.

## Additive persistence contract

Proposed models; root owns the actual schema/ADR/migration. Do not add fields to
unrelated `AdPlan` creative JSON or reuse contact-only Drip enrollment.

- **WhatsAppAdFollowUpPolicy / immutable PolicyVersion:** tenant + owned number
  (one policy per number), enabled **false** by default, optimistic revision,
  activating actor, activation instant, sender-generation digest, validated
  timezone/window, stop settings and exactly five bounded ordered steps. Store
  immutable published versions; explicit enable is separate from ordinary ad
  setup save. Edit/disable invalidates pending old-version work; it never enrolls
  old attribution or silently substitutes new content into an existing claim.
- **WhatsAppAdLeadEvent:** tenant, exact receiving number/WABA/phone identity,
  owned Message/provider ID, bounded referral identity, provider/received times,
  event kind, trusted source reference and processed state. Unique source-event
  key per tenant/number; persist acquisition and stop facts with their source
  write. Retain only necessary metadata, never raw callbacks or access tokens.
- **WhatsAppAdLeadEnrollment:** tenant, number + immutable sender identity,
  conversation/contact, acquisition event/Message, policy version, actor,
  acquisition instant, consent evidence and state/revision/stop reason. Unique
  acquisition; one active enrollment per tenant/number/contact. V1 does not
  automatically reenroll an engaged/stopped lead on a later ad touch. No scan
  backfills old conversations when enabled.
- **WhatsAppAdFollowUpDelivery:** unique enrollment + step ordinal, nominal and
  effective due times, immutable intended content/template variables, claim
  token/time, prepared outbound Message, provider ID, submitted/accepted times,
  result and reason. Index bounded scans by state/due/id. Composite tenant
  ownership on relations; deleting a number/contact must cancel or retain
  diagnostic history, never turn a bound send into primary/contact fallback.

Default relative offsets: **15m, 3h, 20h** free text; **26h, 69h** approved text
template or an explicit configured skip. All offsets are from the same saved
acquisition instant, not the previous send. Validate five strictly increasing,
bounded offsets and each content type before enable. Store UTC instants and the
versioned workspace timezone/window. Outside allowed hours, defer only within
the step's explicit lateness budget; otherwise SKIPPED. A free-text step delayed
past the actual service window is skipped, never converted to an unapproved
message or sent from another number.

## Claim, send and stop semantics

1. In a short serializable transaction, validate a new strictly signed ad event
   against the receiving number, policy enabled/activation time and consent;
   create enrollment + pending delivery rows once. Do not enroll the acquisition
   message as its own later-reply stop. Late/out-of-order events cannot revive a
   stopped lead; treat coarse same-second later messages conservatively. Worker
   discovery considers pending rows only, with per-tenant limits and fairness.
2. Prepare outside the send claim: compliance, rendering, approved template
   verification and exact-number billing/throttle preflight. Reload active user,
   tenant and parent; effective Ads-manage + conversation read/reply, feature
   access, number visibility/assignment, policy version/enabled state, recipient
   ownership/phone, current opt-in and opt-out, signed service window, quiet time,
   handoff and later stop facts. A saved enabling actor is an authorization
   anchor, not a permanent grant. Never use history-only channel access to send.
3. Under the enrollment's lock, recheck the stop/policy/identity state and
   atomically change this one pending step to SENDING, creating its outbound
   PENDING Message and command digest. The same lock orders customer stop,
   authorized human takeover, disable and worker claims. Release before network
   I/O. Run the final guard after preparation/routing and immediately before the
   single provider write; a failed pre-write guard is SKIPPED with a reason.
4. Use the resolved exact Meta sender once, preserving direct customer Meta
   billing; no fallback provider and no primary substitution. Record provider
   acknowledgement as ACCEPTED/SENT, then verified receipts as Delivered/Read.
   Store its ID and update the prepared Message/delivery together. Automatic
   templates must not impersonate a human send or incur the optional MANUAL
   template assessment. Reuse the existing safe throttle/compliance/telemetry
   functions; do not copy a second HTTP adapter.
5. Timeout, missing acknowledgement, crash after claim or a failure saving the
   acknowledgement becomes **UNKNOWN**; never auto-resend or advance to later
   steps. A stale-claim reconciler marks the enrollment review-required, warns
   its permitted team and leaves all future work held. A known pre-provider
   rejection can be FAILED/SKIPPED. Do not trust the general retry classifier to
   prove a partially submitted request was unsent. Provider failure callbacks
   record failure; they do not authorize a new attempt automatically.
6. A distinct later signed customer message/button, STOP, authorized manual
   takeover/handoff or trusted configured trial/purchase stops pending steps in
   the same scoped transaction. Human text/media/rich/template/form/catalog
   intents must all use the shared stop helper. A stop that wins before SENDING
   prevents dispatch; an already submitted write may finish and must be shown
   honestly. Bot Pause/Resume does not resume a stopped follow-up enrollment.

The initial runtime must refuse enable when exact-number direct Meta billing is
not proven. Approved Inbox templates are currently primary-only. Secondary
policies remain off/unavailable until an explicitly tested number-account and
direct-billing extension exists; late secondary steps must never borrow the
primary template or sender. Existing generic drips use integer-hour/template/
primary behavior, and generic no-reply reminders anchor on latest outbound;
neither safely implements this acquisition-relative sequence.

## Trusted signals, APIs and operational acceptance

Add scoped policy GET/PUT with expected revision and explicit enable, enrollment
list/detail/manual-stop, and delivery review endpoints. Reads/export follow
current conversation and number visibility; managers alone change policy.
Permission/feature checks repeat after slow lookups, matching Ads setup's fresh
scope fingerprint. No public unauthenticated endpoint can stop another lead.

A trial link uses an opaque expiring token bound to enrollment/number and a
stored verified HTTPS destination; no open redirect or PII in the URL. A visit
is CLICK only. Actual TRIAL_STARTED needs a signed server-side integration event
with stable external ID and verified customer/enrollment binding. A verified
commerce purchase may stop applicable contact enrollments according to their
configured trusted store; record PURCHASE separately from ad attribution, which
stays unknown without a unique trusted ad/enrollment reference. Do not infer it
from a click, contact tag or software subscription checkout. Unknown signals
must remain unavailable in reports.

After all known steps finish, an unreplied/unconverted lead may become Cold;
show skipped/failed counts separately. UNKNOWN remains review-required, never
Cold-by-success. Late trusted engagement can recover a Cold lead without
resending. In-app/email/digest output needs its own occurrence dedupe and current
recipient permissions; an email failure never reruns the customer message.

Required tests before any enable flag or live run:

- New and existing database upgrade; no existing enrollment/policy enabled.
- Strict signature/secret absence, wrong receiving WABA/number, duplicate and
  concurrent callbacks, crash before ACK, duplicate Message repair and no
  retroactive enrollment; acquisition not treated as a later reply.
- Five absolute offsets; quiet hours, overnight windows, DST, invalid timezone,
  downtime/lateness and a free-text step crossing the actual 24-hour boundary.
- Two workers/Redis retries; stop versus claim; actor demotion, number restriction,
  assignment change, tenant/parent suspension, feature disable, policy edit,
  sender rotation, opt-out/re-consent and human sends of every supported type.
- Primary text/template positive path; closed/unknown/future service-window
  denial; exact current approved template/parameters; secondary unavailable,
  no primary substitution, no legacy wallet/failover or manual template fee.
- Timeout/missing ID/accepted-but-DB-write-failed/stale SENDING → UNKNOWN;
  restart never resends; valid receipts cannot regress or cross sender/tenant.
- Signed purchase/trial replay and ownership, click versus conversion distinction,
  unknown signal states, Cold/recovered results and notification/digest dedupe.
- Policy save/reload/conflict/error retention; default off; role-scoped list and
  same-filter CSV; both themes; metadata flow selection never enables a bot.

Local fixtures and tests establish mechanics only. Real connected-account Meta
delivery, template eligibility and provider receipts remain separate acceptance.
