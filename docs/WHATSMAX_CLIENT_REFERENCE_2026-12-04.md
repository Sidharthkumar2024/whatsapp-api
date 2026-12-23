# WhatsMax Client reference — 4 December 2026

## Latest coverage after the authorized UI continuation

The first isolated session's **25 distinct page renders** remain recorded
below. A later, newly authenticated isolated Client session completed the
**remaining 23 distinct routes**: 22 sidebar pages and the Profile shortcut.
Thus all **47 discovered sidebar routes plus Profile (48 routes total)** have
page-render/control inventories across two sessions. This is not a single
regression run, exhaustive coverage of every subpage/button, or a provider
acceptance result. The first session's browser-service failure is historical;
none of those 23 known routes remains unopened after this continuation.

The new session used the demo's own one-click Client sign-in. No mutation,
provider, payment, token creation/reveal or invitation was submitted. The
session was closed successfully after the read-only pass. See the appended
continuation table and [sanitized page receipts](../outputs/whatsmax-reference-2026-12-04/client-continuation.json).

## First-session record — 25 pages

## Scope and evidence boundary

An isolated Firecrawl browser reused the already authenticated user-supplied
Client demo session at [WhatsMax](https://whatsmax-demo.spagreen.net/app).
The inherited session rendered the Client dashboard; this audit did not inject
an authentication token or access the user's Safari or Nexa Flow preview.
Twenty-five distinct page routes rendered their titles and control inventories.
Navigation expansion exposed 47 sidebar menu routes plus a Profile shortcut.

This is a **partial read-only reference inventory**, not full screen/button
acceptance or provider verification. Visible enabled buttons are affordances;
their write outcomes, backend durability, permissions and provider grants were
not exercised. No Save, Connect, Sync, Enable, Test provider, Send, Publish,
Delete, Invite, payment or checkout action was intentionally invoked. No
conversation was opened or marked read. One widget editor was inspected and
cancelled without saving. No contact/message contents, credentials, cookie
state or private live-session URLs are retained here.

## Important distinctions

- **Chat Widget is click-to-chat WhatsApp.** Its visible introduction explicitly
  describes adding a WhatsApp click-to-chat button to a website. This is not
  evidence of a native browser chat transport feeding a Web chat channel in
  the shared Inbox. Nexa Flow's native Website Live Chat should be compared
  separately rather than replaced with this widget.
- **Publishing and automatic replies are separate surfaces.** Social Composer
  has title, content, media and an optional schedule; Auto Replies is a
  separate WhatsApp page. The observed controls do not establish YouTube,
  LinkedIn or Telegram automatic-reply workflows.
- **Channel filters are not connection proof.** Inbox offers Telegram and
  WeChat filters. Channel Setup offers connection controls for these platforms,
  but neither a real connection nor a received/sent receipt was verified.
- **Calling settings are not real call acceptance.** The Calls history showed
  an empty state and Enable calling was disabled on the separate WhatsApp
  Calling settings screen. No sync, permission request or call was attempted.
- **Commerce integration choices extend to BigCommerce.** Stores shows
  Shopify, WooCommerce and BigCommerce choices, with credential fields and
  Connect & test. This establishes configuration UI only.

## Pages opened and controls observed

Every route below is under `https://whatsmax-demo.spagreen.net`. "Observed"
means rendered control labels/states unless an actual safe interaction is
explicitly stated. Record-level personal data and marketing contents are omitted.

| Page and source | Observed controls and sections | What was exercised / limitation |
| --- | --- | --- |
| [Dashboard](https://whatsmax-demo.spagreen.net/app) | Activity date ranges; Inbox, AI, Automation, Social and Campaign report links; account shortcuts; workspace menu; expandable sidebar groups. | Read dashboard; expanded each of the eight initially collapsed sidebar groups and collected its route labels. No workspace change. |
| [Inbox](https://whatsmax-demo.spagreen.net/app/inbox) | Conversation search; All, Mine, Unassigned, Resolved, Snoozed; channel/account/tag filters; New Conversation, Notification sounds, Refresh. Channels include WhatsApp, WhatsApp QR, Instagram, Messenger, Telegram, WeChat, SMS and Email. | List only; no conversation/message opened, sound preference changed or send performed. |
| [Channel Setup](https://whatsmax-demo.spagreen.net/app/inbox/setup) | WhatsApp QR, Telegram, WeChat, WhatsApp, Instagram, Messenger controls; Re-register webhook with Meta, Sync from Meta, Connect Telegram, Connect WeChat, Link another number; three selectors. | Read only; no connection, registration, webhook or sync action. |
| [Chat Widget](https://whatsmax-demo.spagreen.net/app/whatsapp/widget) | New widget, Edit widget, Delete widget, Copy snippet, View embed script. Editor tabs: General, Working hours, Domains. General editor includes widget name, phone, agent/header name, greeting, initial message and placement. | Existing editor was observed, then Cancel closed it; no changes saved, snippet copied or embed script opened. It is explicitly a WhatsApp click-to-chat widget. |
| [Automations](https://whatsmax-demo.spagreen.net/app/automations) | Generate with AI and New Automation. | Listing rendered. Builder, trigger types, rule execution, channel support and AI generation were not exercised. |
| [Social Post Composer](https://whatsmax-demo.spagreen.net/app/social/composer) | Account selection; optional Title; Post Content; Media/Add media; optional date/time schedule and timezone. Generate and Publish Now were disabled in the initial empty form. | No account selected, upload, generation, scheduling or publication. Exact per-platform validation remains unverified. |
| [Social Posts](https://whatsmax-demo.spagreen.net/app/social/posts) | AI Plan, Details; Publish Now/Cancel Schedule on eligible rows; filters; Previous/Next pagination. | Listing only; no row action or cancellation. |
| [Social Calendar](https://whatsmax-demo.spagreen.net/app/social/calendar) | Calendar day buttons and three selectors. | Calendar rendered; date selection and scheduled-post effects not exercised. |
| [Social Accounts](https://whatsmax-demo.spagreen.net/app/social/accounts) | Reconnect/Add another, Add another account and Manual setup controls across account cards. | No OAuth, manual credential entry or disconnection. Platform-specific publishing/DM grants are not established by account cards. |
| [Calls](https://whatsmax-demo.spagreen.net/app/calls) | No calls yet; phone search, Direction, Status, Answered by, Agent, From/To date filters; Search. | Empty history rendered; no real call or recording. |
| [WhatsApp Calling](https://whatsmax-demo.spagreen.net/app/whatsapp/calling) | Sync from WhatsApp; disabled Enable calling; Call button, callback permission, Call hours/timezone, Who answers, ring duration, missed-call message, Recording and Save. | Read only; no consent/recording/settings change, sync or call. |
| [WhatsApp Auto Replies](https://whatsmax-demo.spagreen.net/app/whatsapp/auto-replies) | Add rule; per-rule Enable/Disable, Edit and Delete. | Rule list only. Trigger matching, priority, replay/STOP/handoff behavior and non-WhatsApp autoreplies remain unverified. |
| [AI Chatbots](https://whatsmax-demo.spagreen.net/app/ai/chatbots) | New Chatbot; Chatbots, Tools & integrations, Unanswered questions; Test/Configure/Delete; per-connected-account chatbot assignment selectors. | Read only; no assignment change, test prompt, generation or deletion. |
| [Knowledge Bases](https://whatsmax-demo.spagreen.net/app/ai/knowledge-bases) | New Knowledge Base; existing knowledge-base card; Delete. | No upload, crawl, embedding, mutation or retrieval test. |
| [AI Providers](https://whatsmax-demo.spagreen.net/app/ai/providers) | OpenAI, Anthropic, Gemini and OpenAI-compatible sections; masked API-key controls, model/enabled fields; compatible Base URL, embedding and speech-to-text model fields; Save/Setup Guide. | No key revealed or changed, provider enabled or request made. |
| [Commerce Orders](https://whatsmax-demo.spagreen.net/app/ecommerce/orders) | Order/customer search and two selectors; order, customer, total, payment, fulfillment and date columns; Previous/Next. | List only; no fulfillment, refund, stock or payment effects. |
| [Products & Inventory](https://whatsmax-demo.spagreen.net/app/ecommerce/products) | Name/SKU search; store selector; Low stock only; product, SKU, price and stock columns. | Read only; no sync, inventory or price update. |
| [Commerce Stores](https://whatsmax-demo.spagreen.net/app/ecommerce/stores) | Existing store Test/Sync/Disconnect; Shopify, WooCommerce and BigCommerce tabs; Store name/domain/token/optional webhook-secret fields; initially disabled Connect & test. | Configuration UI only; no credential reveal, provider request or store mutation. |
| [WhatsApp Templates](https://whatsmax-demo.spagreen.net/app/whatsapp/templates) | Sync from Meta, phone filter, search, category selector; All/Approved/Pending/Rejected/Paused; per-row Delete. | Read only; no sync, submission, deletion or template send. |
| [Contacts](https://whatsmax-demo.spagreen.net/app/contacts) | Search name/phone/email, selector, Add Contact, select-all/row selection and pagination; tags/opt-ins/added columns. | List only; no contact opened, selected, exported or changed. |
| [Segments](https://whatsmax-demo.spagreen.net/app/segments) | New Segment; name/type/contact-count table. | No segment saved or audience enrollment. |
| [Number Checker](https://whatsmax-demo.spagreen.net/app/contacts/number-checker) | Paste, Upload CSV, Segment, Tag, All contacts; Check with selector, recent-check checkbox, Start check; job status/progress/result columns. | No phone checks, uploads or jobs started. |
| [Campaigns](https://whatsmax-demo.spagreen.net/app/campaigns) | Channel/status selectors; campaign, channel, status, recipients, delivery and schedule table columns. | List only; no campaign created, paused or sent. |
| [SMS Gateways](https://whatsmax-demo.spagreen.net/app/sms-gateways) | Fifteen provider sections with Save and Setup guide; provider credential fields, sender and default-gateway choices. | Providers displayed: Twilio, Vonage/Nexmo, MessageBird, Plivo, Telnyx, Infobip, ClickSend, SMSBD, REVE SMS, BulkSMS BD, SMS.BD, MimSMS, Fast2SMS, MSG91 and Amazon SNS. No connection test, key disclosure, save or send. |
| [Email Server](https://whatsmax-demo.spagreen.net/app/email-server) | SMTP host/port/encryption/user/password/from/enabled settings; IMAP mailbox fields; Gmail/Workspace, Microsoft 365/Outlook, Zoho and Yahoo presets; Update configuration/Remove; initially disabled Save mailbox, Test connection and Send test. | No stored secret read, preset selection, save, mailbox test or email send. |

The table links point directly to the WhatsMax demo, not the Nexa Flow
localhost. No full screenshot or raw DOM archive
containing sample customer content was retained.

## First-session routes not accepted then — subsequently opened below

The following sidebar routes were exposed by expansion but did not receive a
completed page-render/control receipt before the first isolated browser
service failed. They were all opened in the later authorized continuation:

- Leads: `/app/leads`, `/app/leads/pipeline`.
- Reports: `/app/reports/inbox`, `/app/reports/campaigns`,
  `/app/reports/automations`, `/app/reports/ai`, `/app/reports/social`,
  `/app/reports/calls`.
- Support: `/app/support`.
- Billing: `/app/subscription`, `/app/billing`, `/app/wallet`, `/app/pricing`.
- Developer: `/app/api-tokens`, `/app/webhooks`, `/app/api-docs`, `/app/media`.
- Account: `/app/onboarding`, `/app/workspaces`, `/app/settings`, `/app/team`,
  `/app/audit-log`.
- Additional Profile shortcut: `/app/profile`.

Some earlier inspection requests timed out after navigation. Their partial
actions are not counted as accepted evidence. Later the cloud browser returned
a 502 execution failure; an independent current-URL/title read in that same
session also failed. No successful render from that last batch is inferred.
At that point all 47 menu screens and the 23 remaining routes including Profile
could not be reported as opened. The continuation below establishes those
later page opens; every button and provider workflow still cannot be called
tested.

## Continuation — the remaining 23 page renders

All links in this table point to the WhatsMax reference demo. Tables and field
labels were inspected without retaining record contents, token values, contact
details or financial transaction data. The listed controls are observed UI
affordances, not successful real-world effect tests.

| Page and source | Newly observed sections and controls | Actual safe interaction / limit |
| --- | --- | --- |
| [Lead Scraper](https://whatsmax-demo.spagreen.net/app/leads) | New Search, lead search, select-all/row selection, pagination; business/phone/category/rating/city/score columns. | No scrape job, export, row selection or contact conversion. |
| [Lead Pipeline](https://whatsmax-demo.spagreen.net/app/leads/pipeline) | New, Contacted, Qualified, Proposal sent, Won and Lost stages; Table view, Scoring, Rescore, New stage, Hot/Warm/Cold/Due filters, stage edit and drag affordances. | No lead opened/moved, stage saved or rescore triggered. |
| [Inbox & Agents report](https://whatsmax-demo.spagreen.net/app/reports/inbox) | From/To dates, Apply, 7d/30d/90d presets. | 7d and 30d clicked; date inputs changed to the corresponding ranges. Returned to 30d. Data calculation/permissions not independently tested. |
| [Campaign report](https://whatsmax-demo.spagreen.net/app/reports/campaigns) | Campaign/status/recipients/sent/failed/delivered table. | Read only; no campaign delivery request. |
| [Automation report](https://whatsmax-demo.spagreen.net/app/reports/automations) | From/To dates, Apply, 7d/30d/90d. | Initial render only; no automation triggered. |
| [AI Usage report](https://whatsmax-demo.spagreen.net/app/reports/ai) | From/To dates, Apply, 7d/30d/90d. | No provider call or usage/billing reconciliation. |
| [Social report](https://whatsmax-demo.spagreen.net/app/reports/social) | Refresh insights, date range/presets; title/networks/status/scheduled/published columns. | Refresh insights was not clicked because it may contact a provider. |
| [Calls report](https://whatsmax-demo.spagreen.net/app/reports/calls) | From/To dates, Apply, 7d/30d/90d. | No real call/recording or reporting computation test. |
| [Support](https://whatsmax-demo.spagreen.net/app/support) | Ticket/priority/status/replies/updated listing. | No ticket or message submitted; ticket details not exhaustively opened. |
| [Subscription](https://whatsmax-demo.spagreen.net/app/subscription) | Current plan, Plan usage, Billing History, Change Plan, Cancel subscription. | No plan change/cancellation, quote or payment. |
| [Billing](https://whatsmax-demo.spagreen.net/app/billing) | Date/amount/plan/status/invoice history. | Read only; no invoice or payment action. |
| [Wallet](https://whatsmax-demo.spagreen.net/app/wallet) | No transactions yet; Top up, Type/Usage and date filters. | No top-up or financial transaction. This does not change Nexa Flow's direct-Meta customer billing model. |
| [Pricing](https://whatsmax-demo.spagreen.net/app/pricing) | Free, Starter, Pro and Business cards; Monthly/Yearly display controls; Get Started disabled. | Yearly and Monthly controls clicked, returning to Monthly. No checkout; price computation/change was not independently asserted. No feature-selected quote flow was established. |
| [API Tokens](https://whatsmax-demo.spagreen.net/app/api-tokens) | Token list with scopes/use/expiry/created columns and View Docs; Create API Token dialog has a name, default Full access choice and optional expiry. | Blank creation dialog opened and cancelled while submit was disabled. No token created, copied, revealed or revoked. |
| [Webhooks](https://whatsmax-demo.spagreen.net/app/webhooks) | Add Endpoint; per-endpoint Send test, Rotate secret, View deliveries, Edit/Delete. New endpoint form has URL, name, event checkboxes and enabled switch. | Blank creation dialog opened and cancelled; submit remained disabled. No endpoint, delivery test, secret rotation or setting change. |
| [Authenticated API Docs](https://whatsmax-demo.spagreen.net/app/api-docs) | REST API documentation with scopes, webhook events and endpoint summaries. | Read documentation content only; no example request was executed. This in-app document works despite the separate external documentation host being paused. |
| [Media Library](https://whatsmax-demo.spagreen.net/app/media) | Upload File and file input. | No upload or download. Existing assets/submenus not exhaustively exercised. |
| [Getting Started](https://whatsmax-demo.spagreen.net/app/onboarding) | Getting Started page rendered; initial disabled action observed. | Checklist completion and external setup not attempted. |
| [Workspaces](https://whatsmax-demo.spagreen.net/app/workspaces) | Workspace name field; Current and Create workspace disabled in the observed state. | No workspace creation or switching. |
| [Settings](https://whatsmax-demo.spagreen.net/app/settings) | Language/currency/timezone, workspace/default language/currency, organization contact fields, weekly digest and Save settings. | No field, preference or subscription changed. |
| [Team](https://whatsmax-demo.spagreen.net/app/team) | Member/role/status listing; Add member, Invite by email; per-row Edit/Remove. Add form has name/email/password confirmation/role/status. Invite form has email and role. | Both creation/invitation dialogs opened and cancelled empty. Invitation submit was disabled. No member, invitation, password or access change. |
| [Audit Log](https://whatsmax-demo.spagreen.net/app/audit-log) | Action/User filters, Filter, pagination; action/resource/user/details/IP/date columns. | No sensitive row details retained; filter accuracy and pagination not exhaustively exercised. |
| [Profile](https://whatsmax-demo.spagreen.net/app/profile) | Profile/Password/Security/Sessions/Account tabs; photo/name/email/language/timezone and Save. Security offers Enable 2FA; Account offers Delete my account. | Security, Sessions and Account tabs opened and returned to Profile. Password, 2FA, deletion, session revocation and saved settings were not invoked. |

## Authenticated API documentation findings

The in-app document describes 14 named API scopes across contacts,
campaigns, messages/conversations, webhooks, AI, automations, social, analytics,
wallet and mobile access. It describes contact/segment CRUD, campaign draft and
launch/pause, message sending/conversation reads, webhook registration, chatbot
chat and knowledge-base document indexing, explicit automation triggering,
social publishing/scheduling, mobile sign-in/device/configuration and wallet
reads. These are **documentation claims inside the authenticated demo**, not
successful endpoint, authorization, queue or provider tests.

The webhook creation form and document list contact create/update/tag events,
message receive/send/status, conversation create/status/assignment, campaign
start/complete and automation-run completion. No webhook endpoint or test was
created. This evidence does not fill missing YouTube/LinkedIn/Telegram
auto-reply permission or delivery acceptance.

## Remaining reference limits

All discovered menu routes now have a page-render receipt, but most effect
buttons remain inventoried only. Async list rows, individual records, deep
editors, edge cases, role variants, mobile widths, theme contrast, native app
behavior and every popup/button are not exhaustively certified here. No real
provider, campaign, conversation, email, SMS, call, payment, invitation or OAuth
flow was exercised. The original 25-page pass and 23-page continuation are
different sessions and must not be described as a single comprehensive test run.

## Documentation and local comparison boundary

[The supplied documentation host](https://whatsmax-docs.spagreen.net/) returned
a paused-deployment response. See
[the separate documentation record](WHATSMAX_DOCUMENTATION_REFERENCE_2026-12-04.md).
Its inaccessible chapters cannot supply API/permission/transport claims missing
from this read-only UI pass.

No Nexa Flow application code, pricing, permissions, connection, database or
runtime was modified for this reference audit. A later implementation decision
must compare these observed workflows against actual Nexa Flow source and
preserve its branding, tenant boundaries and existing customer billing model.
