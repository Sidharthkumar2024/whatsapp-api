# MeAPI — panel behavior and developer API catalog (competitor research)

Captured 2026-11-12 from the public help center (`meapi.in/learn/`, 140+ pages) and developer docs (`meapi.in/docs/`, 20 pages). No sign-in, no forms submitted. Everything below is a terse paraphrase for gap analysis, not copied prose. "Panel" = `login.meapi.in`; partner panel = `admin.meapi.in`; signup = `onboard.meapi.in/userlicense-signup`.

Product framing: Indian-market (GST, UPI, Razorpay, Hindi/Gujarati) panel built only on Meta Cloud API. No BSP choice; Meta Embedded Signup + manual token connect only.

---

## 1. Panel navigation map

### 1.0 Global shell
Source: https://meapi.in/learn/getting-started/panel-tour/ , https://meapi.in/learn/getting-started/first-login/ , https://meapi.in/learn/getting-started/quick-start/

- Sign-in page: two tabs **Account owner** / **Agent**. Wrong tab → hint ("Are you an agent? Choose Agent above"). Owner: Forgot password? (email link, 1 h, single use) or **Get a code on WhatsApp** (6-digit, 10 min, 5 tries). Agents: "Forgot it? Ask your account owner". Remember me (30 days). Last email prefilled + "Not you?". **Sign in with a passkey**.
- Partner-sold accounts must sign in on the partner's domain ("Your account signs in at …").
- First owner sign-in: 3-slide welcome (Next / Get started / Skip), shown once.
- Left menu, 6 groups (items hidden if role lacks permission; server also enforces):
  - **Overview**: Home, Analytics, Reports
  - **Messaging**: Inbox, Quick replies, Orders, Sales pipeline, Appointments, Campaigns, Templates
  - **Audience**: Contacts
  - **Automation**: Automation, Auto reminders, WhatsApp Flows, AI & Knowledge
  - **Grow & connect**: Growth tools, Integrations, Developer
  - **Account**: WhatsApp Numbers, Agents & roles, Subscription (owner only), Account (owner only), Security, Support, User guide (only if reseller provides one)
- Top bar: **Search pages… (Ctrl/Cmd K)** command palette; **number switcher** (everything scoped to selected number; shows "needs action" marks); theme (System/Light/Dark, saved per account across devices); **Ask MeAPI** (AI assistant, feature-flagged); **?** contextual help → matching Learn article; bell (red dot = unread).
- Account menu (initials): Account & password, Subscription, Agents & roles, WhatsApp Numbers, Notifications, Help & tutorials, Contact support (opens WhatsApp), Sign out; Android app link / iPhone app link; **App settings** inside Android app.
- Announcements bar: coloured notes (blue news / green good / amber warning / red urgent), optional link, per-user dismiss; important ones non-dismissable.
- "Protect your account" yellow bar until passkey or 2FA added (dismiss = 30 days, all devices).
- Unread count is identical in 3 places: Inbox menu item, browser tab title "(3) MeAPI", app icon badge. Counts across all numbers the user may open.
- Home: **Getting started checklist** (owner only, 7 steps: connect number, first template, import contacts, first campaign, welcome message/bot published, invite teammate (opt), AI key (opt); auto-ticks; Minimise; × with Undo; disappears after first 5 done; each step has button + "Show me how"), connection banner, today/14-day counts, Messages over time, Conversations, Recent campaigns, **Number health** (owner) and **Plan usage** (owner), "No WhatsApp Business account connected → Connect now", Android-app QR card, "Needs your action" cards.

### 1.1 Inbox ("Separate Inbox for Each Number")
Source: https://meapi.in/learn/inbox/inbox-basics/ , https://meapi.in/learn/inbox/saved-replies-and-ai-assist/ , https://meapi.in/learn/inbox/csat/

- 3 columns, each scrolls independently; page never scrolls; infinite load both directions; "1 new message ↓" pill.
- **Chat list (left)**: search (name/number); **Unread** chip with live count; assignment filter Assigned (agents: "My chats") / Unassigned / All; status tabs Open / Pending / Done / All; label filter (appears once labels exist). Filters combine and are remembered per user across devices.
  - Above list: **Auto-assign** switch (round-robin, per number, roles with Inbox settings) or **Available / Away** switch (agents); **Quick replies** button; ⋮ → Mark all as read (confirm dialog).
  - With 2+ numbers: **This number / All numbers** tabs; All numbers shows per-chat number badge; replies use the chat's own number without changing switcher.
- **Chat (middle)**: header with name, number, status, **24-hour countdown**, **Summarise with AI** (sparkles; last 80 messages; Save as note). ⋮ → Mark as unread.
  - Ticks: grey sent, double delivered, blue read, **blue microphone = voice note played**.
  - Source labels on non-typed messages: Bot, Automation, Campaign, WhatsApp app (coexistence).
  - Failed message: red with Meta reason + code + "What does this mean?" link to error-code guide.
  - Renders reactions (emoji on target), location cards (Open in Maps), contact cards, customer-edited messages ("Edited"), grey "Unsupported message" lines (poll, view-once; ⓘ shows Meta code 131051; never unread, never start bots).
  - Per-message **Translate** link (AI).
  - Delete-from-panel bin (permission Delete messages; customer keeps copy; shows "Message deleted").
  - Read-only role → composer replaced by "Your role can read this chat but not reply".
