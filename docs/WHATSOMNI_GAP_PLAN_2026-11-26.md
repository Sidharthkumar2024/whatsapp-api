# WhatsOmni review and gap plan (26 Nov 2026)

WhatsOmni is a CodeCanyon SaaS script (demo: `whatsomni.ncodeslab.com`). This
note records what its public demo shows and what Nexa Flow could add. The demo
was browsed read-only: the owner signed in with the demo's one-click buttons,
and the demo itself blocks create/edit/delete.

**Rule for anything we build from this:** match the capability, never copy
their text, images, layout or code.

Status: **Have** = Nexa Flow has it today · **Partial** = some of it ·
**Missing** = not built · **Check** = not confirmed in our code yet ·
**Won't build** = deliberate.

## Implementation checkpoint — 27 Nov

The original review and completed Claude work are retained below. Current
delivery is recorded against the isolated reference-review checkout. **Have**
means implemented in local source, with the stated checks where available.
This work has not changed the live production release. UI/API fixture success
does not establish provider delivery or an actual paid customer journey.

The current local implementation adds a shared account/Partner header,
responsive public navigation, readable dark hero and light content states,
working sales/contact actions, a feature directory and six additional feature
detail pages. The existing v3 artwork, animation and marketing content remain.
Customer, Super Admin and Partner navigation use the existing role/capability
rules. The Agent portal retains partner branding and reports actual heartbeat
availability, including an unavailable state and retry.

Comment to DM slice 2 now includes comment-only AI intent, tenant own-key AI
routing, explicit Instagram/Facebook post loading and selection, and an
optional WhatsApp continuation link. Keyword and catch-all rules take
precedence. AI usage retains the feature switch, tenant spending checks,
hourly cap and validated confidence threshold. An active same-tenant WhatsApp
number is checked at rule save and dispatch. The link opens a chat the
customer can choose to send. It does not start a chatbot automatically.

The Facebook webhook route and owner-capability Partner API-key handlers are
mounted locally. Browser regressions cover explicit rule submission, active
number selection, safe post links and stale response rejection. The keyword
sandbox is clearly scoped to deterministic matching and does not invoke AI or
apply platform/post filters. Three Comment to DM browser scenarios, Web
TypeScript and focused ESLint passed. API and service tests are recorded by
the corresponding implementation changes and must pass with the final
combined release.

Self-serve Partner registration, first-term payment gating and SwiftUPI wallet
top-ups are restored in local source with the current migration lineage.
Verification precedes activation; an unpaid first White-label term leaves
wallet/program/payment access open while gating customer/domain tools.
Top-ups verify partner ownership, provider reference, exact amount, currency
and mode, and settle one ledger credit for duplicate confirmations. Real
gateway capture and email delivery remain separate acceptance checks.

Global channel availability is independent of Plan prices and gates the four
implemented Inbox connectors. Disabled channel choices are removed from menus,
command search and the relevant Inbox/setup controls; Telegram stays unavailable.
Settings use revision checks, dirty-discard confirmation and browser-account
invalidation. A built local preview passed real UI login for all four portal
roles and read-only customer/Agent Inbox checks. The additional three search,
dirty-refresh and account-change fixtures passed; no production change or
provider send was made.

Sources are [the shared header](../apps/web/src/components/marketing/v3/LandingHeader.tsx),
[the feature directory](../apps/web/app/features/page.tsx),
[role navigation](../apps/web/src/components/AppShell.tsx),
[Partner navigation](../apps/web/src/components/PartnerShell.tsx),
[Agent branding and presence](../apps/web/src/components/AgentShell.tsx),
[the Comment to DM screen](../apps/web/app/instagram/page.tsx),
[comment automation](../apps/api/src/services/commentAutomation.service.ts),
[tenant AI routing](../apps/api/src/services/commentIntentAi.service.ts),
[webhook/rule routes](../apps/api/src/routes/instagram.routes.ts),
[Partner API-key handlers](../apps/api/src/routes/partner.routes.ts), and
[browser checks](../apps/web/e2e/instagram-automation.spec.ts).
Backend regression sources cover [comment dispatch](../apps/api/src/services/commentAutomation.service.test.ts),
[rule validation](../apps/api/src/services/instagram.service.test.ts) and
[own-key AI routing](../apps/api/src/services/commentIntentAi.service.test.ts).

