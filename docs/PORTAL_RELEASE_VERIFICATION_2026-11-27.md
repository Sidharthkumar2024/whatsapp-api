# Portal release verification — 27 November 2026

This candidate is in the isolated `codex/reference-portals-20261127` checkout.
The user's primary checkout and unrelated Restaurant services are preserved.
No VPS cleanup, production deployment or public APK publication has been
performed by this review. Local fixture tests do not prove provider delivery.

## Buttons, dropdowns and portal UI

- The reported Test keyword rules hover contrast and repeating Role/Team
  dropdown chevrons were corrected in the shared styles. Enabled, disabled,
  hover and keyboard focus are checked in light and dark appearances.
- Logout and destructive actions use the shared danger treatment. Ordinary
  close and cancellation remain distinct from an error or destructive action.
- The AI launcher is in normal document flow so it cannot cover form actions.
- Customer, Super Admin, Partner and Agent navigation retains existing
  permissions. Sales pipeline handles deals; Chats by label organizes chats.
- Public navigation exposes the retained thirteen feature detail pages, ten
  industry pages, account entry, Docs and Learn. Titles, canonicals, indexing
  and sitemap checks accompany the revised header.

## Channel controls and Inbox

Super Admin availability is combined with tenant and product access. An
explicit disabled channel cannot be reopened by a product grant. Disabled
choices disappear from Inbox, navigation, command search and connection cards;
direct API actions fail before provider sends or wallet debits. Existing
history is preserved. WhatsApp, Instagram, Messenger and website chat use their
own account bindings and supported attachment controls. Telegram is unavailable
until its connector is implemented.

## Customer, reseller and White-label billing

The configured public catalog, wholesale charge and partner retail offers are
separate. Included accounts and the next paid account debit are distinguished.
No example discount replaces configured prices. Verified wallet recharge uses
the captured amount, currency, mode, owner and provider binding and credits a
payment only once. Platform wallet transfers require the finance capability.

Known-live checkout, upgrade credit, downgrade scheduling, paid add-on invoices,
customer WhatsApp connection management and immutable retail offer names are
restored alongside the new screens. The first paid White-label term gates
setup. Quote changes require a refreshed review before another payment action.
Super Admin's SwiftUPI and checkout-tax settings are inside the current Payments
layout. Wallet review dialogs and Rates mutations follow Finance/Owner access.
Partners retain permitted alert settings and owned usage transfers; they cannot
mint credits or change platform-only financial settings through this UI.
Direct/reseller customers and White-label customers have separate searchable,
paginated directories and retain their correct workspace return path.

## Existing automation and AI controls

Shared chatbot starter draft/edit/publish controls and the Operations/Auditor
boundary are restored without replacing the customer starter catalog. Provider
keys can be restricted to AI modules, and a Voice Preview key cannot silently
become the Comment to DM/AI Agents key. Legacy unassigned keys retain their
existing behavior. The guarded, default-off browser voice preview is restored
with explicit recording, tenant allowlisting, provider/model checks and account
change cancellation. This does not establish live phone calling.

## White-label domains and branded APK automation

The existing partner origin, private branded-host checks, Tunnel routes,
managed-reseller addresses and setup-email retries are restored. The server
continues to verify domain ownership, DNS, TLS and route readiness before
exposing a branded customer link. Saved partner SMTP is used for branded mail.

The separate ₹35,000 APK flow records a verified payment and durable build
request together. The runner uses stable partner package/signing identities,
server-managed Firebase provisioning and private artifact storage. An order
can retry without another purchase. Only a paid, published build on its verified
branded hostname is downloadable. Checkout stays unavailable when the runner,
Firebase app-management access, domain or saved SMTP prerequisites are missing.

## Shopify and Ads

Shopify setup can register the supported signed order/checkout events and
report actual scope failures. Catalog import preserves existing products and
does not publish them to Meta automatically. Ads plans support objectives,
audiences, creative, exact budgets, revision checks and explicit AI insertion.
The planner does not launch a paid advertising campaign.

## Android

The candidate restores the existing welcome swipe, first-open permission and
Firebase preview behavior while adding effective channel availability and
attachment restrictions. Version and signed artifact acceptance are recorded
in [the mobile review](MOBILE_CHANNEL_REVIEW_2026-11-27.md). A successful native
build and matching signer do not prove that a phone installed it or received a
background notification. Do not publish it before the matching API release.

## Database and automated verification

- Fresh and existing isolated PostgreSQL databases: all 79 canonical migrations
  applied with zero schema drift. Restored historical SQL matches the known
  live release byte for byte; preview data was retained.
- Restored customer PostgreSQL checks: nine passed, with controlled providers.
- Partner commerce PostgreSQL checks: twelve passed, including stale quotes,
  concurrent prepaid-account consumption and atomic setup/payment rollback.
- Customer directory PostgreSQL checks: three passed in a fresh scratch
  database, covering direct/reseller, branded and platform-account separation.
- Branded build PostgreSQL checks: two passed, including concurrent claim,
  one notification and rejection/retry of a damaged artifact.
- Restored APK checkout/config and wallet transfer checks: seventeen passed.
- Branded APK browser purchase-to-publish visibility: one passed with fixtures.
- Combined API/Web Vitest: **4,329 passed**, 84 skipped across opt-in integration
  suites. The specific PostgreSQL suites above were run separately; skipped
  suites are not presented as live-provider acceptance.
- Production Web build, API/Web TypeScript and scoped Web ESLint passed.
  ESLint retains one pre-existing `useAuth` dependency warning and no errors.
- **168 targeted browser scenarios verified** on the final production build:
  165 passed in the combined run; three outdated fixture/text/DOM assumptions
  were corrected and their affected files rerun successfully (nine Partner
  control cases and four merchant-payment cases). No app behavior was weakened
  to satisfy these assertions. This is targeted coverage, not a claim that
  every historical product control was exhaustively tested.
- Normal local UI sign-in passed for all four portal roles, with verified API
  identities and the correct destinations. Screenshots contain local samples.
- Mounted API/real local PostgreSQL checks passed for Ads exact totals/revisions,
  global channel-off enforcement, protected API rejection and retained history.
  The original local channel configuration was restored after the test.
- All **72 known-live canonical SQL files** are present and byte-identical.
  Source restoration keeps the current schema additions and API route inventory.

## VPS, storage and live acceptance

SSH authentication is currently rejected and the previously open Bluehost
session now shows sign-in. A fresh read-only public check found the Partner
hostname resolves, HTTPS redirects to its dashboard, and the API health endpoint
returns OK. Those checks describe the existing live release. No disk files,
Docker volumes or uploads have been
deleted. Previously reported free-space figures are not a fresh measurement.
After usable access is restored: inspect current disk usage, remove only
verified disposable build cache, back up the live database, run migration
preflight, deploy the reviewed candidate and verify HTTPS/role routing.

Still required in the live environment: a settled partner recharge and
customer checkout, branded DNS/TLS/customer sign-in, SMTP delivery, private
runner/Firebase app registration and a paid branded APK download, plus actual
phone update, permission and background push acceptance. Those outcomes are
not implied by the local checks above. The comparison documents retain the
remaining feature gaps; this release is not a claim of complete WhatsOmni
parity.
