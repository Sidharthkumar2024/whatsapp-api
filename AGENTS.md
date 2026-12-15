# AGENTS.md - NexaFlow AI Project Context

**Project**: NexaFlow AI - AI-Powered WhatsApp Marketing & Automation SaaS Platform
**Version**: 0.1.0
**Status**: Foundation Phase (Phase 1)
**Last Updated**: May 2026

## 🎯 Executive Summary

NexaFlow AI is a **full-stack, multi-tenant SaaS platform** combining WhatsApp Business API, AI-powered marketing automation, and white-label reseller capabilities.

**Scope**: FULL LAUNCH with all 5 portals (SuperAdmin, White Label, Business, Agent, Mobile App), AI Creative Studio, Ads integration, and complete DevOps.

**Stack**: Next.js 14 + Node.js/Express + PostgreSQL + Redis + Elasticsearch + Codex API + Meta WABA

**Timeline**: ~30 weeks (7 months) across 16 implementation phases

**First Pilot**: Your own salon (Cutz & Bangs) - appointment booking + WhatsApp reminders

**Engineering standard**: [`CTO_PIPELINE.md`](CTO_PIPELINE.md) is the CTO/pipeline charter for all work here; read its "Reconciliation with this repo" section first (it flags where the standard is aspirational vs. current reality).

**Public brand**: Nexa Flow by Nexadly, operated by Nexadly Technologies Private Limited. Use the official Nexadly assets and shared brand names in public pages and default portal shells. Preserve partner branding on white-label workspaces.

The Super Admin home and sidebar focus on customer and partner accounts, WhatsApp setup, software billing, support, platform health, audit and staff. Advanced platform and billing controls live within those workflows. API role checks and tenant boundaries govern access.

---

## 📌 Current Source of Truth

The isolated Chair Manage bridge review adds exact number-scoped body-template
proof and conditional one-attempt sends beside the existing public API. See
`docs/PUBLIC_EXACT_TEMPLATE_API.md` for protected mapping, marketing consent,
durable uncertainty and the separate Meta read/send limitation. This source
work does not establish a deployed capability or recipient delivery.

Use `/Users/sidharthkumar/Downloads/NexaFlow_AI_Final_Product_Blueprint.pdf` as the latest product blueprint. The current build priority is:

1. Core customer product: auth, dashboard, WhatsApp Cloud API, inbox, contacts, templates, campaigns
2. Meta onboarding: Embedded Signup, WABA connection, phone number connection, webhook automation, business profile manager
3. Partner portal: partner dashboard, customer management, wallet, transactions, team, demo system
4. White label portal: custom domains, logo/colors, email branding, module control, preview mode
5. AI automation: AI workflow builder, AI agents, AI compliance, AI partner assistant, AI onboarding assistant
6. Enterprise scale: provider routing, marketplace, advanced analytics, omnichannel expansion

The final positioning is: **AI-powered no-code customer automation operating system**, not only a WhatsApp API platform.

Track implementation status in `docs/BLUEPRINT_PHASE_AUDIT.md`.
Track scale architecture in `docs/10M_SCALE_ARCHITECTURE.md`.

Use [the Shopify connector guide](docs/SHOPIFY_CONNECTOR.md) for standalone OAuth, existing connection upgrades, and signed order automation.

Zapier and Make can trigger an active flow through `POST /api/public/v1/flows/webhook`. The endpoint uses a tenant API key, an existing contact, and a stable event ID per flow target. The flow builder supports named incoming webhooks and links to the setup instructions.

---

## 🏗 Architecture Overview

### 5 User-Facing Interfaces

1. **SuperAdmin Portal** (You)
   - Tenant management, white-label setup, platform analytics
   - Billing, subscriptions, API health monitoring
   - Support, audit logs, feature flags

2. **White Label Admin Portal** (Resellers/Agencies)
   - Custom branding and domain mapping
   - Client (business) management
   - Reseller billing & revenue sharing
   - Team management

3. **Business Admin Portal** (Primary Dashboard)
   - WhatsApp broadcast campaigns
   - Contact management & CRM
   - Lead pipeline (Kanban with AI scoring)
   - Chatbot flow builder
   - AI creative studio (copywriter + image gen)
   - Meta Ads + Google Ads integration
   - Analytics & reporting

4. **Staff/Agent Portal**
   - Live chat inbox with team routing
   - Lead management
   - Task execution
   - AI reply suggestions

