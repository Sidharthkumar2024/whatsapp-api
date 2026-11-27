# WhatsOmni inside screens vs Nexa Flow (27 Nov 2026)

A screen-by-screen record of the WhatsOmni demo's customer panel (37 menu
items in the recorded read-only demo review), its super admin review from
26 Nov and the corresponding Nexa Flow source. The inspected demo did not
expose a partner or reseller portal. Capability references guide Nexa Flow's
own navigation and workflows. Its text, branding, artwork and interface design
remain original.

Status: **Have** · **Partial** · **Missing** · **Check** (not confirmed in our
code yet) · **Won't build**.

These statuses describe local implementation. The additions below are in the
isolated reference-review checkout and have not been deployed. Fixture tests
exercise UI and API behavior with controlled responses. They do not establish
real Meta delivery, AI classification accuracy, payment settlement or branded
domain readiness.

## Delivered locally in this review

- Claude's v3 landing, pixel artwork, orbit, feature sections, CMS content and
  existing portal features are retained. The shared public header now exposes
  customer account creation, customer sign-in and Partner portal entry. Tablet
  and mobile menus fit the viewport, scroll when needed and return focus after
  Escape. Public hero badges, breadcrumbs and light cards have readable
  contrast. Sales/demo links lead to email, customer Support and configured
  sales WhatsApp actions.
- `/features` lists the existing capabilities and six additional detail pages
  for channels, Comment to DM, social publishing, commerce, appointments and
  calling. These pages explain connection and provider prerequisites. The
  homepage's feature sections link to the relevant detail page.
- Customer navigation groups the existing conversation, marketing, CRM,
  automation, commerce and developer workflows. Super Admin shortcuts follow
  the platform operator role. Partner shortcuts follow Owner/Admin/Staff
  access. The API remains responsible for authorization. Agent branding uses
  the resolved partner name/logo, and availability shows loading, active,
  inactive or unavailable state from the workspace heartbeat.
- The Facebook webhook route is mounted. Partner API-key controls are exposed
  to the owner and the corresponding API handlers enforce owner access.
- Comment to DM slice 2 now has comment-only AI intent, a recent-post picker
  for Instagram and Facebook, and an optional WhatsApp continuation link.
  A rule's intent is limited to 300 characters and the opening WhatsApp text to
  200. The selected WhatsApp number must be active in the same tenant both
  when saving and when dispatching. Ambiguous external account bindings fail
  closed.
- Keyword and catch-all rules run before AI intent. Comment classification
  reuses the tenant's own-key provider chain and spending checks, then the
  existing metered platform fallback where available. Own-key usage is
  recorded separately. Model output is validated and classification follows
  the existing AI feature, hourly usage and confidence limits.
- Browser checks passed for public entry routes and failed-catalog fallback,
  public menu behavior at 320–1440 px, the intent/WhatsApp rule payload,
  inactive-number filtering, safe HTTPS post links, and stale response
  rejection. Loading posts and running the keyword sandbox require explicit
  clicks. The sandbox does not run AI or simulate platform/post filtering.

Public self-serve Partner registration, first-term payment gating and SwiftUPI
wallet recharge are restored in local source. Email verification precedes
activation, an unpaid first White-label term gates customer/domain tools,
and wallet/program/payment access remains available to fund and buy that
term. Top-ups bind the partner owner, provider reference, amount, currency,
live/test mode and ledger entry; duplicate confirmation cannot add credits
twice. These checks do not establish a real settled payment or email delivery.

Global availability now covers WhatsApp, Instagram, Messenger and website
chat separately from Plan prices. Disabled choices disappear from the shared
navigation, command search, Inbox filters and connection cards. Saved data is
retained; the server checks subsequent access. Telegram remains unavailable.
The settings editor uses a saved revision, confirms discarding dirty changes
and invalidates its draft if the browser account changes.

