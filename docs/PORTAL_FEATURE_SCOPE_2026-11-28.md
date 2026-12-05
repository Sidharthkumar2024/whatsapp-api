# Nexa Flow portal feature scope

Use the [WhatsOmni screen audit](WHATSOMNI_CONTROL_AUDIT_2026-11-27.md) as a workflow reference. Use Nexa Flow typography, icons, surface colours and semantic button states. Each screen must show which actions this account can take. Keep draft, configured, verified and failed states distinguishable.

## Customer controls

| Screen | Controls in scope | Acceptance |
|---|---|---|
| Comment to DM | Activity counts, rule search, channel/status filters, create/edit, enable, delete, account setup, post scope, reply preview and recent activity. | Counts come from saved rules and actual run records. Selected posts never silently broaden to all posts. Save, toggle and delete use existing tenant permissions. Keep keyword-only test limits clear. |
| Social publishing | Platform, status and text filters, draft and schedule, account readiness, post outcomes and upcoming posts. | Facebook and Instagram publishing use a matching connected account. Instagram asks for image media. Other platforms show an accurate capability status. |
| Contacts and CRM | Search, filter, import preview, consent, export, contact details and deal-stage actions. Chats by label provides label views and an accessible move action. | Preserve role and number visibility. A chat label and a deal stage remain independent fields. |
| Ads | Accounts, campaign reporting, leads, draft planner and budget review. | Keep Meta and Google account state distinct. Show launch only with a verified provider connection, usable API permissions and an explicit spend review. |
| Voice | Call Logs with search, direction, status and date. Live Monitor with call state, age and refresh. Voice Campaigns with draft, audience validation, schedule, progress and stop. | Use recorded call and provider states for monitor and logs. Gate campaign dispatch on provider readiness, consent, applicable usage limits and retry safety. Supervisor audio requires separate media permissions. |

## Super Admin controls

| Screen | Controls in scope | Acceptance |
|---|---|---|
| Customers and partners | Search, status, plan, region or account type where available, account detail, support and audited access. | Partner customer data follows tenant and partner ownership. Existing scoped support access retains its audit trail. |
| Channels and integrations | Global availability, provider onboarding status, health, reconnect path, scoped operations and proof of verification. | Disabled providers stay out of customer navigation and Inbox choices. Direct sends respect the same channel gates. Show embedded and manual setup options only where implemented. |
| Plans and product access | Current prices and limits, feature categories, channel allowance, connection caps, automation, commerce, ads, voice and API quotas. | Enforce each new quota in the API and its workers before exposing it in a public plan. Migrate legacy accounts with explicit defaults and preserve checkout pricing. |
| Payments and notifications | SwiftUPI, checkout tax, invoice and payment state, template editor, role-scoped controls and auditing. | Light and dark controls are legible. Save and checkout gates follow the approved finance configuration and captured payment data. |
| Platform operations | Support, provider health, audit history, shared chatbot starter editing and AI usage. | Surface reliable metrics and only the actions the staff role can perform. |

## White-label and reseller

| Access | Features in scope |
|---|---|
| Partner Owner | First paid plan, wallet settlement, hosted domain and SSL, logos and colours, branded email and SMTP, branded retail offers and merchant setup, separate branded APK checkout and download. |
| Partner Admin | Customer provision and suspension, client usage, support and product grants inside the partner's enabled catalog. |
| Partner Staff | Assigned support and own account settings. |
| Reseller | Nexa Flow catalog, wholesale rate, prepaid credit or wallet costs, customer onboarding, invoices and owned customer management. |
| Branded customer | Inbox, contacts, sales and chat tools, permitted marketing, commerce, integrations and voice in that customer's own account. Available features follow platform, plan and partner grants. |

### Release order

1. Align existing navigation, search, filters, action labels, empty states and light/dark controls on both portals. Test named controls individually in the workflows they serve.
2. Apply consistent entitlement rules to navigation, API and workers. Add new plan quotas only with documented legacy and upgrade behavior.
3. Complete provider-backed actions that the portals expose. Verify settled payments, branded DNS/TLS and login, SMTP, storefront connectors, ad operations and voice with authorized test accounts.
4. Verify branded APK provisioning from confirmed checkout through signed build and partner-domain download. Verify Android upgrade and background push on a phone.

The [current verification report](CONSOLIDATED_PORTAL_REVIEW_2026-11-28.md) records the reviewed candidate and its remaining gaps. This scope defines the desired controls. Items still require their own implementation and acceptance evidence.
