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

Ours: built at `/landing-preview` (commit `eb3546f3`) with original copy and
our own animated illustrations. Not yet on `/`.

| Item | Status | Next step |
|---|---|---|
| Animated hero, marquee, orbit, feature sections | Have (preview) | Owner review, then replace `/` |
| Monthly / annual switch on pricing | Check | Add if plans have annual prices |
| Currency switch on pricing | Missing | Only if we sell outside India |
| Floating "chat with us on WhatsApp" button | Missing on landing | Use our own chat-widget feature on the site |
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

_Pending: reviewed after signing in with the demo's tenant button._

## 4. Candidate tasks (first cut)

Ordered by value for an India-first WhatsApp business, each needing its own plan:

1. **Email as an inbox channel** (SMTP send + IMAP receive into the shared inbox).
2. **Telegram channel** (bot token, inbox, chatbots).
3. **Social publishing beyond Facebook/Instagram**: LinkedIn and TikTok posting, a calendar view, AI captions.
4. **Instagram comment-to-DM with a public reply in parallel**, plus AI intent detection.
5. **Meta Conversions API** (send purchase/lead events back to Meta from chats).
6. **Zoom / Teams links** on appointments; confirm Google Calendar two-way sync.
7. **API module switches** and platform default rate limits for the developer API.
8. **AI voice agents** (inbound receptionist, outbound call campaigns) — large; needs a provider decision.
9. **Plan limits** for AI tokens, commerce and ad accounts; multi-currency pricing if selling abroad.
