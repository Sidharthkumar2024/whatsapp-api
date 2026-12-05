# Tenant portal screen and click review

The signed-in Nexa Flow customer preview opened all 63 visible sidebar destinations. All 37 destinations in the signed-in WhatsOmni tenant demo also opened. Browser checks exercised the controls documented below. Tests used sample data for saves, deletes and actions that normally contact a provider. The WhatsOmni demo disables changes.

## Single-click outcomes seen in the browser

| Screen | Control | Result |
| --- | --- | --- |
| Home | View checklist | Opens the Business account setup page. |
| Home | Open inbox | Opens the signed-in conversation workspace. |
| WhatsOmni Dashboard | E-Commerce Recovery | Switches to recovered revenue, checkout status and abandoned checkout panels. Workspace Overview switches back. |
| Inbox | Channel → Instagram | Switches the list to Instagram and shows the Instagram empty state when the account has no DMs. |
| Inbox | Assigned → Support Agent | Opens the member selector and applies the selected team member in the list. |
| WhatsOmni Inbox | All Assignees | Opens options for All Assignees, Assigned to Me and Unassigned in the observed demo. The conversation tools include Send Template and a catalog/offers panel. |
| Campaigns | New campaign | Opens the Details step in the campaign editor. |
| Contacts | New contact | Expands an inline form with name, phone, email, tags and opt-in fields. |
| Appointments | Availability | Opens an Availability dialog on the calendar page. |
| Comment to DM | Create rule | Opens the rule editor with post scope, match type, reply text, public reply rotation and a preview. |
| AI Agents | New bot | Opens a dialog with provider, model, knowledge base and draft settings. |
| Automation | New chatbot → Start from template | Opens a searchable starter dialog with an industry selector. |
| Automation | Preview template | Opens the selected template's reply and diagram preview before applying the starter. |
| Knowledge bases | + Knowledge base | Opens the Name and Description dialog. Save stays disabled with the name empty. Cancel closes it. |
| WhatsOmni Knowledge Base | Add Source | Opens the source form with File Upload and Website URL among its choices. |
| WhatsApp Templates | New template → Carousel → Continue | Opens Basics, switches the preview, then opens the Carousel editor. Add Card inserts a second card in the draft and Body variable suggestions opens a menu. |
| WhatsOmni Message Templates | Create Template → Email | The Type control offers WhatsApp and Email in this demo. Email opens its visual block editor. |
| Email marketing | New email template | Opens the reusable subject and message editor. Save, reload, edit, use in campaign and delete were tested against sample data. |

## Other tenant navigation verified

| Section | Destinations opened |
| --- | --- |
| Overview | Home, Analytics & Reports |
| Conversations | Inbox, Connected channels, Website live chat, Quick replies, Chats by label, Team tasks, Agents & roles |
| Marketing | Campaigns, Templates, Instagram & Comment to DM, Social publishing, SMS, Email marketing, Ads planner, Meta Ads, Google Ads, Ask for Reviews |
| Audience & CRM | Contacts, Contact groups, Segments, Sales pipeline, Appointments, Follow-ups, Customer data |
| AI & Automation | Chatbots & flows, AI Agents, Knowledge bases, AI providers, AI Studio, AI usage & limits, Drip sequences, Autopilot, AI segments, Auto-assign rules, Welcome & away, Auto reminders, Business hours, WhatsApp forms, Form fields, Macros |
| Voice | Calls & numbers, AI call assistants, AI receptionist |
| Commerce & Growth | Commerce, Shopify hub, Customer retention, Integrations, Growth tools, Links & QR codes |
| Account | WhatsApp numbers, Billing, Refer & earn, Developer, Webhooks, Account profile, WhatsApp notifications, Security, Support access, Audit logs, Compliance, Support |

The [WhatsOmni route and control audit](WHATSOMNI_CONTROL_AUDIT_2026-11-27.md) contains the complete reference menu inventory. A menu check confirms the selected destination rendered in the sample workspace. In-app actions that need existing data or a provider have additional acceptance requirements.

