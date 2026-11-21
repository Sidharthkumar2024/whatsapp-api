# Partner merchant payments

White-label owners configure Razorpay, Stripe or SwiftUPI in Partner → Payment gateways and publish their own customer prices in Customer pricing. Money is collected in that merchant account. It never becomes a platform-wallet credit. Direct Nexa Flow customer checkout remains separate.

## Activation and configuration

The additive account-commerce migration must be installed with this release. `PARTNER_RETAIL_CHECKOUT_ENABLED` defaults to `false`, including on the VPS. Enable it only after the collecting merchant, invoice issuer, explicit applicable tax rate and test/live provider acceptance have been checked. No example rate or merchant credential is seeded. Production rejects test-mode checkout and payment confirmations.

The owner can see the platform activation state, enabled merchant gateway and number of published paid annual prices under Payment gateways. A published price applies only to a customer whose assigned plan is eligible for activation or renewal. Standard reseller customers use provider-assisted billing and can still open their payment history.

Each saved gateway is an encrypted, immutable credential version. Only the authenticated partner owner's finance capability can save or turn off a gateway. General Secret Vault operations cannot list, reveal, rotate, relabel, resolve or delete these managed records, nor create a spoofed managed label. Rotation affects future requests while an existing provider order can still be reconciled with its original merchant credentials. A new external order cannot be created through a disabled/rotated version or from an expired price snapshot.

The gateway card provides its exact callback receiver. Configure the same signing secret in that merchant's provider dashboard. The server verifies raw-body signatures; Stripe and SwiftUPI also enforce timestamp freshness. It then refetches the provider order with the saved merchant credentials and matches its reference, exact amount, currency, mode and provider order against the checkout. Browser returns and unsigned/client notifications are never payment confirmation. Signed callbacks can recover an uncertain create by the authenticated provider reference even when its external ID was not saved locally.

## Price and payment records

The API derives the customer's parent from authenticated workspace context. It snapshots the partner retail price and tax before opening checkout. Later retail-price or key changes do not rewrite that payment or an issued invoice. Only the current annual plan can be activated or renewed through this initial checkout; renewal opens in its final 30 days. Plan changes remain provider-assisted, preserving the existing wholesale upgrade policy.

Creating a checkout is idempotent per customer/request key. Another unresolved request blocks a new purchase. A failed browser request reloads saved history; customers check that request instead of paying again. Expired requests with no known provider order fail closed and require reconciliation. Existing orders can still be checked for late capture. SwiftUPI exact-amount UPI orders are supported; unique-paise adjustments, cash/COD and refunds require separate review.

After a verified capture, one immutable invoice names the collecting partner. Its buyer details and price are snapshots. The payment initially remains `REVIEW` until the wholesale entitlement is settled. Activation/renewal consumes an included or prepaid account; it cannot charge the partner wallet unless the owner explicitly enabled that policy both for the original payment and the current gateway. Turning off that authority takes the same merchant lock as settlement. A row lock also forces a serialization retry when a revocation committed after a settlement transaction took its first snapshot.

Wholesale settlement and the final `PAID` checkout state commit together. Insufficient capacity or unapproved wallet spending leaves the captured payment and invoice in review, preserves customer data and tells the customer to contact its provider before paying again. Retrying the recorded capture can use later funded capacity without collecting retail money twice. System-owned unpaid suspensions can be restored; manual/compliance suspensions are preserved. Suspended customers may need an existing payment link or partner assistance because ordinary login remains blocked.

## Evidence and limits

Isolated PostgreSQL verification covers duplicate confirmations, one invoice/one activation, stale amounts, foreign-workspace access, price/key rotation, capture before wholesale funding, later entitlement recovery, expired snapshot recovery and generic-vault protection. Separate tests exercise concurrent merchant-policy revocation. No test uses the production database or sends a live payment/message.

Actual merchant credentials, tax configuration, gateway delivery and a real end-to-end payment are external activation gates. A captured payment refund does not automatically reverse historical invoices or entitlements in this release; reconcile refunds through the provider and platform finance workflow.

Provider contracts: [Razorpay Payment Links](https://razorpay.com/docs/api/payments/payment-links/create-standard), [Stripe Checkout](https://docs.stripe.com/api/checkout/sessions/create), and the owner's [SwiftUPI source snapshot](https://github.com/Sidharthkumar2024/swiftupi/tree/d35e1ea66668ff24cd19c4a8efb6fa84748aae2b) (`swiftupi-v1.tar.gz`, authenticated order API and signed callback implementation).
