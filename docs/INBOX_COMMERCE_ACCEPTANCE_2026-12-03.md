# Inbox catalog and Shopify offer acceptance — 3 December 2026

This slice adds a conversation-scoped catalog and offer picker to the existing
WhatsApp Inbox. These results describe local source, fixture-backed HTTP tests,
headless Chromium and the approved local PostgreSQL database. No Meta message,
Shopify discount, OAuth grant or production deployment was performed.

## Button outcomes

| Control | Implemented outcome |
| --- | --- |
| Catalog & offers | Opens a dialog for the loaded WhatsApp conversation. Switching conversation or browser account closes the old dialog. |
| Connected catalog / Reload catalog | Reads the selected number's actual WABA catalog association, then its live Meta products. Only matching tenant-owned saved catalogs are offered. |
| Search products / In stock only / Load more products | Searches loaded product names and retailer IDs, filters stock, and reads additional bounded provider pages. Provider pagination URLs are never followed. |
| Review full catalog → Send full catalog | Reviews body and optional footer, then sends one native catalog message using a verified catalog item as thumbnail. |
| Review product → Send product | Reviews body and optional footer, then sends the exact native single-product format. The catalog and product relationship is verified again server-side. |
| Product selections → Review collection → Send product collection | Sends one native product list with one to 30 verified products from the same connected catalog. |
| Insert in reply | Appends the selected product to the existing reply draft. It sends no message and retains the operator's existing text. |
| Open Commerce setup | Opens the existing catalog setup in a separate tab. The picker reads current Meta products; it does not claim an imported Shopify SKU has been published to Meta. |
| Offers / Reload offers | Checks current store-management permissions, connected Shopify store, actual granted scopes and live shop currency. |
| Prepare discount authorization → Authorize in Shopify | Prepares an explicit `DISCOUNTS` upgrade for the existing store. The ordinary connection remains `read_orders,read_products`; only this upgrade requests `write_discounts`. |
| Percentage presets / custom value / Fixed amount | Supports percentage discounts from 1–90 and fixed amounts in the verified shop currency. Fixed offers explicitly decline currencies whose exponent is not two decimals. Caller-supplied currency is rejected. |
| Review discount → Create discount in Shopify | Reviews a server-signed snapshot bound to actor, tenant, conversation, store, code, currency and terms. Only the second action creates the discount. Options include a generated or chosen code, 24 hours/3/7/30 days and 1–100 total uses, once per customer. |
| Recent offers / Check Shopify offer | Loads saved commands and verifies the live code, active status and supported terms before it becomes shareable. An uncertain creation can be checked without repeating the mutation. |
| Share offer in chat / Insert offer in reply | Separate actions after creation. Sharing verifies the live store discount and WhatsApp reply eligibility; insertion appends the verified offer to the existing draft. |
| Check recorded send | Reads the durable catalog command. Unconfirmed provider outcomes remain held for review and are never automatically resent. |

Expired WhatsApp windows disable sends and insertion. Catalog browsing and store
discount preparation remain available. Agents can browse/send catalog products
only within assigned and allowed-number conversations. Creating and sharing
store offers additionally requires current integration and commerce management
permission. Custom role trimming, tenant/partner status, opt-out, current number
credentials and channel availability are checked on the server.

## Provider contract verification

The existing Shopify Admin GraphQL transport uses **2026-10**. The official
versioned mutation documentation resolves to the page labelled “2026-10 latest”
on this check. `discountCodeBasicCreate` requires `write_discounts` and supports
percentage and fixed amount discounts. The implementation uses the current
`context: { all: "ALL" }` shape instead of the deprecated customer selection
input. [Mutation and examples](https://shopify.dev/docs/api/admin-graphql/2026-10/mutations/discountCodeBasicCreate),
[input contract](https://shopify.dev/docs/api/admin-graphql/2026-10/input-objects/DiscountCodeBasicInput).

Shopify documents that write scope also grants read access to that resource.
The upgrade requests only `write_discounts` in addition to the existing read
scopes, and the feature checks `currentAppInstallation.accessScopes` at use.
The browser-bound OAuth state also records the existing integration ID and
credential generation; a missing grant or changed store preserves the previous
connection. [Access scopes](https://shopify.dev/docs/api/usage/access-scopes),
[scope management](https://shopify.dev/docs/apps/build/authentication-authorization/manage-access-scopes),
[discount lookup](https://shopify.dev/docs/api/admin-graphql/2026-10/queries/codeDiscountNodeByCode).

Meta requires a catalog connected to the WABA for these messages. This picker
uses the receiving conversation's number credentials to verify that association,
and verifies each selected Product Item's catalog and retailer ID before sending.
The sender is one resolved Meta Cloud adapter; an ambiguous request cannot fail
over to another account. Missing catalog-read permissions produce an explicit
reload/setup error. [Product/catalog messages](https://developers.facebook.com/docs/whatsapp/guides/commerce-guides/share-products-with-customers/),
[WABA product catalogs](https://developers.facebook.com/docs/graph-api/reference/whats-app-business-account/product_catalogs/),
[Product Item fields](https://developers.facebook.com/docs/marketing-api/reference/product-item/).

## Local checks

Final dispatch follow-up: exact owned Shopify integration status, original
OAuth domain/secret/token and current actor/tenant permissions are checked at
the shared Shopify pre-fetch boundary and again after WhatsApp reply
preparation. A denial before transport is durably REJECTED and shown as such;
a reached-but-unconfirmed write remains UNKNOWN and is never auto-repeated.
The optional internal hooks leave ordinary callers and direct Meta accounting
unchanged. 147 affected API checks and 90 shared Shopify regressions passed
before the combined full suite; independent review found no concrete blocker.

- Focused API, HTTP-route, OAuth and Meta payload tests: 54 passed, including
  rejection of plan-disallowed Shopify operations before remote access.
- Actual PostgreSQL acceptance: four passed. Simultaneous duplicate commands
  produced one provider invocation and one Message row; ambiguous sends stayed
  durable without resending. Real assignment/tenant predicates and suspension
  during provider preflight were checked. Only isolated fixture rows were created
  and cleaned up; the existing local dataset was retained.
- Headless Chromium: 13 passed against the current development preview. Both
  390px light/dark dialogs passed computed contrast and no-horizontal-overflow
  assertions. Search, native message formats, draft retention/insertion,
  uncertain outcomes, permissions, currency restrictions, explicit OAuth,
  fixed/percentage offers and browser-account cancellation were exercised.
- API/web TypeScript checks and scoped frontend ESLint passed.

Screenshots are available locally at
`/private/tmp/nexa-inbox-commerce-light.png` and
`/private/tmp/nexa-inbox-commerce-dark.png`.

Live Meta delivery/receipts, live Shopify discount creation/redemption, a merchant's
new authorization grant and production deployment remain unverified. The feature
uses Shopify's actual discount API; partner subscription coupons and Meta catalog
prices are unchanged.