## Changes verified on the local build

| Screen | Change | Verified outcome |
| --- | --- | --- |
| Home | Refresh activity | Refresh and retry retain the selected WhatsApp number. Recent campaigns fit a phone viewport. |
| Shared Inbox | AI reply review | Draft suggestions wait for Insert or Append. A changed draft or selected conversation is protected from an older response. |
| AI Agents | Search and Refresh | Search filters by name and description, Refresh reloads the current list, and a late response cannot restore older results. |
| Chatbots & flows | Trigger filter and Refresh | The filter narrows the list and is kept during refresh. The template industry selector stays full height. |
| Contacts → Contact groups | Search members | Search uses the full tenant directory. An older sample contact outside the first page was found and added. |
| Agents & roles | Primary team selector | The selector keeps its intended touch target on phones. |
| Email marketing | Reusable email templates | A subject and message can be saved, reopened, edited, copied into a campaign draft, and deleted. The campaign composer asks before replacing entered content. |

## Additional control outcomes covered by browser fixtures

| Screen | Control | Verified outcome |
| --- | --- | --- |
| Home and Analytics | Open Analytics, Appearance, WhatsApp numbers | Analytics keeps the number filter. In dark mode, the number popup shows its selected item, and Escape closes it and returns focus. |
| Inbox payments | Review and Send, Refresh | The fixture requires explicit review and refreshes the selected order. Expired chats block new requests. |
| Connected channels | Switch channel, open disabled channel | Disabled channels disappear from the selector and connection cards. A direct disabled-channel link shows its unavailable state. |
| Website live chat | Edit greeting and refresh preview | The preview updates inside the widget frame and portal Search stays visible. |
| Contacts | Import, page size, jump, merge | Google Sheets import previews the upload and requires consent. Pagination and access for merging follow the tenant permissions. |
| Campaigns | Save draft, Report, Export | A CSV audience can be saved in a draft. Reports open, paginate, filter and export results. |
| WhatsApp Templates | Row actions | Draft edit, analytics, copy to a language and delete follow the selected template. |
| WhatsApp Forms | Template library, sync, edit | Selecting a Shopify starter creates an editable form. Meta list retry preserves already loaded forms. |
| Social publishing | Status filters and Schedule | Posts filter by saved statuses. Only supported connections appear for scheduling. |
| Call workspace | Refresh live calls and filter history | Refresh errors preserve the previous snapshot. History filters and export use the test calls. |
| Shopify and catalog | Refresh, choose number, save | Loading and disabled-connection states can recover. Catalog settings reload from the selected number. |
| Security | Enable authenticator, link Google | Enrollment waits for verification. Linking a Google account requires the current password. |
| Support | Queue filter, open ticket, reply and retry | Queues open on mobile. Read-only members can open a ticket. Reply and recovery controls were exercised in the writable fixture. |

## Confirmed remaining differences

