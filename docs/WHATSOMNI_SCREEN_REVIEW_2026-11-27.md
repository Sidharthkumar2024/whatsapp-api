# WhatsOmni inside screens vs Nexa Flow (27 Nov 2026)

A screen-by-screen look at the WhatsOmni demo's customer panel (all 37 menu
items, browsed read-only while signed in as their demo tenant) next to our
customer panel, plus their super admin (from the full read-only review on
26 Nov, see `WHATSOMNI_GAP_PLAN_2026-11-26.md` §2) and our partner portal
(they have none). Rule for anything we build: match the capability and the
way it is laid out; write our own text, use our own name, logo and drawings.

Status: **Have** · **Partial** · **Missing** · **Check** (not confirmed in our
code yet) · **Won't build**.

## 1. How their panels look (the shared pattern)

| Pattern | Theirs | Ours | Gap |
|---|---|---|---|
| Theme | Light console: white grouped sidebar, light grey page, black primary buttons, green accents, Plus Jakarta Sans | Light/dark switch, green palette, our own fonts | Restyle the console in the new site look (light by default, dark kept as an option) |
| Top bar | UPPER-CASE page title, workspace switcher, bell, language | Search pages, numbers menu, alerts, language, currency, profile | Page title in the top bar; workspace switcher style |
| List pages | One template everywhere: filter dropdowns ("All Status", "All Channels"), search, one primary action top right, table with UPPER-CASE headers, coloured status pills, an Actions column | Varies per page (tabs on some, cards on others) | **Shared list-page template** and status pills |
| Numbers | KPI cards with small trend lines on dashboard, pipelines, campaigns, ads | Analytics page; few KPI cards in screens | KPI card component with sparkline |
| AI command bar | Floating "Draft marketing broadcasts?" bar with ⌘K at the bottom of every screen | Search pages (⌘K) | AI command bar that drafts campaigns, replies, flows |
| Help | Floating "Live demo & support" WhatsApp button | Support page | Optional support button in the console |

## 2. Customer panel, screen by screen

| Their screen | What it has | Our screen | Status | Gap to close |
|---|---|---|---|---|
| Dashboard | KPI hero (total volume, AI handled rate, avg SLA, sessions), inbound trajectory chart, campaign delivery funnel, recent campaigns table, recent bookings, Workspace / E-commerce recovery switch, date range | Home (setup checklist) + Analytics & Reports | Partial | Home shows KPI cards, trend chart, recent campaigns and bookings once set up; e-commerce recovery view |
| Shared inbox | Open / Pending / Resolved, assignee filter, 24-hour window badge with "Send template", reply / internal note, contact panel (name, email, phone, lifecycle stage), AI copilot switch, team router, send product / catalog / discount, mute contact | Inbox | Have (more: SLA, roles, number views) | Check: per-chat AI copilot switch; discount codes in chat (Missing) |
| AI ChatBots | List: profile, knowledge base, channels, status | AI agents | Have | List layout in the shared template |
| Automation flows | List: trigger type, channels, executions, status; templates | Automation (chatbots) | Have | Executions count and channel column in the list |
| Comment to DM | Rules: post scope, trigger criteria, actions, performance | Instagram keyword replies | Partial | Gap plan task 1 (Facebook, AI intent, start a chatbot, per-post rules, hit counts) |
| Knowledge base | Sources (name, type, status) + **search sandbox** ("top 3 matches") | Knowledge base | Partial | Test-search sandbox |
| Channels connect | One table of channels: details, status, manage, add another | Channels / WhatsApp numbers | Have | One combined channels table |
| Social posts | Status tabs with counts (published, scheduled, drafts, failed), channel filter | Social | Have | Counts on the status tabs; calendar view (gap plan task 7) |
| Campaigns broadcast | Sender connection, audience segment, success rate column | Campaigns | Have | Success-rate column in the list |
| WhatsApp flows | Category, submissions, Meta status, sync from Meta, templates | WhatsApp forms | Have | Submissions count in the list |
| Quick replies | Trigger rules and match, preview, channels, **usage analytics** | Quick replies | Partial | Usage count per reply |
| Message templates | Type, category, language, status, sync from Meta | Templates | Have | — |
| Voice: live monitor, call logs, voice campaigns, AI voice bots | Live calls, logs with AMD result and export, dialler campaigns, voice bots with persona and knowledge base | AI call assistants (settings), call log | Partial | Gap plan task 9 (XL; needs a voice provider decision) |
| Stores / products / orders / WhatsApp catalog | Store sync, products (table / grid, inventory), orders (payment, fulfilment), bind Meta catalog | Commerce (catalog, cart orders, Shopify/Woo order events) | Partial | Gap plan task 5 (product sync); grid view |
| Ads manager / accounts / analytics / leads | Create campaigns, ad sets, spend / CPR / CTR, attribution funnel, leads | Ads report, lead forms, audiences | Partial | Gap plan task 6 (needs Meta ads-management review) |
| Contacts & CRM | Lifecycle stage filter, tags, import, add | Contacts (stage, source, tags, opt-in, last activity) | Have | — |
| Staff directory | Cards with status, add member, edit | Agents & roles | Have | Card view option |
| Pipelines | **KPI cards** (pipeline value, weighted value, active deals, won, win rate) with trend lines, kanban / table, custom stages, owner and **priority** filters, coloured stage headers | Sales pipeline (board / list / reports, owners) | Partial | KPI cards; deal priority; coloured stage headers |
| Calendar booking | **Month view**, appointments list, **several scheduling links**, staff / resource filter, book appointment | Appointments (day / week, per-staff calendars, one public booking page) | Partial | Month view; several booking links (per service or person) |
| API keys | Scopes, IP allow list, last used, **monthly usage meter** | Developer keys (limits, number scope) | Partial | Usage meter; Check: IP allow list |
| Webhooks | Endpoint, events, **health status**, last dispatched | Webhooks (retry, rotate secret) | Partial | Health status column |
| API reference | Code tabs: cURL, Node.js, Python, PHP | API docs | Partial | Node / Python / PHP tabs |
| API logs | Timestamp, endpoint, status, latency, source IP, key | — | Check | Request log for the public API |
| My subscription / upgrade | Invoices table with tax and PDF, cancel; upgrade page with monthly / yearly and currency | Billing | Partial | Monthly/yearly only if plans get both prices |
| Integrations | Connected list with map & sync, sync direction | Integrations | Have | — |
| Workspace settings | Personal profile, workspace profile (team size, currency, industry), delete account | Account profile, security | Have | Check: delete-account flow |
| Help center | FAQ by category | Help center, support | Have | — |