## 1. Landing page

Their page: dark hero with pixel-art canvas animations, a scrolling feature
strip, a channel orbit, and alternating feature sections (graphic plus four
points plus "works with" logos), then pricing with monthly/annual and currency
switches, an FAQ and a floating WhatsApp support button.

Ours: the home page `/` uses the retained original landing v3 implementation
in `apps/web/src/components/marketing/v3`: black hero with cycling dot-matrix
scenes and a feature strip, a channel strip, a channel orbit, alternating
feature sections with black animated cards, an "everything else" grid, plan
cards with a black price panel, a two-column FAQ, a dotted closing band and a
dark footer. Copy, logo and illustrations are our own. The old home page is
kept at `/landing-classic` (not indexed); `/landing-preview` redirects to `/`.

| Item | Status | Next step |
|---|---|---|
| Animated hero, marquee, orbit, feature sections | Have (on `/`) | — |
| Monthly / annual switch on pricing | Check | Show only billing periods and prices present in the configured catalog |
| Currency switch on pricing | Missing | Only if we sell outside India |
| Floating "chat with us on WhatsApp" button | Have (shows when `NEXT_PUBLIC_SALES_WHATSAPP` is set) | Set the sales number |
| "Compare all features & limits" table | Have locally (`/pricing`) | Keep displayed limits tied to the public plan catalog; `/compare` explains product options |
| Public account and Partner entry | Have locally | Shared header and menu use existing signup, login and Partner destinations |
| Feature directory and detail pages | Have locally | `/features` includes six added detail pages for existing channel, comment, social, commerce, booking and calling workflows |

## 2. Super admin

| Area | WhatsOmni | Nexa Flow | Gap / task |
|---|---|---|---|
| Revenue dashboard: MRR, ARR, churn, paid conversion, growth chart | Yes | Have (MRR/churn in code) | Check channel-traffic-by-gateway chart |
| Tenants list with seats used / allowed, industry, size | Yes | Have | — |
| Plans: trial days, monthly + yearly price, limits for messages, seats, channels, workspaces, chatbots, campaigns, AI credits and tokens, store items and orders, ad accounts, voice on/off | Yes | Partial | Add AI-token, commerce and ad-account limits to plans if not present (check) |
| Plan prices in several currencies, each currency tied to a payment gateway | Yes (8 gateways: Stripe, Razorpay, PayPal, Paystack, Flutterwave, Paddle, Mercado Pago, MyFatoorah) | Partial (INR first; Razorpay, Stripe; FX rates page) | More gateways only for markets we target |
| Invoices with tax, manual invoices, tax rules, PDF by email | Yes | Partial (invoices exist) | Check tax-rule setup and manual invoices |
| Channel settings: Meta channels allow embedded sign-up, manual keys, or both | Yes | Check | Per-channel connection mode switch |
| Extra channels: Telegram bot, two-way email (SMTP + IMAP) inbox, SMS (Twilio, Plivo, Vonage, Telnyx), TikTok posting + DMs, LinkedIn posts, voice calls with own provider | Yes | Missing: Telegram, email inbox, TikTok/LinkedIn publishing · Partial: SMS gateway, calling | See section 4 |
| WhatsApp Web "QR" connection (Baileys) | Yes | — | **Won't build in this scope**: Nexa Flow uses the official WhatsApp Cloud API |
| AI: customers' own keys, or central platform keys with a per-feature model matrix and quotas | Yes | Partial (own keys + limits, ADR-077/078) | Central per-feature model matrix |
| Platform integrations: Sheets, Google Calendar, Zoom, Teams, HubSpot, Salesforce, Zoho, Shopify, WooCommerce | Yes | Have: Sheets, CRM sync, Shopify, WooCommerce · Check: Google Calendar · Missing: Zoom/Teams links | Zoom/Teams meeting links on bookings |
| Chatbot template library edited by super admin (canvas, triggers, categories) | Yes | Check | Super-admin editor for starter chatbots |
| Developer API governance: master switch, per-module on/off (403), default rate limit and burst | Yes | Partial (per-key limits, ADR-088) | Module switches + platform default limits |
| Support ticket desk | Yes | Have | — |
| Platform analytics incl. AI token use, export | Yes | Partial | Platform-wide AI token telemetry |
| Legal and custom pages CMS | Yes | Have | — |
| Platform branding: name, tab title, logo, favicon, colours | Yes | Have (white label) | — |
| Admin team roles | Yes | Have | — |