| Area | Remaining behavior |
| --- | --- |
| Dashboard and Inbox | The reference exposes a recovery dashboard and AI deflection metrics. Nexa Flow's Inbox still needs product and offer selection inside a conversation. Telegram, two-way SMS and two-way email require their own Inbox transports. |
| Templates | Email now has a reusable plain-text library. WhatsOmni's demonstrated Email editor uses visual blocks. Instagram and Messenger have reusable quick replies and comment rules. SMS has a send composer and no reusable SMS template library. The reference's standalone Template Type selector showed WhatsApp and Email. |
| AI Bots, Flows and Knowledge | The knowledge library is workspace-scoped and covers text, files and web sources. WhatsApp keeps its current default AI and visual-flow runtime. Explicit native AI text bindings for Instagram, Messenger and Website were added in the December 2 follow-up below. Social visual flows, direct Comment to DM → visual flow and per-bot activity reports remain open. The bot Knowledge setting accepts Top K through 20 while runtime uses at most 8. |
| Comment to DM | The optional once-per-sender rule now blocks repeated attempts across different comments. Auto-Like, Auto-Hide and direct social chatbot routing remain open. |
| Social and Ads | Social Publishing has a list and a 30-day calendar. Grid, clone, carousel publishing, Facebook Reels and LinkedIn media, and editing a saved schedule from the calendar remain open. Live provider acceptance remains open. Ads Planner saves drafts and offers provider tools. Paid campaign launch and lifecycle management remain open. |
| SMS and Email | Verify real delivery separately. SMS now shows the captured gateway rejection and retains the message. Inbound SMS, email campaign history and visual email preview remain open. |
| CRM, Commerce and settings | Deal priority, more flexible segment criteria, continuous Shopify stock sync, and catalog orders' store/payment/fulfillment filters remain open. Downloaded QR codes open WhatsApp directly. The list omits scan counts because these links have no tracking route. |
| Voice, billing and providers | Live supervisor audio, voice campaigns, real WhatsApp calling, connected-provider delivery and live checkout need separate verification. The local Safari workspace uses isolated demo accounts. |

## Verification

The full tenant pass ran 263 Chromium cases across 42 spec files and 135 focused API cases across seven files. The email template migration was rehearsed against both empty and existing isolated preview databases. Existing browser assertions were updated for the current console colors and labels, with checks for contrast states and behavior retained.

## Follow-up screens

| Screen | Control | Local outcome |
| --- | --- | --- |
| Instagram and Facebook Comment to DM | Create rule, Public reply rotation, Once per sender | Both editors saved and reopened the rule. The database rejects another attempt for the same person, account and rule when the option is on. |
| Social Publishing | Upload image, caption, location, calendar, Publish now | The composer accepts JPEG and PNG and shows the JPEG requirement when Instagram is selected. An optional Meta Place Page ID stays with the draft or schedule. The 30-day calendar groups saved posts by browser time zone. Selecting a day fills the schedule field. |
| Social Publishing | Publish outcome and retry | The publisher takes one database claim per post, stores each returned Meta post ID, and skips confirmed targets when retrying a rejected target. An uncertain response shows a provider-check warning and blocks resend. Interrupted jobs with an uncertain result need a provider check. |
| Meta Ads Planner | Goal, Audience, Creative, Meta targeting | Goals, lead destinations, follow-up, audience choices, tailored image sizes and text hints are saved with the draft. Candidates from the workspace's image model require explicit selection. Connected Meta targeting search saves the returned ID with the advertising account. |
| Meta Ads and Google Ads | Connection check and retry | A failed check shows a retry. A confirmed missing connection shows setup controls. Warning text was checked in light and dark modes. |
| WhatsApp Settings | Setup and Meta billing warnings | A missing number and a provider-reported payment problem have separate messages and relevant links. Unknown status remains neutral. |
| Ask for Reviews | Select template, enter opted-in numbers, send or schedule | New batches use the customer's verified Meta number. The worker checks sender binding and approval at dispatch. Customer sees recipient delivery, and Super Admin, Partner and White Label see delivery reports at their authorized scopes. |
| Team Tasks | Assignee, priority, status, filter and delete | Active staff are shown in the assignee dropdown. Keyboard, mobile, persistent failures, confirmation and retry were exercised. |
| Chats by label | Parent label and Move dropdown | A sublabel groups under its parent. Moves preserve unrelated labels. Inbox rules can apply saved labels, and the board follows chat access. |
| Integrations | History and Copy URL | Empty history and failed loads have feedback. Clipboard failure shows a selectable link. |
| SMS, Email and WhatsApp QR | Send result and saved QR actions | SMS reports gateway rejection and keeps the attempted text. Email requires a transport that accepted the message. QR codes open WhatsApp directly and the delete response refreshes the list. |

Prior review batches without a saved customer-owned Meta sender need to be recreated for the connected number. Before creating the replacement, check the original recipient history to avoid contacting someone twice.

