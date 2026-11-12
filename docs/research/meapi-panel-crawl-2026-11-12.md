# MeAPI owner panel — screen-by-screen crawl (12 Nov 2026)

Signed-in, read-only inspection of the MeAPI **account owner** panel (login.meapi.in), done in the
Claude browser pane. Every sidebar section, its tabs and the dialogs behind its main buttons were
opened. Nothing was saved, sent, published or deleted. No customer names, numbers, message contents
or keys from that account are recorded here — only the product structure.

Not covered: the **Agent** login view and the **partner/reseller panel** (separate logins).
Public pages and docs are in [meapi-public-features.md](./meapi-public-features.md) and
[meapi-panel-and-api.md](./meapi-panel-and-api.md).

## Shell

- Sidebar groups: **Overview** (Home, Analytics, Reports) · **Messaging** (Inbox, Quick replies, Orders,
  Sales pipeline, Appointments, Campaigns, Templates) · **Audience** (Contacts) · **Automation**
  (Automation, Auto reminders, WhatsApp Flows, AI & Knowledge) · **Grow & connect** (Growth tools,
  Integrations, Developer) · **Account** (WhatsApp Numbers, Agents & roles, Subscription, Account,
  Security, Support). Footer: signed-in user + role, Android app link, Sign out.
- Top bar: Ctrl-K page search (command palette listing every page), **number switcher** (per-number
  context; red dot when the number needs attention), theme toggle (system/light/dark), **Ask MeAPI**
  AI assistant (reads the account within the user's role; "Talk to a person" escalates to a ticket),
  notifications bell, account menu. Each page header has a "?" link to the matching help article.

## Home

- Greeting + "last 14 days on this number". Buttons: Analytics, New campaign.
- **Needs your action** cards generated from Meta health (e.g. quality dropped to Medium): what it
  blocks, numbered fix steps, "How to fix" help link, **Recheck now**. Card clears itself when Meta
  reports it fixed.
- Connection card (business connected, number, name).
- KPI tiles: messages sent (14 d, today), delivered %, read rate, median first response (+ sample size).
- Messages-over-time chart (sent/delivered/read per day).
- Conversations: open, unassigned, started (14 d), resolved (14 d), median resolution.
- Recent campaigns (last 5: name, template, status, progress x/y).
- Number health: quality, daily limit used / tier.
- Plan usage: plan + renewal date, numbers x/y, messages this month, templates / campaigns count, Manage plan.

## Analytics

- Range: 7 / 30 / 90 days or custom dates; **Export CSV**.
- Tiles: sent (+received), delivered %, read % of delivered, failed (% of attempts), conversations
  started (open now, unassigned), resolved, median first response (avg), median resolution (avg).
- Messages per day chart with **Table** toggle (chart ↔ data table).
- **Agent performance** (human replies only, bots excluded): agent, messages, chats, resolved, first response.
- **Busiest hours** heatmap (customer messages by weekday × hour, account time zone).
- **Click-to-WhatsApp ads**: chats started from FB/IG ads in range.
- **Campaign results** (replies within 3 days): campaign, sent, delivered, read (%), failed, replies → links to campaign report.

## Reports

- Campaign delivery only (points to Analytics for conversations/agents). Totals: sent, delivered,
  read, failed (last 30 days). Daily chart. Per-campaign funnel table: status, total, sent,
  delivered, read, failed, read %.

## Inbox

- List header: **Auto-assign** toggle, **Quick replies** manager, chat-list menu (Mark all as read).
- Filters: Unread (count); Assigned / Unassigned (count) / All; status Open / Pending / Done; search name or number.
  "Load more chats" pagination. Each row: avatar initials, name, relative time, last message preview,
  status chip (Closed), tags.
- Thread: Back, **Chat menu** (Mark as unread, Mark all as read), toggle contact panel, delete message
  from panel. Bot-handoff banner text; time-since-last-reply badge per chat.
- Composer: **24-hour-window gating** — when closed, text box is disabled ("Window closed — send an
  approved template instead"), attachments and forms disabled with tooltips, **Send template** CTA.
  More tools menu; Send approved template; send WhatsApp Flow form (needs open window or a template
  with a Flow button).
- Contact panel: display name (editable), WhatsApp number, **Deals** (Create deal), **Reminders**
  ("Remind…"), Tags (add/remove), **Assigned to**, **Status**, **Conversation labels**, **Pause bot (2h)**,
  **Internal notes** (Add note).

## Quick replies (page)

- Import (CSV, one row per message; rows sharing a shortcut become one reply; "replace same shortcut"
  option), Export, New quick reply, search by /shortcut, name or text.
- Editor: name, /shortcut, **Numbers** (all / choose), **When you pick it**: *Edit before sending* or
  *Send as is*; **Messages sent in this order** (multiple, each with a type: text, photo, document,
  buttons, list, contact card, location); variables like `{{first_name}}`; live preview; note that
  it sends only inside the 24-hour window.

## Orders

- Tabs **Orders** / **Catalog**. Status filters: All, New, Confirmed, Packed, Shipped, Delivered,
  Cancelled. Moving an order along notifies the customer. Orders come from carts sent from the Meta catalog.

## Sales pipeline

- Views **Board / List / Reports**; filters: owner, status, tag, search deal/contact/number.
- Columns show count, total value and **win probability** (New lead 10%, Contacted 25%, Qualified 50%,
  Quote sent 75%, Won, Lost). Drag cards between stages; "Add deal" per column.
- **Pipeline settings** dialog with tabs **Stages / Pipelines / Deal fields**: rename pipeline,
  reorder stages, colour + name + probability per stage, Add stage; Won/Lost pinned last.
- **New deal**: title, value (₹), expected close date, stage, contact search, owner, tags, notes.

## Appointments

- Per number, in the account time zone. Buttons: **Availability**, **Block time**, **New appointment**,
  Today; **Day / Week** views.
- Availability: per weekday on/off with from–to (multiple ranges via "Add hours"), appointment
  length (min), **customers at the same time per slot**, **gap after each**, **earliest booking**
  (minutes from now), **book up to N days ahead**, **hold a chosen time** (minutes), time zone list,
  default service, "Customers can book on WhatsApp" switch.
- Block time: whole days or time range, from/to, reason.
- New appointment: customer search or **walk-in**, only free slots offered (full slots refused), service, note.

## Campaigns

- KPI tiles (sent, delivered %, read %, scheduled). Tabs: All, Active, Scheduled, Completed, Drafts; search.
  Table: campaign (template · audience type), status, when, progress x/y (+ opted-out count), delivered, read, failed.
- **Wizard: Details → Audience → Message → Review**, with Save draft at every step.
  - Details: name (internal), **Send now** or **Schedule** (date-time, local time zone) with
    **Repeat this campaign** (each run re-resolves the audience); **Show these messages in the Inbox** toggle.
  - Audience: **All contacts** · **Filtered** (rule builder over tags and fields, "matching all") ·
    **Upload or paste** (CSV/Excel; first column phone, other columns become variables) ·
    **Retarget** a past campaign: everyone / only readers / only reached / never replied / only failures.
    Live recipient count, opted-out exclusion count, and a **messaging-limit warning** when the
    audience exceeds the number's remaining 24-hour tier.
  - Message: pick approved template, preview, **A/B test** (second version to part of the audience).
- Campaign report: funnel (sent, delivered, read, replied, failed with %), recipient tabs All /
  Delivered / Read / Failed / Pending / **Skipped**, search, failure detail per recipient, **Export**.

## Templates

- Shared across all numbers of the WhatsApp Business Account. Buttons: **Library**, **Sync from Meta**,
  **New template**; filters status, category, language chips; table name, category, type, languages, actions.
- New template step 1: name rules (lowercase/underscores, cannot rename), language (each is a separate
  template; add others by **cloning**), category with guidance (Marketing / Utility / Authentication —
  exactly one variable), **type**: Standard, **Carousel** (≤10 cards), **Limited-time offer**
  (countdown + coupon), **Catalog**, **Multi-product** (≤30 products). Step 2 = components.
- Library: 182 ready templates in English, Hindi, Gujarati across 11 industry groups; filters by
  industry, category, format, language.

## Contacts

- Export CSV, Import CSV (≤20,000, header row, phone/name/tags + any columns), Add contact.
- Tag chips as quick filters; table contact, number, tags, **opt-in**, last message, actions.
- Add contact: number, name, tags, custom fields (usable as campaign variables), **opt-in source + date**.

## Automation

- One engine for **Chatbots** (conversations) and **Rules** (background). Tabs: All, Chatbots, Rules,
  **Templates**, **Built-ins**, **Hours & teams**, **Auto reminders**. Cards show trigger keywords
  (multilingual), Live · version, type, and "N in progress".
- Starter templates gallery filterable by industry, bot type and language (welcome menu, lead capture,
  FAQ + human, appointment booking, order status, feedback/rating, catalogue/price enquiry, payment
  reminder, re-engagement — repeated per industry).
- **Builder** toolbar: Back, On/off + version, Add field (custom contact field), **Versions**, **Check**
  (validation), **Stats** (chats per step, live version, 30 days), **Test**, Save draft, **Publish changes**.
  Canvas: undo/redo, copy/paste, delete, **tidy up (auto-layout)**, find a step, minimap, snap to grid,
  keyboard shortcuts, full screen, sticky notes.
- **Step palette (44)**:
  - Messages: send message, image (5 MB), video (16 MB), audio (16 MB), document (100 MB), sticker,
    location, contact card, reply buttons (≤3), link button, list (≤10 rows), product, product list (≤30),
    ask for location, template, WhatsApp Flow form.
  - Logic: ask question (validation + retries), **AI router** (intent), condition, smart wait (reply
    with timeout), delay, go to another chatbot, go to step, wait for next message, **A/B split
    (sticky per contact)**, **randomizer (weighted)**, business-hours check, end.
  - Data: save variable (optionally on contact), set/remove tag, update contact, save WhatsApp number,
    **HTTP request** (response mapping + error path), **Google Sheets add row**.
  - Team: assign (agent, team round-robin, next free), human handoff, add note, notify agent, set chat status.
  - Sales: create deal, move deal stage.
  - AI: AI reply (knowledge base), AI classify, AI summarize.
  - Commerce & apps: **book appointment** (hold, confirm, reschedule, cancel), **send payment link**
    (Razorpay, paid/failed paths), **order status lookup** (Shopify/WooCommerce), abandoned-cart
    message, webhook out.
- **New rule**: name → opens the builder in rule mode.
- **Built-ins**: Welcome message (first message only, optional "then continue in" chatbot, skipped
  if a bot answered), Away message (outside hours, "at most once every N hours"), Drip sequences.
- **Hours & teams**: per-number business hours on/off, time zone, per day from–to with **Split**,
  **Holidays**; **Agent teams** used by bots/rules for round-robin assignment.

## Auto reminders

- Status banner (sending window, max per contact per day). Tabs: Reminders, **Log**, **Reports**.
  Rule cards: trigger (before/after a contact date field), template, scheduled / sent (30 d) /
  skipped-failed counts, **estimated Meta cost**.
- **New reminder recipes**: appointment (24 h + 2 h; reschedule → team), payment due (−3 d, due day,
  every 3 d; "Already paid" asks UTR), EMI, renewal (30/7/1 d), birthday/anniversary, monthly fee by
  tag, no-reply follow-up (24/72 h), abandoned cart (API event, stops on order_completed), after-visit
  feedback (API event), document pending (tag-driven, every 2 d up to 5), start from scratch.
- **Settings**: time zone, send from/until, max per contact per day, skip if more than N minutes late,
  **test mode** (all reminders go to your own number).

## WhatsApp Flows

- **Import from Meta**, **New form**. Starters: blank, lead form, appointment booking (2 screens),
  feedback/NPS, registration, quote request, order form, customer survey, callback request, support
  ticket. List shows Meta publish state ("Not on Meta yet").

## AI & Knowledge

- Tabs: **AI providers** (bring-your-own key: OpenAI, Gemini, Anthropic, Groq, Mistral, DeepSeek, xAI,
  OpenRouter, Azure OpenAI, custom OpenAI-compatible; marks which support embeddings; keys encrypted),
  **Knowledge bases** (passages + embeddings, hybrid meaning + keyword search; keyword-only fallback),
  **Bots & playground**, **Usage & limits** (monthly spend cap USD, AI replies per conversation per
  24 h, then hand to team + alert; cost per day, by provider/model, by use/bot, failures, **key activity log**).

## Growth tools

- **Website chat widget**: number, business name, button text, greeting, prefilled message,
  **consent checkbox text** (appends `#optin-web` and records opt-in), colour, position, auto-open
  greeting, embed `<script>` + copy, live preview, test link.
- **Click-to-chat link & QR**: number, prefilled message (campaign codes tip), **opt-in link** variant
  (`#optin` → records opt-in, starts published opt-in chatbot), copy/open, QR colour + size + PNG download.

## Integrations

- Shopify, WooCommerce (order confirmation, shipping/completed, abandoned/pending reminders),
  Google Sheets (template per new row), Incoming webhook (Zapier/Make/Pabbly → template),
  **Razorpay** (key id, secret, webhook secret, callback URL, events list, Save & test). Connected list with event status.

## Developer

- **API keys**: name + default sending number (or channel_id). Keys act as the account.
- **Webhooks**: https URL + events (message received, message status, coexistence echo, opted out,
  opted in, auto reminder sent/failed/skipped); retries for 21 h; delivery log (last 50);
  signature docs: `X-…-Event`, `X-…-Delivery` (stable across retries), `X-…-Timestamp`,
  `X-…-Signature = sha256=HMAC(secret, timestamp + "." + body)`, 5-minute tolerance, payload `{id, event, created_at, data}`.
- **API reference**: base `/api/v1`, Bearer key, **120 req/min per key**; `POST /messages`
  (text/template/media, 202 + id), `GET /messages/:id`, `GET /contacts` (page, limit ≤200, tag, q,
  updated_since), `GET /templates`; optional `channel_id`; error envelope with codes NO_API_KEY,
  INVALID_API_KEY 401, SUBSCRIPTION_EXPIRED 402, CHANNEL_NOT_ALLOWED 403, WINDOW_CLOSED 409, RATE_LIMITED 429;
  curl / PHP / Node samples.

## WhatsApp Numbers

- List: Refresh from Meta, plan-limit banner + Add more numbers, "N needs attention — Show it",
  search, sort (default first / quality worst first / status problems first). Card: status, quality
  with **previous value**, messaging limit + used/left in 24 h, display-name status, Load details,
  Reconnect, Open, WhatsApp Manager link.
- Number page tabs:
  - **Overview**: action cards, status, quality, limit, display name, throughput, two-step PIN,
    coexistence yes/no, connected since, last Meta check, Health check, Sync with Meta, Meta IDs.
  - **Profile**: photo, about (139), description (512), address, email, two websites, category list,
    Save at Meta, phone preview; **display name** live/pending + Check status + Change (needs 2FA).
  - **QR & links**: per-number prefilled-message QR codes.
  - **Connection**: Reconnect (re-run Embedded Signup, data kept), webhook receiving status + last
    received + Check again, **Automatic vs Manual** webhook mode, callback URL, verify token (show/copy/regenerate).
  - **Settings**: panel name + Make default; **two-step PIN** set; **blue ticks policy** (on arrival /
    when opened in panel / never); **typing indicator**; Flows encryption key upload; Conversions API
    dataset; WhatsApp Manager link.
  - **Move / Disconnect** wizard: export contacts + campaign reports CSV, PIN handling, Meta IDs to
    give the new provider, what moves with the number.

## Agents & roles

- Tabs **Agents / Roles / Activity**. Agents table: name, role, numbers, status, last sign-in, actions.
  Add agent: name, email, password, role, numbers (all incl. future, or chosen).
- Ready-made roles: Admin (74 permissions), Manager (47), Agent chat-only (19, assigned + unassigned),
  Marketing (33); Edit, **Copy role**.
- **New role**: name; permissions grouped by 19 modules (Inbox 8, Contacts 9, Campaigns 8, Templates 5,
  Library 1, Builder 6, AI 4, Reminders 4, Flows 5, Pipeline 7, Appointments 3, Orders/payments 3,
  Analytics 3, Developer 2, Integrations 2, Growth 1, Numbers 3, Agents 2, Billing); chat visibility
  scope; **mask customer phone numbers** (also blocks export); **block export**; **show agent name on
  outgoing messages**; **session configuration** (sign-in length).
- Activity: audit trail of team and number changes.

## Subscription

- Current plan card (price + GST, numbers, validity + days left), monthly template-message counter,
  **usage vs plan limits** table (numbers, agents, contacts, campaign messages, live bots/rules,
  reminder rules), Renew / Upgrade options with **GST breakdown** and new period dates (renewal
  stacks after current end), **coupon code**, pay by **UPI**.

## Account

- **Refer & earn** link (10% of referred businesses' first 12 months; referred / earned / paid).
- Profile (name, phone; email change via support), **WhatsApp account alerts** from the official
  number (verify with a code; also enables WhatsApp password-reset codes), change password.

## Security

- **Passkeys** (named, synced; count as password + 2FA; per domain), **TOTP two-factor** (12 h
  device grace), **trusted devices** (30 days), **recent sign-ins** (time, event, method, browser/OS,
  approximate city).

## Support

- Tickets list + New ticket; replies come by email and show in the panel.
