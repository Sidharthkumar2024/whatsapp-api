# Meta Tech Provider readiness

Nexadly Technologies Private Limited uses the customer-owned Meta payment
model. Customers connect their accounts and add their payment method in
WhatsApp Manager. The platform does not share a Nexadly credit line. The
verified primary number uses the existing direct-Meta sender and bypasses
message-wallet debit and BSP failover. Legacy/manual and additional-number
billing rules remain unchanged; this is not an automatic migration of every
number's financial contract.

## Meta dashboard configuration

- Complete Business Verification and App Review/Advanced Access for
  `whatsapp_business_management` and `whatsapp_business_messaging`. Meta's
  current [Access Verification documentation](https://developers.facebook.com/documentation/development/release/access-verification)
  states that the separate Access Verification process is no longer required;
  its remaining process description is legacy. Do not treat that retired step
  as an additional blocker. This documentation correction does not establish
  the Nexadly app's actual dashboard or approval status. See the
  [4 December preparation review](META_TECH_PROVIDER_READINESS_2026-12-04.md).
- Create a current v4 Facebook Login for Business Embedded Signup configuration
  for WhatsApp Cloud API. Save its Config ID with App ID, App Secret and webhook
  verify token in Super Admin. Secrets are write-only encrypted values.
- Enable the required OAuth/HTTPS/JavaScript SDK settings and allow the actual
  HTTPS customer setup page that launches the popup.
- For the Nexadly deployment, the launch page is
  `https://whatsapp.nexadly.com/whatsapp-settings`; the signed callback is
  `https://api.nexadly.com/webhooks/whatsapp`. The authenticated internal
  `/api/v1/whatsapp/embedded-signup` endpoint is not an OAuth browser redirect.
- Subscribe the WhatsApp webhook to `messages`,
  `message_template_status_update` and `account_update`. Embedded Signup's
  account subscription call does not configure these App Dashboard fields.

Sources: [Tech Provider onboarding](https://developers.facebook.com/documentation/business-messaging/whatsapp/solution-providers/get-started-for-tech-providers),
[Embedded Signup implementation](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/implementation),
[v4 configuration](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/version-4),
[customer payment model](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/overview).

## Signed account lifecycle ingestion

Apply the additive `20261202233000_whatsapp_account_updates` migration through
the normal reviewed release procedure before serving this API version. It adds
an indexed `WhatsAppAccountEvent` system audit ledger and account lookup indexes;
it does not rewrite existing credentials or billing data.

The API verifies the raw-body app signature strictly, including in development,
and commits the small database transaction before acknowledging an account
update. A failed write returns 503 for Meta retry. The transaction serializes
the exact account, checks existing primary/secondary ownership, and deduplicates
the provider time, event and allowlisted facts. For partner events the nested
`waba_info.waba_id` is the customer account; `entry.id` may be the partner
portfolio. Supplied owner/app IDs must match saved/configured identities.
Unknown or ambiguous accounts cannot create a customer or claim credentials.

Current adverse account events set existing status/warning mirrors. Older or
equal-time events cannot replace a newer lifecycle fact, and a newer primary
health check is retained. Unknown events, single-phone events and positive
installation/reconnection/verification events are recorded without restoring
access. Operators must explicitly recheck the relevant account or number.
The ledger contains only allowlisted metadata, not raw callbacks, arbitrary
provider reasons, remediation text, tokens or customer secrets. It is not
exposed through customer APIs. No human AuditLog actor is fabricated.

Account updates never clear the server-verified direct-billing ownership stamp,
rotate/remove credentials, change operator ACTIVE/DISABLED flags, share credit,
debit a wallet, invoke a provider, or silently switch to BSP/wallet billing.
An update received before the normal token/asset verification has established
a unique saved account owner is ignored; it never provisions from a callback.

[Official account_update schema](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/account_update).

## Acceptance and rollback

The admin readiness badge checks local configuration presence and the public
HTTPS URL format. It does not prove Meta approval, subscribed dashboard fields,
live webhook delivery, customer payment eligibility or real message delivery.
Complete an actual Embedded Signup, registration, signed inbound and
sent/delivered callback test on an approved test customer before launch.

Local tests use signed HTTP fixtures and an explicitly isolated PostgreSQL
database. External provider calls are forbidden in lifecycle database tests.
The focused acceptance run passed 87 checks, including eight PostgreSQL cases
covering concurrent duplicate claims, nested partner identity, owner/app and
tenant isolation, stale events and a health-check write racing the event CAS.
Fresh canonical migrations and an existing direct connection upgrade passed;
the fresh schema has zero drift. API/shared and focused test typechecks passed.
The upgrade preserved the connection, token, direct-billing stamp and ACTIVE
flags. All records used isolated synthetic fixtures, not production data.

Focused fixtures can be run with `npx vitest run` on
`apps/api/src/services/whatsappAccountUpdate.service.test.ts` and
`apps/api/src/routes/whatsappAccountUpdate.routes.test.ts`. Run
`apps/api/src/services/whatsappAccountUpdate.integration.test.ts` with
`NEXAFLOW_ACCOUNT_UPDATE_DB_TEST=1` only on a migrated loopback disposable
`nexaflow_account_update_*` database. Its guard rejects other database targets.

Rollback uses the previous API release and retains the additive event table,
indexes, credentials and historical facts; no destructive down-migration is
needed. Live Meta settings and production migrations are separate actions.
