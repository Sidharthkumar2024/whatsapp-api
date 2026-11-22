# Software pricing catalogs

Three independent records control software prices:

| Catalog | Authority | Administration |
| --- | --- | --- |
| Nexa Flow customers and the standard reseller sales catalog | `Plan.priceInPaisa` and `Plan.billingCycle` | Super Admin → Billing |
| Partner subscription and wholesale customer accounts | `PartnerTier` | Super Admin → Partner tiers |
| White-label customer offer name and price | `PartnerRetailPrice`, owned by the customer's parent partner | Partner → Plans & Pricing |

`Plan` continues to supply customer entitlements. A partner's retail price does
not update that shared plan, the partner's wholesale charge, an existing
subscription, an issued invoice, or an open payment's price snapshot.

## Reseller and White-label pricing

Open Partner → Plans & Pricing to see the platform catalog and the partner's annual wholesale rates. The screen shows the currently earned volume discount, the next account's cost, and remaining included or prepaid accounts by level. The next account uses an included account first, then a prepaid account, then the wallet. A year of wholesale access has its own cost even when the customer plan advertises a monthly price.

Standard resellers sell the Nexa Flow catalog under its existing name and price. Their customers see the catalog and request activation through their reseller. Super Admin sets the reseller's wholesale rates in Partner tiers. For example, if the retail price is ₹1,000 per year and the configured wholesale rate is ₹800 for that same year, the gross spread is ₹200 before other costs.

White-label partners build offers on the same entitlement plans. They choose which offers to publish, what name customers see, and how much to charge. The partner plan's fee, included accounts, account credits, and the optional branded Android APK remain separate purchases. Customer payment readiness is shown separately from price publication.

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

`resolveCustomerPlanCatalog` derives the parent from the customer workspace. A direct customer can use the direct catalog and checkout. A standard reseller customer sees the platform catalog with a reseller activation path. A White-label customer sees the active offers published by its own partner. Existing subscription terms and invoice history remain readable.

`resolvePartnerRetailOfferForCustomer` returns the selected offer's price ID,
price version, amount, currency, cycle and entitlement plan for checkout to
re-read inside its own transaction. Checkout must snapshot those terms; later
price changes apply to future offers only. The customer Billing response exposes
`catalogSource` and links managed customers to Partner payment options. Direct
customer checkout remains separate.

Meta messaging charges are a different billing concern. These software catalog
changes do not configure a Meta app, attach a credit line or activate message
markups.