5. **Android and iOS Mobile App** (React Native + Expo)
   - Full chat management
   - Push notifications
   - Offline support
   - Assigned tasks for agents and team leads
   - Campaign quick-send

### Backend Services

- **Express API**: Multi-tenant request context, RBAC middleware, rate limiting
- **PostgreSQL**: Multi-tenant schema isolation via Prisma middleware
- **Redis**: Session storage, rate limiting, job queue (BullMQ)
- **Elasticsearch**: Fast contact/conversation search
- **Socket.io**: Real-time chat, notifications, live updates

### External Integrations

- **Meta WhatsApp API**: WABA for messaging
- **Anthropic Codex**: AI copywriting, intent detection
- **OpenAI**: Fallback LLM, embeddings
- **Stable Diffusion/DALL-E**: Image generation
- **Razorpay/Stripe**: Payment processing
- **AWS S3**: File storage (media, templates)

### Direct Meta WhatsApp Billing

- Customers connect their primary number in `/whatsapp-settings` through the platform's Meta Tech Provider Embedded Signup configuration. The API verifies the selected business account and phone, encrypts the token, and subscribes the webhook.
- WhatsApp Settings separates first-time Cloud API setup from an existing WhatsApp Business app number and a provider move. The existing-app and provider-move options explain their prerequisites and lead to Support while their dedicated Meta workflows are pending.
- WhatsApp Numbers can check all active numbers in small batches. A number’s details distinguish phone verification, business verification and messaging health. The last incoming message is shown only for a conversation explicitly tied to that number. Embedded Signup can add an extra number or refresh the same extra number’s credentials. The number’s settings allow a webhook subscription retry.
- Customers register the phone with their Meta two-step PIN and manage the payment method in WhatsApp Manager. The settings page can recheck Meta's messaging eligibility and show payment errors when Meta reports one.
- Sends using the verified primary number and its stored credentials go directly to Meta. They skip NexaFlow's message wallet and provider failover. Legacy and manually configured connections, platform-sent notifications, and AI usage keep their existing billing rules.
- Incoming media is fetched with the receiving number's Meta credentials and stored in the API media directory. The VPS deployment mounts that directory on a named volume. Super Admin can choose Local, Amazon S3, Cloudflare R2, or Cloudinary for outgoing Inbox and chatbot media. S3 and R2 use the configured public bucket. Cloudinary uses its own encrypted API secret. See [media migration and backups](docs/DEPLOY_VPS.md#persist-whatsapp-attachments).

### Public onboarding and customer plans