A built local production preview passed normal UI sign-in for Super Admin,
Partner, Business Admin and Agent. The verified API role, expected home screen
and customer/Agent Inbox were checked; no provider action or payment was
submitted. Three additional availability browser cases passed for command
search, canceled dirty refresh and changed-account invalidation. This is
local acceptance, not a production deployment or physical Android test.

Source references are [public navigation](../apps/web/src/components/marketing/v3/LandingHeader.tsx),
[feature directory](../apps/web/app/features/page.tsx),
[customer and platform navigation](../apps/web/src/components/AppShell.tsx),
[Partner navigation](../apps/web/src/components/PartnerShell.tsx),
[Agent branding and presence](../apps/web/src/components/AgentShell.tsx),
[Comment to DM UI](../apps/web/app/instagram/page.tsx),
[comment dispatch](../apps/api/src/services/commentAutomation.service.ts),
[tenant AI routing](../apps/api/src/services/commentIntentAi.service.ts),
[Instagram routes](../apps/api/src/routes/instagram.routes.ts),
[Partner API-key handlers](../apps/api/src/routes/partner.routes.ts), and
[browser regressions](../apps/web/e2e/instagram-automation.spec.ts).
Backend regression sources cover [comment dispatch](../apps/api/src/services/commentAutomation.service.test.ts),
[rule validation](../apps/api/src/services/instagram.service.test.ts) and
[own-key AI routing](../apps/api/src/services/commentIntentAi.service.test.ts).
The restored commerce and availability sources are
[Partner registration](../apps/api/src/services/resellerRegistration.service.ts),
[first-term gating](../apps/api/src/services/partnerFirstTerm.service.ts),
[wallet top-ups](../apps/api/src/services/partnerWalletTopUp.service.ts),
[channel gates](../apps/api/src/services/channelAvailability.service.ts) and
[availability browser checks](../apps/web/e2e/channel-availability.spec.ts).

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
| Comment to DM | Rules: post scope, trigger criteria, actions, performance | Instagram/Facebook rules, per-post scope, public note, AI intent, WhatsApp continuation, counts and reply log | Partial | Local slices 1 and 2 are implemented; start-a-chatbot action and real-provider acceptance remain open |
| Knowledge base | Sources (name, type, status) + **search sandbox** ("top 3 matches") | Knowledge base with retrieval test box | Have locally | Preserve Claude's search sandbox; validate retrieval with the customer's actual sources |
| Channels connect | One table of channels: details, status, manage, add another | Channels / WhatsApp numbers | Have | One combined channels table |
| Social posts | Status tabs with counts (published, scheduled, drafts, failed), channel filter | Social | Have | Counts on the status tabs; calendar view (gap plan task 7) |
| Campaigns broadcast | Sender connection, audience segment, success rate column | Campaigns | Have | Success-rate column in the list |
| WhatsApp flows | Category, submissions, Meta status, sync from Meta, templates | WhatsApp forms | Have | Submissions count in the list |
| Quick replies | Trigger rules and match, preview, channels, **usage analytics** | Quick replies with usage count per reply | Have locally | Preserve the completed usage counts |
| Message templates | Type, category, language, status, sync from Meta | Templates | Have | — |
| Voice: live monitor, call logs, voice campaigns, AI voice bots | Live calls, logs with AMD result and export, dialler campaigns, voice bots with persona and knowledge base | AI call assistants (settings), call log | Partial | Gap plan task 9 (XL; needs a voice provider decision) |
| Stores / products / orders / WhatsApp catalog | Store sync, products (table / grid, inventory), orders (payment, fulfilment), bind Meta catalog | Commerce (catalog, cart orders, Shopify/Woo order events) | Partial | Gap plan task 5 (product sync); grid view |
| Ads manager / accounts / analytics / leads | Create campaigns, ad sets, spend / CPR / CTR, attribution funnel, leads | Ads report, lead forms, audiences | Partial | Gap plan task 6 (needs Meta ads-management review) |
| Contacts & CRM | Lifecycle stage filter, tags, import, add | Contacts (stage, source, tags, opt-in, last activity) | Have | — |
| Staff directory | Cards with status, add member, edit | Agents & roles | Have | Card view option |
| Pipelines | **KPI cards** (pipeline value, weighted value, active deals, won, win rate) with trend lines, kanban / table, custom stages, owner and **priority** filters, coloured stage headers | Sales pipeline (board / list / reports, owners) | Partial | KPI cards; deal priority; coloured stage headers |
| Calendar booking | **Month view**, appointments list, **several scheduling links**, staff / resource filter, book appointment | Appointments with month/day/week views, per-staff calendars and service/person booking links | Have locally | Preserve the completed calendar and scheduling-link work |
| API keys | Scopes, IP allow list, last used, **monthly usage meter** | Developer keys with limits, number scope and monthly usage | Partial | Plan-level monthly allowance remains open; IP allow list still needs source confirmation |
| Webhooks | Endpoint, events, **health status**, last dispatched | Webhooks with retry, secret rotation and health state | Have locally | Real endpoint delivery remains a separate acceptance check |
| API reference | Code tabs: cURL, Node.js, Python, PHP | API docs with all four example tabs | Have locally | Preserve the completed examples |
| API logs | Timestamp, endpoint, status, latency, source IP, key | Existing public API request log | Have locally | Preserve the existing log and role checks |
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

