# MeAPI (meapi.in) — Public Feature Catalog

Competitor research for gap analysis. Source: MeAPI public marketing pages only (no login, no forms submitted).
Captured: 2026-11-12. Paraphrased capability bullets, not marketing copy. "n/s" = not stated on the public page.

Notes on page inconsistencies are flagged inline with **[conflict]**.

---

## 0. Platform-wide facts

Source: https://meapi.in/ , https://meapi.in/features/

- Built on Meta WhatsApp Cloud API; numbers connected via Meta Embedded Signup (~10 min setup; needs Facebook account, SMS/call-capable number, business details).
- India-focused: prices in INR, 18% GST shown separately; languages English, Hindi, Gujarati (Hindi/Gujarati chatbots in beta).
- "Every plan includes every feature" for direct customers. Plans differ only by numbers and agents. (Partner-sold customer plans ARE feature-gated; see §25.)
- ₹0 markup on Meta message charges; Meta bills the customer's own Meta account directly (customer must add a payment method in Meta).
- First 1,000 service replies per number per month free (Meta); utility templates charged even inside 24h window.
- Each number has its own inbox, templates, contacts, automations.
- 3-day free trial, no card. MeAPI subscription paid via Razorpay, PayPal, or UPI.
- Refund: stop renewing any time; data available through paid period.

---

## 1. Pricing, plans, add-ons, rate calculator

Source: https://meapi.in/#pricing

### Plans (yearly only, INR, + 18% GST)
| Plan | List price | Total w/ GST | Diwali promo (DIWALI26, ends 15 Nov) | Numbers | Agents | Contacts |
|---|---|---|---|---|---|---|
| 1 Device | ₹3,999/yr | ₹4,719 | ₹2,999 | 1 | 1 | Unlimited |
| 5 Devices Annual | ₹5,999/yr | ₹7,079 | ₹4,499 | up to 5 | 3 | Unlimited |
| 10 Devices Annual | ₹7,499/yr | ₹8,849 | ₹5,499 | up to 10 | 5 | Unlimited |

- All plans: per-number inbox, campaigns, chatbots, reminders, AI, API, no Meta markup.
- 10 Devices plan: business verification service listed as free.
- No monthly plans shown.

### Add-ons (one-time, before GST)
- Business verification service: ₹2,000 (₹2,360 w/ GST).
- Extra WhatsApp number (+1): ₹1,000 (₹1,180).
- Extra agent (+1): ₹1,000 (₹1,180).
- BlueTick (OBA) verification application: ₹30,000 (₹35,400), ~30 working days; Meta decides.
- AI chatbot: no MeAPI fee (BYO provider key).

### Meta rate calculator
- Inputs: recipient country, # WhatsApp numbers, monthly volumes for marketing, utility, authentication (OTP), service replies.
- Applies 1,000 free service replies/number/month.
- Per-country rates: n/s in fetched content (rendered client-side).

### Home FAQ (paraphrased)
- Official API (no WhatsApp Web automation); Meta bills messages; 1,000 free service replies; multiple numbers up to plan limit; Meta payment method required; ~10 min setup; 136 bots; reminders auto-stop; REST API + signed webhooks; partner program; paid verification add-on or self-serve guide; 3-day trial; prices pre-GST.

---

## 2. Team Inbox (separate inbox per number)

Source: https://meapi.in/features/team-inbox/

- One inbox per WhatsApp number + an "All numbers" combined view showing source number per chat.
- Individual agent logins; web inbox; Android app; iOS via Home Screen PWA.
- Chat side panel: contact details, tags, orders, linked deal, live 24h service-window countdown, internal notes (hidden from customer), labels.
- Assignment: manual; round-robin across available agents.
- Replies: quick replies via `/shortcut`; templates (outside 24h window).
- Resolve chat, with optional CSAT survey on resolve.
- Roles: built-in **Admin, Manager, Agent, Marketing**; **custom roles** supported; role controls visibility/actions.
- Per-agent number access (agent sees only assigned numbers).
- Invite agent: email, password, role, numbers.
- Contact/phone masking per role (mentioned on app page).
- n/s: chat status set beyond resolved, inbox search/filters, SLA rules.

---

## 3. Quick Replies

Source: https://meapi.in/features/whatsapp-quick-replies/

