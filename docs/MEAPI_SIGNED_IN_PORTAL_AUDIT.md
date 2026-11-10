# MeAPI signed-in portal audit

The 10 November 2026 review opened all 23 destinations in the signed-in MeAPI owner portal and exercised the actions marked **Tried** below. The workspace showed one disconnected number. The Nexa Flow comparison uses local commit `9e37d82`, source inspection, and targeted tests. [MeAPI portal guide](https://meapi.in/learn/getting-started/panel-tour/)

**Tried** means a browser interaction produced the stated result. **Seen** means the control, state, or destination was visible. **Documented** means the official guide describes a behavior that the current session could not exercise. **Local** means Nexa Flow evidence came from its source or tests. Successful external sends, customer data writes, credential creation, payment, and Meta account changes require a controlled account. The production hold remains in effect. [Rollout gate](./WORKSPACE_ROLLOUT.md#production-hold-for-the-meapi-review)

## Portal header and sidebar footer

| Control | Evidence and result | Nexa Flow comparison |
| --- | --- | --- |
| Toggle Sidebar | **Tried.** Opens the drawer with the grouped portal routes and account footer. | Mobile menu exists. Desktop and mobile use the role-aware workspace navigation. |
| Search pages | **Tried.** Entering `reports` in the command palette and choosing Reports navigated to the report page. | Search dialog filters role-available pages and supports Ctrl or Command + K. |
| Business and number selector | **Tried.** The menu showed the current number, connection state and Add another number. Switching a connected number needs a second eligible number. | Number selection is available in Inbox and WhatsApp Settings. The general header has no shared number selector. |
| Add another number | **Seen** in the header menu. The equivalent Add number button in WhatsApp Numbers opened the method picker. | Add number lives in WhatsApp Settings. |
| Theme | **Tried.** Opens System, Light and Dark choices. Light was selected. The audit kept the preference. | Inbox has its own theme control. The shared workspace header exposes language and currency. |
| Ask MeAPI | **Tried.** Opens the assistant dialog, question input, existing ticket action and Close. Send was disabled while empty. | Ask Nexa Flow uses curated support guides. The reviewed entry is on Support rather than every header. |
| Help for this page | **Seen.** Reports linked to the Analytics & Reports guide. The Inbox and campaign pages showed their respective help destinations. | Shared workspace header has no route-specific help action. |
| Inbox shortcut | **Seen.** Header link targets Inbox. The Inbox destination opened during the page check. | Inbox is reachable from the sidebar and Home. |
| Account menu | **Tried.** Opens the nine entries below. | Workspace UserMenu is present. Check individual menu destinations against role access when aligning it. |
| Account & password | **Seen** in the menu. The Account destination separately opened. | Profile and security settings are available. |
| Subscription | **Seen** in the menu. The Subscription destination separately opened. | Workspace billing page is available. |
| Agents & roles | **Seen** in the menu. Agents, Roles and Activity opened on the destination. | Team management follows fixed workspace roles. |
| WhatsApp Numbers | **Seen** in the menu. The number management destination separately opened. | WhatsApp Settings is available. |
| Notifications | **Tried.** Opened per-device settings. This device showed notifications off. Delivery needs opt-in and an incoming test message. | Header bell opens an in-app feed. Per-device browser push acceptance is open. |
| Android app | **Seen** in the menu and at the bottom of the sidebar. | Mobile access is available through the mobile guide and browser Inbox. |
| Help & tutorials | **Seen** in the menu. | Support guides are available through Support. |
| Contact support | **Seen** in the menu. The ticket form opened from the Support destination. | Support page and ticket flow are available. Role and closed-ticket behavior differ. |
| Sign out | **Seen** in the menu and sidebar footer. Session termination was outside this audit. | Workspace UserMenu and Agent shell expose sign-out. |

The inspected desktop and narrow layouts had no shared page footer. The sidebar footer contained the account identity, Android app and Sign out. The audit covers the signed-in portal. [MeAPI portal guide](https://meapi.in/learn/getting-started/panel-tour/) · [Nexa Flow header](../apps/web/src/components/AppShell.tsx#L1574) · [Nexa Flow Agent shell](../apps/web/src/components/AgentShell.tsx#L127)

The follow-up opened the sidebar and navigated from it to Subscription. The header command palette showed Inbox, Agents & roles and Subscription. Theme showed System, Light and Dark. Ask MeAPI opened its assistant with Send disabled while empty. The account menu opened Notifications on this device, which showed notifications off. The business switcher offered Add another number.

## Subscription and add-ons

The signed-in owner screen showed the current plan, included capacity, and annual plan options of ₹3,999 for one number, ₹5,999 for five and ₹7,499 for ten, before GST. Its Paid add-ons section matched the public catalog. Each Contact us to add link pointed to support with a message naming that add-on. No request or payment was submitted. [Public pricing](https://meapi.in/) · [Subscription guide](https://meapi.in/learn/account/subscription/)

| MeAPI customer add-on | One-time price before GST | Scope |
| --- | ---: | --- |
| Business verification assistance | ₹2,000 | Help preparing and submitting a request to Meta |
| Extra WhatsApp number | ₹1,000 | One additional number |
| Extra Agent per account | ₹1,000 | One additional Agent seat |
| BlueTick verification | ₹30,000 | Separate MeAPI service |

MeAPI displays 18% GST on these prices. The first three are the requested Nexa Flow add-ons. Their request path belongs in account-owner Billing and Support. Partner add-on rates follow a separate schedule. [Partner add-ons](https://meapi.in/learn/partners/partner-add-ons/)

## Controls on the 23 destinations

| Destination | MeAPI controls and result | Nexa Flow finding |
| --- | --- | --- |
| Home | **Seen.** Setup checklist, Minimise, Hide checklist and the contextual dismiss card. Cards reflect the account setup and activity state. | Home recovers from status errors and reopens saved onboarding. The guided first-run tour and dismiss behavior need comparison. [Local rollout](./WORKSPACE_ROLLOUT.md) |
| Analytics | **Tried.** 7 days updated From and To. Export CSV became available after load. **Seen.** 30 days, 90 days, custom dates, message chart, Table, human response time, traffic heatmap. | Date-based reports and exports exist. Compare number-scoped totals, human-only response metrics, and heatmap against shared fixture data. [Reference](https://meapi.in/learn/campaigns/analytics-and-reports/) |
| Reports | **Tried.** Opened through header search. **Seen.** Sending activity and campaign-report empty states. | Campaign attempts and Inbox Reports CSV are local-tested. Compare campaign time series and report totals once the test account has data. [Reference](https://meapi.in/learn/campaigns/analytics-and-reports/) |
| Inbox | **Tried.** Opened the chat-list menu and saw Mark all as read disabled with no unread chats in the current view. **Seen.** Quick replies, search, Unread, Assigned, Unassigned, All, Open, Pending, Done and All statuses. **Documented.** Thread actions include reply, attachment, template, form, customer activity, pause bot, mark unread and scoped assignment. | Local tests cover unread, number scope, 24-hour gating and Agent assignment. Older history pagination, number allowlists, Pending status behavior and live multi-number delivery remain open. [Reference](https://meapi.in/learn/inbox/inbox-basics/) |
| Quick replies | **Tried.** Import opened a CSV dialog. Matching shortcuts can be replaced by explicit checkbox. Import is disabled before file selection. **Seen.** Export and New quick reply. | Saved replies can be picked in Inbox. Compare CSV round trips, multi-message shortcuts and number scoping. [Reference](https://meapi.in/learn/inbox/quick-replies/) |
| Orders | **Tried.** Shipped filter selected the empty state. Catalog opened the Meta catalog ID and profile visibility toggle. **Seen.** All, new, confirmed, packed, shipped, delivered and cancelled filters. | Orders and catalog exist. Compare inbound cart capture, permitted status changes and customer updates. [Reference](https://meapi.in/learn/commerce/catalog-and-orders/) |
| Sales pipeline | **Tried.** List and Reports tabs opened. **Seen.** Board, search, filters, tag input. Pipeline settings and New deal were disabled in the inspected state. | Nexa Flow has leads and stage actions. Test stage changes and reporting with a seeded pipeline and separate Agent scope. [Reference](https://meapi.in/learn/pipeline/pipeline-reports/) |
| Appointments | **Tried.** Week view, Block time dialog and New appointment dialog. Book was disabled without inputs. **Seen.** Day, Previous, Next, Today, Availability, free-slot actions. | Nexa Flow has appointment status management and a reminder worker. Verify availability, blackout windows, timezone and conflict handling against a controlled calendar. [Reference](https://meapi.in/learn/pipeline/appointments/) |
| Campaigns | **Tried.** Scheduled tab, New campaign, Schedule, Next, Filtered, Upload or paste and All contacts. Schedule showed a repeat toggle. Filtered opened conditions. CSV/Excel showed additional columns for variable mapping. Without a template, Next stayed in Message. **Seen.** Refresh, search, All, Active, Completed, Drafts, Retarget, Send now, Save draft and Review. | Fixed body values and phone-only CSV are narrower than per-recipient mapping. Local repeat supports a finite daily or weekly series. Draft-only scheduling permission and opt-out immediately before delivery need checks. [Campaign routes](../apps/api/src/routes/campaigns.routes.ts#L159) · [Reference](https://meapi.in/learn/campaigns/campaigns/) · [Repeat](https://meapi.in/learn/campaigns/scheduling-and-repeat/) |
| Templates | **Seen.** Library, Sync from Meta, New template, search, category and status filters. In this pass the Library click produced no confirmed destination. A prior signed-in builder check exercised library filtering and the composer before submission. | Nine local starters and filtered drafts exist. Sync reads one primary account page and does not request the rejection reason its mapper expects. Compare editable rejection recovery, WABA selection and separate draft versus submit permissions. [Prior builder evidence](./MEAPI_FEATURE_PARITY.md#builder-control-audit) · [Sync source](../apps/api/src/services/whatsappTemplateSync.service.ts#L47) · [Reference](https://meapi.in/learn/templates/template-basics/) |
| Contacts | **Tried.** Import CSV opened file selection and Cancel. **Seen.** Export, Add contact, search, opt-in and row actions. | CSV and consent controls exist. Compare import preview, duplicates, invalid rows, custom fields and replay with a controlled file. [Reference](https://meapi.in/learn/contacts/import-contacts/) |
| Automation | **Tried.** Hours & teams opened agent-team settings and empty state. **Seen.** Templates, New rule, New chatbot, All, Chatbots, Rules, Built-ins and Auto reminders. Prior draft checks exercised canvas wiring, save and simulation. | Reply-button branches, interactive simulation and version rollback are local-tested. Workspace rules can start before chatbot routing. Check competing replies, timed agent pause, per-number hours and loops spanning waits. [Inbound source](../apps/api/src/routes/whatsapp.routes.ts#L603) · [Reference](https://meapi.in/learn/automation/automation-overview/) |
| Auto reminders | **Tried.** Log, Reports and New reminder. The picker included appointment, payment, renewal, birthday, no-reply and abandoned-cart recipes. **Seen.** Status and reminder filters. | One-off scheduled flows, appointment reminders and drips cover subsets. Missing or unverified rule lifecycle includes quiet hours, test sends, execution logs, pause, per-contact snooze/cancel and stop on reply, payment or purchase. [Reference](https://meapi.in/learn/automation/auto-reminders/) |
| WhatsApp Flows | **Tried.** Import from Meta reported no active WhatsApp number. **Seen.** New form and local form cards. Prior draft checks exercised editor reorder and JSON. | Multi-screen forms, field mapping and signed response capture are local-tested. Meta import and dynamic endpoints remain open. Response handling can fail after the webhook acknowledgement. [Inbound source](../apps/api/src/routes/whatsapp.routes.ts#L344) · [Response capture](../apps/api/src/routes/whatsapp.routes.ts#L558) · [Reference](https://meapi.in/learn/whatsapp-flows/flow-editor/) |
| AI & Knowledge | **Tried.** AI providers, Knowledge bases, Bots & playground and Usage & limits tabs. **Seen.** Knowledge base entry. No live model request was made. | Tenant provider config can be saved and tested. The bot runtime uses process-level OpenAI or Anthropic keys. File and site ingestion, re-sync, and enforced per-chat cost limits remain open. [Runtime source](../apps/api/src/services/aiAgentRunner.service.ts#L71) · [Providers](https://meapi.in/learn/ai/ai-providers-and-keys/) · [Knowledge](https://meapi.in/learn/ai/knowledge-bases/) |
| Growth tools | **Tried.** Switched from Website chat widget to Click-to-chat link & QR. **Seen.** Message and optional opt-in inputs, Copy, Open link and Download PNG. Widget settings include name, greeting, button text, colour and optional consent. | Growth links, widget and QR exist. Check generated consent behavior and website integration with a sandbox page. [Reference](https://meapi.in/learn/growth/growth-tools/) |
| Integrations | **Seen.** Shopify, WooCommerce, Google Sheets and Incoming webhook cards with individual Connect buttons. | See connector-level checks below. [Reference](https://meapi.in/learn/integrations/) |
| Developer | **Tried.** Webhooks and API reference tabs. Add webhook was disabled with empty URL. **Seen.** API keys, Name, scope selector, Create key disabled, event selection, Delivery log, reference link and Copy. | Tenant keys, logs and rate limits exist. Per-key sender restrictions, message status and message endpoints are narrower. Outbound destinations need server-side network validation. [Webhook route](../apps/api/src/routes/webhooks.routes.ts#L41) · [API reference](https://meapi.in/docs/) · [Webhook guide](https://meapi.in/learn/developer/outgoing-webhooks/) |
| WhatsApp Numbers | **Tried.** Grid/List, Add number, card menu and Health check dialog. **Seen.** Sort, Refresh from Meta, Load details, Open, Templates, Inbox, Profile, Settings, Open in WhatsApp Manager and Reconnect. The detailed controls are listed below. | Primary Embedded Signup and same-number reconnect exist. Secondary reconnect, Coexistence, migration and more of the per-number settings are open. [Reference](https://meapi.in/learn/connect/manage-numbers/) |
| Agents & roles | **Tried.** Roles, Activity and Add agent dialog. **Seen.** Name, Email, Password, Role, WhatsApp numbers, Create, Cancel, New role and Activity empty state. | Fixed roles and Agent assignment work locally. Per-number allowlists, custom permissions, masking and session controls differ. [Reference](https://meapi.in/learn/inbox/roles-and-permissions/) |
| Subscription | **Seen.** Current plan, renewal, downgrade and upgrade choices, coupon, entitlement comparison and UPI payment entry. | Plan change records a review request. Durable pending-request deduplication, checkout activation and expired billing-only recovery remain open. [Billing source](../apps/api/src/routes/billing.routes.ts#L138) · [Reference](https://meapi.in/learn/account/subscription/) |
| Account | **Seen.** Profile fields and Save disabled in the inspected state. Current password, New password, Show password, Confirm password and Change password were visible. | Account security settings exist. Password and recovery changes require a dedicated test login. [Reference](https://meapi.in/learn/account/account-security/) |
| Support | **Tried.** New ticket opened the support form with Subject and Cancel. **Seen.** Header assistant entry and ticket link. | Closed tickets hide reply in the UI, while the customer API can reopen one. Agent and Team Lead access also differ between the page and API. [Reply source](../apps/api/src/services/supportTicket.service.ts#L240) · [Reference](https://meapi.in/learn/account/support/) |

## Follow-up on individual controls

These checks use the same signed-in owner session with a disconnected number. The campaign and template inputs were discarded without saving.

| Control | Result in MeAPI |
| --- | --- |
| Campaigns → Refresh, All, Active, Scheduled, Completed, Drafts | Clicked Refresh, then selected every tab and verified the selected state. All returned to the empty campaign list. Refresh showed no separate success confirmation. |
| Campaigns → Search | Entered and cleared a test query. The campaign list had no records to verify a positive match. |
| New campaign → Next with a blank name | Stayed on Details and showed “Give the campaign a name”. |
| Campaign Details → Schedule → Repeat this campaign | Enabled and disabled Repeat. Enabling it revealed an interval, unit, time zone and end controls. Last date was disabled while the series was set to keep repeating. |
| Campaign Details → Send now | Selected Send now and proceeded to Audience without creating a campaign. |
| Campaign Audience → All contacts, Filtered, Upload or paste, Retarget | Verified all four selected states. Filtered opened a condition selector. Upload or paste opened file and number inputs. Retarget opened two selectors. No file was uploaded and no recipients were added. |
| Campaign Message, Review, Save draft and send | Message opened its template picker. The earlier Next check stopped there because no template was available. Back to campaigns returned to the list. Review and final actions remain unverified. |
| Templates → Library and Back to templates | Library opened the signed-in template gallery. Back to templates returned to the list. This resolves the unconfirmed Library click in the initial pass. |
| Library → Search and Format | A synthetic query returned “No templates match”. Searching for Appointment reminder showed matching cards. Applying Carousel to that query returned no matches. The format menu offered Text, Image / video / file, With buttons and Carousel. |
| Library → Template card and Close | Appointment reminder opened a preview with Confirm and Reschedule. Close returned to the gallery. Use this template was visible and would begin draft creation. |
| Templates → New template | Opened the editor with name, language, category and format controls. Continue was disabled with a blank name. |
| Templates → Sync from Meta and row actions | Sync was visible. The list had no templates, so row edit, performance, translation, deletion and cross-number copy could not be exercised in this state. |
| Automation → Chatbots, Rules, Built-ins, Templates | Chatbots showed one existing draft. Rules showed an empty state. Built-ins showed first-message, outside-hours and drip sections. Templates showed a Classic starter chatbots entry. |
| Automation → New rule and Cancel | New rule opened a Name field, Create and open and Cancel. Cancel returned to the list without creating a rule. |
| Automation → Auto reminders → Log → Status and Rule | Auto reminders opened its own page. Log offered Scheduled, Sent, Delivered, Read, Replied, Failed, Skipped and Cancelled. Selecting Failed showed an empty table. Rule offered All reminders because there were no configured rules. |
| Auto reminders → Settings and Close | Settings opened a dialog with quiet hours, Test mode and Save. Close dismissed it without changing any setting. |
| Integrations → Shopify, WooCommerce, Google Sheets and Incoming webhook → Connect | Each opened a named dialog with a Name field, number selector, Cancel and a final Connect action. Shopify's number selector listed the current account number. Cancel closed each dialog without connecting. |
| WhatsApp Flows → New form and Cancel | Opened a chooser with a blank form and nine starter cards. Selecting Appointment booking prefilled the title and indicated two screens and five questions. Cancel returned to the list. |
| Existing QA form → Screen 2, JSON, Settings, Responses and Build | Clicking the draft opened its editor. Screen 2 changed the title and preview to Pick a time. All four tabs switched. Settings exposed the Dynamic data endpoint switch. Save, Sync to Meta and Publish were visible. Their effects were outside this read-only pass. |

## WhatsApp number controls

| Control | Result and next evidence |
| --- | --- |
| Add number | **Tried.** Opens Add a number with three paths and Back to WhatsApp Numbers. Back returned to the list. |
| Connect a new number | **Seen.** Cloud-only option. Meta business, SMS or voice verification and customer billing need a pilot. |
| Existing WhatsApp Business app | **Seen.** The option described QR connection and history import. Verify the actual app and history consent separately. |
| Advanced access token | **Seen.** Manual path. No credentials were entered. |
| Grid view and List view | **Tried.** Changed card layout and restored Grid. |
| Sort | **Seen.** Default, name, number, quality and status. A multi-number fixture is needed to verify ordering. |
| Refresh from Meta | **Seen.** Bulk provider refresh. Provider response is open. |
| More | **Tried.** Opened the card menu and exposed availability by connection state. |
| Open and Open this number | **Seen.** Dedicated number detail entries. A successful detail load was outside this check. |
| Templates | **Seen.** Number-card shortcut. Confirm the selected WABA with a second connected number. |
| Inbox | **Seen.** Number-card shortcut. Test selected number and Agent permissions with seeded chats. |
| Profile | **Seen.** Business profile action. Provider writes need a test number. |
| Settings | **Seen.** Number settings action. Confirm persistence in a test workspace. |
| Load details | **Seen.** Provider detail action. Verify data and failure states after connection. |
| Health check | **Tried.** Opens the health dialog. No healthy provider response was established. Nexa Flow currently reads phone-code verification as one health field. |
| Business verification status | **Seen.** Distinct action from health and phone verification. Nexa Flow does not yet expose the separate business state. |
| Two-step verification (PIN) | **Seen disabled.** Verify with an eligible connected test number. |
| Blue ticks and typing | **Seen.** Number-level setting. Verify the actual provider behavior before rollout. |
| Upload the Flows encryption key | **Seen disabled.** Requires an eligible connection and a test key for dynamic Forms. |
| Conversions API dataset | **Seen disabled.** Requires an eligible connection and test dataset. |
| Rename | **Seen.** Local label action. Saving a real account name was outside the audit. |
| Make default | **Seen.** Verify sender, number scope and billing after selecting a default in a test account. |
| Reconnect | **Seen** on the card and menu. Verify the original business, phone and billing survive a controlled reconnect. |
| Move to another provider | **Seen.** Source and destination access are prerequisites. Check retained history, delivery and billing before removing old access. |
| Open in WhatsApp Manager | **Seen.** External link. No billing changes were made. |

The current card was disconnected, so it cannot establish the connected-state Disconnect controls or successful Meta changes. Nexa Flow’s Super Admin Resend OTP in the manual migration tracker records a timestamp without issuing a Meta request. [Nexa Flow migration tracker](../apps/api/src/services/numberMigration.service.ts#L287) · [Number controls](https://meapi.in/learn/connect/manage-numbers/) · [Reconnect](https://meapi.in/learn/connect/reconnect-number/) · [Coexistence](https://meapi.in/learn/connect/coexistence/) · [Move and disconnect](https://meapi.in/learn/connect/disconnect-or-move/)

## Connector and delivery checks

| Control family | Nexa Flow evidence and gap |
| --- | --- |
| Shopify Connect, mapping, activity and sync | Standalone OAuth and signed create/paid callbacks are implemented. Order events deduplicate and retry. Fulfillment, delayed cart reminders cancelled by purchase, template mapping and actual order pull remain open. [Reference](https://meapi.in/learn/integrations/shopify/) |
| WooCommerce Connect and order delivery | Signed callbacks update contact tags. Processing errors are acknowledged as HTTP 200. Tagging one contact does not provide per-order idempotency or repeated-order delivery. [Reference](https://meapi.in/learn/integrations/woocommerce/) |
| Google Sheets Connect and row delivery | Browser-bound OAuth and contact import/export exist. Row-triggered sends, template column mapping, per-row deduplication and status writeback remain open. [Reference](https://meapi.in/learn/integrations/google-sheets/) |
| Incoming webhook Connect | Scoped inbound flow trigger deduplicates by event ID. Direct template action lacks equivalent connector sender selection, event deduplication, pause and rotation. [Reference](https://meapi.in/learn/integrations/incoming-webhooks/) |
| API key Create, scope and revoke | Nexa Flow hashes keys, shows them once and supports expiry and revocation. Verify per-key sender and endpoint constraints before offering MeAPI-equivalent controls. [Reference](https://meapi.in/docs/) |
| Outgoing webhook Add, test, delivery log and retry | Nexa Flow accepts a syntactically valid URL and delivers with fetch's default redirect handling. The sender does not establish that the destination is public. Treat this as a release blocker from source review. Missing controls include initial success log, stable delivery identifier, explicit test, secret rotation and manual retry. [Create route](../apps/api/src/routes/webhooks.routes.ts#L41) · [Sender](../apps/api/src/services/webhook.service.ts#L48) · [Reference](https://meapi.in/learn/developer/outgoing-webhooks/) |
| Payment link in Inbox | Nexa Flow has scoped APIs and verified reconciliation. Link creation runs before chat eligibility validation, so a rejected send can leave an unpaid order and link. A repeated request can create another. Signed merchant callbacks and status branches need a pilot. [Payment source](../apps/api/src/services/paymentInChat.service.ts#L132) · [Reference](https://meapi.in/learn/commerce/payment-links/) |

Targeted Nexa Flow checks passed for 135 integration, Forms and developer cases and 49 account, team and support cases. These counts refer to separate test selections. The owner session establishes what the listed controls displayed and the results marked Tried. A connected Meta test number and second number, an Agent test login, disposable customer data and controlled connector accounts are needed to verify the remaining provider and role effects. Deployment is held under the user’s acceptance condition. [Rollout gate](./WORKSPACE_ROLLOUT.md#production-hold-for-the-meapi-review)

## Local fixes after the portal review

| Finding | Fix and boundary |
| --- | --- |
| Outbound webhook destinations | New and edited URLs must use public HTTPS. Initial delivery and every retry revalidate and use the verified addresses for the socket. Existing unsafe URLs fail before delivery. Redirects fail without a second request. [Validation](../apps/api/src/lib/ssrfGuard.ts) · [Delivery](../apps/api/src/services/webhook.service.ts) |
| Form acknowledgement and replay | The signed webhook confirms the original tenant, recipient and receiving number and saves the response before reporting success. A failed write returns 503. An identical callback can save the Form even if the Inbox message already exists. Inbox effects and response writes deduplicate. Notifications and chatbot follow-up are best effort after acknowledgement. [Webhook route](../apps/api/src/routes/whatsapp.routes.ts) · [Form persistence](../apps/api/src/services/whatsappFormResponse.service.ts) |
| Campaign permission and recipient eligibility | Scheduling requires send permission for broadcast, A/B and retarget creation. Initial and retry sends recheck the recipient on the primary database immediately before the provider call. An ineligible recipient is skipped without a new send or debit. [Campaign routes](../apps/api/src/routes/campaigns.routes.ts) · [Campaign worker](../apps/api/src/services/campaign.service.ts) |
| Support | The customer reply transaction rejects closed tickets before appending a message. The customer page follows the API role boundary. [Reply service](../apps/api/src/services/supportTicket.service.ts#L240) · [Customer page](../apps/web/app/dashboard/support/page.tsx#L70) |
| WooCommerce acknowledgement | A successful response confirms the contact update and persisted tag-trigger runs. A processing failure returns 503. Replays do not enqueue another run for an existing tag. Per-order automation remains separate from the existing contact tag trigger. [Webhook route](../apps/api/src/routes/integration-events.routes.ts#L89) · [WooCommerce webhook guide](https://woocommerce.com/document/webhooks/) |
| Meta template list | Sync follows the returned cursor on the configured WABA and collects all pages before applying updates. A failed page or repeated cursor leaves existing templates untouched. Additional rejection detail still needs verified Meta field support. [Sync service](../apps/api/src/services/whatsappTemplateSync.service.ts) · [Meta pagination reference](https://www.postman.com/meta/whatsapp-business-platform/collection/wlk6lh4/whatsapp-cloud-api) |
| Chat assignment | Owners and Team Leads can select an active team member or unassign from Contact details. The assignment API sends a tenant-only refresh signal without chat or Agent identifiers. Two connected Agent browser sessions against local PostgreSQL and Redis verified automatic handoff and rejection of foreign-account assignments. [Inbox control](../apps/web/src/components/InboxAssignment.tsx) · [Conversation API](../apps/api/src/routes/conversations.routes.ts) |
| Chatbot sender | Conversation-bound automatic replies resolve the chat’s WhatsApp number and skip unavailable or foreign senders. Templates and waiting reply buttons still use the primary account. Local fixtures verify routing and billing calls. Delivery through Meta needs a connected test number. [Sender resolution](../apps/api/src/services/chatbotSender.service.ts) |
| Chatbot outbound requests | Visual webhook and API-controlled message steps verify public addresses and connect using only those addresses. They reject redirects and read up to 1 MiB. Loopback fixtures verify request behavior. [Flow transport](../apps/api/src/services/flow/flowHttp.ts) |
| Settings | Customer Settings and integration entry points follow role permissions. WhatsApp, SMTP, Google and AI Routing configuration require a successful load before accepting writes. Chrome verified failed loads and retries with fixture APIs. |
| Paid add-ons | Public Pricing and account-owner Billing read the same configured one-time catalog. Billing opens a Support draft for the selected add-on. Submitting the draft requests a review. Support confirms availability and the amount before payment. [Pricing API](../apps/api/src/routes/pricing.routes.ts) |

The latest local verification passed 2,704 API and shared tests, API and web type checking, the production web build and 109 Chrome checks. The credential-dependent browser login check was skipped. Earlier disposable PostgreSQL and signed HTTP fixtures verified Form replay, campaign opt-out, closed Support tickets and WooCommerce rollback and replay.

The portal report still requires a controlled connected workspace to verify MeAPI actions that send, save, create credentials, change roles or modify Meta state. Live provider acceptance and staging remain release gates.