## 3. Client workspace

Menu: dashboard, shared inbox, AI chatbots, automation flows, comment to DM,
knowledge base, channels, social posts, campaigns, WhatsApp Flows, quick
replies, templates, voice (live monitor, call logs, voice campaigns, AI voice
bots), e-commerce (stores, products, orders, WhatsApp catalog), Meta ads (ads
manager, accounts, analytics, leads), contacts, staff, pipelines, calendar,
developer (keys, webhooks, docs, logs), billing, integrations, settings
(general, device sessions, AI providers, team).

| Area | WhatsOmni | Nexa Flow | Gap / task |
|---|---|---|---|
| Shared inbox: assignee filter, open / pending / resolved, labels, ad-lead labels | Yes | Have (plus SLA, roles, number views) | — |
| Channels in one place: Cloud API, Instagram, Messenger, Telegram bot, SMS (Twilio), email (SMTP + IMAP), website chat | Yes | Partial: WhatsApp, Instagram, Messenger, website chat in the inbox; SMS and email as separate modules | **Telegram**; **email and SMS in the shared inbox** |
| Comment to DM: per post, Instagram **and Facebook**, keywords **or AI intent**, reply by DM or start a chatbot, hit counts | Yes | Local slices 1 and 2 cover both comment platforms, post scope, keywords/AI intent, public/private replies, WhatsApp continuation, counts and reply log | Start-a-chatbot action and real Meta/AI-provider acceptance remain open |
| Social posts: composer, published / scheduled / drafts / failed | Yes (+ LinkedIn, TikTok) | Have for Facebook and Instagram | LinkedIn / TikTok publishing, calendar view, AI captions |
| AI chatbots with a knowledge base and chosen channels | Yes | Have | — |
| Knowledge base: documents and website pages, chunk counts, **test-search sandbox** | Yes | Have locally (file, page, website, FAQ, text and retrieval test box) | Preserve the completed sandbox; validate with actual tenant sources |
| Voice: AI voice bots (persona, phone line, Gemini Live voice, knowledge base), call campaigns (concurrency, calls per second, caller ID), live monitor with minutes and supervisor listen-in, call logs | Yes | Partial: voice-agent settings (5-step wizard) and call log; **live AI calling not built** | AI voice agents end to end (provider decision needed) |
| E-commerce: connected stores with product and abandoned-cart sync, products, orders, WhatsApp catalog | Yes | Have: catalog, cart orders, Shopify/Woo order events, cart reminders · Missing: product sync from stores | Shopify/Woo product sync into the catalog |
| Meta ads: **create and manage click-to-WhatsApp campaigns** (budget, spend, conversations, cost per conversation, CTR), ad sets, leads | Yes | Partial: ad account connection, reports, lead forms, custom audiences | Campaign creation and editing from the panel |
| Calendar: month view, **per-staff calendars and availability**, scheduling links | Yes | Have locally: month/day/week views, bookings, per-staff hours, services, time off and service/person booking links | Preserve the completed calendar work |
| Contacts, pipelines, staff directory | Yes | Have | — |
| Developer: keys, webhooks, API reference, API logs | Yes | Have locally: key limits and monthly usage, webhook health, cURL/Node/Python/PHP examples and request logs | Plan-level API allowance and remaining governance switches are separate work |
| Device sessions | Yes | Have (trusted devices) | — |
| Billing: subscription, upgrade | Yes | Have | — |