- Each quick reply: name + `/shortcut`; found under Messaging menu.
- Up to **5 messages per quick reply**, sent in sequence.
- Message types: text; image/video/document with caption; audio; buttons; list; contact card; location.
- Variables: `{{name}}`, `{{first_name}}`, `{{phone}}`, `{{agent_name}}` (filled at send).
- Live preview while building.
- Send as-is, or Edit before sending; trigger by typing `/` or from ⚡ picker.
- Scope: all numbers or selected numbers; shared with team.
- WhatsApp length limits validated on save.
- CSV import and export.
- Only inside 24h window (outside: use template).

---

## 4. Sales Pipeline (Kanban CRM)

Source: https://meapi.in/features/whatsapp-crm-sales-pipeline/

- Kanban deal board, drag-and-drop.
- Default stages: New lead → Contacted → Qualified → Quote sent → Won / Lost.
- Custom stages, custom deal fields, **multiple pipelines**.
- Create deal from any chat in one click; deal box beside conversation; deal linked to contact.
- Deal fields: value (₹), owner, expected close date, won/lost reason (**reason mandatory** for Won/Lost).
- Reports: pipeline value, **weighted** pipeline value, win rate, deals per agent, time in each stage, lost reasons.
- RBAC: agents see only their own deals.
- Automation: chatbots create deal (e.g., on lead form), move deal (e.g., on payment); triggers "deal created" and "deal stage changed".
- n/s: deal count limits, board filters.

---

## 5. Ready-made Chatbot Templates

Source: https://meapi.in/features/chatbot-templates/

- **136** chatbot templates: **9** general + **127** across **41** industries. **[conflict]** automation page also mentions "15 classic starter chatbots".
- Languages: English, Hindi (beta), Gujarati (beta).
- Bot types: welcome + menu, lead capture, appointment booking, order status, FAQ + talk-to-person, feedback, catalogue/price enquiry, payment reminder, re-engagement.
- Browse: search; filter by industry and bot type.
- Preview: sample conversation + flow diagram.
- Setup form: business name, hours, address, catalogue or payment link, handover recipients, trigger keywords. Payment-reminder / re-engagement bots start from user's own approved Meta template.
- Generates a draft in builder → test with "hi" in simulator (nothing sent) → edit → publish.
- Drafts don't count toward a plan limit on **live chatbots** (implies a live-bot cap exists; number n/s).
- Guardrails baked into every template: human handoff on request, STOP notice, no price/promise claims.

---

## 6. Automation / Chatbot Builder

Source: https://meapi.in/features/whatsapp-chatbot-automation/

### 17 triggers
1. Keyword
2. First message ever
3. Any message
4. Nothing else matched (fallback)
5. Click-to-WhatsApp ad
6. Outside business hours (away)
7. No reply in time
8. Opt-in
9. Shopify / WooCommerce event
10. Incoming webhook
11. Date on contact (birthday, renewal…)
12. Tag added
13. Payment paid / failed
14. WhatsApp Flow submitted
15. Deal created
16. Deal stage changed
17. Manual start

- Each trigger narrowable by number(s) and AND/OR conditions.

### Steps / blocks
- Message with buttons; list; question with validation; condition; delay; tag; handoff to human; AI reply; Book appointment step; payment link (wait-for-payment, branch paid/failed/expired); create/move deal; send Flow.

### Lifecycle
- Drag-and-drop canvas; simulator test before live; per-step statistics after publish.
- Agent reply auto-pauses the bot for that chat.
- Version history; one-click rollback to any published version.
- n/s: condition operators beyond AND/OR, step limits.

---

## 7. AI Knowledge Chatbot (BYO key)

Source: https://meapi.in/features/ , https://meapi.in/ , https://meapi.in/features/whatsapp-chatbot-automation/

- Bring your own key; **10 AI providers** supported (named: OpenAI, Gemini, Claude, Groq, Mistral, others). No MeAPI AI fee.
- Knowledge sources: PDF, DOCX, Excel, CSV, FAQs, web pages, whole website crawl, catalogue.
- Settings: confidence threshold, tone, **monthly spend cap**, **per-chat cap**.
- Citations in answers; playground for testing; unanswered-question log.
- Hands off to human when unsure.
- Usage and cost dashboard.
- Agent copilot in inbox: suggested replies, chat summaries, translation.