The production-mode local build passed. The follow-up suite passed 54 Chromium cases and 333 API tests. Two separate PostgreSQL tests exercised simultaneous scheduled and manual publishing, partial target retries and ambiguous provider responses. The canonical database migrations passed on a fresh database and the existing isolated preview, with zero schema drift. Tests used local data and provider fixtures.

[Current Ads creative and Meta targeting reference](AI_META_ADS_FUTURE_SCOPE.md) · [Direct Meta review setup](WHATSAPP_REVIEW_REQUESTS.md)

## December 2 reference recheck

| Screen or control | WhatsOmni public demo | Nexa Flow local workflow |
| --- | --- | --- |
| Social Posts | Grid View, Table View, status filters and Create New Post | List and 30-day calendar, status and channel filters |
| Composer | Facebook and Instagram target picker, title/reference, caption and character count | Facebook and Instagram targets, optional title and caption. YouTube and LinkedIn targets appear after their own authorized connection. |
| Media | Feed Post, Reel / Video, upload and media URL | Feed remains available. An uploaded MP4 up to 16 MiB or a public HTTPS MP4 is used for Facebook Video and Instagram Reel. Reels stay Processing until Meta confirms the published media. |
| Delivery | Post Immediately, Schedule for Later and Save as Draft | Publish from the list or schedule from the composer. A confirmed account is skipped on retry. An uncertain final write requires a provider check. |
| Preview and lead automation | Instagram, Facebook, TikTok and LinkedIn preview buttons. The composer showed Facebook and Instagram as actual selected targets. Comment-to-DM lead automation has a separate switch in the composer. | Comment to DM has its own rule editor for Facebook and Instagram. Rules can be scoped to posts. |
| YouTube and LinkedIn | YouTube and email attachment were absent from the composer examined. LinkedIn appeared in the preview. | YouTube saves a channel-specific video with private workspace media, title, description, category, visibility and made-for-kids setting. The app uploads at the scheduled time. Uploaded means YouTube returned the video ID. LinkedIn supports personal text posts with an active authorization. |