## 4. Candidate tasks

Ordered by value for an India-first WhatsApp business. Each needs its own plan
(schema, permissions, events, tests) before building.

| # | Task | Size | Notes |
|---|---|---|---|
| 1 | **Comment to DM v2**: finish start-a-chatbot action and real-provider acceptance | M | Local slices 1/2 include Facebook, AI intent/BYOK, post picker/scope, WhatsApp continuation, hit counts and reply log |
| 2 | **Email in the shared inbox** (SMTP send + IMAP receive, threads) | L | New channel type |
| 3 | **Telegram channel** (bot token, inbox, chatbots) | M | Simple official API |
| 4 | ~~**Per-staff calendars**~~ — **done** (ADR-091) | M | Apply migration `20261126190000_booking_staff` |
| 5 | **Shopify / WooCommerce product sync** into the WhatsApp catalog | M | Needs store API keys |
| 6 | **Meta ads campaign creation** (click-to-WhatsApp: budget, audience, creative) | L | Needs Meta app review for ads management |
| 7 | **Social publishing to LinkedIn and TikTok**, calendar view, AI captions | L | Needs each platform's app approval |
| 8 | **SMS in the shared inbox** (two-way, Twilio / Indian providers) | M | DLT rules apply in India |
| 9 | **AI voice agents** (inbound answer, outbound call campaigns, live monitor) | XL | Provider choice: Exotel/Plivo/Twilio + Gemini Live/OpenAI Realtime |
| 10 | Developer API module switches; platform default rate limits | S | Super admin |
| 11 | Central per-feature AI model matrix; platform AI token telemetry | M | Super admin |
| 12 | Plan limits for AI tokens, commerce, ad accounts; multi-currency prices | M | Only if selling abroad |
| — | WhatsApp Web QR (Baileys) | — | **Won't build in this scope**; the platform uses the official Cloud API |

## 5. Remaining acceptance and release work

- Promote the locally restored registration, first-term fee and wallet
  settlement only with the reviewed canonical migrations, then verify real
  email and gateway capture. Preserve existing free reseller access,
  configured tier rates and legacy access rules. The example reseller
  discount is not an approved live price change.
- Verify one real Partner's DNS/SSL, setup-email delivery, branded customer
  login and customer/Agent access. A public HTTPS response or fixture login
  does not establish the full branded onboarding journey.
- The paid branded APK pipeline still needs production Firebase
  app-registration access and a suitable private build runner. Validate a
  signed build, branded HTTPS download and physical-device login/push before
  treating automatic APK delivery as ready.
- Real Instagram/Facebook comments, application permissions, webhook
  subscription, AI classification and reply delivery remain provider checks.
  Starting a visual chatbot directly from a comment remains a feature gap.
- Telegram, two-way email and SMS in the shared inbox, LinkedIn/TikTok
  publishing, ad campaign creation, full voice AI, the remaining store product
  synchronization work and the unverified Super Admin governance items above
  remain open. A settings screen or connection control alone does not close
  those capabilities.
- Promote the combined reviewed source only after its build, canonical
  migrations and applicable API/browser checks pass. Record live acceptance
  results separately from fixture results.

The reference sources are the [WhatsOmni preview](https://preview.codecanyon.net/item/whatsomni-ai-omnichannel-messaging-crm-automation-saas-for-marketing-leads-sales-support/full_screen_preview/64974838)
and the earlier recorded demo review. Zoko's [homepage](https://www.zoko.io/),
[pricing](https://www.zoko.io/pricing) and [API docs](https://docs.zoko.io/)
were inspected as public commerce/messaging references. Their advertised
capabilities have not been exercised through an authenticated Zoko workspace.