- **Composer**: Enter send / Shift+Enter newline; `/` quick-reply picker (arrow keys + Enter); ⚡ button; 📎 attach (≤64 MB, window must be open); **Send template**; **Send a form** (published WhatsApp Flow; drafts "test numbers only"); shopping bag → **Send products** (catalog search or comma SKUs, 1 = product card, many = list ≤30) / **Payment link** (Amount ₹, For); **AI assist** (sparkles; only when window open + AI key): Suggest replies (3 chips; last 20 messages + KB passages), Translate my draft to (customer's language / English / Hindi / Gujarati). Mobile: mic replaces send when empty (voice note, max 10 min).
  - Window closed → banner "The 24-hour reply window has closed…" + Send template button; attachments/forms/products disabled.
  - Customer sees "typing…" while agent types (configurable per number).
- **Contact panel (right)**: Display name, **Deals** box (Create deal one-click → default pipeline first stage, stage dropdown, open full deal), **Reminders** box (scheduled + last sent; Change → Send now / Snooze 1 hour / Tomorrow 10 am / Cancel this one / Stop this reminder for them; **Remind…** one-off: When, Approved template or free text, Note → Set reminder), Tags, **Assigned to** (only agents with access to that number), Status (Open / Pending / Resolved), Conversation labels (Add label), **Pause bot (2h)** / Resume bot, Orders, Internal notes (Add a note…), View ad (CTWA chats).
- Unassignable chat → System note + owner alert "A chat was left unassigned" with Open.
- Read state is shared team-wide across web/Android/iOS.
- Tags (contact-level) vs conversation labels (chat-level, team-only) are distinct concepts.

### 1.2 Quick replies
Source: https://meapi.in/learn/inbox/quick-replies/

- Own menu page (Messaging → Quick replies) + inbox popover (add/edit/"Open the full page").
- **New quick reply**: Name, Shortcut (`/hours`), Numbers (All / selected), mode **Edit before sending** / **Send as is**, up to **5 messages sent in order** (reorder arrows, delete), live Preview with sample variables.
- Message types: Text (4,096), Image, Video, Document (upload / media library / https link + caption), Audio, Buttons (≤3, 20 chars, header/footer), List (≤10 rows + descriptions), Contact card, Location, Ask for location.
- Variables: `{{name}}`, `{{first_name}}`, `{{phone}}`, `{{agent_name}}`; emoji picker.
- **CSV Import / Export**: one row per message; columns `shortcut`, `step`, `mode`, `numbers` (`all` or space-separated phones), `type` (`text|image|video|audio|document|buttons|list|contact|location|location_request`), `buttons` (`|`-sep), `list_rows` (`Title - description | Title`). Dry-run validation by line before saving; "Replace quick replies that have the same shortcut" checkbox.
- Permission: Manage quick replies; agents limited to their numbers; changes logged in Agents & roles → Activity.

### 1.3 CSAT
Source: https://meapi.in/learn/inbox/csat/

- Per-number; configured on Analytics → **Customer satisfaction (CSAT)** card: Send survey switch, Question, Thank-you reply, Save.
- Trigger: agent marks chat Resolved → WhatsApp list message "Rate us" 1–5 stars → thank-you. Only inside 24 h window, max once / 12 h / chat.
- Tiles: Average rating, CSAT (4–5 stars %), Responses, Response rate; distribution by star; per-agent table.

### 1.4 Agents, roles and teams
Source: https://meapi.in/learn/inbox/agents-and-teams/ , https://meapi.in/learn/inbox/roles-and-permissions/ , https://meapi.in/learn/tutorials/set-up-roles/ , https://meapi.in/learn/tutorials/one-number-agent/

- Agents & roles page tabs: **Agents**, **Roles**, **Activity**; Add agent top right.
- Agent row: name/email, Role, Numbers, Status, Last sign-in; actions pencil (Role and numbers), key (Reset password — owner sets new password; agents cannot self-reset), power (Disable/Enable).
- Add agent dialog: Name, Email, Password (≥6), Role, WhatsApp numbers = **All numbers (including ones added later)** or **Selected numbers only** (tick list). Agent with zero numbers → "No WhatsApp numbers assigned" screen (Check again / Sign out); warning on save.
- Ready-made roles (permissions locked, auto-updated when new modules ship): **Admin** (all except manage agents + connect numbers), **Manager** (whole inbox, contacts, pipeline, appointments, orders, reminders, analytics; read campaigns/templates/chatbots), **Agent (chat only)** (assigned + unassigned chats; reply/notes/resolve; contacts read/update/tag; products & payment links; own deals; see+book appointments; see reminders; Block export on by default), **Marketing** (campaigns, templates, template library, contact import/export, segments, reminders, analytics; no inbox). Owner = no role, always full; billing + AI keys + Razorpay owner-only, no role can grant.
- **Copy role** → editable "(copy)"; **New role** starts all-off. New modules start OFF for custom roles.
- Role editor tabs: **Permissions** (modules list on left with ticked count e.g. 4/8; Select all / Clear all per module; locked modules e.g. Subscription & billing) and **Session configuration**.
- Modules: Inbox, Contacts, Campaigns, Templates, Template library, Automation / chatbot builder, Chatbot / AI & Knowledge, Auto reminders, WhatsApp Flows, Sales pipeline, Appointments, Orders/catalog & payment links, Analytics & reports, Developer API & webhooks, Integrations, Growth tools, WhatsApp Numbers, Agents & roles, Subscription & billing (owner only).
- Named permissions seen: Inbox → View chats, Reply, Close/resolve, Internal notes, Delete messages, Inbox settings, Assign/transfer, Manage quick replies; Contacts → Read, Update, Tags, Import, Export, Delete, Segments; Campaigns → Create, Send, Schedule, Export; Templates → Create drafts, Update, Submit to Meta, Delete; Automation → Create, Update, Publish; Auto reminders → View reminders and the log, Edit/pause/settings; Sales pipeline → See every deal, Pipelines & deal fields, Delete deals; Appointments → See the calendar, Book/confirm/move/cancel, Availability/holidays/blocked times; Orders → View and update orders, Send products & payment links; Analytics → Analytics dashboard, Reports page; Developer → Create/revoke keys and webhooks; Integrations → Manage; WhatsApp Numbers → Read, Number settings, Connect/disconnect numbers; Agents & roles → Invite/edit/roles (Manage).
- Inbox scope: **Assigned to them only / Assigned to them + unassigned / All chats**.
- Privacy: **Mask customer phone numbers** (`+91 98XXX XX210`; also blocks export, masks in push notifications), **Block export**.
- **Show agent name on outgoing messages**: before/after text, bold/italic/plain, preview.
- Session configuration: Session length = fixed 1–30 days OR ends daily at set time; Inactivity timeout minutes (0 = off, min 5; only real actions count); **Only allow access during working hours** (days + from/to, IST, can cross midnight; outside = cannot sign in, open session ends).
- Role cards show badges: Numbers masked, No export, Signs messages, session length, Idle N min, Working hours; agents count.
- Delete custom role → forced "Move agents to…" reassignment. Changes apply on agent's next click (menu reloads live).
- Agents & roles → Manage cannot escalate beyond own permissions or change own access.
- **Activity** tab: every role/permission/number change + quick reply changes + number disconnects, with who/when.
- Assignment rules: only active agents with the chat's number and an inbox-viewing role; round-robin also requires Available. Nobody eligible → unassigned + internal note + owner alert.
- **Agent teams** live on Automation → Hours & teams (Team name + members); used by Assign / Human handoff steps (round-robin within team).

### 1.5 Notifications and apps
Source: https://meapi.in/learn/inbox/notifications-and-app/ , https://meapi.in/learn/getting-started/android-app/ , https://meapi.in/learn/getting-started/iphone-ipad/

- Web push via PWA; account menu → Notifications dialog: on/off/blocked state, Turn on, **Send a test**, Turn off.
- Rules: assigned chat → assignee + owner; unassigned → owner + agents who could open it (role inbox, number, scope, working hours); **max 1 notification per chat per minute**; masked roles get masked names.
- **Android app** (sideloaded APK from meapi.in/app, not Play Store; Android 7+; ~15 MB): WebView shell over live panel; FCM push incl. extra categories (chat assigned to you, support replied, reminder failed max 1/15 min); camera, voice notes, **fingerprint lock** (on open + after 30 s background); App settings (Lock with fingerprint, Notifications Manage, Check for updates); in-app update prompt (forced updates possible); owners stay signed in 90 days from last open; downloads to Downloads/MeAPI; offline screen; Embedded Signup and card payments hand off to Chrome with "Back to the app"; SHA-256 published for APK verification; passkeys from app 1.0.4.
- **iPhone/iPad**: PWA (Add to Home Screen, iOS 16.4+ for push + badge); in-app install card/banner; ‹ Back arrows; share sheet for exports; UPI deep links (GPay/PhonePe/Paytm); no assigned/support/reminder notification types, no biometric lock.

### 1.6 Contacts
Source: https://meapi.in/learn/contacts/contacts/ , https://meapi.in/learn/contacts/import-contacts/ , https://meapi.in/learn/contacts/opt-in/ , https://meapi.in/learn/contacts/segments/

- Contacts are **per number**.
- Page: Export CSV, Import CSV, Add contact (each permission-gated); search; count; **tag chips** filter row; columns Contact, Number, Tags, Opt-in (source+date / Opted out / Not recorded), Last message; row actions edit, delete (removes chat history too; orders/deals/campaign history kept), Open in inbox.
- Add/edit: number w/ country code, name, tags (Enter), Custom fields key/value, **Opt-in source** (Website form, Checkout/order, In store, QR code/click-to-chat, Added by hand, Imported list, Other) + date.
- Custom field definitions (Name, Type text/number/date/dropdown + Choices) are created from the chatbot builder (Add field / + Field / + Add a custom field in variable menu).
- Export respects current search/tag filter.
- **Import CSV**: ≤10 MB, ≤20,000 rows, `.csv` only; column mapping (Phone number / Name / Tags / Custom field / Don't import); default country; "Tag every imported contact"; duplicates Skip / Update (merge tags+fields); **mandatory opt-in source + date + consent checkbox** (import disabled until ticked); result: added / updated / already there / rejected rows with reason. Duplicate within file → last row wins. Over plan limit → whole import refused.
- **Opt-out keywords** (auto): STOP, STOPALL, UNSUBSCRIBE, UNSUB, CANCEL, END, QUIT, OPTOUT, OPT OUT, OPT-OUT, बंद, बंद करो, रोको, रुको → mark Opted out + auto-confirmation message + excluded from campaigns/reminders. **Opt-in**: START, SUBSCRIBE, RESUME, UNSTOP, OPTIN, OPT IN, OPT-IN, चालू, शुरू, शुरू करो → re-subscribe (source "Replied START"); START does NOT start keyword bots, only Opt-in-trigger chatbots after confirmation.
- Opt-in source codes: `inbound_message`, `website_form`, `widget`, `link:<ref>`, `ctwa_ad`, `api`.
- **Segments** (live rules, built in Campaign → Audience → Filtered, Save segment): fields Tag (includes / not / has any / has none), Name, Phone, Last message / Added on / Opted in on (in last N days / not in last N / ever / never), Opt-in source, Conversation status, Custom fields; text ops is / is not / contains / not contains / starts / ends / has any value / is empty; all (AND) / any (OR); live count excluding opted-out. Editing a saved segment inside a campaign forks a one-off copy. Usable as chatbot Condition source.

### 1.7 Campaigns
Source: https://meapi.in/learn/campaigns/campaigns/ , https://meapi.in/learn/campaigns/scheduling-and-repeat/ , https://meapi.in/learn/campaigns/ab-testing/ , https://meapi.in/learn/campaigns/analytics-and-reports/

- List: summary tiles, tabs **All / Active / Scheduled / Completed / Drafts**, New campaign. Row menu: Edit (draft/scheduled), View report, Pause/Resume, Send now (draft), Cancel, Duplicate, Export CSV, Delete.
- 4-step wizard (left rail; Back / Save draft / Next):
  1. **Details**: Campaign name; Send now / Schedule (Send at, local TZ); **Repeat this campaign** (Every n days/weeks/months/years; weekdays / day of month / month+day; Forever / Stop after n runs / Stop on date; **Next 5 runs** preview); **Show these messages in the Inbox** checkbox.
  2. **Audience** cards: All contacts / Filtered (segment builder) / Upload or paste (CSV/Excel or one-per-line) / **Retarget** (previous campaign: Everyone / Only read / Only reached / Never replied / Only failures). Bar: "N people will get this" + opted-out excluded count.
  3. **Message**: approved template picker; each `{{n}}` toggle fixed value vs per-recipient (contact field or uploaded column); **Auto-fill** mapping guess; media header Same for everyone / Per recipient; phone preview with a real recipient; **A/B test** card (Version B = other template or same template with other values; split slider 10–90% step 5).
  4. **Review**: "Fix these before sending" list; warning when audience > remaining messaging limit (explicit numbers); Send now / Schedule campaign.
- Audiences are re-evaluated every repeat run (live).
- **Campaign report**: status/progress, Pause/Resume, Export; rates Sent / Delivered / Read / Replied / Failed; A/B table with "leading" badge (by reply rate); over-time chart; **Why sends failed (Grouped by reason)**; Recipients list with search + CSV export.
- Plan-expiry gap: campaigns due during expiry are skipped, not sent late.

### 1.8 Analytics and Reports
Source: https://meapi.in/learn/campaigns/analytics-and-reports/

- **Analytics** (per number): 7/30/90 days + From/To, Export CSV. Tiles: Messages sent, Delivered, Read, Failed, Conversations started, Resolved, **Median first response** (humans only), **Median resolution time**. Messages per day (Chart/Table). Agent performance (messages, chats, resolved, first response). **Busiest hours** (day × hour heatmap). **Click-to-WhatsApp ads** (chats from ads). Campaign results (replies within 3 days). CSAT card.
- **Reports**: campaign delivery across all campaigns on the number: tiles Total sent / Delivered / Read / Failed; last-30-days chart; per-campaign table Status, Total, Sent, Delivered, Read, Failed, Read %.
- Template **Performance** (row icon in Templates): 7/30/90 days delivery outcomes per day.

### 1.9 Templates
Source: https://meapi.in/learn/templates/template-basics/ , https://meapi.in/learn/templates/template-library/ , https://meapi.in/learn/templates/buttons-templates/ , https://meapi.in/learn/templates/carousel-templates/ , https://meapi.in/learn/templates/other-template-types/ , https://meapi.in/learn/templates/text-and-media-templates/ , https://meapi.in/learn/templates/rejection-reasons/ , https://meapi.in/learn/templates/approval-tips/

- List: Library, **Sync from Meta**, New template; search; filters status (Approved / In review / Rejected / Draft) and category; one row per template with languages grouped; checkboxes → bulk bar **Copy into languages** (drafts) and **Copy to another number** (cross-WABA copy with per-item progress, re-uploads media, skips Flow-button templates, "Already available" for same WABA, Check status). Row icons: Edit, **Performance**, **Add a language**, Copy to another number, Delete (deletes all languages at Meta).
- **New template** step 1: Template name (lowercase/digits/underscore, immutable), Language, Category (Utility / Marketing / Authentication), Type (Standard, Carousel, Limited-time offer, Catalog, Multi-product — non-standard are Marketing-only).
- Builder: top bar (name, language, category, type, status, "Ready" or N problems, **Write with AI**, Save draft, Submit to Meta); left editor: Header (None/Text/Image/Video/Document), Body (bold/italic/strike/mono toolbar, + Variable), Example values, Footer, Buttons; right live preview; **client-side "Meta would reject this:" lint** blocks Submit.
- Limits: header text 60 (1 var), body 1,024, footer 60 (no vars), ≤10 buttons (>3 → "See all options"); image JPG/PNG 5 MB, video MP4 16 MB, document PDF 100 MB.
- Buttons: Quick reply (≤10, 20 chars), Visit website (2, 25 chars, dynamic suffix var), Call phone (1), Copy offer code (1, ≤15 chars), Open a form/Flow (1, 20 chars). Grouping rule enforced.
- Carousel: body ≤1,024, 2–10 cards, card text ≤160, 1–2 buttons, same header type and same buttons in same order (editor warns).
- Limited-time offer: headline ≤16, countdown, copy-code, body ≤600, no footer.
- Catalog (single View catalog button, thumbnail product choice); Multi-product (text header, ≤30 products, one button).
- Authentication: Copy code / One-tap / Zero-tap; expiry 1–90 min; security recommendation toggle; API-send only.
- Statuses: Draft, In review (Pending), Approved, Rejected, Paused, Disabled, In appeal.
- Submit gated by Templates → Submit to Meta permission (others save drafts).
- **Template library**: 170+ templates; full-screen; filters industry, category, format (Text / Media / With buttons / Carousel), language (EN/HI/GU), search; Use this template → name → draft.

### 1.10 Orders / commerce / payments
Source: https://meapi.in/learn/commerce/catalog-and-orders/ , https://meapi.in/learn/commerce/payment-links/ , https://meapi.in/learn/tutorials/payment-in-chat/

- Orders page tabs **Orders** / **Catalog**. Orders filter chips: all, new, confirmed, packed, shipped, delivered, cancelled. Row: customer, items, total, payment status, order status; changing status auto-messages customer (in window); **Send payment link** (order total); chat icon.
- Catalog tab (per number): Pick a catalog (or Catalog ID), switches **Let customers add to cart and send orders**, **Show the catalog on your WhatsApp profile**.
- Cart orders appear in chat as "🛒 Order: 2 × SKU…" and in contact panel.
- Razorpay (owner only, Integrations card): Key ID, key secret, webhook secret (encrypted), Webhook URL to paste in Razorpay with events `payment_link.paid|expired|cancelled`, `payment.failed`; Disconnect. Links valid 24 h; paid/failed/expired → **internal note** in chat ("💰 Payment of ₹… received").

### 1.11 Sales pipeline
Source: https://meapi.in/learn/pipeline/sales-pipeline/ , https://meapi.in/learn/pipeline/pipeline-reports/

- Default pipeline "Sales" with 6 stages auto-created. Top: pipeline picker (2+), Pipeline settings, New deal. Tabs **Board / List / Reports**; filters search, Owner, Status (Open/Won/Lost), Tag.
- Kanban: column count, total value, win chance; card title, contact, value, expected close (red overdue), owner, tags; drag between columns or onto a card (ordering). Drop on Won/Lost → reason prompt (suggestions + recent + free text). Mobile: change Stage field.
- Deal panel: Title, Value (₹), Stage (any pipeline), Contact, Owner, Expected close, Tags, custom deal fields, Notes, **Activity** timeline (Created/Stage/Won/Lost/Reopened/Owner/Updated + notes; actor Automation or API), Open chat, Delete.
- **Moving a stage cancels reminders/chatbot delays/drips started by the old stage**; Won/Lost cancels all; timeline "Cancelled because…" entry.
- Pipeline settings: Stages (rename, colour, win chance %, reorder, add/remove; Won/Lost pinned last; can't remove non-empty), Pipelines (New pipeline, **Make default**, delete if empty), Deal fields (Text/Number/Date/Dropdown).
- Visibility: owner all; See every deal roles → all on their numbers; others → own deals only.
- Reports: Open pipeline value, **Weighted value**, Win rate, Won value, Avg. time to win; period 30d/90d/12m; Pipeline value by stage; **Time in stage**; Deals per agent; **Why deals were lost**.

### 1.12 Appointments
Source: https://meapi.in/learn/pipeline/appointments/ , https://meapi.in/learn/tutorials/appointment-booking/

- Top: Availability, Block time, New appointment; arrows/Today/date range; Day / Week views (Day lists bookings, blocked, Free).
- **Availability** (per number): days + hours (Add hours for split), Each appointment (min), **Customers at the same time** (capacity), **Gap after each**, **Earliest booking**, **Book up to (days ahead)**, **Hold a chosen time**, Time zone. Default until saved: Mon–Fri 10–6, Sat 10–2.
- Block time: whole days or time range.
- Booking ⋯: Confirm (held), Move… (free slots only), Mark as done, No-show, Open chat, Cancel appointment.
- Booking writes `appointment_at` on contact → drives Appointment reminder recipe (moves/cancels with booking).

### 1.13 Automation (see §2 for details)
Source: https://meapi.in/learn/automation/automation-overview/

- Automation page: top-right **Templates**, **New rule**, **New chatbot**; tabs **All / Chatbots / Rules** (counts), **Templates**, **Built-ins**, **Hours & teams**, **Auto reminders**. Card: name, trigger, "Live · v3" / Draft badge, Chatbot/Rule, chats in progress; ⋯ Edit / Pause (or Publish) / Duplicate / Delete; "from old automations" badge.
- Built-ins tab: Welcome message (Active, text, "Then continue in" chatbot), Away message (Active, text, "At most once every N hours", default 12), Drip sequences (Drip button, Edit, Builder). Each built-in = a rule; **Open in builder**.
- Hours & teams tab: Business hours per number (on/off, Time zone, per-day open/close, Closed, Split, Holidays Add) + Agent teams.

### 1.14 WhatsApp Flows (forms)
Source: https://meapi.in/learn/whatsapp-flows/whatsapp-flows/ , https://meapi.in/learn/whatsapp-flows/flow-editor/ , https://meapi.in/learn/whatsapp-flows/endpoint-flows/ , https://meapi.in/learn/whatsapp-flows/send-and-responses/

- List (per WABA): **Import from Meta**, New form; cards with name, category, status badge, dynamic badge, response count, Meta validation errors; ⋯ Duplicate / Delete.
- New form: Blank + 9 starters (Lead form, Appointment booking, Feedback/NPS, Registration, Quote request, Order form, Customer survey, Callback request, Support ticket).
- Editor top: name, status (Not on Meta yet / Draft on Meta / Published), **Meta preview**, Refresh, Save, **Sync to Meta**, Publish. Tabs **Build / JSON / Settings / Responses**.
- Build: screens list (≤10, + Screen, Delete screen; Screen title, Screen ID); components (move up/down/delete, Add); screen Button label; live phone preview from real JSON.
- Components: Short answer (Text/Number/Email/Phone/Code + helper), Long answer, Dropdown, Single choice, Multiple choice (options ≤30 chars), Date picker (Earliest/Latest), Opt-in checkbox, Heading/Subheading/Paragraph/Small text, Image (PNG/JPG ≤300 KB). Per question: Label, Required, Field name.
- Settings: Meta categories (sign up, sign in, appointment booking, lead generation, contact us, customer support, survey, other); **Save answers to the contact** mapping per question; **Dynamic (data endpoint)** toggle.
- JSON tab: Flow JSON v6.0; **Edit JSON** switches the flow permanently to JSON mode (Build → Preview); imported flows always JSON.
- Dynamic flows: MeAPI-hosted encrypted endpoint (RSA + AES-GCM; bad signature → 432; undecryptable → 421 to force key refetch); **Prefill from the contact** (Name / WhatsApp number / contact field) on text inputs; options for Dropdown/Single/Multiple loaded from your https URL returning `[{id,title}]`; flow token ties answers to contact.
- Responses tab: latest 200 submissions, one column per question. Submission → chat summary message, contact fields, Form submitted trigger.
- Publish requires verified business; published = frozen.

### 1.15 AI & Knowledge
Source: https://meapi.in/learn/ai/ai-providers-and-keys/ , https://meapi.in/learn/ai/knowledge-bases/ , https://meapi.in/learn/ai/ai-bots/ , https://meapi.in/learn/ai/usage-and-limits/ , https://meapi.in/docs/guides/ai-keys/

- Tabs: **AI providers** (owner), **Knowledge bases**, **Bots & playground**, **Usage & limits** (owner). Agents see middle two.
- BYO key providers: Gemini, OpenAI, Anthropic Claude, Groq, Mistral, DeepSeek, xAI Grok, OpenRouter, Azure OpenAI (endpoint, chat deployment, embedding deployment, API version), Custom OpenAI-compatible (Base URL `/v1`). Card status: Working / Not tested / Key rejected / Out of credit / Error; Default; Off; "Chat + embeddings" badge. Panel: Get a key link, key, Default model (List loads models), Embedding model, **Your price per 1M tokens** (in/out $), **Save & test** (latency shown), Test again, Enabled switch, Delete. **Which key does what**: default for replies/suggestions/summaries/translation + embeddings provider (Automatic).
- Knowledge bases: sources File (PDF/DOCX/TXT/MD/CSV/XLSX ≤20 MB), Page URL, Website/sitemap (path prefix filter, page cap, auto re-sync daily/weekly/monthly), FAQ (Q/A pairs), Text, Products (CSV/XLSX as Product catalogue or Plain table). Status queued/processing/ready/failed; eye icon shows first 50 passages; edit/re-index/re-sync/delete; **Re-index all**. Hybrid search (embeddings + keyword); falls back to keyword without embedding key.
- AI bot: Name, Persona & instructions, Tone, Reply language (auto-detect), Knowledge bases, **Answer only from the knowledge base**, **Confidence needed before answering**, Max reply length, Creativity, Greeting (once/day), Fallback message, per-bot provider + model. **Playground** (EN/HI/GU; sources shown; 👎 → Unanswered). **Unanswered questions** (Open/Answered/Ignored; Save answer → into chosen KB; Ignore/Reopen).
- Built-in prompt-injection guard: refuses requests for instructions/infra/passwords/"ignore rules"/encoded text with fixed reply, without calling provider; also filters outputs.
- Usage & limits: 7/30/90 days; calls, tokens, cost by provider+model and by use (replies, suggestions, summaries, translation, KB indexing, KB search) and by bot; cost per day; failures with reasons; **Key activity** audit. Limits: **Monthly spend cap (USD est.)** and **AI replies per conversation per 24 h**; on hit → AI stops, chats to humans, panel alert "AI replies paused … Fix" + email.

### 1.16 Growth tools
Source: https://meapi.in/learn/growth/growth-tools/

- Tabs **Website chat widget** / **Click-to-chat link & QR**.
- Widget: number (or Another number…), Business name, Button text (empty = icon only), Prefilled message, Colour, Position (Bottom right/left), Greeting, **Pop the greeting open** after 5/15/30 s or never, live preview, Test the chat link, Embed code. No cookies. Optional consent box ("Ask for consent") sets opt-in source `widget`.
- Click-to-chat: number, prefilled message → `wa.me` link, Open link, QR Size (1024 px print), Download PNG.
- Opt-in links/QR set source `link:<ref>`.

### 1.17 Integrations
Source: https://meapi.in/learn/integrations/shopify/ , https://meapi.in/learn/integrations/woocommerce/ , https://meapi.in/learn/integrations/google-sheets/ , https://meapi.in/learn/integrations/incoming-webhooks/

- Integrations page: tiles Shopify, WooCommerce, Google Sheets, Incoming webhook (Connect), Razorpay card (owner only), **Connected** list (Active/Paused badges).
- Each connected integration: webhook URL, signing key/secret, setup steps, **one card per message** (switch, template, variable mapping, Send a test), Store API access (Shopify: shop domain + Admin API token; Woo equivalent), **Activity log (last 100)**; header Active/Paused switch (events received, nothing sent), New secret, Disconnect.
- Shopify messages: Order confirmation, Shipping update, **Abandoned cart reminder** (Send after, default 60 min; needs Checkout creation + update webhooks); variable mapping to order fields / Fixed text / Other field (path); Phone number from override. Signature verified with Shopify signing key.
- WooCommerce: Order confirmation, Shipping update (order completed), Abandoned (pending/failed after delay); country fill from billing/shipping.
- Google Sheets: Apps Script `sendNewRows`, `MEAPI_SECRET`, New row → template mapping by header; each row sent once (sheet ID + row); script writes status column.
- Incoming webhook: Incoming request → template + variable mapping; header `X-MeAPI-Secret` / `X-Webhook-Secret` or `?secret=`; phone from `phone|to|mobile|whatsapp|contact.phone` or configured path; country default India; `id` idempotency. Zapier/Make/Pabbly recipes. Integrations don't send carousel templates.

### 1.18 Developer
Source: https://meapi.in/learn/developer/developer-api/ , https://meapi.in/learn/developer/outgoing-webhooks/

- Tabs **API keys** / **Webhooks** / **API reference** (endpoints, errors, curl/PHP/Node examples, lists `channel_id`s).
- Create a key: Name, **Sends from** (default number / one specific number); shown once ("I've stored it"); list: name, key suffix, number, Last used, created; Revoke. Requires "Confirm it's you".
- Webhooks: Add a webhook URL + event ticks → Add webhook (≤5); secret shown once; per webhook On/Off, Send test, New secret, Edit events, delete; **Delivery log (last 50)**: event, status, tries, response, manual retry.

### 1.19 WhatsApp Numbers
Source: https://meapi.in/learn/connect/manage-numbers/ , https://meapi.in/learn/connect/number-profile/ , https://meapi.in/learn/connect/number-health-and-limits/ , https://meapi.in/learn/connect/manual-connect/ , https://meapi.in/learn/connect/disconnect-or-move/ , https://meapi.in/learn/connect/reconnect-number/ , https://meapi.in/learn/connect/coexistence/ , https://meapi.in/learn/connect/connect-new-number/ , https://meapi.in/learn/connect/change-display-name/ , https://meapi.in/learn/connect/account-restricted/

- Page header: Add number (→ "Plan limit reached" when full), **Refresh from Meta** (all numbers), "2 of 5 numbers on your plan" bar (+ Add more numbers for owner), amber "N numbers need attention — Show them / Show all"; search; Sort (Default first / Name / Number / Quality worst first / Status problems first); Grid/List view (remembered).
- Card: name, number, WABA; badges default / viewing / Coexistence / needs attention; Status (Connected / Pending / Flagged / Restricted / Disconnected); Quality Green/Yellow/Red with "was GREEN" drop badge; Messaging limit bar "1,200 used · 800 left in 24 h" (amber 70 %, red 90 %); Display name Approved/In review/Declined/Expired; icons Templates, Inbox, Profile, QR codes, Settings, Health check, Open in WhatsApp Manager; buttons **Load details** (Sending Allowed/Limited/Blocked + business verification; Meta polled max 1/30 s/number), Reconnect, Open.
- ⋮ menu: Open, Two-step verification (set 6-digit PIN, not stored), Health check, Business verification status, **Blue ticks and typing** (read receipts: on arrival (default) / when opened in MeAPI / never; "typing…" indicator ≤25 s), Upload Flows encryption key, **Conversions API dataset** (Create/Check), Rename, Make default, Reconnect, Move to another provider, Disconnect from MeAPI….
- Number page tabs: **Overview** (Needs your action cards with How to fix + Recheck now; Status card: status, quality, limit, display name, throughput, Meta status, PIN, coexistence, connected since, last checked; Health check; Sync with Meta; IDs card: Phone number ID, WABA ID, Business portfolio ID + Open in WhatsApp Manager), **Profile** (About 1–139, Description ≤512, Address ≤256, Email ≤128, 2 websites, Category, photo square crop ≥192 px, Save at Meta; Display name card: Live name, Change display name → Submit for review / Make it live, Check status, Verify 2FA), **QR & links** (message ≤140 → Make QR code; PNG, Link; edit keeps same code; ≤2,000 per number), **Connection** (Webhook card: Automatic/Manual, Callback URL, Verify token Show/Copy/Regenerate, "Subscribe my WhatsApp account to my app", status Not subscribed / Waiting for first message / Receiving messages ✓, Check again; Reconnect card; Coexistence card with contacts/history import status), **Settings** (all ⋮ items in one place), **Move / Disconnect** (5 steps: export Contacts CSV + Campaign reports CSV, IDs to copy, what new provider needs, Disconnect; owner-only **Danger zone → Deregister number…**, type-to-confirm; Meta cap 10 deregistrations / 72 h).
- Disconnect: export prompt → type number → pauses campaigns, scheduled → drafts, stops reminders/waiting steps; frees plan slot; data kept; logged in Activity.
- Connect: Embedded Signup "Connect a new number" or "I already use the WhatsApp Business app on this number" (coexistence: QR scan, history ≤6 months 1:1, media ≈2 weeks, groups never, 20 msg/s fixed, open app every 14 days). **Advanced: connect with an access token** (System User token, Check token → names source app + expiry warning, App Secret for own apps, Automatic vs Manual webhook, PIN only if unregistered, step checklist). Android app hands Embedded Signup to Chrome.
- Reconnect without disconnecting, works on full plan; cards for disconnected / error 190 expired / error 100 lost permission / stopped sending updates.
- Health refreshed from Meta every 6 h + on Meta webhook; problem cards also emailed (+ reminder after 3 days).
- Permissions: Read (no IDs, no ⋮), Number settings, Connect/disconnect; Deregister owner-only.

### 1.20 Account, Security, Subscription, Support
Source: https://meapi.in/learn/account/account-security/ , https://meapi.in/learn/account/sign-in-faster/ , https://meapi.in/learn/account/subscription/ , https://meapi.in/learn/account/gst-invoices/ , https://meapi.in/learn/account/support/ , https://meapi.in/learn/account/whatsapp-alerts/ , https://meapi.in/learn/getting-started/payment/ , https://meapi.in/learn/getting-started/signup-and-plans/

- **Account** (owner): name, phone, password, Refer & earn (when offered), **Notifications · WhatsApp alerts** card (Send my account alerts on WhatsApp switch, Number + verified state, Verify with a code / Change number). Alerts: Welcome, Payment received, Renewal reminder (7/3/1 days), Plan expired, Number problem, Support ticket, New sign-in, Codes. STOP to alert number disables alerts + codes.
- **Security**: Two-factor (TOTP QR + key, Turn on, 10 backup codes once, New backup codes; 12 h no-reprompt same device; Trust this device 30 days), **Passkeys** (name, Add a passkey, rename, remove, Synced badge), **Trusted devices** (approx location, until; Remove / Remove all), **Recent sign-ins** (method: password/code/backup/passkey/trusted device; failed tries). New-device email. Password or 2FA change revokes trusted devices + signs out elsewhere.
- **Confirm it's you** step-up (few-minute window) for: password, email, 2FA, passkeys, create API key/webhook, reveal number webhook verify token, Razorpay keys, deregister number.
- Read-only **support sessions**: banner while active, logged, cannot send/change.
- **Subscription** (owner): Current plan (name/TRIAL, numbers used/limit, Active/Expired, Validity/Lifetime, Price with GST), Usage this month (template messages from panel), **What your plan includes** bars (WhatsApp numbers, Agents, Contacts, Campaign messages this month, Live chatbots and rules, Active reminder rules; amber 80 %, red 100 %; "unlimited"; Add-ons listed), plan cards marked Renew / Upgrade / Downgrade / Buy with New period, diff box (arrows up/down), downgrade over-usage warning, **Have a coupon code?** (re-validated at pay; per-plan prices; reasons: expired / not this plan / yearly only / already used / new customers only), private custom plans, breakdown Plan price + GST 18 % = Total, pay buttons Razorpay / PayPal / UPI (QR + UTR) / USDT (TRC20/BEP20/ERC20/Binance Pay); status bars Payment under review / not approved (reason, Pay again) / Finish payment (reference valid 24 h); **Paid add-ons** list (Contact us to add); **Invoices** (number e.g. MEAPI/26-27/0012, PDF, available after expiry; **Billing details**: Billing name, GSTIN validated → state, Billing address, Invoice email); CGST+SGST vs IGST; **Skipped while your plan was not active** card.
- Limit enforcement points: add/re-enable agent, add/import contacts (all-or-nothing), publish chatbot, enable reminder rule, send campaign (monthly counter resets 1st UTC). Message: "Your plan allows … — you have …".
- Renewal stacks after current end date; trial → starts today; limits apply on payment approval.
- **Expiry = billing-only mode**: owner sees only Subscription/Account/Support; agents blocked; API keys stop; campaigns/reminders/chatbots paused; inbound still stored; nothing late-sent on renewal (skipped list).
- Reseller-sold accounts: Subscription shows partner's plans/prices/payment details or "Please contact <partner>"; partner-unpaid → "paused because of a billing issue with your provider"; partner package gating "… is not included in your account. Ask your provider to enable this."
- **Support** tickets: Subject, About (Billing and plans / Panel problem / WhatsApp-Meta / Account and sign-in / Something else), How urgent (Not urgent / Normal / Blocking my work), Details; #number; statuses Waiting for support / Support replied / Resolved / Closed (closed not reopenable); email replies with View and reply; AI assistant may answer first (Helpful? 👍/👎; write "human"); no attachments.
- **MeAPI Assistant**: on website, in-panel Ask MeAPI (reads own account within role scope: plan, invoices, numbers/quality, failed messages+codes, template rejections, webhook arrival), tickets, WhatsApp. Safe actions only (resend invoice, set-password email, refresh number state, internal note, close ticket). Auto-escalates refunds, disputes, security, bans, uncertainty, upset users. Double-checked privacy filter (pre + post). Default model provider Anthropic.

### 1.21 Signup and trial
Source: https://meapi.in/learn/getting-started/signup-and-plans/ , https://meapi.in/learn/getting-started/payment/

- Signup fields: Full Name, Email, WhatsApp number, password ×2 (≥8, strength bar, eye), Send my account alerts on WhatsApp + Verify this number (optional OTP), separate marketing opt-in "Send me updates on WhatsApp", Choose Your Plan (Free Trial ≈3 days or paid card incl. GST), payment method by country (+91 → Razorpay / UPI QR / USDT; others → PayPal), coupon. Buttons: Create Free Account / Pay ₹… & Sign Up / Create account & pay by UPI / … USDT. Lands signed in on WhatsApp Numbers → Add a number.
- UPI QR / USDT signups get trial immediately while staff verify UTR / tx hash.
- Trial emails: "Connect your WhatsApp number…" (day 1 if none) and "Your MeAPI trial ends today".
- One trial per email and per WhatsApp number.

### 1.22 Partner / reseller panel (`admin.meapi.in`)
Source: https://meapi.in/learn/partners/choosing-your-partner-plan/ , https://meapi.in/learn/partners/adding-your-first-customer/ , https://meapi.in/learn/partners/connecting-your-domain/ , https://meapi.in/learn/partners/partner-billing/ , https://meapi.in/learn/partners/partner-add-ons/ , https://meapi.in/learn/partners/landing-page-and-user-guide-add-ons/ , https://meapi.in/learn/partners/how-to-start-whatsapp-api-business/ , https://meapi.in/learn/partners/helping-customers-manual-connect/

- Partner tiers: **Referral partner** (link, 20 % of payments for first 12 months pre-GST, payout ≥₹1,000), **Reseller** (MeAPI brand, own prices, ₹0 fee), **Free White-label** (own brand/domain; must first pay 1 customer account ₹2,000; conditions: 3 paid in 3 months then ≥1 live paid; domain "sleeps" after 60 days without live paid), **Paid White-label** (₹19,999/yr, 10 free accounts), **2-Year White-label** (₹34,999/24 mo, 25 free, own Meta app + priority support included, ≥1 live paid condition).
- Customer plans partners sell: **Bulk + Inbox** (2 agents, 1 number, unlimited contacts/campaigns; no chatbots/AI/reminders/appointments/forms/commerce/integrations/API/pipeline) and **All Features + API** (5 agents, 3 numbers). Cost per customer/yr: Reseller ₹1,800/₹2,800; Free WL ₹2,000/₹3,000; Paid/2-yr WL ₹1,500/₹2,500. Volume discount 10 % ≥50, 20 % ≥100 live paid. Prorated by day to partner billing date.
- Partner sidebar items named: Paid Licenses (Create Paid), Demo Licenses (Create Demo), Licenses (sub-admin login: Create License), Customer payments (Approve UPI/bank), My prices & payments (per-plan price + Razorpay/UPI/bank methods), Panel Branding (brand, address, contacts, logo, colours, help URL), Custom domains, Landing page & guide, Own Meta app, Android app, Billing (Your plan Upgrade / Downgrade at period end, Payment requests, Receipts, History, Add-ons card), Partner Guide (in-panel docs).
- Create license form: Customer Name, Email, WhatsApp Number, Customer plan (shows partner cost), License Duration (e.g. 1 Year) → customer emailed 72 h set-password link (partner never sees password).
- Customer detail Plan card: **Mark as paid** (Plan, Paid by, Amount, Reference; irreversible), Add-ons you can sell (Extra WhatsApp Number ₹750/yr, Extra Agent ₹750/yr; Stop renewing), Change plan, Extend.
- Sign-up link `https://<partner-domain>/userlicense-signup` → always free trials; trial cap per partner plan; "sign-ups are closed" if full or domain asleep.
- Custom domain: CNAME on subdomain; status Waiting for DNS → Getting SSL → Live; Needs attention / Switched off / Asleep; auto SSL renew; ≤5 domains; Check now (rate-limited).
- Partner billing: yearly in advance, one billing date; payment requests (Plan / Renewal / Customers added (due 7 days) / Add-on); pay online or UPI/bank/USDT with proof (UTR, screenshot, note) → under review; reminders 30/7/3/1 days; grace then **all partner customers paused** (sign-in + read inbox, sending stopped, popup names partner).
- Add-ons: Branded Landing Page / Branded User Guide (₹1,500–3,500 one-time, live in 2 working days, editable sections, plan-aware guide + PDF), Own Meta app (₹2,999/yr; Tech Provider review required), Branded Android app (₹9,999 setup + ₹3,999/yr; APK + AAB; status Payment pending → Paid → Building → Published).
- Partners must accept Partner Agreement and turn on 2FA at first sign-in.

---

## 2. Automation engine

Source: https://meapi.in/learn/automation/triggers/ , https://meapi.in/learn/automation/flow-builder-basics/ , https://meapi.in/learn/automation/message-steps/ , https://meapi.in/learn/automation/logic-steps/ , https://meapi.in/learn/automation/data-and-team-steps/ , https://meapi.in/learn/automation/ai-and-commerce-steps/ , https://meapi.in/learn/automation/testing-and-versions/ , https://meapi.in/learn/automation/automation-overview/ , https://meapi.in/learn/automation/built-ins/ , https://meapi.in/learn/automation/chatbot-templates/ , https://meapi.in/learn/automation/auto-reminders/ , https://meapi.in/learn/automation/business-hours/

### 2.1 Model
- One engine, two kinds: **Chatbot** (conversational, can wait, one per chat at a time) and **Rule** (= chatbot with "Background rule (runs next to chatbots)" on; cannot use waiting steps; many can run per message; "Stop other rules after this one").
- Safety: chatbots start only from customer messages or explicit events (no bot-to-bot loops); run cap **50 steps**, same step visited **3×**, **5 jumps** between chatbots; agent reply pauses bot **2 h**; Human handoff pauses **12 h**; window enforced (template needed or bot stops).
- Two bots on same keyword → only one wins.

### 2.2 Triggers (17 tiles)
- **New message** — every inbound unless another chatbot is talking (intended for rules).
- **Match keyword** — keywords CSV; Match Exactly / Contains / Starts with / Regular expression; button taps count.
- **Click-to-WhatsApp ad** — optional ad ID list.
- **New order** — Store; Event: New order / Order fulfilled (Shopify) / Order completed (Woo) / Abandoned checkout / Any.
- **Payment** — payment link paid / fails or expires / either.
- **Form submitted** — one form or Any form; answers as `{{field}}`.
- **Incoming webhook** — per-chatbot POST URL + `X-MeAPI-Secret` (shown after draft save); body `{ phone, vars:{…}, id }` (`id` dedupe).
- **Opt-in** — START after opt-out, widget consent, opt-in link/QR, first CTWA message, API `opted_in:true`; choose which sources.
- **Date-based** — contact date field; Every year (birthday) / Every year (anniversary) / Once on that date; Days before; At (time).
- **Tag added** — optional tag list (empty = any).
- **Deal created** — pipeline or any.
- **Deal stage changed** — pipeline, Moved to stage (or any; incl. Won/Lost).
- **First message ever**.
- **Nothing else matched** — catch-all.
- **Outside business hours** — At most once every N hours (default 12).
- **Not answered** — Unanswered for N minutes (default 60).
- **Started by hand** — agent starts from inbox, or Go to another chatbot.
- Trigger panel extras: **Runs on these numbers**; **Only if…** condition groups (All of these / Any of these); Background rule toggle.

### 2.3 Step catalogue (Bot actions panel groups: Messages, Logic, Data, Team, Sales, AI, Commerce & apps)
- **Messages** (single "Message" step with Message type): Send message/text (4,096, link preview), Image (5 MB, caption 1,024), Video (16 MB), Audio (16 MB), Document (100 MB, File name), Sticker, Location, Contact card, **Reply buttons** (≤3×20, header text/image/video/doc, footer), **Link button** (CTA URL with variables), **List** (≤10 rows, sections, 24/72 chars), **Ask for location**, **WhatsApp Flow form** (Button label, answer Prefix, Send as draft for testers), **Product** (Catalog ID + retailer ID), **Product list** (≤30), **Template** (header file/var, body vars, URL suffix, Coupon code, carousel card images/vars). Files go to reusable media library. Optional "If the 24-hour window is closed" fallback template on message steps.
- **Logic**: **Ask question** (Save to field; validation Any text / Number / Email / Phone / Date / Anything; invalid message; retries 0–5 (default 2); window-closed template; exits answered / gave up), **AI Router** (intents name+description; min confidence 0–1 default 0.50; extra guidance; exits per intent + other), **Condition** (multi-rule AND/OR; sources Customer message, Field/answer, Contact tag, Contact, Conversation (status, assignee), Business hours, 24-hour window, Time of day, Day of week, WhatsApp number, Contact segment; operators is, is not, contains, not contains, starts with, ends with, is set, is empty, is a number, greater than, less than, matches regex), **Smart wait** (optional message first; timeout; save reply; exits replied / no reply in time), **Delay** (minutes/hours/days ≤90 days; Stop if the customer replies), **Go to another chatbot**, **Go to step**, **Wait for the next message** (hold chat in this bot N minutes; save next message), **A/B split** (5 % steps, sticky per contact), **Randomizer** (2–6 weighted paths), **Business hours check** (open/closed), **End chatbot**.
- **Data**: **Save variable** (save on contact default on), **Set / remove tag**, **Update contact** (name + multiple fields), **Save WhatsApp number** (→ `whatsapp_number`), **HTTP request** (GET/POST/PUT/PATCH/DELETE, URL/headers/JSON body with vars, response path mapping `data.status`, `items.0.name`; public hosts only; 10 s timeout; exits success (2xx) / failed), **Google Sheets: add row** (Apps Script web app URL, column→value map).
- **Team**: **Assign** (Next available round-robin / Team / specific agent), **Human handoff** (optional message, Hand to Anyone/Next available/team/agent; ends bot; 12 h pause), **Add note**, **Notify agent** (Everyone online / assigned agent / specific agent; panel alert), **Set chat status** (Open/Pending/Resolved).
- **Sales**: **Create deal** (Pipeline, Stage, Title, Value, Owner = assigned agent / account owner / named, Tags; outputs `{{deal_id}}`, `{{deal_title}}`, `{{deal_stage}}`), **Move deal stage** (to stage; Won/lost reason; exits moved / no deal).
- **AI**: **AI reply** (pick AI bot; exits answered / needs human), **AI classify** (Categories CSV → field, default `sentiment`), **AI summarize** (→ field `summary`, optional internal note).
- **Commerce & apps**: **Send payment link** (Razorpay; Amount ₹ with vars, Description, text, button label, expiry minutes default 1,440; waits; exits paid / failed / expired), **Order status lookup** (Shopify/Woo by order number; exits found / not found; vars `order_status`, `order_items`, `order_total`, `order_tracking_url`, `order_tracking_number`, `order_status_url`…), **Book appointment** (message, button, Service, booked/no-slot messages, Offer reschedule/cancel (default on), all customer-facing strings editable, day/time language EN/HI/GU; list of 8 free slots grouped by day + More dates + None of these; slot hold + Confirm ✅ / Another time; race-safe; exits booked / cancelled / no time found; vars `appointment_day`, `appointment_time`, `booking_action` = new/rescheduled/kept/cancelled), **Abandoned cart message** (pre-labelled Template step), **Webhook out** (HTTP request preset POST; empty body sends contact + run answers).
- Terminal steps (no outputs): End chatbot, Human handoff, Go to another chatbot, Go to step.

### 2.4 Variables
- `{{name}}`, `{{first_name}}`, `{{phone}}`, `{{message}}` (last inbound), any contact custom field, any run answer, `{{payment_amount}}`, order_* , deal_* , appointment_* , `{{booking_action}}`, `{{agent_name}}` (quick replies), Flow answers `{{field}}`, webhook `vars`. Insert menu in every text box; "+ Add a custom field".
- Char counters assume `{{name}}` = 25 chars, other vars = 50 ("up to … with variables"); over-limit fields block save/publish (no truncation).

### 2.5 Builder UX
- Top bar: back, name + On/Off switch, **Add field**, **Versions**, **Check**, **Stats** (live only), **Test**, Save draft (Ctrl+S), **"N to finish"** jump button, Publish / Publish changes.
- Left Bot actions panel (searchable, collapsible rail, remembered). Right Step settings panel (collapsible). Canvas full width.
- Output dots: required unconnected = pulsing amber; optional fallbacks = grey dashed; + beside dot adds connected step; drag to empty canvas creates empty step; drag action from panel; one line per output (reconnect replaces); hover line → red × delete; drag line end to reroute.
- Floating toolbar: add step, bot actions, note (canvas sticky note), undo, redo, copy, paste, delete, **Tidy up** (auto-layout), find a step, zoom to fit, minimap, snap to grid, keyboard shortcuts, full screen. Shift-drag multi-select.
- Incomplete step → amber border + reason ("Write the message", "Pick a template", "Add the file", "Set the button link"); publish blocked until zero.
- Mobile/touch mode: full-screen step editor, "What happens next" list with Add step per path, ⋯ menus.
- Template-derived bots show **New version available → Create updated copy** (never mutates user's bot).

### 2.6 Testing, stats, versions
- **Test** panel ("Test this chatbot"): runs current draft with nothing sent; type as customer or Start; tap buttons; "Waiting for the customer's reply" / "Chatbot finished"; **Saved answers** list; path lights up on canvas; HTTP/payments/order lookups simulated; delays shown not waited; Start over.
- **Check**: server-side full validation → "Looks good — ready to publish" or red "N to fix" bar + Show, steps marked.
- **Publish**: optional "What changed?" note; re-validates; needs Automation → Publish permission. In-flight chats finish on their starting version; new chats use new version immediately.
- **Stats** (live version, last 30 days): per-step counter; hover = reached / completed / dropped.
- **Versions**: row per publish (number, Live badge, date, note, publisher); **Compare** (steps +/−/~ and connection changes vs draft); **Load as draft**; **Roll back** (live + draft at once; needs publish permission).

### 2.7 Chatbot templates
- Automation → Templates: search, industry filter, bot type filter, featured first; language EN / हिन्दी (beta) / ગુજરાતી (beta); preview = **Chat preview** run by real engine + Flow diagram; Use this template → setup form (only fields used: Business name, Opening hours, Address, Maps link, Phone, Website, Catalogue link, Payment link, Review link; Hand over to; Trigger keywords) → Create draft.
- 9 generic types: Welcome + main menu, Lead capture & qualification (creates deal), Appointment/visit booking, Order status & support, FAQ + talk to a person, Feedback/rating (1–5, review link vs alert), Catalogue/price enquiry, Payment reminder & collection (tag `payment_due`; Already paid → UTR), Re-engagement (tag `re_engage`). **136 bots across 41 industries**. Plus 15 "Classic starter chatbots".

### 2.8 Built-ins
- Welcome message (once, first message ever; optional continue-in chatbot), Away message (outside hours; once per N h, default 12), both skipped if a chatbot answered. Drip sequences (name, trigger e.g. tag added, steps with Send after min/h/days, Text or Approved template, "Stop when the customer replies").

### 2.9 Auto reminders (separate scheduler)
- Page cards per rule: when, template, scheduled/sent/skipped-failed last 30 days, est. Meta cost; per-rule switch; global "Reminders are running" pause; views Log (`?view=log`) and Reports (`?view=report`).
- Types: Before/after a date (contact field or deal expected close / deal date field), Repeating (every N days/weeks/months or day of month), No-reply follow-up, After an event (tag added/removed, deal reaches stage, API event).
- 10 recipes: appointment, payment due, EMI, renewal, birthday/anniversary, fee/class, no-reply follow-up, abandoned cart, after-visit feedback, document pending. Recipe suggests template with **Submit to Meta** inline + category/cost badge.
- Editor: Send times list (N min/h/days before/after + time of day), repeat until Stop after; next-sends preview for a sample date incl. quiet-hour shifts; Message = template + var mapping (name, reminder date/time, contact/deal field, fixed) or free text (window only) or **Start a chatbot**; **Stop when** (reply, **Already paid** button → asks UTR + tag `payment_claimed`, payment link paid, keyword, tag added/removed, event, deal reaches stage, deal leaves stage); **Who gets it** (numbers, only tag, never tag, saved segment, only opted-in, quiet hours on/off); Save and turn on / Save as draft.
- Settings: quiet hours (default 9 am–9 pm IST), **max 2 reminders per contact per day** across rules, **skip if > 3 h late** after downtime; hold at 95 % of messaging limit and retry in 1 h.
- Log statuses: Scheduled, Sent, Delivered, Read, Replied (within 7 days), Failed, Skipped, Cancelled + reason. Report: funnel sent→delivered→read→replied, Goals, problems, est. cost.

---

## 3. Developer API

Source: https://meapi.in/docs/ , https://meapi.in/docs/getting-started/ , https://meapi.in/docs/authentication/ , https://meapi.in/docs/messages/ , https://meapi.in/docs/messages/text/ , https://meapi.in/docs/messages/templates/ , https://meapi.in/docs/messages/media/ , https://meapi.in/docs/messages/interactive/ , https://meapi.in/docs/messages/status/ , https://meapi.in/docs/contacts/ , https://meapi.in/docs/templates/ , https://meapi.in/docs/reminders/ , https://meapi.in/docs/errors/ , https://meapi.in/docs/rate-limits/ , https://meapi.in/docs/24-hour-window/

### 3.1 Basics
- Base URL: `https://login.meapi.in/api/v1` (same host as panel).
- Auth: `Authorization: Bearer mk_live_…` or `X-API-Key: mk_live_…`. Prefix enforced. Keys stored hashed, shown once, named, ≤20 active per account, optionally scoped to one number. Created by owner or role with Developer → Create/revoke.
- Number selection: `channel_id` (body or query); number-scoped key + other channel → `403 CHANNEL_NOT_ALLOWED`; all-numbers key defaults to default number.
- No SDKs; examples in curl, Node.js (fetch/Express), PHP (curl), Python (requests/Flask).
- Phone normalisation: E.164; ≤10 digits without `+` assumed India.
- Server-side 24 h window check → `409 WINDOW_CLOSED`; opt-out check → `403 OPTED_OUT`.

### 3.2 Endpoints
| Method | Path | Purpose / key params |
|---|---|---|
| POST | `/messages` | Send any type. `to` (req), `type` = text (default) / template / interactive / image / video / audio / document / sticker (case-insensitive; `template` object implies type), `name` (sets contact name if empty), `channel_id`. Returns **202** `{message:{id,wamid:null,status:"pending",type,to,error,created_at}, conversation_id, contact_id}`. Async send queue. |
| — text | | `text` (≤4,096; also `{body}` accepted), `preview_url` |
| — template | | `template.name`, `template.language` (string or `{code}`, default `en_US`), `template.components` (Meta format; header media link; named params via `parameter_name`; URL button `sub_type:"url"`, `index`; auth OTP in body + button) |
| — media | | object named by type or `media`: `link` (https, public) or `id` (Meta media id), `caption`, `filename` (document) |
| — interactive | | Meta format: `button` (≤3 reply, 20-char titles, ids ≤256, header text ≤60 or media, footer) / `list` (`action.button` ≤20, ≤10 rows across ≤10 sections, row title 24, desc 72) |
| GET | `/messages/{id}` | Status: pending / sent / delivered / read / failed (+`error`); forward-only except failed; `to` digits without `+`. |
| GET | `/contacts` | `page`, `limit` 1–200 (default 50), `q` (name/profile name/digits), `tag`, `updated_since` (ISO), `channel_id`. Returns `{page,limit,total,contacts:[{id,phone,name,tags,fields,opted_out,opt_in_source,opt_in_at,last_message_at,created_at,updated_at}]}` sorted by id asc. |
| POST | `/contacts` | Upsert by phone (201 created / 200 updated). `phone` (req), `name` (≤190; null clears), `tags` (add; ≤50 chars each, ≤100 per contact), `remove_tags`, `fields` (merge; null deletes; key normalised to `[a-z0-9_]` ≤64; value text ≤1,000; objects stored as JSON text), `opted_in` (true = consent + clears opt-out + source `api` + fires Opt-in flows; false = opt out silently), `channel_id`. Date fields (`payment_due`, `appointment_at`, `renewal_date`, `birthday`) re-plan reminders. |
| GET | `/templates` | Approved templates of the number's WABA: `name, language, category, components` (Meta shape). |
| POST | `/reminders` | One-off reminder: `phone` (req), `at` (ISO with offset, future), `template {name, language?, variables?}` (variables: string / `{field}` / `{contact:"name"}`) or `text` (window-only at send time), `external_id` (≤120 `[A-Za-z0-9_.:-]`, idempotent → 200 `created:false`), `note`, `name`, `channel_id`. 201 returns reminder `{id, external_id, status, reason, note, source, rule, contact, scheduled_at, sent_at, replied_at, message_id, cost_estimate}`. |
| GET | `/reminders` | Filters `phone`, `external_id`, `status` (scheduled/sent/failed/skipped/cancelled), `limit` 1–200, newest first. |
| GET | `/reminders/{id}` , `/reminders/by-external-id/{externalId}` | Read one. |
| PATCH | `/reminders/{id}` or `/by-external-id/{x}` | Change `at`, `note`, `template`, `text` (only scheduled one-off/API reminders). |
| DELETE | `/reminders/{id}` or `/by-external-id/{x}` | Cancel scheduled (409 if sent); `?stop_rule=true` stops rule sequence for that contact. |
| POST | `/reminders/events` | `phone` (req), `event` (`[a-z0-9_]`), `external_id` (dedupe), `fields` (saved first), `tags`. Returns `{event, contact, reminders_started, reminders_stopped}`. |

- Reminder statuses: scheduled, sent, delivered, read, replied (≤7 days), failed, skipped, cancelled. `cost_estimate {amount, currency, category, note}` from Meta list rates.
- Not in public API: campaigns, conversations/inbox read, deals, appointments, flows, media upload, template creation.

### 3.3 Errors
- Shape: `{ "success": false, "error": { "code", "message" } }`; branch on `code`. Invalid JSON (400) and 500 use `{ success:false, message }`.
- Codes: 400 `INVALID_NUMBER`, `BAD_PHONE`, `MISSING_TEXT`, `TEXT_TOO_LONG`, `MISSING_TEMPLATE`, `MISSING_MEDIA`, `BAD_MEDIA_LINK`, `BAD_INTERACTIVE`, `BAD_TYPE`, `BAD_FIELDS`, `NO_CHANNEL`, `BAD_TIME`, `TEMPLATE_NOT_APPROVED`, `BAD_EXTERNAL_ID`, `BAD_EVENT`; 401 `NO_API_KEY`, `INVALID_API_KEY`; 402 `SUBSCRIPTION_EXPIRED`; 403 `ACCOUNT_SUSPENDED`, `CHANNEL_NOT_ALLOWED`, `OPTED_OUT`; 404 `NOT_FOUND`; 400/403/404 `REQUEST_FAILED`; 409 `WINDOW_CLOSED`, `NOT_SCHEDULED`; 429 `RATE_LIMITED`; 500.
- Template/media problems surface after 202 as `failed` with Meta error.

### 3.4 Rate limits
- **120 requests/min per API key**; headers `RateLimit-Policy: 120;w=60`, `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset` (seconds); 429 + `Retry-After`. Failed-auth requests not counted.
- Sends queued and handed to Meta one-by-one per account at Meta pace; bulk → use campaigns.

### 3.5 Outgoing webhooks
Source: https://meapi.in/docs/webhooks/ , https://meapi.in/docs/webhooks/signatures/ , https://meapi.in/learn/developer/outgoing-webhooks/

- ≤5 endpoints/account; public https only (private/local IPs refused, re-resolved before every attempt — SSRF guard); per-endpoint event subscription (Edit events keeps URL/secret); On/Off (off = not queued); signing secret shown once; New secret.
- Envelope: `{ id (uuid), event, created_at, data }`.
- Headers: `Content-Type: application/json`, `User-Agent: MeAPI-Webhooks/1.0`, `X-MeAPI-Event`, `X-MeAPI-Delivery` (= id, stable across retries), `X-MeAPI-Timestamp` (unix s, per attempt), `X-MeAPI-Signature`; duplicated as `X-Webhook-*`.
- Signature: `sha256=` + hex HMAC-SHA256(secret, `timestamp + "." + raw_body`); reject if >5 min skew; constant-time compare.
- Delivery: 2xx within **10 s**; no redirects; response body >64 KB = failure; retries at **1, 5, 30, 120, 360, 720 min** (7 attempts ≈20 h) then failed; manual retry from delivery log (last 50). At-least-once, unordered.
- Events:
  - `message.received` — `message {id, wamid, type, text, caption, filename, has_media, timestamp, referral, reply}`, `contact {id, phone, name}`, `channel {id, phone}`, `conversation_id`. Types: text, image, video, audio, document, sticker, location, contacts, interactive, button, reaction, order, edit, unsupported. `text` gets a synthetic description for non-text (`[image]`, `[location] lat, lng`, `[contact] Name`, `[reaction] 👍`, `📋 Form submitted`, `🛒 Order received`). Media not included. `referral` = CTWA ad object. `reply {id,title}` for button/list. Deduped on Meta redelivery.
  - `message.status` — `message {id, wamid, status, error}`, `recipient`, `channel {id}`, `conversation_id`, `timestamp`; delivered / read / failed (sent rarely); forward-only; failed may repeat; covers API + inbox + automations; campaigns only if "Show these messages in the Inbox".
  - `message.echo` — coexistence app-sent messages; `sent_from: "whatsapp_business_app"`; never for imported history or MeAPI-sent.
  - `contact.opted_out` / `contact.opted_in` — `contact`, `keyword` (raw text or null), `source` (`keyword` / `panel` / `api` / `link` / `widget`), `channel`. Keyword fires every time; others only on real state change.
  - `reminder.sent` / `reminder.failed` / `reminder.skipped` — `reminder {id, external_id, source (rule/one_off/api), sequence, rule {id,name}, reason, scheduled_at, message_id, cost_estimate}`, `contact`, `channel`.
  - `webhook.test` — Send test only; not subscribable.
- New endpoint defaults: message.received, message.status, contact.opted_out ticked.

### 3.6 Inbound trigger endpoints (not under /api/v1)
Source: https://meapi.in/learn/integrations/incoming-webhooks/ , https://meapi.in/learn/automation/triggers/

- Incoming-webhook integration URL (one template send) and per-chatbot Incoming webhook trigger URL; secret via `X-MeAPI-Secret` / `X-Webhook-Secret` / `?secret=`; idempotent on `id`.

---

## 4. Limits, quotas and numbers

Source: pages cited above; plus https://meapi.in/learn/connect/messaging-limits/ , https://meapi.in/learn/help/faq/ , https://meapi.in/docs/guides/coexistence/

| Area | Number |
|---|---|
| API | 120 req/min/key; ≤20 active keys; ≤5 webhook endpoints; webhook 10 s timeout, 64 KB body cap, 7 attempts/≈20 h, 5 min signature skew; delivery log 50 |
| Contacts | import ≤20,000 rows, ≤10 MB CSV; tag ≤50 chars, ≤100 tags/contact; field key ≤64, value ≤1,000; name ≤190; list limit 1–200 |
| Messages | text 4,096; caption 1,024; image 5 MB; video/audio 16 MB; document 100 MB; sticker 100 KB 512×512; inbox attachment 64 MB; voice note 10 min |
| Interactive | 3 buttons × 20 chars; list 10 rows / 10 sections, row 24, desc 72, button 20; header/footer 60; text with buttons 1,024 |
| Templates | body 1,024; header 60; footer 60; ≤10 buttons; URL buttons 2; call 1; coupon ≤15; carousel 2–10 cards, card text 160; LTO headline 16, body 600; multi-product ≤30; auth expiry 1–90 min; library 170+; pause 3 h → 6 h → disabled |
| Flows | ≤10 screens; option 30 chars; image 300 KB; responses tab 200; Flow JSON v6.0 |
| Quick replies | ≤5 messages each |
| Automation | 50 steps/run; step revisit 3; 5 chatbot jumps; agent pause 2 h; handoff pause 12 h; delay ≤90 days; HTTP 10 s; ask retries 0–5 (default 2); AI Router conf default 0.50; randomizer 2–6; A/B 5 % steps; stats 30 days; away once/12 h; not-answered default 60 min; 17 triggers; 136 template bots / 41 industries |
| Reminders | quiet hours 9–21 IST; 2/contact/day; skip if >3 h late; hold at 95 % of limit, retry 1 h; replied window 7 days; external_id ≤120 |
| Payments | Razorpay link default expiry 1,440 min (24 h); UPI/USDT reference 24 h |
| CSAT | once/12 h/chat, window only |
| Notifications | 1 per chat per minute; reminder-failure push ≤1/15 min |
| AI | KB file 20 MB; summary from last 80 msgs; suggestions from last 20; monthly USD cap; replies/conversation/24 h cap |
| Numbers | QR links ≤2,000/number, prefill ≤140; profile About 139 / Desc 512 / Address 256 / Email 128 / 2 websites; Meta load ≤1 per 30 s; health refresh 6 h; display name 10 changes/30 days, approval expires 14 days; deregister 10/72 h; limit bar amber 70 % red 90 % |
| Meta tiers | 250 → 2,000 → 10,000 → 100,000 → unlimited per portfolio/24 h; throughput 80 msg/s (1,000 eligible); coexistence 20 msg/s; coexistence history 6 months, media ~2 weeks; app open every 14 days (linked 30) |
| Meta pricing (per docs) | 1,000 free service msgs/number/month from 1 Oct 2026; utility templates charged inside window from 1 Oct 2026 |
| Security | 2FA 12 h same-device; trusted device 30 days; Remember me 30 days; 10 backup codes; WhatsApp OTP 10 min, 5 tries, 15 min cooldown; reset link 1 h; agent password ≥6, owner ≥8; session 1–30 days; idle min 5; Android owner session 90 days; fingerprint relock 30 s |
| Plans | trial ≈3 days; plan bar amber 80 %; GST 18 %; partner set-password link 72 h; partner domains ≤5; referral 20 %/12 months, payout ≥₹1,000 |