The inspected WhatsOmni demo exposed no partner or reseller portal. Ours (dashboard, customers,
demos, proposals, products, plan, wallet, commissions, team, theme, tickets)
uses the shared Nexa Flow console appearance and workflow conventions.
Owner-only API keys and
role-filtered navigation are present locally. Branding/domain/SMTP settings
and their backend controls remain part of the existing product.

First real Partner DNS/SSL, setup-email delivery and branded sign-in have not
been verified by this review. The separately purchased branded APK pipeline
still needs a suitable production build runner and Firebase app-registration
access. A signed fixture and public download checks from an earlier release
do not establish automatic production builds or physical-device push delivery.

## 5. Build order

1. **Console look and shared list page** (all three panels): light console
   theme in the new site style (dark kept as an option), top-bar page title,
   one list-page component (filters, search, primary action, table, status
   pills) and a KPI card with trend line. Roll out page by page, starting
   with the busiest screens: Home, Inbox, Campaigns, Contacts, Pipelines,
   Appointments. *Many of these pages also hold another agent's uncommitted
   edits; each page is done and committed separately.*

   *Progress (27 Nov, local source):* console look implemented in the customer
   panel and super admin; Partner light/dark appearance and role-aware
   navigation are retained in the reference-review checkout.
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
   *Slice 2 local progress (27 Nov):* AI intent, tenant own-key routing,
   recent-post selection and a WhatsApp continuation link are implemented with
   API and browser fixtures. Starting a chatbot from a comment remains open.
   Telegram, two-way email/SMS inbox channels, expanded social publishing,
   ads campaign creation, full AI voice agents, and the remaining commerce
   synchronization gaps remain separate work.

## References and acceptance boundary

The reference is the [WhatsOmni demo preview](https://preview.codecanyon.net/item/whatsomni-ai-omnichannel-messaging-crm-automation-saas-for-marketing-leads-sales-support/full_screen_preview/64974838).
Zoko was also reviewed through its [public product page](https://www.zoko.io/),
[pricing](https://www.zoko.io/pricing) and [official API documentation](https://docs.zoko.io/).
Those public descriptions establish advertised capabilities. This review did
not execute Zoko's authenticated order or messaging flows.

The current implementation work has not changed the live production release.
Promotion requires the reviewed source, canonical migrations, build and
applicable browser/API checks to pass together. Production payment, Meta
delivery, real Partner onboarding and device acceptance must be recorded with
their actual results before claiming end-to-end completion.
