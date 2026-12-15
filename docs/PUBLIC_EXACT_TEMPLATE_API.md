# Exact public template bridge

Prepared on the isolated `codex/nexadly-exact-template-contract-20261213`
branch. This document describes source contracts, not a deployed capability.
Apply the additive `20261213143000_public_exact_template_attempt` migration
and complete release checks before activating a client. No live message was
sent during implementation.

The existing `/api/public/v1/messages/template` endpoint remains unchanged.
Integrations that need exact approval evidence use the additional endpoints
below with their existing API-key authentication and rate limits. Use a
number-scoped key for an outlet. Tenant identity always comes from that key.

## Inspect exact approval

`GET /api/public/v1/templates/:templateId/exact?wabaNumberId=:numberId&language=en`

`templateId` is the saved Nexadly template ID. The service checks the current
key, its active account/user, the exact authorized active number and its Meta
WABA/credential binding. It loads the exact local template/language and verifies
its provider template ID and approved content on that selected WABA.

Only approved UTILITY or MARKETING positional body-only templates are supported.
There is no language fallback, header, footer, button, media or authentication
template support in this contract. Up to 20 single-line body values are allowed.

The response is `{success:true,data:evidence}`. Evidence includes:

- `contract: "NEXADLY_EXACT_TEMPLATE_V1"`
- `origin: "https://api.nexadly.com"`
- `providerTenantId`, `apiKeyId`, `numberId`, `templateId`, `metaTemplateId`
- `revision`, `status: "APPROVED"`, exact `category`, `name`, `language`, `body`
- `headerFormat: "NONE"`, `footer: ""`, `buttons: []`
- `contentSha256`, `observedAt`

The hash binds these fields in that order, excluding observation time. The
revision also binds the current key scope, selected credential and local
template revision. Clients must preserve their protected mapping identity and
verify that refreshed evidence has the same approved tuple before accepting a
new observation time. An arbitrary browser-supplied body/name is not evidence.

## Conditionally send once

`POST /api/public/v1/messages/template-exact`

```json
{
  "wabaNumberId": "number-id",
  "templateId": "saved-template-id",
  "language": "en",
  "expectedRevision": "64-character-lowercase-sha256",
  "expectedContentSha256": "64-character-lowercase-sha256",
  "clientEventId": "stable-server-business-event-id",
  "expiresAt": "2026-12-13T12:15:00.000Z",
  "phoneNumber": "+919000000001",
  "bodyParams": ["Saved value for the approved variable"]
}
```

The illustrative expiry must be replaced with the originating intent's current
deadline, which is checked again immediately before the provider POST.
The illustrative hashes above must be replaced with the exact returned
64-character hashes. `clientEventId` comes from the originating business event,
not a new UUID on every retry. No category, template name, raw body, account ID
or consent override is accepted from this request.

The service rechecks the exact proof, current contact opt-out, compliance,
affordability and throttle. MARKETING additionally requires an already recorded
`Contact.optedInAt`; this endpoint never creates or restores marketing consent.
Before the provider call it rechecks the key/number/template/contact and refreshes
current approval. The central provider layer sends on the selected Meta
credential with a bounded request and no BSP retry or failover.

One `PublicExactTemplateAttempt` is persisted before submission. Its unique
identity is account + number + business event, including across key rotation.
The row stores fingerprints and result identity, not the phone/body/parameters
or credentials. Changed duplicate requests conflict instead of sending again.

The response data includes `contract`, `attemptId`, `status`, `duplicate` and
`delivered:false`, with `metaMessageId` after known provider acceptance.
`ACCEPTED` means provider acceptance only. `SENDING` and `UNCERTAIN` are held
for review and must never trigger a new business event or route fallback.
`CANCELLED` means this attempt did not reach the submission boundary. A final
persistence failure leaves the durable SENDING latch in place. Message throttle,
ledger debit and conversation recording retain their existing implementations.

## Provider limit

Meta template checks and message submission are separate remote operations.
Meta's message POST takes template name/language and offers no atomic expected
content-hash/revision parameter. Nexadly enforces its local conditional contract
and refreshes exact approval before the POST; it cannot atomically prevent a
remote Meta template edit between those two operations. Neither this response
nor a successful connection probe proves recipient delivery.

Official protocol references:

- [Meta message template API](https://developers.facebook.com/documentation/business-messaging/whatsapp/reference/whatsapp-business-account/message-template-api)
- [Meta messages API](https://developers.facebook.com/documentation/business-messaging/whatsapp/reference/whatsapp-business-phone-number/message-api)

## Signed delivery and reply correlation

Existing tenant `/webhooks` subscriptions continue to use their generated
48-hex signing secret and HMAC v2 headers (`X-NexaFlow-Signature-256`, timestamp,
event and stable delivery UUID). No arbitrary callback URL is accepted by the
number-key API. The authenticated workspace operator configures the ordinary
subscription to MESSAGE_STATUS and MESSAGE_RECEIVED, then saves that secret in
the corresponding protected Chair Manage outlet integration.

For a recorded exact send, the event adds `data.exactCorrelation`:
`{contract:"NEXADLY_NUMBER_EVENT_V1",numberId,apiKeyId,clientEventId,relatedProviderMessageId}`.
Delivery data includes the actual provider ID, status and occurrence time.
Inbound data includes its own provider ID and uses the verified Meta event
time for `createdAt` when correlation is available. Quoted replies must match
an outbound in the same tenant/number/conversation before that event time.
Unquoted replies use only the latest actual outbound before the event time;
an unrelated newer send prevents an older retention message claiming a reply.
Unquoted same-second outbound ordering is ambiguous and stays uncorrelated;
the lookup inspects through that second's end and never searches backwards.
Missing, invalid, future or over-30-day Meta timestamps do not produce a
correlated inbound event. No raw reply text is copied into attempt metadata.

The additive `PublicExactDeliveryEvidence` journal stores only verified
number-scoped provider ID, status and occurrence time, and only while a matching
exact attempt or a recent pending attempt exists. It preserves receipts that
arrive before local Message creation or the send HTTP response. The accepted
provider ID is linked durably before throttle/ledger/Message bookkeeping;
journal replay emits correlated evidence without resending the message. The
journal's status transitions use the existing monotonic Meta status rules.
Cleanup is bounded to 100 expired rows per number after seven days. Existing
subscription delivery/retry availability still applies; a silent or missing
receipt remains unverified, and never authorizes automatic resend/fallback.


Exact evidence handoff is DB-first: deterministic `WebhookLog` IDs and stable
delivery UUIDs are persisted before the existing BullMQ job is queued. Queue
setup failure leaves the metadata journal due, and restart replay enqueues the
same log/job rather than resending a WhatsApp message. The existing webhook
worker checks bounded batches of ten delivery and ten inbound evidence rows
once per minute; stopping it clears the replay timer. Repeated exact API
requests also trigger safe evidence replay for their already accepted WAMID.

For exact-correlated replies, `PublicExactInboundEvidence` commits inside the
existing scoped `createInboundMessageOnce` transaction alongside the inbound
Message and any STOP opt-out. Its metadata stores the saved Message ID, frozen
number/key/event/WAMIDs, event time and recipient hash; no duplicate raw text or
phone is stored there. Replay reads the original scoped Message and requires
the current contact phone to match that hash before durable signed handoff. A
crash after inbound commit and before queueing, or a duplicate Meta delivery,
cannot lose that bridge event. Unmatched/unrelated replies remain in Nexadly's
inbox; there is no guessed customer/number fallback or recreated AI/CRM.
