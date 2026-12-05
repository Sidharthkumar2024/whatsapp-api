# WhatsOmni screens, controls and plan features

The read-only audit opened all **37 customer menu destinations** and **16 Super Admin menu destinations** in the signed-in WhatsOmni public demo. Ad Accounts, Ad Analytics and Leads are separate menu destinations within the Ads screen. The audit also opened the assignee filter, Comment to DM editor, channel configuration surface, plan benefits and Super Admin plan editor. Tables below record the visible workflow controls. The demo disables create/edit/delete submissions. No message, test webhook, provider sync, payment, configuration or other mutation was submitted. A visible control establishes what the screen offers. Provider delivery and server enforcement were outside this demo check. [Public demo sign-in](https://whatsomni.ncodeslab.com/login) · [Vendor listing](https://codecanyon.net/item/whatsomni-ai-omnichannel-messaging-crm-automation-saas-for-marketing-leads-sales-support/64974838)

Nexa Flow status is based on the local release candidate and its existing test evidence. The audit changes no product configuration, provider state, price, partner term, quota or checkout amount. [Local verification](PORTAL_RELEASE_VERIFICATION_2026-11-27.md)

## Plans and included features

| WhatsOmni customer card | Channel logos shown | How to read it |
|---|---|---|
| Starter | WhatsApp, Telegram | Entry tier groups team seats, outbound messaging, connections and basic automation. |
| Professional | WhatsApp, Instagram, Telegram, Email | Adds higher messaging and team capacity, CRM and commerce capabilities. |
| Enterprise | WhatsApp, Instagram, Messenger, Telegram, SMS, Email | Highlights greater capacity, voice and developer tools. |

The upgrade screen offers billing period, currency and benefit controls. The customer cards and the earlier detailed comparison disagree on Professional's pipeline allowance. Treat the visible inclusion categories as product research. Nexa Flow prices and existing plan entitlements remain the source of truth. [WhatsOmni upgrade screen](https://whatsomni.ncodeslab.com/billing/upgrade) · [Earlier comparison evidence](CHANNEL_PLAN_COMPARISON_2026-11-27.md)

| Editable feature group seen in WhatsOmni Super Admin | Nexa Flow today | Remaining difference |
|---|---|---|
| Trial and capacity for workspaces, seats, campaigns and messages | Plans provide agent, contact, campaign, WhatsApp number, message and AI credit controls. | The generic multi-workspace, outbound-across-channels and total-connection allowances are absent. |
| Per-channel enablement and connection maximum | Super Admin global switches intersect with account access. WhatsApp number capacity is already enforced. | No shared saved model for per-plan channel visibility and connection limits for Instagram, Messenger or other connectors. |
| Active automations, flow credits, AI tokens and Copilot credits | Chatbot access and plan AI credits exist. Platform AI usage is aggregated by feature, model and period. | Plan-based active flow, flow execution and AI token allowances are separate missing controls. |
| CRM and chatbot starter access, pipeline count | CRM and shared chatbot starters are implemented. | No per-plan pipeline allowance. |
| Store, product and order-sync caps, cart recovery and checkout | Shopify and WooCommerce order paths, cart workflows and Shopify catalog import exist. | Store, product and monthly order quotas are absent. Catalog import and continuous stock sync are separate functions. |
| Ad accounts, active campaigns, click-to-chat and lead sync | Connected-account reporting, lead tools and Meta/Google draft planner exist. | No plan-level ad account or live-campaign caps. Publication from the planner remains unavailable. |
| Website chat widgets, sessions and storage | Website chat and installation/availability controls exist. | No matching plan widget, session or storage allowance model. |
| Voice minutes and developer API requests, plus webhook access | Calling controls, guarded voice preview, scoped key limits and webhook tools exist. | No voice-minute or monthly Plan API-request allowance. |
| Per-plan integration allowlist and pricing settings | Connector settings, public catalog and separate partner/retail pricing exist. | Per-plan connector allowlist is a separate entitlement. The audit leaves all current prices and checkout rules in place. |

The unsaved Super Admin editor displayed these fields. Existing customers would need explicit limits and upgrade behavior before new quotas could be enforced. [WhatsOmni Plans](https://whatsomni.ncodeslab.com/superadmin/plans) · [Nexa Flow plan schema](../packages/db/prisma/schema.prisma) · [Nexa Flow plan editor](../apps/web/app/billing/page.tsx)

## Customer screens

| Screen | WhatsOmni controls observed | Nexa Flow equivalent and open gap |
|---|---|---|
| Dashboard | Overview/recovery view, date range, refresh, Inbox/Campaigns summaries and shortcuts, recent campaigns/bookings. | Dashboard charts, onboarding and operations are present. Recovery cockpit and AI deflection rate are open. |
| Shared Inbox | Search, create, assignee dropdown, Open/Pending/Resolved, contact panel. Earlier populated demo also showed commerce tools in the thread. | Channel/number and assignment filters, reply controls, notes, templates, forms and per-chat AI pause are present. Product/catalog/discount pickers in the composer are open. |
| AI ChatBots | Search, status, refresh, create. | Agent configuration, AI providers and knowledge sources exist. Compare channel and activity columns before changing the list. |
| Automation Flows | Search, trigger/status filters, refresh, templates, create. | Visual builder, templates, draft/test and publish exist. Execution and channel columns are an open list improvement. |
| Comment to DM | List search and filters, create editor, all/specific posts, keywords/AI intent, public replies, text/link or visual-flow DM, send-once safeguards. Deploy was disabled in the opened editor. | Keyword/AI rules, post picker, public reply rotation, once-per-sender, reply history and WhatsApp continuation exist. Auto-Like, Auto-Hide and direct social chatbot routing remain open. |
| Knowledge Base | Create knowledge base, grounding workspace. | Knowledge sources and test retrieval already exist. |
| Channels Connect | Manage, add connection, disconnect, configure, provider marks and channel-specific cards. | WhatsApp, Instagram, Messenger and Webchat setup/status are present. Saved login details and verified readiness are separate. Telegram, two-way email and SMS are open Inbox transports. |
| Social Posts | Search, channel filter, grid/table, create, status tabs with counts. | Drafts, status counts, list, 30-day calendar, Facebook video and Instagram Reel scheduling exist locally. YouTube uploads and LinkedIn personal text posts use configuration-gated OAuth. Grid/table layouts, cloning, carousel and live provider acceptance remain open. |
| Campaigns Broadcast | Search, status, refresh, deploy entry, diagnostic report. | Audience/message/review, scheduling, attempts and reports exist. A quick status view can draw on the current data. |
| WhatsApp Flows | Search, category/status, refresh, Meta sync, templates, create form. | Forms, template library, editing and submission views exist. List-level submission display needs comparison. |
| Quick Replies | Search by shortcut and message, status, refresh, create. | Shortcut and sequence authoring, scope and usage counts exist. |
| Message Templates | Search and create. | Search, starter library, Meta approval and submission flows already exist. |
| Voice Live Monitor | Search, direction filter, refresh, active-call and supervisor panels. | Calling settings and logs exist. Live supervisor audio and campaign monitor remain open. |
| Call Logs | Search, direction/status/answering-machine filters, refresh, CSV. | Call history exists. Advanced outcome filters and export have not been confirmed equivalent. |
| Voice Campaigns | Search/status, refresh, create, diagnostic report, duplicate and delete controls. | Full voice campaign operating workflow is open. |
| AI Voice Bots | Search/status, refresh, create. | Call assistants and guarded voice preview exist. Full realtime voice bot/provider operation is open. |
| Stores | Shop input, connection status, connect, refresh, catalog sync and credential entry. | Shopify hub, webhook readiness and explicit imports exist. Keep separate connection, sync and health states. |
| Products | Store/inventory filters, table/grid, refresh, sync, details, remove. | Catalog product management is present. Continuous inventory sync and richer per-store operations are open. |
| Orders | Store/payment/fulfillment filters, sync, details and tracking. | Order/cart workflows exist. Check order filters and provider-data sync separately. |
| WhatsApp Catalog | Products/settings tabs, inventory filter, table/grid and bind Meta catalog. | Meta catalog binding and product management exist. Browse and send from a chat is open. |
| Ads Manager | Campaigns, ad sets and ads tabs. | Meta reporting, lead tools and campaign drafts exist. Full provider campaign lifecycle is open. |
| Ad Accounts | Search/status, connect, sync, default account and unlink controls. | Connected account/reporting flows exist. Compare account state and default-account behavior before proposing changes. |
| Ad Analytics | Chats/spend, clicks/reach, efficiency, attribution and performance views. | Ads reporting is present. Compare breakdowns and data quality independently from publishing. |
| Leads | Search, date window and Meta sync. | Meta lead tools and sync exist. Live provider data remains a separate acceptance check. |
| Contacts & CRM | Search, stage filter, import, add. | Contacts, import/export, filtering, merge and editing already exist. |
| Staff Directory | Search, status, add staff. | Agents and roles, teams, invitations and availability exist. Preserve role boundaries and compare card density only if useful. |
| Pipelines | Search, status/owner/priority, refresh and show/hide stats. | Board/list/reports, KPI cards and coloured stages exist. Explicit deal priority remains open. |
| Calendar Booking | Calendar, appointments, scheduling links and book. | Calendar and per-service/per-person links are present. The vendor advertises additional Zoom/Teams workflows. |
| API Keys | Search, generate/revoke, monthly usage and quota prompts. | Key usage, rate limits and number scoping exist. Generic IP allowlist and Plan monthly allowance remain open. |
| Webhooks | Search, add, test-ping entry, logs and delete. | Endpoint, delivery health, logs, retry and secret rotation exist. Compare test-send behavior in an authorized test account. |
| API Reference | cURL, Node.js, Python, PHP tabs and copy snippet. | All four code example tabs already exist. |
| API Logs | Search route, filter key/status and refresh. | Per-key request logs already exist. |
| My Subscription | Upgrade, cancel, edit billing, invoice filters, view/PDF/resend. | Billing, invoice PDF, verified checkout and plan changes exist. Invoice resend equivalence was not established. |
| Upgrade Subscription | Period and currency, plan benefit detail, comparison, selected plan, upgrade entry. | Current plans and configured cycles, capacity, checkout and totals exist. Keep useful feature presentation without changing prices. |
| Integrations | Open commerce, map/sync, disconnect and upgrade prompts. | Shopify, WooCommerce, Sheets, Google Calendar, HubSpot, Zoho and webhook integrations exist. Per-plan connector gating is open. |
| Workspace Settings | Profile, email/password, business size, currency, industry and account deletion entry. | Account and security settings exist. Deletion is a separate workflow that this audit did not execute. |
| Help Center | Categories, search and expandable questions. | Learn Hub, Docs and Support are present. |

More detail for the busiest screens. [WhatsOmni Inbox](https://whatsomni.ncodeslab.com/inbox) · [Channels](https://whatsomni.ncodeslab.com/channels) · [Comment editor](https://whatsomni.ncodeslab.com/comment-automations/create) · [Subscription](https://whatsomni.ncodeslab.com/billing/subscription) · [Nexa Flow Inbox](../apps/web/src/components/WhatsAppInbox.tsx) · [Nexa Flow Shopify guide](SHOPIFY_CONNECTOR.md)

## Super Admin screens

| Screen | WhatsOmni controls observed | Nexa Flow equivalent and open gap |
|---|---|---|
| Dashboard | Refresh, workspaces/MRR views, channel split and tenant shortcuts. | Platform metrics, account directories, payments and role-aware shortcuts exist. Compare channel-share telemetry. |
| Tenants | Search/status, create, manage, impersonate, delete entries. | Customer and White-label directories, workspace controls and guarded support access exist. |
| Users | Search, status/workspace filters, add. | Platform staff and customer/team role workflows exist. A comparable global user directory was not established. |
| Plans | Active/draft/archived, create, manage, deactivate/archive. Unsaved editor opened with detailed quotas and integration settings. | Configured pricing, number/seat/usage limits and customer checkout are present. See the entitlement gaps above. |
| Financials | Invoices, tax/rules, platform billing profile, search/filter, manual invoice entry. | SwiftUPI, checkout tax, invoices and finance permissions exist. Free-form manual invoice flow was not confirmed. |
| Currencies | Search/status, add/edit, primary currency and enablement controls. | Currency/rate settings exist. Currency-by-gateway plan pricing equivalence is open. |
| Channels | Meta config, connection modes, global switches and independent gateway settings. | Four global Inbox switches and Meta/number settings exist. Per-channel embedded/manual policy, additional gateways and full voice settings are open. |
| AI Providers | BYOK/central routing and provider/model switches. | Own keys, module allowlists, usage and workload settings exist. The workload settings' effect on live routing still needs implementation or proof. |
| Integrations | Configure and platform toggles for commerce, CRM, calendar and meetings. | Connector catalog exists. Salesforce, Zoom and Teams were not found in the current connector catalog. |
| Flow Templates | Search, category/trigger/status filters, refresh, create. | Shared chatbot starter create/edit/publish was restored and tested with role/revision checks. |
| Developer APIs | Global and endpoint controls, platform limits and usage/governance tabs. | Key-level limits and usage/logs exist. Platform module governance and monthly Plan allowance are open. |
| API Documentation | Endpoint/guide and category tabs, search, add category/article. | API reference and public CMS exist. Equivalent editable endpoint documentation workflow was not established. |
| Support Tickets | Status/priority/search and discussion entry. | Platform and partner support, read and reply workflows exist. |
| Analytics & Reports | Platform and AI telemetry tabs, date filters, refresh/export and growth/activity views. | Platform summaries and token/cost aggregates exist. Compare metrics and export scope separately. |
| Legal & Pages | Edit and preview public company, privacy, terms, security and SLA pages. | Public documents and CMS exist. No exact page-editor equivalence established. |
| Settings | Admin profile/password and financial defaults. | Profile/security, checkout tax and SMTP/Google/storage settings exist. |

The Admin comparison uses a fresh one-click demo sign-in. The visible customer and Super Admin menus provided no Partner or Reseller demo destination. [WhatsOmni Admin plans](https://whatsomni.ncodeslab.com/superadmin/plans) · [Channels](https://whatsomni.ncodeslab.com/superadmin/channels) · [Developer governance](https://whatsomni.ncodeslab.com/superadmin/developer-apis) · [Nexa Flow role navigation](../apps/web/src/lib/platformNavigation.ts)

## Icons, interaction and visual checks

| Purpose | Reference observation | Nexa Flow treatment to retain or review |
|---|---|---|
| Brand identification | Customer connection screen loads provider marks for WhatsApp, Instagram, Messenger, Telegram, Twilio, SMS, TikTok and LinkedIn. The public landing also identifies Email, Website Live Chat and Voice. Plan cards repeat the logos of included providers. | Use the existing provider marks for supported services and plain envelope, message, globe and phone symbols for generic capabilities. Keep the provider name in the accessible label. Avoid showing an unsupported connector as included. |
| Section and action icons | Small sidebar symbols indicate module type. Search, refresh, filter, create, row actions and table/grid controls are repeated by purpose. | Retain the current Nexa Flow Lucide family and logo assets. Pair unfamiliar actions with a label. Use a single chevron for dropdowns and a named control for every icon-only action. |
| Layout and states | Desktop groups navigation by module. Lists use a search/filter/primary-action row and distinct status badges. Plan cards group benefits by category. | Keep the current style and test light/dark hover, focus-visible, disabled and selected states, including the screenshot-reported contrast and repeated arrow cases. Keep keyboard and touch behavior consistent. |
| Read-only vs enabled | The current-plan action was disabled. The opened Comment to DM editor displayed a missing-channel message and a disabled deploy button. The public demo banner blocks changes. | Show unavailable states with an understandable reason. Market or sell a capability only when its access, server checks and provider path are ready. |

[WhatsOmni public provider marks](https://whatsomni.ncodeslab.com/#channels) · [Nexa Flow provider icons](../apps/web/src/components/marketing/v3/brandIcons.tsx) · [Nexa Flow connection controls](../apps/web/app/channels/page.tsx)

## Implementation priorities from the comparison

1. Add product/catalog/offer selection to the existing Inbox composer with conversation number, permission and send-window checks.
2. Add Comment to DM → run a published chatbot with duplicate-event handling and the same channel and workspace gates.
3. Extend Shopify paged import into ongoing product and inventory sync, including deletions, safe reconciliation and visible sync failures.
4. Separate plan feature entitlements from connector readiness and global availability. Apply editable limits on the server before exposing them as promises. Preserve current plans and prices.
5. Add missing channels and live Ads/voice workflows only as their individual connector and lifecycle checks are completed. Telegram and two-way email/SMS are distinct from sending a notification or campaign through those media.