- The public site links to workspace pricing, support, developer docs, mobile browser access and the partner program. The partner price cards start a quote enquiry. Business and Agent sign-in share the same authentication service and use the verified role for routing.
- The public mobile demo uses published Sidhita product photos to demonstrate an Inbox attachment. Sample replies are held in browser memory.
- The customer catalog uses Free Forever with one number, paid Solo with one, Growth with five and Pro with ten. Use the guarded publisher and verify the public catalog for each environment. See [VPS deployment](docs/DEPLOY_VPS.md#publish-the-customer-plans) and [the MeAPI comparison](docs/MEAPI_FEATURE_PARITY.md#public-site-and-account-workflows).
- Public Pricing and Business Admin Billing use the same environment-configured catalog of one-time customer add-ons. Billing opens a Support draft for Meta Business verification assistance, one extra WhatsApp number, or one extra Agent seat. Support confirms availability and GST before payment. Meta decides verification outcomes.
- With the optional platform fee enabled, a signed Meta delivery or read receipt records an 8-paise assessment once for each eligible approved template. Eligible sends are manual, customer API and standard campaigns using the verified primary number. The fee is separate from the Meta bill. Automatic INR wallet settlement is pending, and the production flag defaults to off.

### Inbox Conversation Controls

- The WhatsApp Inbox uses the latest signed Meta inbound timestamp for the service-window countdown. The server rejects free-form replies, locations and interactive forms when the saved window is expired. Older threads without a timestamp defer to Meta. The template picker verifies the exact approved template on the primary Meta account and supports positional body values and static quick-reply buttons.
- Delivery callbacks for stored messages verify the sender, preserve status across duplicate and out-of-order receipts, and refresh the Inbox over realtime or polling. The composer separates Sent, Delivered, Read and Failed states.
- Assigned agents and workspace managers can pause visual chatbot runs and AI auto-replies per WhatsApp conversation. The pause leaves manual replies and separate workspace automation rules available. Workspace managers can load customer activity scoped to the selected conversation's contact and their role.
- Inbox operators can choose and send a Meta-published form in the selected WhatsApp conversation. Agent access is limited to assigned conversations, and the send uses that conversation's number and reply window.
- Mark all as read confirms the action and marks unread inbound messages for the chosen inbox number or across the inbox. The API applies number ownership and Agent assignment and leaves future snoozed chats out of the update.
- Mark as unread closes the open chat and restores its team unread badge using the latest inbound message. The action requires access to that conversation. Thread detail shows the latest 200 messages in chronological order. Load older messages retrieves up to 50 at a time with the same conversation permissions and keeps the reader's scroll position.
- Inbox operators can search Quick replies or type a slash shortcut. Results follow the selected chat's number. A single editable text reply inserts into the composer. An editable text sequence advances one message at a time after an API confirmation. Rich replies in edit mode show a review and require an explicit send. Business Admins and Team Leads can create and reorder up to five steps under Messaging → Quick replies. The editor previews variables, keeps an unsaved new draft on the device and offers only numbers within the operator's role. Ask for location uses the selected chat's number and the WhatsApp service window. CSV export follows the operator's export permission and number scope. Realtime Inbox events and inbound notifications follow custom chat-read and phone visibility rules.

### Customer Portal Navigation

- Analytics & Reports opens a shared set of tabs. Inbox Reports show weekday and hour counts in the workspace time zone, with hover, touch and keyboard inspection. Home shows the full setup checklist above analytics while onboarding is incomplete. A direct Meta payment warning links to WhatsApp Settings when Meta reports a billing issue.
- The customer and Agent Inbox fill the available viewport. The chat list and thread scroll separately, and the mobile composer stays above navigation. Assignment and unread badges use tenant- and number-scoped WhatsApp chat totals. The Unread filter runs before pagination. The Inbox notification control reuses browser subscription settings and requests permission on click.
- Header Help links to Nexa Flow Learn, including advanced search and API documentation. Ask Nexa Flow can answer number capacity from the signed-in workspace. Support threads refresh while open in the customer and Super Admin portals.
- Commerce provides Orders and Meta Catalog tabs. Saving a catalog ID, connecting Meta for product sync and configuring a WhatsApp number's catalog visibility are separate actions.
- Template creation offers the library or a blank draft. Category and format selection shows a sample preview. Header and body variable suggestions insert numbered Meta placeholders with editable sample values.
- Template composers accept an uploaded file or optional public media link for image, MP4 video and PDF document headers. Drag handles and keyboard arrows preserve the button order in preview and drafts. Standard templates support up to ten buttons with at most two links, one phone button and one offer code, and keep quick replies together. Carousel cards support up to two buttons each. Meta review uses a sample upload handle.
- One-time broadcasts can turn off automatic retries or choose one retry after 4, 6, 12, 24 or 48 hours. Older broadcasts keep the 24-hour default. Broadcasts with an image, video or document header can use an HTTPS media link, which is retained for retry.

- Public appointment booking displays available times for the selected service in the workspace time zone when availability is configured. A time taken before submission triggers a refresh. Without configured availability, public booking accepts the existing date and time field. Whole-day calendar blocks run from the first local midnight to the midnight after the final day, including across daylight-saving changes.

- Home uses the browser's local time for its greeting. Business Admins see connected-number details or a Connect now action when no number is configured. Number health is checked separately. Home shows 14 UTC calendar days of WhatsApp activity, daily Sent, Delivered and Read trends, first human reply samples, the Inbox workload and recent campaign progress where permitted. Business Admins can select a number, review a saved quality warning, check current Meta health, or see their connected-number allowance. Home activity respects chat assignment and number restrictions. Campaign sends without stable sender attribution count across all numbers for roles with unrestricted chat and campaign access. The Inbox shortcut counts unread WhatsApp chats separately from notifications.
- Campaigns owns the shared listing and the Details, Audience, Message and Review creation flow. Legacy Broadcast links still work. Drip sequences live under Automation and accept CSV enrollment once a manual sequence is active.
- Campaign audience selection includes all opted-in contacts, filtered contacts, saved groups, pasted numbers, CSV, and retargeting from an earlier campaign. All contacts and Retarget require recorded WhatsApp consent. A draft saves without starting dispatch. Template selection opens in a searchable dialog that resets when dismissed.
- Campaign CSV upload includes a downloadable sample with a phone column and optional personalization columns. When no approved template is available, the Message step shows saved drafts and submissions awaiting review, and links to WhatsApp connection or Meta sync as appropriate.
- Each campaign links to delivery totals, results by attempt, and recorded failure reasons. Business Admins and Team Leads can open processing, read, or failed recipients, search the attempt history, and export the same filtered rows as CSV. Attempts are numbered for each recipient across the full campaign.
- The customer sidebar shows Contacts as the audience entry. Broadcasts can still use saved contact groups in the Audience step.
- Contacts Bulk import previews uploaded CSV, pasted CSV and Google Sheets before column mapping and consent confirmation. Private Sheets use an existing tenant connection. If the source has no name column, the phone number is used as the contact name.
- Contacts and Templates use numbered pagination with a default of ten rows, fifteen or fifty as alternatives, and a direct page jump. Contact merge has its own page with search and explicit confirmation.
- Inbox Auto-assign rotates new and unassigned WhatsApp chats among available agents with capacity and permission to read the receiving number. The assignment is preserved for an already assigned chat.
- A Business Admin can select an existing custom role when inviting a team member. The invite previews that role's connected WhatsApp numbers, and the account activates through the invitation email.
- Business Admins and Team Leads can filter Inbox Reports and the CSV export by date and WhatsApp number. Disabled numbers retain history, and older unbound WhatsApp chats count toward the current primary number. CSAT summaries count all responses in range, while the response list shows up to 100.
- Team Leads can read saved WhatsApp templates and preview starters. Template management follows the template submission permission.
- Templates opens the saved list. Read-only details open on selection or from a saved draft link. Eligible standard drafts can edit body, footer and review examples before submission. The row menu opens delivery analytics and language copies where supported.
- Scheduled report delivery shows whether the report is configured and the status of its most recent send. Schedule changes keep their feedback in the same card.
- Operators with campaign-send permission can stop a scheduled send before the worker claims it. The campaign stays paused for manual resumption. Scheduled jobs carry their original send time and cannot dispatch a paused campaign.
- When recurring broadcasts are enabled, authorized operators can choose a daily, weekly, monthly or yearly schedule and an interval from 1 to 12 in the browser's time zone. Finite schedules support up to 24 runs, and open-ended schedules can be stopped. Each run checks its audience again and records its own results. Stop future runs preserves completed history and lets an already claimed run finish. The VPS flag defaults off. See [the deployment guide](docs/DEPLOY_VPS.md#enable-recurring-broadcasts).
- Business customers find payment history through Billing. The customer UI omits the AI Credit Wallet, and customer recharge endpoints reject new AI top-ups. Existing AI balances, paid orders, ledgers, usage controls and finance access are retained.

### Scheduled Chatbot Flows

- Automation opens saved chatbots and gives authorized users direct access to Inbox rules, the industry-filtered starter library and the drag-and-drop editor. A new visual chatbot starts as an inactive draft whether it uses a blank canvas or a starter template.
- Shopify and WooCommerce setup instructions stay on Integrations. Their automation links open the chatbot list. The Start connection has inline add and disconnect buttons. Other connections can be selected and removed with Delete.
- The visual editor saves a draft separately from the published chatbot. Publishing adds a version with its author and note. Operators can compare versions, load one into the draft or restore it as a new published version. A running chat keeps its starting graph. Older direct-save API clients keep live-edit behavior with version tracking.
- A reply-buttons step can wait for a tap and route each button or a typed reply to a different step. Interactive tests exercise these branches without sending messages. Live branch mode requires an existing WhatsApp conversation and uses its active number.
- Chatbot content and AI auto-replies use the WhatsApp number tied to the conversation. An unavailable saved number prevents an automatic send. Contact-only flows use the primary number, and flow templates stay on the primary WhatsApp account.
- A published, active flow with the scheduled date trigger can run once for a selected primary-number WhatsApp conversation. The editor shows scheduled runs and can cancel them before the worker claims them.
- The API stores the scheduled instant in UTC and deduplicates retries for the same flow, conversation, and instant. The flow worker rechecks the flow and conversation before starting.
- Super Admin can set a connected WhatsApp number limit on an existing plan in Billing. A blank limit preserves uncapped legacy behavior. The tenant's primary number and each active secondary count once. The limit applies when adding or enabling a number, and existing connections can still send or replace their primary.

### WhatsApp Forms

- Form library opens searchable starters by category. Choosing a starter creates an editable draft. New form opens a blank draft.

- A form can use sequential screens with per-screen titles and buttons. The editor previews navigation and Flow JSON, and published sends open the first screen. Answers from all screens share the existing response list. Legacy single-screen drafts and Meta-linked locks remain supported.
- Form owners can map answers to compatible custom fields on the original recipient's contact. A published Meta form response can apply its mappings once when the sender and tenant match. Form copies require the owner to select their mappings again.

### Google account sign-in

- The platform configures the login OAuth client in `/google-login-config`. `API_URL` determines the exact Google callback URI, and `WEB_URL` determines the web origin where the Google button and browser handoff are supported. Use HTTPS in deployed environments and allow the configured web origin in API CORS when web and API origins differ.
- Existing active accounts link Google in **Security → Connected accounts** after confirming their current password. Sign-in follows the linked Google subject and the account's existing tenant, role, and two-factor requirements. Earlier email-matched connections require reconnection.
- **Settings → Google sign-in** opens Connected accounts directly. Security shows authenticator enrollment as a private QR code with a manual setup key fallback. A valid six-digit code enables it. Turning it off requires a current verification or recovery code.
- Google sign-in is available on the canonical login origin. The Nexadly split deployment uses `login.nexadly.com`. Accounts using email two-factor authentication require a working production email transport.
- When Google signup is enabled, the Create an account button completes Google verification and the browser session on the canonical login host. A verified Gmail or Workspace mailbox can create one new Free workspace. Existing accounts use the password-confirmed linking flow. Google-created accounts can disconnect Google after setting a local password.

### Nextedly web and public signup

- The Nexadly split deployment serves marketing and dashboards on `whatsapp.nexadly.com`, sign-in on `login.nexadly.com`, signup and email verification on `signup.nexadly.com`, and inbox routes on `inbox.nexadly.com`. The existing corporate site can link to the WhatsApp landing page. The legacy `nextedly.com` profile remains available. See [the VPS guide](docs/DEPLOY_VPS.md) for the domains and activation flags.
- Direct public signup requires the zero-price `STARTER` catalog entry. It creates a Free subscription and applies that plan's limits. A paid plan chosen from pricing is an upgrade intent until the authorized Billing workflow activates it. The verification email preserves the requested plan.
- Sign-in keeps the resend action available after a temporary email verification error. Business Admins can reopen their saved onboarding profile and retry a failed status load. Profile writes are audited and scoped to the signed-in business. Other tenant roles can read checklist progress.

### Automation and partner reporting

- The Business Admin chatbot editor shows all available Start triggers as buttons and supports palette search, drag placement, wiring and connected add. Test chatbot shows a transcript and highlights the path through the current canvas without saving the draft or starting a live run. The simulator accepts typed replies, reply buttons, and list rows followed by a Wait for reply step. Order status lookup uses orders linked to the same tenant and WhatsApp contact and has separate Found and Not found paths. The media picker lists recent uploads for the selected file type. Link buttons and catalog messages can continue through the simulator without contacting Meta. Inbox rule tests use the same number and assignment restrictions as Inbox.
- Chatbot message settings allow switching types on the same draft node, uploading media under the flow-publish permission, and inserting contact variables. Free-form steps can stop on a closed WhatsApp service window or use a supported approved text template on the verified primary number, with current opt-in and no platform template fee.
- WhatsApp form drafts support drag and button-based field ordering. The searchable form library includes Shopify order, return, and stock enquiries. The phone and generated JSON previews use unsaved form fields. Published Meta forms remain locked and can be duplicated for editing.
- The template starter library provides 182 built-in editable starters across 11 industry groups in English, Hindi, and Gujarati. Super Admin can publish additional shared starters. It filters by industry, format, category, and language. Header, body, and carousel sample values retain their own positions and render in the phone preview. Template approval follows the connected Meta account's review. Template performance counts outbound attempts with a recorded template ID, subject to workspace-wide conversation access.
- New template opens Basics with name, language, category, and format. The phone preview changes with the format, and Compose preserves the selected format and identity when returning to Basics. Leaving a browser tab closes the transient template library.
- Automation → New chatbot opens the same visual editor from a blank draft or a catalog starter. Existing editor links remain valid. Operators can insert a step into a connection or disconnect it directly on the canvas.

- Standard Marketing and Utility templates can use a Location header. Campaigns supply the coordinates. Standard Marketing templates also support an MP4 sample for a native GIF header. GIF publish and send require verified Meta Marketing Messages eligibility and `META_NATIVE_GIF_ENABLED`, which defaults off.
- Visual flow webhook and API-controlled message requests connect only to the verified public destination. Redirects are rejected and response bodies are limited to 1 MiB.
- A captured WhatsApp form submission can trigger a visual flow once. The flow receives the form ID, response ID and answers.
- A lead stage change from the dashboard or public API can trigger a visual flow with both the previous and saved stages.
- Inbound WhatsApp automations try keyword rules, ad referrals, first messages to the receiving number, messages outside business hours, general messages and unmatched messages before the AI fallback. Business Hours uses the workspace timezone and supports overnight shifts.
- Auto reminders track each recipient's due occurrence. Test mode sends to the configured test number and keeps its own delivery history and daily cap. Live reports and payment claims use live deliveries. Reminder processing requires active workspace and partner accounts and access to automation. A configured 24-hour appointment rule takes precedence over the legacy appointment reminder.
- A payment claim starts from the quick reply on a recorded live reminder. The sender, contact, and provider message must match. The reference must arrive in the same WhatsApp conversation. Confirming stops later reminders for that specific payment. Older claims remain reviewable and their contact tags remain supported.
- Shopify cart reminders wait for the configured delay after checkout activity. Before each send, Shopify must confirm the same store's checkout is still open, the checkout phone must match the current recipient, and the contact must have opted in to WhatsApp. A completed checkout cancels reminders for that checkout.
- Google Sheets row sends watch for appended submissions, including separate rows with matching values. Changes to processed rows pause sending. An unconfirmed send holds the cursor until the operator checks the conversation and chooses to continue without resending.
- Contacts can restore WhatsApp opt-in after recording the customer's consent. Order flows can start when a linked order is created or its status changes.
- Partner dashboard usage can be filtered to seven days, 30 days or all time. Client and wallet totals show their current values.
- Partner owners and admins can provision customer workspaces, manage plans and suspend access. Customer API responses use explicit field lists and exclude stored credentials.
- Partner Owners can prepare a branded customer portal from White-label Setup. The setup saves branding and a customer hostname together, returns copyable DNS records and can add the missing records in a connected Cloudflare zone. Pending domains retry through the domain worker. The login link appears after DNS, SSL and the web route pass. Tier fees and customer activation remain available through Partner plan and Customers.
- Partner Domain Health shows checked and unchecked domains separately. Manual refresh and diagnostics follow the same partner domain ownership as the list. Cloudflare repair preserves unrelated TXT records and keeps existing DMARC tags when updating the policy. White-label sender and SMTP tests use saved settings.

---

## 📊 Database Schema (Key Models)

### Multi-Tenant Core
- `Tenant`: Accounts (DIRECT, WHITE_LABEL, BUSINESS types)
- `User`: SUPER_ADMIN, WHITE_LABEL_ADMIN, BUSINESS_ADMIN, TEAM_LEAD, AGENT roles
- `Team`: Groups of agents within a business

### CRM & Contacts
- `Contact`: PhoneNumber, tags, custom fields, AI score
- `Lead`: Status (NEW→QUALIFIED→NEGOTIATION→CLOSED), deal value, assignee
- `Conversation`: WhatsApp threads with contact
- `Message`: Inbound/outbound messages with media, delivery status

### Marketing Automation
- `Campaign`: Broadcast (status: DRAFT→SCHEDULED→RUNNING→COMPLETED)
- `WhatsAppTemplate`: Meta-approved templates with variants
- `ChatbotFlow`: Visual flow builder nodes (MESSAGE, CONDITION, ACTION, WEBHOOK)
- `Webhook`: Custom integrations with event triggers

### AI & Content
- `AiUsage`: Track Codex/OpenAI/image gen usage and costs
- `AuditLog`: All mutations (who, what, when, IP address)

### Billing
- `Plan`: STARTER, GROWTH, PRO, ENTERPRISE, CUSTOM with feature flags
- `Subscription`: Active subscriptions tied to Razorpay/Stripe
- `Invoice`: Generated invoices with payment tracking

---

## 🔄 16 Implementation Phases

### Phase 1: Foundation (Week 1-2) ⭐ CURRENT
- [ ] Monorepo setup (Turborepo, workspaces)
- [ ] Docker Compose (PostgreSQL, Redis, Elasticsearch)
- [ ] Prisma schema (all models)
- [ ] Shared packages (@nexaflow/db, @nexaflow/shared, @nexaflow/ui)
- [ ] Backend scaffolding (Express, middleware)
- [ ] Next.js web app scaffold
- [ ] Environment configuration

### Phase 2: Authentication & Authorization (Week 2-3)
- [ ] JWT token system with refresh
- [ ] NextAuth.js (email/password + OAuth: Google, GitHub, Apple)
- [ ] 2FA (TOTP via Google Authenticator)
- [ ] Email verification & password reset
- [ ] RBAC middleware (5 roles with permission system)
- [ ] Audit logging for auth events

### Phase 3: SuperAdmin Portal (Week 3-5)
- [ ] Dashboard (platform stats: messages, tenants, MRR, churn)
- [ ] Tenant CRUD & impersonation
- [ ] Feature flag management per tenant
- [ ] White-label config UI (domain, branding, colors, CSS)
- [ ] Billing UI (plans, subscriptions, invoices, dunning)
- [ ] WhatsApp API credentials management
- [ ] Support ticket & audit log viewers
- [ ] Platform health dashboard

### Phase 4: White Label Admin Portal (Week 5-7)
- [ ] Brand & domain configuration
- [ ] Client (business) CRUD with plan allocation
- [ ] Bulk client onboarding (CSV upload)
- [ ] Team member management
- [ ] Revenue dashboard (MRR, profit margins)
- [ ] Custom pricing per client
- [ ] Invoice generation & delivery
- [ ] Client analytics aggregation

### Phase 5: Business Admin - Core Features (Week 7-10)
- [ ] Dashboard (KPIs, recent campaigns, team activity)
- [ ] Broadcast campaign builder
- [ ] Contact management (CRUD, import/export, tagging, segmentation)
- [ ] Lead Kanban pipeline with AI scoring
- [ ] Template library with Meta approval tracking
- [ ] A/B test builder
- [ ] Campaign analytics (delivery, read, click, conversion tracking)

### Phase 6: Chatbot & Automation (Week 10-13)
- [ ] Visual flow builder (drag-drop nodes)
- [ ] AI intent detection (Codex-powered NLU)
- [ ] Condition builder (tags, custom fields, variables)
- [ ] Action nodes (send message, create lead, call webhook)
- [ ] Appointment booking flow template
- [ ] Webhook integration builder
- [ ] Flow testing sandbox
- [ ] Conversational AI (reply suggestions, sentiment analysis, auto-translate)

### Phase 7: Analytics & Reports (Week 13-15)
- [ ] Campaign analytics (sent, delivered, read, clicked, converted)
- [ ] Lead analytics (conversion rate, lifecycle, funnel)
- [ ] Contact analytics (growth trends, engagement)
- [ ] Revenue attribution (messages→leads→sales)
- [ ] Scheduled report delivery
- [ ] CSV/PDF export
- [ ] Elasticsearch integration for fast search

### Phase 8: AI Creative Studio (Week 15-17)
- [ ] AI copywriter (prompt builder, variant generation with Codex)
- [ ] Tone selection (professional, friendly, casual)
- [ ] Copy scoring (estimated CTR, urgency, clarity)
- [ ] AI image generation (Stable Diffusion/DALL-E with style selection)
- [ ] AI ad copy (Meta Ads, Google Ads templates)
- [ ] Creative library & version history
- [ ] One-click apply to campaigns

### Phase 9: Ads Integration (Week 17-19)
- [ ] Meta Ads account connection (OAuth)
- [ ] Google Ads account connection (OAuth)
- [ ] Campaign creation UI for both platforms
- [ ] Audience targeting from NexaFlow contacts
- [ ] Budget allocation & performance analytics
- [ ] Conversion tracking & ROAS calculation
- [ ] Unified ads dashboard

### Phase 10: Staff/Agent Portal (Week 19-21)
- [ ] Live chat dashboard (inbox, conversation list, thread view)
- [ ] AI reply suggestions button
- [ ] Quick actions (tag, assign, resolve, escalate)
- [ ] Assigned leads in Kanban
- [ ] Task management & execution
- [ ] Mobile-friendly responsive design
- [ ] Push notification system

### Phase 11: Android Mobile App (Week 21-24)
- [ ] React Native Expo setup
- [ ] Authentication flow (email + OAuth)
- [ ] Chat dashboard (message list, send, AI reply button)
- [ ] Lead Kanban (drag-drop on mobile)
- [ ] Push notifications (Firebase Cloud Messaging)
- [ ] Offline message queueing & sync
- [ ] Contact quick-search
- [ ] Team directory & agent status

### Phase 12: Public API & Webhooks (Week 22-24)
- [ ] REST API (OpenAPI 3.0 docs)
- [ ] Endpoints: /contacts, /campaigns, /conversations, /leads
- [ ] API key management in admin portal
- [ ] Rate limiting per API key
- [ ] Webhook events (MESSAGE_SENT, MESSAGE_RECEIVED, LEAD_CREATED, etc.)
- [ ] Webhook delivery logs & resend UI
- [ ] Node.js SDK with example code

### Phase 13: Billing & Payments (Week 23-25)
- [ ] Razorpay integration (subscriptions, payment webhooks)
- [ ] Stripe integration (international support)
- [ ] Plan enforcement (rate limits, feature gating)
- [ ] Usage tracking & overage alerts
- [ ] Upgrade/downgrade flows
- [ ] Invoice generation & delivery
- [ ] Dunning/retry on failed payments

### Phase 14: DevOps, Security & Monitoring (Week 25-28)
- [ ] Docker setup (API, web, worker containers)
- [ ] Kubernetes manifests (deployments, services, statefulsets)
- [ ] GitHub Actions CI/CD (lint, test, build, deploy)
- [ ] Security hardening (WAF, DDoS, secrets management)
- [ ] Sentry for error tracking
- [ ] Datadog for APM & custom dashboards
- [ ] Automated backups (PostgreSQL, Redis)
- [ ] Database optimization (indexing, partitioning)

### Phase 15: Testing & Onboarding (Week 26-28)
- [ ] E2E tests (Playwright/Cypress)
- [ ] Multi-tenant isolation tests
- [ ] Performance load testing
- [ ] Reseller onboarding automation
- [ ] Onboarding checklist
- [ ] Reseller documentation & training

### Phase 16: Launch & GTM (Week 28-30)
- [ ] Pre-launch security audit & pen testing
- [ ] Alpha launch (5 free pilots including your salon)
- [ ] Feedback collection & iteration
- [ ] Public launch (Product Hunt, LinkedIn, YouTube)
- [ ] Agency partnership program
- [ ] Referral program setup

---

## 🎬 How to Use This Context

When working on any phase:

1. **Read the phase description** to understand goals
2. **Check dependencies** (only start if all dependencies are complete)
3. **Follow folder structure** in /apps and /packages
4. **Use Prisma types** for database models
5. **Apply RBAC middleware** for all routes requiring auth
6. **Log all mutations** to AuditLog for compliance

### Common Commands

```bash
# Development
npm run dev                    # Start all dev servers (web, api)
npm run db:studio             # Open Prisma Studio
npm run db:migrate            # Run migrations
npm run db:seed               # Seed database

# Building
npm run build                 # Build all workspaces
npm run lint                  # Lint all workspaces

# DevOps
docker-compose up -d          # Start infrastructure
docker-compose down           # Stop infrastructure
```

---

## 🔑 Key Design Principles

1. **Multi-Tenant First**: Every query scoped by `tenantId`
2. **Type Safety**: Full TypeScript across stack
3. **Audit Everything**: All mutations logged to AuditLog
4. **Scalability**: Elasticsearch for search, Redis for caching, Prisma for optimization
5. **Security**: Encryption at rest/transit, JWT, 2FA, rate limiting
6. **DX**: Turborepo, Docker Compose, Prisma Studio for developer experience

---

## 📝 File Structure Tips

- **API routes**: `/apps/api/src/modules/[feature]/routes.ts`
- **Web pages**: `/apps/web/app/(role)/[feature]/page.tsx`
- **Shared types**: `/packages/shared/src/types.ts`
- **UI components**: `/packages/ui/src/components/`
- **Prisma models**: `/packages/db/prisma/schema.prisma`

---

## 🚨 Important Notes

- **NEVER** skip multi-tenant scoping (add `tenantId` checks everywhere)
- **ALWAYS** encrypt sensitive data (WABA tokens, API keys, passwords)
- **ALWAYS** test with multiple tenants before committing
- **KEEP** the database schema clean (use migrations, no raw SQL)
- **DOCUMENT** new features in this file as you build

---

**Next Step**: Start Phase 1 - Initialize monorepo, Docker, and Prisma schema (you're here!)
