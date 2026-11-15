# HexBytes WhatsApp SuperAdmin / customer parity audit — 2026-08-22

This is a read-only product audit of the authenticated HexBytes SuperAdmin
(hosted at the reference system's `partner` subdomain) and customer WhatsApp
portals supplied by the owner. The owner confirmed that the reference
"Partner Portal" is the platform SuperAdmin surface; it must not be mapped
one-to-one to a NexaFlow White Label Admin. This document records observable
product behaviour, not copied source code. Customer names, phone numbers,
business IDs, WABA IDs, API tokens, and other account data are intentionally
omitted.

The product direction remains WhatsApp-first. HexBytes Google My Business
routes were visible but are explicitly out of scope and must not be ported back
into NexaFlow.

## Audited surfaces

- SuperAdmin customer directory and customer SSO/impersonation.
- Partner/reseller provisioning, customer provisioning, teams, and
  user-organization management.
- SuperAdmin WhatsApp wallet operations, analytics, templates, onboarding
  configuration, display-name support, and API access.
- SuperAdmin white-label, notification-template, billing, invoice, gateway,
  coupon, profile, and demo surfaces.
- Customer WhatsApp home, inbox, broadcasts, drip campaigns, templates,
  contacts, lead magnets, chatbot, flows, integrations, account, billing,
  analytics, API logs, webhooks, Meta Direct API, foundation, and settings.

## Confirmed portal architecture

| Portal | Reference host | NexaFlow role | Important boundary |
| --- | --- | --- | --- |
| Platform control plane | `partner` subdomain | `SUPER_ADMIN` | Owns Meta app/config/solution/provider credentials and global onboarding configuration |
| White-label operations | Branded partner domain | `WHITE_LABEL_ADMIN` | Manages its branding, domains, customers, team, wallet and permitted modules; cannot read or change platform Meta onboarding credentials |
| Customer workspace | `admin` subdomain | `BUSINESS_ADMIN` / staff | Owns business WABA connection, inbox, campaigns, contacts and settings |
| Agent workspace | Branded customer domain/app | `TEAM_LEAD` / `AGENT` | Inbox, routing, tasks and permitted CRM operations only |

The White Label Admin may launch or monitor a customer's official Meta
Embedded Signup flow, but the platform Meta App ID, App Secret, Config ID,
Solution ID, provider/system token and webhook verification configuration stay
SuperAdmin-only. This is enforced on both navigation and APIs; hiding a menu
item alone is insufficient.

## SuperAdmin feature inventory

### Customer and reseller operations

- Customer directory: all/active/disabled filters, date range, partner filter,
  search, pagination/dense mode, create customer, and customer SSO.
- Customer provisioning: organization profile plus first admin name, email,
  country, phone, and initial password.
- Partner directory: all/active/disabled filters and partner provisioning.
- Partner provisioning differentiates white-label and affiliate partners.
- Team CRUD, member roster, organization assignment, account-manager
  assignment, and removal.
- User ↔ organization management with admin-only filtering.

### WhatsApp commercial operations

- Partner wallet report with PNB balance, wallet balance, customer/org counts,
  affiliate count, white-label count, export, and default settings.
- Customer wallet report with plan, billing frequency, subscription status,
  WABA type, phone connection state/date, renewal dates, wallet balance, PNB,
  filters, and download.
- Wallet transaction ledger with credit adjustment and export.
- Template monitoring with all/approved/waiting filters. Template approval is
  Meta-owned; the partner surface observes status and does not approve it.
- Meta onboarding configuration: app/config/solution identifiers, Graph
  version, redirect URLs, and provider/system credentials.
- Display-name support tool using WABA and phone-number identifiers.

### Partner analytics

- Connected-number totals, filtered totals, partner-type distribution, growth
  trend, and bar/line modes.
- Subscription totals and growth by plan/frequency/partner type.
- Revenue split across subscriptions, coupons, markup, rebates, and partner
  types.
- Conversation category distribution and CSV/PNG/SVG export.
- Lead analytics for demos, connected numbers, broadcasts, subscriptions,
  revenue, conversations, and charges.

### White-label and billing

- Logo, square logo, portal URLs, display name, SEO metadata, brand colors,
  privacy/terms links, and signup-lead CRM webhook.
- Lead routing for demo/trial/ads leads, chat URL, and blue-tick URL.
- Loyalty secret, brand code, tracking script, and enablement switch.
- SMTP sender/host/port/user/password configuration.
- Customer-module controls for WhatsApp, chat, CRM, ads, assets, and marketing.
- Billing legal profile, issued invoice export, Razorpay configuration and
  payment-method controls, and Native/Zoho invoice-manager choice.
- Coupon list with usage type, discount type/value, status, and create date.
- Lifecycle email templates: signup, incomplete signup, WABA connected, trial
  ending, low wallet, renewal, and password reset.
- Guided demo presentation with saved progress.

## Customer WhatsApp feature inventory

### Home and onboarding

- Wallet balance, quality score, messaging tier, connected business/number,
  campaign summary, contact/lead counts, mobile-app QR, activation checklist,
  current plan, renewal history, and Meta pricing notices.
- Customer SSO from the partner directory opens the customer dashboard and
  WhatsApp account setup in separate tabs.
- WhatsApp setup shows connection state, business/phone identifiers, data sync,
  and Fast Marketing Messages eligibility.

### Messaging and growth

- Shared inbox with text composer, media/document attachments, and template
  send action.
- Broadcast builder: name, CSV recipients, Meta template, send-now/schedule.
- Broadcast reports: date/search, recipient/delivery/status columns and export.
- Drip campaigns with creation/initiation lifecycle (plan-gated on the audited
  customer).
- Meta template sync and creation for Marketing, Utility, Authentication,
  catalog, Flows, Order Details, and Carousel messages; header/body/footer,
  variables, buttons, and samples.
- Contact CRUD, import/export, search, status, and pagination.
- Chatbot list, form fields, draft/published state, enablement, edit and export.
- Website widget three-step builder: details, customization, install/publish.
- WhatsApp QR generator with pre-filled message and number.
- WhatsApp Flows (plan-gated on the audited customer).

### Integrations and account operations

- Google Sheets, Zoho Books/Invoice/Bigin/CRM, custom webhooks, and
  WooCommerce are advertised in the customer integration catalog.
- Billing tabs: add funds, subscriptions, invoices, transactions, profile.
- API delivery logs with date/mobile search and export.
- Forward webhooks and Meta Direct APIs (plan-gated on the audited customer).
- Business-profile settings, notification reports and recipients, and
  unsubscribe list.
- Focus-area management is a lightweight reporting/campaign dimension.

## NexaFlow parity result

| Capability | NexaFlow status | Decision |
| --- | --- | --- |
| Platform Meta onboarding configuration | Implemented as SuperAdmin-only Platform Settings; live RBAC check returns 200 for SuperAdmin and 403 for White Label/Business Admin | Keep platform credentials out of every white-label/customer response and menu |
| Customer/partner provisioning + SSO | Implemented with stricter tenant/RBAC/audit controls | Keep NexaFlow implementation |
| Teams, roles, presence, shifts, routing | Implemented; broader than reference | Team/Agent remains complete |
| Wallets, credit line, recharge, ledger | Implemented with idempotent ledgers | Keep; add analytics presentation parity |
| Meta Embedded Signup + WABA/number sync | Implemented | Keep official Meta flow; never store plaintext tokens |
| Meta templates | Implemented with direct Meta submission/sync | Meta approves; admins only monitor |
| Inbox/broadcast/drip/contacts/chatbot/Flows | Implemented | Apply supplied industry-standard styling |
| Widgets + QR lead magnets | Implemented | Keep richer NexaFlow builder |
| Shopify/WooCommerce/Shiprocket/integration hub | Implemented in working slices | Continue OAuth/bidirectional connector depth |
| White-label brand/domain/email/modules | Implemented across white-label, domains, products and menu controls | Consolidate into one tabbed setup UX |
| Partner demos/proposals/support/team | Implemented | Keep NexaFlow workflow |
| Partner API keys | Implemented with create/revoke lifecycle | Do **not** copy reference plaintext long-lived token UI |
| Partner lifecycle email templates | Partial | Add partner-scoped event-template workspace |
| Coupon management/redemption | Management + safe quote shipped; payment redemption pending | Consume the quote inside the idempotent payment transaction |
| Partner WhatsApp analytics presentation | Partial | Add connected-number/subscription/revenue/conversation/lead tabs |
| Native/Zoho invoice-manager choice | Partial | Model as an integration-backed invoice provider, not a loose radio value |
| Dedicated display-name recovery tool | Implemented | SuperAdmin `/display-name-status` monitors redacted Meta `name_status`, syncs through the existing tenant WABA service, and gives official remediation guidance without exposing tokens or pretending NexaFlow can approve a name |
| Loyalty tracking configuration | Missing/non-core | Defer until a loyalty provider and data contract are selected |
| GMB routes | Intentionally excluded | Do not copy |

## Security and product corrections

- Treat the reference `partner` host as a SuperAdmin control plane. White Label
  Admins must receive `403` from platform onboarding/configuration APIs even if
  they discover the direct URL.
- The reference Developer page exposes a reusable partner token in plaintext.
  NexaFlow must retain masked values, reveal-once creation, rotation/revocation,
  scopes, expiry, and audit logs.
- SMTP, Meta, Razorpay, provider, and loyalty secrets must use Secret Vault
  references; they must never be returned by normal GET responses.
- Customer SSO/impersonation must keep an explicit banner, expiry, actor audit,
  and dangerous-action protection.
- Partner wallet adjustments, coupons, invoices, and payouts require integer
  minor units, idempotency, tenant scoping, and mutation audit logs.
- Plan-gated screens should explain the required plan without hiding the
  feature's value or exposing unusable mutation controls.

## UI direction

Use the supplied NexaFlow HTML references as the visual foundation: clean light
control planes, blue active navigation, WhatsApp green for live/positive state,
compact table tooling, clear filters, responsive drawers, and focused empty
states. Do not reproduce HexBytes branding, artwork, copy, or layout
pixel-for-pixel.

## Additional supplied-demo audit — 2026-08-30

The public WADesk and WAPI marketing products and the authenticated reference
information architecture were reviewed as workflow references. Useful patterns
recorded for NexaFlow are:

- Admin operations grouped into dashboard, users/plans/orders, channels,
  automation templates, public-site CMS, payment gateways, site/theme/SMTP/
  social-login settings and optional add-ons.
- Customer product navigation grouped into Home, Inbox, Campaigns, Templates,
  Contacts/Leads, Chatbot/Flows, Integrations/Commerce and Account operations.
- Public pages using a floating header, product preview, feature deep dives,
  visual flow-builder proof, shared inbox, pricing comparison, testimonials,
  FAQ, contact and legal pages.
- Multi-channel claims are not copied into the primary WhatsApp navigation.
  NexaFlow keeps its WhatsApp-first product boundary and excludes GMB.

The reference SuperAdmin `/dashboard/whatsapp/partners` screen also produced a
visible `Error fetching status` failure during the read-only audit. NexaFlow
does not reproduce that behavior: provider/list screens retain explicit
loading, empty and error states. Proprietary branding, artwork, source and copy
were not reused.

## Public-site and fresh-workspace addendum

The supplied public WhatsApp SaaS reference was also audited. Its useful
patterns are a floating navigation bar, focused Meta/WhatsApp value
proposition, one dominant product preview, mobile conversion bar, product and
industry discovery, proof metrics, expandable FAQs, partner entry point, and
documentation-led onboarding. NexaFlow now applies those patterns with its own
brand, copy, product mockup, and tenant-safe architecture.

The fresh-customer state is now backed by an eight-step computed activation
journey: business profile, WhatsApp connection, contacts, Meta templates, team,
automation, campaign, and first outbound message. Completion is derived from
tenant-scoped records; it is not a cosmetic checklist. Public Login/Signup and
Partner Login can route to separate production hosts through
`NEXT_PUBLIC_CUSTOMER_PORTAL_URL` and `NEXT_PUBLIC_PARTNER_PORTAL_URL`, while
localhost stays same-origin.

## Final local parity pass

- SuperAdmin, business/team, partner, and agent shells now use clean light
  navigation with grouped, collapsible feature areas. No feature route was
  deleted; the grouping reduces first-view menu density.
- The business menu is regrouped into Home, Campaigns, Contacts, Lead Magnets,
  Automation, Operations, and More, matching the audited WhatsApp workflow.
- The partner menu is regrouped into Overview, Commerce, WhatsApp, Management,
  White label, and Developer. Meta onboarding configuration remains absent
  from the white-label role.
- Public pricing is sourced from the editable plan catalog. The seeded launch
  tiers are Free Forever, Starter at ₹999/month, Advanced at ₹1,999/month,
  Managed Services at ₹14,999/month, and quote-based Enterprise.
- The marketing mega-menu now exposes the audited feature and industry catalog,
  including broadcasts, shared inbox, flows, commerce, payments, drip,
  AI chatbot/copilot, CTWA, QR/link generation, and website widget.

## Focused WhatsApp UI and workflow pass

- The customer sidebar now follows the audited product order: Quick Links;
  Campaign (Broadcast, Drip Campaign, Templates); Contacts & Leads; Lead
  Magnets; Chat Bot; More; and Account. SMS, email, Instagram, social and
  calling experiments no longer appear in the primary WhatsApp navigation.
- Account exposes Setup, Billing, Message Analytics, API Logs, Webhooks, Meta
  Direct APIs, Foundation and Settings using NexaFlow's existing secured
  routes.
- The lead pipeline now supports contact-backed lead creation, a visible plus
  action, optimistic drag/drop status movement with API rollback, and an
  accessible status selector for mobile devices.
- Chatbot management now includes search, updated-date filtering, CSV export,
  activation/publish controls, working Form Fields navigation and a direct
  path to the WhatsApp Forms builder.
- WhatsApp Forms retains draft/publish, response viewing, Meta Flow JSON,
  eleven field types, option management and live preview; the editor and the
  visual Flow canvas now stack cleanly on phone/tablet widths.
- SuperAdmin navigation is reduced to sellable WhatsApp operations, billing,
  reports, management and developer configuration. Low-level experimental
  screens remain routable from their control centres but do not crowd the
  primary menu.
- Privacy Policy and Contact Us are public pages with safe launch fallbacks.
  SuperAdmin can create, edit, SEO-configure, publish, unpublish and archive
  their CMS records without a schema change.

## Form Fields follow-up — 2026-08-26

The authenticated HexBytes customer screen at
`/dashboard/whatsapp/bot/form-fields` was re-audited. Its confirmed workflow is
Default Values Configuration with Sync Fields, Save Changes, four summary
cards, label/ID search, type filtering and one card per synced field.

NexaFlow now applies that clean information hierarchy to the existing secured
Form Fields workspace: summary cards, sync/refresh, label-or-ID search, type and
record-scope filters, responsive field cards, and working create/edit/delete.
It deliberately keeps NexaFlow's richer tenant-defined conversation/contact
field model instead of copying HexBytes branding or reducing the product to a
single hard-coded profile field.

One functional parity gap remains: persisted per-field default values that are
automatically applied to new conversations. The current `CustomAttribute`
model has no safe default-value column. This pass does not fake persistence or
overload the list-options/description fields; it requires a reviewed schema
migration, tenant-scoped API update, audit logging and runtime application.

## Authenticated local panel audit — 2026-08-26

The production web bundle was started against the local API and audited with
the seeded SuperAdmin and Business accounts. The following read-only workflows
loaded without browser console errors:

- SuperAdmin dashboard, customers, partner wallet overview, transaction
  ledger, payment gateway settings, platform health, platform monitor, audit
  logs, platform staff, support console and white-label domains;
- Business dashboard, shared inbox, campaigns, Meta templates, contacts, lead
  pipeline, flows, form fields, integrations, WhatsApp foundation and team;
- navigation expansion/collapse, active-section state, route titles, table and
  empty states, filters and the main non-destructive actions on those screens.

The shared shell now renders each navigation group as an explicit accessible
dropdown button, exposes its page count, opens the active group automatically,
and includes a searchable page/tool launcher on desktop. Previously hidden
operational routes are now discoverable: Transactions routes to the real wallet
ledger, Payment gateways routes to billing configuration, and Platform Staff,
Support Console and White-label Domains are included in SuperAdmin Management.
Business navigation now includes Campaigns, Form Fields and Team.

The Campaigns page no longer instructs users to create campaigns through the
API. It links into the existing `/broadcast/create` audience/template/schedule
wizard, provides template management, and has a guided, responsive empty state.
Route scoring now prefers a page's canonical href over a parent's active-route
alias, fixing the Foundation/Integrations title and highlight collision.

The audit intentionally did not send WhatsApp messages, delete records, change
wallet balances, suspend users or submit live Meta configuration. Those
mutations require dedicated seeded E2E data or external provider credentials.

## Payment and wallet checkout audit — 2026-08-26

The authenticated HexBytes customer and partner billing flows were audited.
The useful ownership boundary is preserved: the platform/partner configures
available gateways and payment operations, while each business customer adds
funds from its own wallet workspace. Two reference defects were deliberately
not copied: Payment History currently reports `Failed to fetch payments`, and
the partner gateway screen exposes a live gateway secret in plaintext.

NexaFlow's customer Wallet & Billing workspace now provides an accessible,
responsive Add Funds checkout with UPI, Net Banking, domestic Card and Wallet
options routed to Razorpay, plus an International Card option routed to Stripe.
Changing the method switches currency, recommended amounts, gateway and payment
summary together. The UI does not invent tax or processing fees: NexaFlow's
platform fee is shown as zero and any provider charge must be disclosed by the
hosted checkout before confirmation.

Sensitive card/bank data stays inside the hosted gateway. Wallet credit remains
webhook-confirmed and tenant-scoped, and the existing idempotent payment-order,
invoice, ledger, reconciliation and manual-transfer workflows remain the source
of truth. Gateway credentials continue to come from the environment/Secret
Vault and are never returned to the settings UI. A live charge was intentionally
not submitted during local verification; production credentials and a provider
sandbox webhook drill are launch prerequisites.
