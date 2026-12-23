# Chair Manage Salon and Restaurant/Café connector

## What connects

Chair Manage uses one shared business/outlet/role app. Nexa Flow offers separate **Chair Manage Salon** and **Chair Manage Restaurant & Café** starter packs in Integrations. The shared Chair Manage source already has encrypted, outlet-scoped Nexadly key settings and strict receipt, appointment and retention adapters. The older standalone Salon checkout is separate; this change does not deploy or copy files into either Chair Manage checkout.

Public product links: [Salon](https://chairmanage.com/salon), [Restaurant & Café](https://chairmanage.com/restaurant). These public pages describe the shared app; they do not prove its deployed source commit or that a customer's connector is activated.

## Set up the connection

1. Connect and verify the primary Meta WhatsApp number in Nexa Flow. Version1 of this connector supports that primary direct-Meta route. Extra numbers, platform senders and provider fallback are not used by this contract.
2. As an active Business Admin or eligible Team Lead with campaign-send permission, open **Developer**, create an API key for that number and copy the key once. A custom role must permit campaign sends, unrestricted chat scope and the selected number. Keep the key in Chair Manage's encrypted connection form; never put it in a chatbot node, URL, public page or source repository.
3. Select the correct business and outlet in Chair Manage. Open **Apps → Nexadly official connection**, save the key and number ID, then run Check. Saving the key does not enable delivery; Check proves number access only.
4. Import the appropriate starter pack in Nexa Flow. Select the drafts you need. Repeating an import reuses stable workspace/item IDs, preserves edited drafts and does not reactivate chatbots.
5. Review and submit the required templates to Meta. In Chair Manage, select the approved template ID/language and verify its exact mapping before enabling its supported worker. Receipt templates have five ordered fields; customer appointment templates have twelve, and staff appointment templates have nine. Staff drafts exclude customer contact/financial details. Restaurant order/reservation drafts still require an appropriate verified source adapter or deliberate manual use; installation does not attach an order worker.
6. Record WhatsApp consent for the recipient in both systems. The strict send endpoint requires an existing Nexa Flow contact with `optedInAt` and no opt-out. An invoice, booking, enquiry label or imported contact alone is not consent. The existing Contacts API/workflow can record the customer's actual consent; Chair Manage's current exact client does not automatically synchronize it.
7. For callback-dependent retention/delivery features, configure the Chair Manage callback binding and a Nexa Flow webhook subscription using its own generated signing secret. Do not reuse a Meta app secret.

Templates/forms remain **drafts** until reviewed and actually approved/published by Meta. Chatbots remain **inactive and unpublished**. Intake requests do not create appointments, reserve tables, update orders or confirm payments in Chair Manage. The current Nexa Flow demo form's separate Meta Integrity block remains unresolved; this integration does not clone or bypass it.

## Exact API contract

Base origin: `https://api.nexadly.com`; authenticate with the saved Nexa Flow API key using `Authorization: Bearer <key>` (or `X-NexaFlow-API-Key`). The authenticated key determines tenant and number authority. Requests cannot supply an authoritative tenant/key ID.

`GET /api/public/v1/templates/{templateId}/exact?wabaNumberId={numberId}&language=en_US`

The response is `{success:true,data:proof}`. The strict proof contains `contract:NEXADLY_EXACT_TEMPLATE_V1`, `origin`, `providerTenantId`, `apiKeyId`, `numberId`, `templateId`, `metaTemplateId`, `revision`, `status:APPROVED`, category, name, language, `headerFormat:NONE`, body, `footer:""`, `buttons:[]`, `contentSha256` and `observedAt`. Only current approved Utility/Marketing standard body-only templates are supported; contiguous positional body values have a maximum of20 fields. No media, footer, buttons, OTP or native forms are sent by this endpoint.

The content SHA256 is computed over the UTF-8 JSON array, in this exact order:

```text
[contract,origin,providerTenantId,apiKeyId,numberId,templateId,metaTemplateId,
 revision,status,category,name,language,headerFormat,body,footer,buttons]
```

This matches the existing Chair Manage `dispatch-provider-contract.ts`. Proof GET checks current Meta content and then rereads local authority. Conditional send rechecks Meta at its final provider boundary and then rereads local key/number/template/recipient authority. This is point-in-time verification: Graph cannot atomically lock external template content across another Meta edit.

`POST /api/public/v1/messages/template-exact`

```json
{
  "wabaNumberId":"number-id",
  "templateId":"template-id",
  "language":"en_US",
  "expectedRevision":"revision-from-proof",
  "expectedContentSha256":"64-lowercase-hex-from-proof",
  "clientEventId":"stable-original-business-event-id",
  "expiresAt":"2026-12-13T18:45:00.000Z",
  "phoneNumber":"+12025550100",
  "bodyParams":["Chair Manage","Example Salon","Example customer","INV-1001","Paid INR500"]
}
```

Use the original source expiry (future, at most24hours ahead). Values must match the template's positional fields, be nonblank and contain no control/format characters. The API returns202 for the first durable outcome or200 for an identical replay:

```json
{"success":true,"data":{"contract":"NEXADLY_EXACT_TEMPLATE_V1","attemptId":"attempt-id","status":"ACCEPTED","duplicate":false,"delivered":false,"metaMessageId":"wamid.provider-reference"}}
```

`ACCEPTED` means the provider returned an ID, not delivery. `SENDING` means a submission claim already exists; `UNCERTAIN` means the provider outcome could not be confirmed; `CANCELLED` means the final pre-I/O guard refused the submission. These states never authorize an automatic resend. Retain the same event ID, values and expiry for reconciliation; changing the ID to bypass uncertainty can duplicate a message. Replays with a changed request/key conflict. Key revocation or Inbox history deletion does not remove the attempt ledger.

A403 rejects permission/number/consent scope;409 rejects changed proof, expired event or conflicting replay;429 is the existing key quota;503 means verification/reservation was unavailable. The exported Developer OpenAPI reference includes both new paths and the exact schemas. Legacy name-based template and text endpoints keep their existing behavior and do not provide this conditional contract.

## Signed callbacks

Existing Nexa Flow V2 signing is reused:

```text
X-NexaFlow-Event: MESSAGE_STATUS or MESSAGE_RECEIVED
X-NexaFlow-Delivery: stable delivery UUID across retries
X-NexaFlow-Timestamp: Unix seconds
X-NexaFlow-Signature-256: t=<timestamp>,v1=<HMAC-SHA256(secret,"<timestamp>.<raw body>")>
```

The body remains `{event,tenantId,occurredAt,data}`. A correlated status carries its `providerMessageId`, status, timestamp and:

```json
{"exactCorrelation":{"contract":"NEXADLY_NUMBER_EVENT_V1","numberId":"persisted-number-id","apiKeyId":"persisted-key-id","clientEventId":"original-business-event-id","relatedProviderMessageId":"wamid.original-template"}}
```

A correlated incoming reply also includes its incoming `providerMessageId`, phone, content and creation time. Correlation requires the signed Meta reply context to quote that exact recorded outbound provider ID in the same tenant, number, recipient and conversation. A plain reply to the same phone does not guess the latest invoice/retention intent. Reordered/duplicate events remain subject to the existing recipient's idempotent callback checks.

Subscriptions remain tenant-wide. Unrelated legacy messages or non-quoted replies have no exact correlation and must not be applied to Chair Manage business intents; its current strict receiver can reject them, which may create bounded webhook retry logs. Number/key-specific subscription filtering and automatic subscription provisioning are not part of this change.

A provider timeout without a returned/persisted ID remains uncertain and cannot be associated merely by matching phone/text. Support must reconcile it; no silent second send occurs.

## Labels and calling

Use **Settings → Inbox rules → Automatic labels** for the editable New enquiry, Pricing enquiry, Order enquiry and Support request presets. They add chat labels to future inbound messages; they do not send replies, alter customer lifecycle or record consent.

Optional AI voice calling remains **Coming soon** without its own configured voice provider. It is separate from human WhatsApp Calling and from the device's ordinary phone dialer. Installing a pack activates neither.

## Deployment and evidence

The single additive `ApiTemplateSendAttempt` migration was generated from verified production schema SHA256 `06932f174ad4d6f2e5dde41becdf6bb8c28ab939eb912f400b1c83c848f2c0ce`. Existing financial/auth rows are not rewritten. Do not deploy unrelated lock/schema drift, use `db push`, drop the ledger on application rollback, or delete attempts to retry uncertain events. Verify the current production schema read-only and dry-run the precise migration before an API release. The prior API image can ignore the retained new table on rollback.

Local source/test evidence is in `outputs/chairmanage-connector-2026-12-13`. It uses a new disposable PostgreSQL database plus injected provider transport. Neither passing tests nor a successful import proves a configured cross-product production connection, Meta approval, a real receipt or delivery. Live Chair Manage release identity and authorized provider acceptance remain separate checks.
