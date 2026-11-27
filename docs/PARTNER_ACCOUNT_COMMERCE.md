# Partner account commerce

This source change extends the existing PartnerTier, PartnerAccountCharge and
PARTNER_CREDIT ledger. It does not activate production billing or configure a
payment provider.

- `freeAccounts` remains the included BASIC allowance per tier term. A separate
  included FULL allowance defaults to zero. No existing allowance is removed.
- Super Admin can configure inactive bundle offers with an account level,
  quantity and INR price. Both the tier bundle switch and each offer default off.
- A partner purchase records an immutable offer snapshot and one wallet debit in
  the same serializable transaction. The partner-scoped idempotency key prevents
  repeated or concurrent requests from buying twice. Purchased entitlements do
  not expire silently when the catalogue or the partner's tier changes.
- Activation and renewal use an included account first, then a purchased account,
  then the existing configured wholesale rate. A purchased account covers one
  yearly activation or renewal; it is not a second debit on activation.
- Customer plan mutations use the existing customer-plan advisory lock. Included
  allowances, purchased allocation and wallet debits also share a partner
  entitlement lock. Transactions retry serialization conflicts; purchase and
  charge uniqueness remain database constraints.
- The unpaid lifecycle defaults off per tier. When enabled, newly provisioned
  customer trials receive a saved deadline (seven days by default, configurable).
  Existing customers are not backfilled. A worker suspends only a due BUSINESS
  customer without a currently valid non-trial subscription. It never deletes
  customer data, suspends the parent, or changes paid customer accounts.
- A separate suspension marker records that the worker owns the pause. Successful
  account activation/renewal clears that pause in the payment transaction. A
  manual suspension remains manual. Retail payments use their own immutable
  price/provider checkout snapshots and never credit the platform wallet.

The additive migration is `20261120090000_partner_account_commerce` in both
migration tracks, generated from the before/after Prisma schemas. Apply it only
with the corresponding release. Roll back application behavior by disabling the
tier switches and reverting the application release; retain the additive tables
and ledger records. Do not drop paid purchase history during rollback.

Verification uses a separate local PostgreSQL database, not the demo or
production database. Tests cover duplicate/concurrent wallet purchases, exhausted
capacity, tenant scope, included versus prepaid charging, deadline boundaries,
paid-account preservation, and payment versus suspension races.

## Verified self-service registration and partner funding

Public Reseller and paid White-label registration use the configured active
PartnerTier catalog. Email verification creates the owner, application audit and
used-link record in one serializable transaction. A paid White-label registration
sets `partnerFirstTermPaymentRequired`; customer provisioning, branding, domains,
retail pricing and merchant configuration stay blocked until the first tier fee
is recorded. Existing partners retain their previous grace policy. The Partner
plan and wallet remain accessible so the owner can complete payment.

Partner → Wallet reads `PARTNER_CREDIT` and opens the platform's hosted SwiftUPI
checkout. It no longer submits an unverified manual credit. Opening checkout or
returning to the portal grants no credit. The signed callback and owner status
check refetch the saved provider order and verify its reference, exact INR
amount, provider ID and mode against the stored credential version. One ledger
credit, invoice and successful PaymentOrder commit together. A verified late
capture credits its original suspended wallet without enabling spending.

The worker checks pending funding every two minutes, separately from the
six-hour ledger drift scan. It never opens a new checkout. Generic manual wallet
adjustments, suspension changes, billing mode and credit-limit changes require a
platform finance capability; low-balance and recharge preferences retain their
existing tenant permissions. Platform SwiftUPI credential versions are excluded
from generic Secret Vault operations.

Install the additive canonical migrations
`20261122121000_partner_wallet_swiftupi` and
`20261122124000_partner_first_term_payment` with this source release. No provider
setting, domain flag or production environment value is changed by the restore.
Reseller hostname reservation retains canonical sign-in while domain automation
is disabled. The platform SwiftUPI webhook in this source slice settles partner
wallet orders; branded APK and customer checkout expansion require their own
complete source and migration dependencies.

Verification on 2026-11-27 applied all 70 canonical migrations to a fresh isolated
local PostgreSQL database and found no Prisma schema difference. Database tests
covered one-time reseller activation, unpaid White-label setup gating, real tier
fee debit, and concurrent funding confirmations for active and suspended wallets.
SMTP delivery, real provider capture, DNS activation and production behavior were
not exercised by those tests. Both disposable databases were removed afterward.