## 3. Super admin

From the 26 Nov review (16 sections; details in the gap plan §2). Their
super admin follows the same list-page pattern as section 1. The main
differences that are still open:

- Plan limits for AI tokens, commerce and ad accounts; multi-currency prices
  per gateway (only if we sell abroad).
- Per-channel connection mode switch (embedded sign-up / manual keys).
- Central per-feature AI model matrix and platform AI-token analytics.
- Developer API master and per-module switches with default limits.
- Super-admin editor for the starter chatbot library.

Ours already covers more in partners, wallets, health, compliance, backups,
audit and support. A fresh visual pass needs their super admin sign-in to
reach this browser (it showed the sign-in page on 27 Nov).

## 4. Partner portal

WhatsOmni has no partner or reseller portal. Ours (dashboard, customers,
demos, proposals, products, plan, wallet, commissions, team, theme, tickets)
has no reference to copy; it should take the same console look and list-page
template as the customer panel in step 1 below.

## 5. Build order

1. **Console look and shared list page** (all three panels): light console
   theme in the new site style (dark kept as an option), top-bar page title,
   one list-page component (filters, search, primary action, table, status
   pills) and a KPI card with trend line. Roll out page by page, starting
   with the busiest screens: Home, Inbox, Campaigns, Contacts, Pipelines,
   Appointments. *Many of these pages also hold another agent's uncommitted
   edits; each page is done and committed separately.*

   *Progress (27 Nov):* console look live in the customer panel and super
   admin; the partner portal's two lines wait for the other agent's
   partner light/dark work (it replaces the old four-theme switch).
   Pipelines got number cards and coloured stage headers; Contacts got
   search and a stage filter; Campaigns show delivered / read / failed as a
   share of sent. Home, Inbox and Appointments needed no layout change.

   *Step 2 progress (27 Nov):* done — calendar month view; booking links per
   service and per person; webhook health (ADR-093); knowledge-base test
   search as its own box; quick-reply usage counts; API examples in cURL,
   Node.js, Python and PHP; this month's API calls per key. The API request
   log already existed (time, request, status, latency, IP per key). Not
   done: a monthly API allowance on plans (a plan-limit change, left for the
   super admin plan-limits work). Home already had number cards with trend
   lines, the 14-day chart, conversations and recent campaigns; it now also
   shows upcoming bookings. Still open from the reference Home: an AI-handled
   share and the e-commerce recovery view (both need new data).
2. **Small screen gaps**: Home KPI dashboard; pipeline KPI cards, priority
   and coloured stages; calendar month view and several booking links;
   knowledge-base search sandbox; quick-reply usage counts; webhook health;
   API usage meter, API request log, code tabs in API docs.
3. **AI command bar** (draft campaigns, replies and chatbot steps from one
   box), using the existing AI provider setup and limits.
   *Done (27 Nov, ADR-094):* drafts broadcasts, quick replies and template
   bodies; chatbots hand off to the flow generator. Drafts open the quick
   reply, template and campaign editors already filled in.
4. **Bigger features from the gap plan**: comment-to-DM v2, product sync,
   ads campaign creation, email/SMS/Telegram in the inbox, voice agents.
   *Comment to DM slice 1 done (27 Nov, ADR-095):* signed Instagram and
   Facebook webhooks, Facebook Page comments, per-platform and per-post
   rules, public note, one reply per comment, hit counts and a reply log.
   Next: slice 2 (AI intent, start a chatbot, post picker).
