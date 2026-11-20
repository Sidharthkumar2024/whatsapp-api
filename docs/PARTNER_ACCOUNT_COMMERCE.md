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
