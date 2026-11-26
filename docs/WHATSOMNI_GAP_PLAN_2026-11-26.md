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

## 1. Landing page

Their page: dark hero with pixel-art canvas animations, a scrolling feature
strip, a channel orbit, and alternating feature sections (graphic plus four
points plus "works with" logos), then pricing with monthly/annual and currency
switches, an FAQ and a floating WhatsApp support button.

Ours: the home page `/` now follows the same layout and motion (landing v3,
`apps/web/src/components/marketing/v3`): black hero with cycling dot-matrix
scenes and a feature strip, a channel strip, a channel orbit, alternating
feature sections with black animated cards, an "everything else" grid, plan
cards with a black price panel, a two-column FAQ, a dotted closing band and a
dark footer. Copy, logo and illustrations are our own. The old home page is
kept at `/landing-classic` (not indexed); `/landing-preview` redirects to `/`.

| Item | Status | Next step |
|---|---|---|
| Animated hero, marquee, orbit, feature sections | Have (on `/`) | — |
| Monthly / annual switch on pricing | Check | Add if plans have annual prices |
| Currency switch on pricing | Missing | Only if we sell outside India |
| Floating "chat with us on WhatsApp" button | Have (shows when `NEXT_PUBLIC_SALES_WHATSAPP` is set) | Set the sales number |
| "Compare all features & limits" table | Partial (`/compare`, `/pricing`) | Per-plan limits table |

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
| WhatsApp Web "QR" connection (Baileys) | Yes | — | **Won't build**: unofficial, against WhatsApp's terms, gets numbers banned |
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
| Comment to DM: per post, Instagram **and Facebook**, keywords **or AI intent**, reply by DM or start a chatbot, hit counts | Yes | Partial: Instagram keyword replies by comment or DM | Facebook comments, AI intent, start a chatbot, per-post rules, stats |
| Social posts: composer, published / scheduled / drafts / failed | Yes (+ LinkedIn, TikTok) | Have for Facebook and Instagram | LinkedIn / TikTok publishing, calendar view, AI captions |
| AI chatbots with a knowledge base and chosen channels | Yes | Have | — |
| Knowledge base: documents and website pages, chunk counts, **test-search sandbox** | Yes | Have (file, page, website, FAQ, text) · Check: test search | Retrieval test box if missing |
| Voice: AI voice bots (persona, phone line, Gemini Live voice, knowledge base), call campaigns (concurrency, calls per second, caller ID), live monitor with minutes and supervisor listen-in, call logs | Yes | Partial: voice-agent settings (5-step wizard) and call log; **live AI calling not built** | AI voice agents end to end (provider decision needed) |
| E-commerce: connected stores with product and abandoned-cart sync, products, orders, WhatsApp catalog | Yes | Have: catalog, cart orders, Shopify/Woo order events, cart reminders · Missing: product sync from stores | Shopify/Woo product sync into the catalog |
| Meta ads: **create and manage click-to-WhatsApp campaigns** (budget, spend, conversations, cost per conversation, CTR), ad sets, leads | Yes | Partial: ad account connection, reports, lead forms, custom audiences | Campaign creation and editing from the panel |
| Calendar: month view, **per-staff calendars and availability**, scheduling links | Yes | Have: bookings, public booking page, per-staff hours, services, time off and "With" choice (ADR-091) · Missing: month view | Month view |
| Contacts, pipelines, staff directory | Yes | Have | — |
| Developer: keys, webhooks, API reference, API logs | Yes | Have | — |
| Device sessions | Yes | Have (trusted devices) | — |
| Billing: subscription, upgrade | Yes | Have | — |

## 4. Candidate tasks

Ordered by value for an India-first WhatsApp business. Each needs its own plan
(schema, permissions, events, tests) before building.

| # | Task | Size | Notes |
|---|---|---|---|
| 1 | **Comment to DM v2**: Facebook page comments, AI intent, start a chatbot, per-post rules, hit counts | M | Builds on our Instagram replies |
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
| — | WhatsApp Web QR (Baileys) | — | **Won't build** (unofficial, against WhatsApp's terms) |
