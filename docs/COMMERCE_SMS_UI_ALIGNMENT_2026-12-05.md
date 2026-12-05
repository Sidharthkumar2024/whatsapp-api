# Commerce and SMS screenshot alignment — 5 December 2026

The four supplied references extend the earlier Comment to DM UI comparison:
WhatsOmni Catalog, Orders and Stores, plus the existing Nexa Flow SMS screen.
The local build retains Nexa Flow branding, existing pricing and permission/API
boundaries. This is a bounded UI slice, not full provider or reference parity.

## Catalog

`/commerce` opens Catalog Products with a selected-catalog picker, title/SKU
search, saved availability filter, refresh, Table/Grid controls and product
actions. Add/Edit opens the existing product form. Settings & Integration
contains number-specific catalog/cart preferences, catalog creation/deletion,
Meta catalog ID save and the separate explicit Meta sync. Changing views keeps
unsaved product and number settings. Arrow/Home/End navigation works on the
two view tabs. Unread/failed products cannot be overwritten through the editor.

Product prices remain integer minor units with the stored currency. Availability
is the saved IN_STOCK/OUT_OF_STOCK/PREORDER value. No stock quantity, Meta review
approval, store URL or handle is returned by this product API; none is invented.
Explicit denied Commerce product/feature/permission prevents catalog and number
reads before the workspace mounts. Legacy absent access maps retain compatibility.

## Orders

`/commerce/orders` has search, saved source/status filters, refresh and an eight
column table: order, contact ID, source, items, total, order status, created and
actions. The separate read-only View dialog loads saved line items and totals.
Contact name/phone/email is requested only after View and with contact-read
permission. Details have loading/error/retry and native keyboard/focus handling.

Create, delete confirmation and valid status transitions keep existing payloads.
The visible notification choice keeps its prior default; status results explain
whether a customer message was sent. Captured actor/session guards discard late
detail and mutation results after replacement-account verification. Explicitly
denied Commerce access makes no order read. Horizontal table scrolling stays
inside its positioned region, including after opening the far-right action.

The listing API has no customer/store join, separate payment/fulfillment state,
shipping/tracking detail or Shopify order-sync action. Saved `paymentRef` is
shown in details as a reference. Changing order status does not take payment or
create a shipment. These backend gaps remain open.

## Stores

`/commerce/stores` is reachable through shared Commerce navigation. Search by
saved name/domain/provider, status filtering, refresh and Connect store lead to
the existing integration workflows. The table uses only saved Shopify and
WooCommerce connection metadata. Configure opens the canonical Shopify hub or
Integrations page. HTTPS storefront references reject credentials, queries,
fragments, invalid schemes and malformed hosts before rendering a link.

Reported `lastSyncedAt` dates are shown; absent dates and per-store product/order
totals show Not reported. Connection saved means stored connection state, not
verified provider health or webhook delivery. No new universal sync/delete
operation is fabricated. Commerce, Integrations and integration-management
access gate the protected read; account replacement aborts pending requests.

## SMS

`/sms` separates Compose SMS, Templates & schedule, Message history and Provider
settings. Views remain mounted so unsaved gateway/test/broadcast/schedule drafts
survive navigation. Template insertion still confirms replacing a nonempty draft
and opens Compose for review. The existing template/schedule APIs are retained.

History has recipient/body search, saved-status filtering and explicit refresh
over the latest 50 records. Refresh does not replace gateway or message drafts.
Saved gateway enablement is separate from an unsaved checkbox. A failed/unread
configuration disables Save and offers Retry. Late settings-save responses do
not clear secrets or announce success after an account change.

A rejected test SMS retains its body and stable attempt behavior. A partially
accepted or unconfirmed broadcast retains its text and blocks another broadcast
until the operator explicitly acknowledges the duplicate-send risk. Gateway
acceptance is not phone delivery. Generic endpoint presets remain labelled;
native Twilio/MSG91 adapters and phone-delivery receipts are not added.

## Verification

- Shared local build: `V45vYeEdlrxecGBMoPC1m`.
- `NEXT_PUBLIC_API_URL=http://127.0.0.1:3001 npm run build --workspace=@nexaflow/web`
  passed, including TypeScript. Existing custom Cache-Control notices remain.
- Scoped ESLint and whitespace checks cover the changed product and test files.
- **64/64 related browser cases passed**: 63 focused cases plus the existing
  Orders contact/minor-price/status scenario. Zero skipped, flaky, unexpected or
  runner-error cases. Browser acceptance and per-case results are recorded in
  [accepted-verification.json](../outputs/commerce-layout-2026-12-05/accepted-verification.json).
- [Normal-login receipt](../outputs/commerce-layout-2026-12-05/actual-readonly-verification.json):
  28 actual, non-mocked customer views across 1440/390px and light/dark; no page
  overflow, client exceptions or attempted non-auth mutation. Actual sample has
  empty catalog/order/store data and disabled SMS. Populated examples are separate
  controlled fixtures. External fonts/realtime were blocked during this check.
- Native Safari was not rechecked in this slice. The preceding timeout remains
  uncertified; the normal-login evidence above uses local Chromium.

The first run was externally interrupted at case 45/63 and did not produce a
complete report. Its two Orders failures were test-contract defects: wrapped
label selection and a fixture that returned the same owner after account change.
A focused SMS run found six selector/theme-fixture defects (12/18 passed); the
next complete run passed 62/63 with one remaining wrapped-label selector. Tests
were corrected to use actual accessible names/regions, the real theme storage
key and a distinct verified replacement actor. Assertions for drafts, exact
writes, late response exclusion and permissions remain. Product source is
unchanged from the successful build throughout these runtime corrections.

## Preview and screenshots

- [Catalog](http://127.0.0.1:3032/commerce),
  [Orders](http://127.0.0.1:3032/commerce/orders),
  [Stores](http://127.0.0.1:3032/commerce/stores),
  [SMS](http://127.0.0.1:3032/sms).
- [Catalog table — controlled test data](../outputs/commerce-layout-2026-12-05/fixtures/catalog-products-table.png).
- [Stores table — controlled test data](../outputs/commerce-layout-2026-12-05/fixtures/stores-light-1440.png).
- [Actual SMS compose](../outputs/commerce-layout-2026-12-05/actual-sms-compose-light-1440.png).
- [Actual SMS settings, dark mobile](../outputs/commerce-layout-2026-12-05/actual-sms-settings-dark-390.png).

No actual SMS/broadcast, order mutation, provider sync/setup, Meta/OTP action,
schema change, commit, push or production deployment was performed. Workers stay
off in the local verification API. Earlier 119/107/111 test counts belong to
their own builds and are not added to this slice.