---

## 8. Auto Reminders & Follow-ups

Source: https://meapi.in/features/auto-reminders/

- Sends approved templates from own number; timed relative to a date (before/after), repeating, no-reply follow-up, or event-triggered.
- **10 ready recipes** (each with suggested template submittable to Meta from same screen) **[conflict: home says 8 types]**:
  1. Appointment (24h and 2h before)
  2. Payment due
  3. EMI
  4. Renewal (30, 7, 1 day before)
  5. Birthday
  6. Fee day
  7. No-reply follow-up
  8. Abandoned cart
  9. After-visit feedback
  10. Documents pending
- Date sources: contact/deal date field (manual), CSV import, chatbot question, API, store events (e.g., `cart_abandoned`).
- Stop conditions: customer replies; taps "Already paid" (bot asks for UTR); pays payment link; deal moves to next stage; date change re-plans; STOP keyword.
- Quiet hours (default 9 am–9 pm); daily per-customer message cap; estimated Meta cost per send.
- Per-customer reminder view beside chat.
- Log statuses: sent, delivered, read, replied, skipped (with reason).
- Per-reminder report: goals reached, estimated cost.
- API: create / change / cancel reminders; reminder webhook events (sent, failed, skipped).

---

## 9. Appointments / Booking

Source: https://meapi.in/features/whatsapp-appointment-booking/

- Settings per WhatsApp number: working hours per weekday (split days), appointment length, places per slot (capacity), gap/buffer after appointment, holidays and blocked hours, booking horizon + earliest bookable time (min notice), time zone.
- Customer flow in chatbot: only free slots offered; slot held while confirming; then booked; keep/reschedule/cancel in chat.
- Ready "Appointment booking" bot, or "Book appointment" step in any flow; also a Flows booking form.
- No double-booking.
- Team calendar: day and week views (bookings + free times); book walk-ins; move bookings; mark done / no-show; open chat.
- Reminder before each appointment; follows rescheduled time.
- Multi-resource use (e.g., several doctors) cited; resource model n/s.

---

## 10. Broadcasts & Campaigns

Source: https://meapi.in/features/whatsapp-broadcast-campaigns/

- Approved-template broadcasts; variables mapped to contact fields; WhatsApp-style preview.
- Schedule: send now, at date/time, or repeat daily / weekly / monthly / yearly with end date.
- Audience: all contacts, saved segment, quick list, past campaign recipients.
- Retarget past campaign: everyone, readers, non-repliers.
- Audience stored as rules and resolved at send time.
- A/B split test of two versions with winner report.
- Opt-outs auto-excluded.
- Funnel report (sent → delivered → read → replied), CSV export.
- Volume capped only by Meta messaging limit (no 256 cap).

---

## 11. Template Library

Source: https://meapi.in/features/whatsapp-template-library/

- **170+** templates, **11** industries, English/Hindi/Gujarati.
- Categories: marketing, utility, authentication.
- Formats: standard, carousel, catalogue, OTP (Meta auth preset).
- Filters: industry, category, language.
- Phone preview.
- Pre-submit validation: variables, buttons, length, Meta policy compliance.
- Flow: browse → "Use this template" → editor with sample values → submit to Meta.
- Per-template tracking: approval status, quality rating, rejection reason.
- Templates shared across numbers on same WABA; copy to number on another WABA.

---

## 12. WhatsApp Flows (forms)

Source: https://meapi.in/features/whatsapp-flows-forms/

- Native multi-screen forms; custom screen builder or **9** ready forms (named: appointment booking, lead form, feedback, registration; other 5 n/s).
- Components named: dropdown, date picker, checkbox.
- Data source: static, or live endpoint (data exchange).
- MeAPI generates Flow JSON, encryption keys, and publishes to Meta.
- Send from inbox, campaign, or chatbot.
- Answers: saved to contact fields; start a chatbot; create a deal; append Google Sheets row; per-Flow response list.

---

## 13. Commerce: Catalog & Orders

Source: https://meapi.in/features/whatsapp-commerce-catalog-orders/

