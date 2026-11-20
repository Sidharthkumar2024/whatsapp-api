# Software pricing catalogs

Three independent records control software prices:

| Catalog | Authority | Administration |
| --- | --- | --- |
| Nexa Flow direct customers | `Plan.priceInPaisa` and `Plan.billingCycle` | Super Admin → Billing |
| Partner subscription and wholesale customer accounts | `PartnerTier` | Super Admin → Partner tiers |
| White-label customers | `PartnerRetailPrice`, owned by the customer's parent partner | Partner → Customer pricing |

`Plan` continues to supply customer entitlements. A partner's retail price does
not update that shared plan, the partner's wholesale charge, an existing
subscription, an issued invoice, or an open payment's price snapshot.

The older `PlanPricingDefault` PARTNER/SELF matrix is retained for API
compatibility and planning. It does not publish effective prices. The Commercial
pricing page links to the actual catalog controls and labels the matrix as
planning-only. It does not seed example prices.

## Partner retail configuration

`GET /api/v1/partner/retail-prices` lists the authenticated partner's configured
prices alongside available monthly/yearly entitlement plans. `PUT
/api/v1/partner/retail-prices/:planId` saves one price. It requires an active
white-label tier, the partner owner finance capability and Billing permission.
The partner and actor come from authenticated context; body-supplied tenant IDs
are rejected. Supported prices are integer paise in INR, between zero and
1,000,000,000 paise. Prices are unpublished until explicitly enabled.

Writes use a serializable transaction, an `expectedUpdatedAt` concurrency check
and a transactional audit. A repeated save of identical values returns the
existing row. A stale conflicting edit returns 409. Billing periods come from
the referenced `Plan` rather than a second mutable cycle on the override.

`resolveCustomerPlanCatalog` derives the parent from the customer workspace. A
direct customer receives the direct catalog. A managed customer receives only
the active retail prices belonging to its active white-label parent. There is
no fallback to Nexa Flow direct prices when a retail price is missing, inactive
or unavailable. Existing subscription and invoice history remains readable.

`resolvePartnerRetailOfferForCustomer` returns the selected offer's price ID,
price version, amount, currency, cycle and entitlement plan for checkout to
re-read inside its own transaction. Checkout must snapshot those terms; later
price changes apply to future offers only. The customer Billing response exposes
`catalogSource` and links managed customers to Partner payment options. Direct
customer checkout remains separate.

Meta messaging charges are a different billing concern. These software catalog
changes do not configure a Meta app, attach a credit line or activate message
markups.