The WhatsOmni public demo disabled write operations. The recheck verified visible controls and opening the schedule state. [Reference composer](https://whatsomni.ncodeslab.com/social-posts/create)

### WhatsApp setup and sending

- WhatsApp Settings checks the exact primary number's Meta health after reload. A confirmed connected status is distinct from payment availability and a fresh registration acknowledgement.
- Campaign retries use the same workspace BLOCK and SUSPEND check as the initial dispatch. A retry that is blocked clears its matching schedule and retains campaign history.
- Local provider fixtures exercise Embedded Signup, registration health, Inbox access, templates, campaigns and signed delivery handling. A live pilot needs an approved Meta app, an eligible connected number and an approved test recipient. Existing-number Coexistence and provider migration remain separate setup flows.

### Publishing configuration

- YouTube requires its own OAuth client and registered HTTPS callback, with offline upload and channel scopes. An eligible square or vertical upload may be classified as a Short by YouTube. [YouTube upload API](https://developers.google.com/youtube/data/reference/rest/v3/videos/insert) · [YouTube Shorts eligibility](https://support.google.com/youtube/answer/15424877)
- LinkedIn personal text posting requires the Share on LinkedIn and OpenID Connect products on the registered app. Scheduled posts must fall before the current authorization expires. [LinkedIn Posts API](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api)
- Meta video requires publish permissions for the connected Page or professional Instagram account and an MP4 URL Meta can fetch. [Facebook Video API](https://developers.facebook.com/docs/graph-api/reference/page/videos/) · [Instagram content publishing](https://developers.facebook.com/documentation/instagram-platform/content-publishing)

### Current control comparison

The December 2 follow-up opened the reference Inbox, All Assignees menu, commerce panel, Comment to DM creation form and its Trigger Visual Flow selector, Social Posts view controls, and the Email template editor. The corresponding local Inbox member selector, Comment to DM editor, Social video composer, Email template dialog and SMS screen were inspected. Source review also checked the current Super Admin plan editor and model. These observations establish partial coverage. The product does not yet have full reference parity.

| Feature | Current difference |
| --- | --- |
| Inbox assignment | The reference opens All Assignees with All, Me and Unassigned choices. Nexa Flow uses assignment tabs and a named member selector under Assigned. |
| Inbox commerce | The reference opens a product search, Send Full Catalog, product send buttons and discount creation from the thread. Nexa Flow lacks the equivalent composer picker. |
| Comment to DM | Public reply rotation and once-per-person controls exist locally. Auto-Like, Auto-Hide and the direct visual-flow selector are missing. |
| Social Publishing | The reference has Grid View and Table View. Nexa Flow has List, Calendar and Schedule. The current video forms and provider paths do not establish matching grid, clone or carousel behavior. |
| Email templates | The reference editor has header, paragraph, image, CTA and divider blocks. Nexa Flow currently edits reusable subject and plain-text message fields. |
| SMS | The local screen has provider settings, individual send, segment broadcast and recent messages. Reusable SMS templates and scheduling remain open. |
| Plan editor | Nexa Flow has core price, number, contact, agent, message and AI credit fields. Per-plan channel connection caps, connector allowlists and the reference's additional flow, commerce, voice and storage quotas remain open. |
| Visual design | The Nexa Flow logo, components and palette provide its own visual identity. Screen structure and click outcomes are compared individually. |

The Super Admin editor's incorrect wallet-based WhatsApp description was corrected to describe direct Meta billing and the optional safety cap. The 82 browser checks reported above apply to the prior feature build. They do not establish that every control in the reference demo has been reproduced.

## Channel bots and contact sources — fresh reference pass

The [reference AI ChatBots page](https://whatsomni.ncodeslab.com/chatbot) opens **Create AI ChatBot** with persona, knowledge-base scope, business hours and **Channel Binding**. Its binding choices include connected Instagram, Facebook Messenger and Website live chat accounts. **Automation Flows → Create Flow** also shows attached channel choices. These are observed demo controls; the demo disables saving and does not prove delivery or runtime behavior.

The reference **Contacts & CRM → Add Contact** opens name, email, phone and comma-separated tags. A source-based automatic group was not observed in that form. Nexa Flow already has static manual groups and dynamic saved segments, so creating another automatic group system is not justified by that screen.

| Area | Source verified before this patch | Required correction |
| --- | --- | --- |
| Contacts source | Instagram, Messenger and Website ingestion saves channel/source and a channel-specific identity. Source filter validation and labels omit those values. | Make existing source data filterable; retain group/segment behavior and WhatsApp consent boundaries. |
| Contact identity | Social and Website identities use namespaced keys in the legacy phone field. The Contacts open action selects only WhatsApp. | Display the channel rather than a false phone number, and open the permitted channel conversation. |
| WhatsApp bots | Visual flows and the default AI agent use the receiving WhatsApp number. | Preserve the current behavior. |
| Instagram DM | Inbound persists; static DM matching returns a reply which the webhook does not send. | Add an explicitly enabled native AI binding and durable delivery path before showing native bot support. |
| Messenger and Website | Human Inbox transport exists without automatic AI/visual flow dispatch. | Reuse that human path and add explicitly enabled native AI bindings; leave unbound channels with the team. |
| Comment automation | Static public/private replies, rotation, once per sender and WhatsApp continuation exist. | Direct comment-to-native-visual-flow continuation remains separate and is not established by adding an AI message binding. |

Native channel work must keep per-account ownership, account availability, tenant/partner status, per-chat pause, AI limits and per-inbound duplicate protection. An uncertain provider result must not trigger an automatic resend. The local implementation and its acceptance results are recorded below when verified; no production activation is implied.

### Contacts sources and groups — implemented locally

- Contacts and saved-source validation now accept Instagram, Facebook Messenger, Website Chat and Click-to-WhatsApp attribution.
- Contact and group rows show readable channel identities rather than presenting provider/session IDs as phone numbers. Message opens the permitted existing conversation with its explicit native Inbox channel, including the Agent route.
- Existing static groups and dynamic segments remain available. No automatic group membership, inferred phone number, contact merge or WhatsApp consent was added.

The source correction passed 31 focused tests. Seven browser regressions cover source selection, channel-specific navigation, Agent routing, access omission and unchanged WhatsApp destinations. Normal local customer acceptance confirmed that the Instagram source filter returns a valid empty result when no Instagram contacts exist in the sample workspace.

### AI chatbot channels — implemented locally

The selected bot now has **Reply channels** with connected-account choices, explicit Save, unavailable/conflicting-account states and reload. Draft bots cannot enable replies. Each native connection has one bot owner. The existing WhatsApp default switch remains independent.

Native Instagram, Messenger and Website **AI text replies** reuse knowledge grounding and the native transport through a durable queued inbound job. They enforce the receiving account, active tenant/partner and channel access, signed social message time, AI limits, latest inbound, human takeover and per-chat pause. Failed/unconfirmed sends pause the chat for the team; uncertain or interrupted work is not automatically regenerated or resent. Inbox shows a readable uncertainty warning in both themes. Website polling exposes confirmed outbound content only and advances its cursor through repeated records.

Normal authenticated local acceptance after API restart created a sample bot as Draft, confirmed its Website control was disabled, published it, explicitly saved a Website assignment and confirmed the checked value after reload. The assignment was then removed and saved, leaving native auto-reply **off** in the preview. Instagram/Facebook accounts were not fabricated as connected in this sample workspace.

Validation for this follow-up:

- Production web build and API/web TypeScript checks passed.
- **77 Chromium cases passed** across Contacts, bot lists/bindings and Inbox, including native pause/resume, failed-save retry, account changes, mobile wrapping and light/dark warning contrast.
- **255 focused API tests passed** across 16 files; the final handoff regression run also passed 17 native runtime unit cases and **14 real PostgreSQL integration cases**. External model/provider/compliance boundaries in the database tests were mocked.
- Generated additive release migrations passed on both the existing isolated preview and a fresh temporary database. Existing tenant/contact/message counts were preserved during upgrade; fresh schema drift was zero. The temporary empty database was removed afterward.

Evidence: [browser checks](/private/tmp/nexa-native-bot-ui-browser-final.log), [final focused API checks](/private/tmp/nexa-native-ai-api-final.log), [final native handoff and database checks](/private/tmp/nexa-native-ai-handoff-final.log), [native channel setup and rollback](NATIVE_AI_CHANNELS.md).

This preceding batch closes the source-filter and native AI-text-binding gaps.
The native visual/comment backend extension below supersedes its remaining
backend gaps; the other reference UI differences remain recorded separately.
No production deployment, real Meta send or live payment was performed.

### Full native automation backend follow-up — 2 December

Native visual-flow execution now reuses the versioned engine for Instagram,
Messenger and Website, with explicit account bindings and supported-node
validation. Comment-to-native-flow/AI continuation waits for a genuine signed
DM after a confirmed private reply. Instagram Hide and Facebook Hide/Like have
durable action outcomes; unsupported Instagram Like remains rejected.

The real localhost API path passed normal login, binding save/reload, Website
quick replies, duplicate request/concurrent processor protection and a waiting
run continuing on its original version after a new publication. Twenty-four real
PostgreSQL native-flow and nine comment cases passed. Provider transports in
social/AI tests were mocked. The generated widget script and uncertainty
warnings passed six browser cases; API typecheck and production web build pass.
A separate actual BullMQ recurring-scanner acceptance processed both Website
jobs through the worker, with confirmed replies and queue/fixture cleanup.

See [complete local acceptance and release boundaries](NATIVE_BACKEND_VERIFICATION.md).
These backend APIs do not establish that every reference control has been added
to the visual editor or Comment to DM UI. Real provider delivery, production
deployment and the previously recorded unrelated feature gaps remain open.