- Connect Meta Commerce Manager catalog linked to WABA.
- Send single-product card or multi-product message (sections) from composer, campaigns, chatbots, templates.
- Customer cart orders land on Orders board.
- Order statuses: new → confirmed → packed → shipped → delivered; auto customer message on each change.
- Send payment link from order; payment status shown on order.
- Shopify/WooCommerce: abandoned cart, order confirmation, shipping updates.

---

## 14. Payment Links

Source: https://meapi.in/features/whatsapp-payment-links/

- Razorpay only (merchant's own Razorpay key added in panel; funds settle to merchant).
- Methods: UPI, card, net banking.
- Link needs amount + description; send from inbox, order, or chatbot step.
- Statuses: paid, failed, expired (unpaid links expire).
- Chatbot waits for payment then branches: paid → confirmation/order update/receipt template; failed/expired → reminder or human handoff.
- "Payment paid/failed" automation trigger.
- n/s: reconciliation, refunds.

---

## 15. Integrations & Webhooks

Source: https://meapi.in/features/whatsapp-integrations-webhooks/

- Native no-code: **Shopify**, **WooCommerce** (order confirmation, shipping update, abandoned cart → templates), **Google Sheets** (leads/form answers as rows).
- Zapier, Make, any app via webhooks.
- Event-to-template mapping with variables from order payload; every delivery logged.
- Incoming webhook: one URL per chatbot; calling it starts the chatbot.
- Outgoing webhooks: HMAC-signed, retried on failure; events: incoming messages, delivery statuses, app echo (coexistence), opt-out, opt-in, reminders.

---

## 16. Analytics & Agent Performance

Source: https://meapi.in/features/whatsapp-analytics-agent-performance/

- Messages sent/delivered/read/replied by day, number, campaign, agent.
- Conversations opened / resolved / waiting.
- Per agent: first-response time, resolution time, CSAT, chats handled and resolved; deals and win rate (from CRM).
- Per number: message and campaign stats.
- Click-to-WhatsApp ads: chats per ad, leads per ad, ads ranked by leads.
- Comparisons: campaigns side by side; agents side by side.
- Hour-of-day breakdown (e.g., slowest response hours).
- Filters: any date range; single number or all.
- CSV export.

---

## 17. Contacts & Segments

Source: https://meapi.in/features/whatsapp-contact-management-segments/

- CSV import up to **20,000 rows** per import; preview; column→field mapping; duplicates skip or update.
- CSV export any time (incl. tags).
- Tags: manual, via chatbot, from campaign reply.
- Custom fields (e.g., city, plan).
- Activity tracking (e.g., ad click).
- Opt-in source + timestamp per contact.
- Segments: filter on tags, custom fields, activity, opt-in; AND/OR; saved; resolved at send time.
- Quick lists (ad hoc audiences).

---

## 18. WhatsApp Numbers Management

Source: https://meapi.in/features/manage-whatsapp-numbers/

- Card per number: status, quality rating, messaging limit; "Load details" refreshes from Meta; Meta-side issues shown with fix steps.
- Business profile edit: photo, about, description, address, email, websites.
- Display-name change request.
- QR codes; wa.me links with pre-filled text.
- Two-step verification PIN.
- Blue (read) ticks: on arrival / when opened / never.
- Typing indicator on/off while agent types.
- Templates auto-shared within WABA; copy to number on another WABA.
- Add via Embedded Signup up to plan's number limit.
- Disconnect: offers contacts + campaign report export first; number stays registered.
- Move to another provider: page lists the new provider's requirements.

---

## 19. Number Health / Quality Rating

Source: https://meapi.in/features/whatsapp-number-health-quality-rating/

- Monitored: quality rating and tier, messaging limit, messages used in last 24h, trend over time.
- Check frequency: every few hours + on Meta change events **[conflict: intro says daily]**.
- Alerts: email only, on quality drop.
- Fix guidance in panel (e.g., missing Meta payment method); suggests pausing campaigns / changing template.

---

## 20. Coexistence (WhatsApp Business app + API)

Source: https://meapi.in/features/whatsapp-business-app-coexistence/

- Same number on WhatsApp Business app and API simultaneously.
- Requirements: latest WA Business app, active app number, supported country; Meta decides eligibility.
- Setup: Add number → "already used in WhatsApp Business app" → scan QR → confirm in app → choose whether to share chat history.
- Contacts imported at setup; recent chat history imported only with consent.
- App-sent messages appear in MeAPI inbox and fire `message.echo` webhook.

---

## 21. Growth Tools

Source: https://meapi.in/features/whatsapp-growth-tools/

- Website chat widget: greeting text + colour; copy snippet.
- wa.me links with pre-filled text; printable QR codes.
- Opt-in source tracking shown in Contacts and Analytics.
- Click-to-WhatsApp ad attribution (chat keeps source ad).
- Per-source welcome chatbots.
- STOP/START handled automatically.

---

## 22. Developer API

Source: https://meapi.in/features/whatsapp-api-for-developers/

- REST API: send text, template, media, interactive (buttons/lists); one call per message.
- Contacts: add/update. Auto reminders: create/change/cancel.
- Auth: one API key per WhatsApp number (Developer page); re-auth required to view keys.
- API enforces 24h window and opt-outs with error codes.
- Webhook events: `message.received`, `message.status`, `message.echo`, `contact.opted_out`, `contact.opted_in`, reminder sent/failed/skipped.
- HMAC-signed webhooks with retries (algorithm/count n/s).
- Examples: curl, PHP, Node, Python; no SDKs. Docs at meapi.in/docs.
- n/s: rate limits.

---

## 23. Security / Sign-in

Source: https://meapi.in/features/

- Passkeys (face, fingerprint, Windows Hello, phone) for owners, agents, partners.
- TOTP 2FA, asked once per device; trusted devices; "Remember me"; new-device email alerts.
- Step-up re-auth for: passwords, API keys, payout details, number deregistration.
- On partner (white-label) domains passkeys are bound to that domain.

---

## 24. Help & Support (MeAPI Assistant)

Source: https://meapi.in/features/support-and-help/

- "Ask MeAPI" AI assistant on website and in panel; English/Hindi/Gujarati.
- Read-only access to own account: plan, numbers and issues, recent failed messages with Meta error codes, templates, webhook delivery.
- Discloses it is AI; cites guide article; human handoff opens a ticket.
- Cannot: refund, discount, change plan, delete, promise Meta outcomes.
- Tickets: Account → Support → New ticket; fields subject, topic, urgency, details; replies in panel + email; close ticket.
- Failed messages show Meta error code with "What does this mean?" link.
- MeAPI Learn: tutorials, every Meta error code explained, troubleshooting, glossary, messaging limits & verification guides.
- WhatsApp support line; contact page.

---

## 25. Partner Program

Source: https://meapi.in/partners/ , https://meapi.in/partners/apply/

### Tiers
| Tier | Fee | Per-customer cost/yr (Bulk+Inbox / All Features+API) | Free accounts | Conditions |
|---|---|---|---|---|
| Referral | ₹0 | n/a — earns **20%** of customer payments for first 12 months; payout above ₹1,000 | — | none |
| Reseller (MeAPI brand, login.meapi.in with partner name/contacts) | ₹0 | ₹1,800 / ₹2,800 | — | none |
| Free White-label | ₹0 platform, must buy 1 customer account (₹2,000 + GST) | ₹2,000 / ₹3,000 | 1 | 3 paid customers in first 3 months, then ≥1 live paid |
| Paid White-label | ₹19,999/yr + GST (₹23,599) | ₹1,500 / ₹2,500 | 10 Bulk+Inbox | none |
| 2-Year White-label | ₹34,999 for 24 mo + GST (₹41,299) | ₹1,500 / ₹2,500 | 25 Bulk+Inbox | ≥1 live paid; includes own Meta app + priority support |

- All non-referral tiers: up to **10 concurrent free trials**; every partner gets a referral link.
- Volume discount: 10% off at 50 live paid customers; 20% at 100.
- Billing yearly in advance, prorated to billing date; trials/expired/switched-off accounts free.
- Missing conditions → warning only. 60 days with no live paid customer (Free / 2-Year WL) → custom domain "sleeps" (paused page, no sign-ups, panel inaccessible, but numbers/bots/campaigns/reminders keep running); next paid customer wakes it.
- Unpaid partner billing past grace → customer panels read-only; nothing deleted.
- Upgrades any time; downgrades at period end.

### Partner-sold customer plans (feature-gated)
- **Bulk + Inbox**: 2 agents, 1 number, unlimited contacts/campaigns; NO chatbots, automation, CRM, API, integrations.
- **All Features + API**: 5 agents, 3 numbers; chatbots, AI, reminders, appointments, forms, catalog/payments, integrations, API, CRM.
- Extra number ₹750/yr; extra agent ₹750/yr (per customer).

### Partner capabilities
- Branding: name, logo (light + dark), colours with auto contrast check, login text, support contacts, terms, privacy; applied to panel, emails, notifications.
- Custom domain: one DNS record; free auto-renewing SSL; 30 min–48 h propagation.
- Own SMTP for customer emails with deliverability checks.
- Set own price per customer plan; customers pay partner (Razorpay/UPI/bank transfer); partner invoices customers.
- Create customers directly or via sign-up link (trials); assign plan.
- Dashboard: paid/trial/expired customers, renewals due in 30 days, collected vs paid to MeAPI, sign-ups and churn, usage vs limits, current account cost.
- Branded sales kit (brochure, feature sheet, social banners); first account usable as demo.
- PWA under partner name; branded native Android app add-on.
- Support: white-label partners handle tickets first; reseller tickets go to MeAPI.
- Limits of white-label: MeAPI may appear on connect URL; Facebook popup shows Meta app name unless partner has own Meta app.

### Partner add-ons (pre-GST)
- Own Meta app: ₹2,999/yr (Free/Paid WL; included in 2-Year) — partner name in signup popup, webhooks on partner app.
- Branded Android app: ₹9,999 setup + ₹3,999/yr; APK + AAB delivered (WL only).
- Branded landing page: ₹1,500 (promo; normally ₹2,500). Branded user guide: ₹1,500. Bundle: ₹2,500 (normally ₹3,500). WL only, live in 2 working days, non-refundable.

### Application (fields only, not submitted)
- Step 2: business name, your name, WhatsApp number, work email, partner type (digital/marketing agency; software company; consultant/freelancer; telecom/SMS/software reseller; other).
- Step 3: GST registered?, GSTIN (or PAN), city, state, about, website, expected customers/yr, notes.
- Step 4: accept Partner Agreement. Nothing paid at application; first payment request in Billing after approval.

---

## 26. Mobile Apps

Source: https://meapi.in/app/

- Android: free APK (Android 7.0+), not on Play Store; SHA-256 verification promised (not yet posted).
- iPhone/iPad: Home Screen PWA via Safari; push from iOS 16.4.
- Notifications: new messages, chats assigned to you, support replies, failed-send reminders; per-type sound; tap opens chat.
- Mobile: camera photos, media/doc send, voice notes (as WhatsApp voice), biometric app lock, stay signed in, exports/invoices to Downloads, pay plan via UPI apps, connect numbers (Embedded Signup via Chrome), in-app update prompts.
- Same role/number access + masking as desktop.

---

## 27. Industries

Source: https://meapi.in/industries/

- 10 industry pages: E-commerce/D2C; Clinics/healthcare; Salons/spas/beauty; Schools/coaching/edtech; Real estate; Restaurants/cloud kitchens; Travel/tours; Finance/insurance/lending; Events/ticketing; Local/professional services.
- Use cases: cart recovery, order updates, in-chat booking, appointment/birthday/"next visit" reminders, admission tracking, fee updates by batch, CTWA lead qualification, site-visit booking, menu-as-catalogue, deposit links, renewal/EMI/document checklist, ticket delivery, post-event feedback, quote tracking, payment collection.
- (Chatbot catalog separately claims 41 industries.)

---

## 28. Compare page

Source: https://meapi.in/compare/ , https://meapi.in/features/#compare

- Head-to-head pages vs WATI, Interakt, AiSensy, Gallabox, Twilio (one-line positioning only on hub; no figures).
- Features page table: 29 rows vs WhatsApp Business app and unofficial WhatsApp Web tools — MeAPI claims "Yes" on all 29 (official API, blue tick application, templates outside 24h, phone-off operation, per-number inbox, quick replies, Kanban CRM, bot templates, reminders, appointments, assistant, scheduled/recurring broadcasts + A/B, template library, triggers/conditions, Flows, AI KB bot, commerce, payment links, webhooks, agent analytics, contact import/segments, growth tools, developer API, numbers management, number health, coexistence, passkeys, mobile apps, partner program).
