# Supplied WhatsApp SaaS demo parity audit — 2026-08-30

This is a read-only product and workflow audit of the CRM, WADesk, WAPI and
authenticated HexBytes references supplied by the owner. Credentials, tokens,
customer data, phone numbers and provider identifiers are intentionally not
recorded. The audit captures behavior and information architecture only; no
third-party source, branding, artwork or copy was imported.

## Reference panels reviewed

### SuperAdmin / platform control plane

- Platform KPIs, tenants/users/workspaces, roles and permissions.
- Plans, subscriptions, orders, invoices, coupons, currencies, taxes and
  payment-gateway settings.
- WhatsApp/Meta application onboarding, webhook setup, number/account health,
  provider/channel settings and template libraries.
- Public-site CMS, landing sections, legal pages, FAQ, testimonials, SEO,
  authentication-page copy and global announcements.
- SMTP, storage, social login, translations, push notifications, support,
  audit, security and platform health.
- Tenant guides/documentation organized by onboarding, inbox, templates,
  automation, teams, commerce, integrations and billing.

### Business / customer workspace

- Dashboard with activation, plan usage, WABA state, campaign/template/contact
  and conversation analytics.
- Shared inbox, message logs, campaign/broadcast scheduling, templates, quick
  replies and media.
- Contact directory, segments, tags/badges, custom fields, imports and lead
  pipeline.
- Automation/flow builder, keyword triggers, resources, chatbot forms,
  appointments and AI assistants/settings.
- Official Meta WABA onboarding, phone numbers, API/webhook tools, commerce,
  catalog/orders, integrations and billing.
- Teams/agents, roles, task routing, help center and account settings.

### Agent workspace

- The supplied CRM agent credentials currently return an invalid-credentials
  error.
- The supplied WAPI agent login currently reports that role information was
  not loaded.
- NexaFlow agent parity was therefore validated from the owner-approved local
  build and the working team/agent APIs rather than inventing a reference
  workflow or bypassing the broken demos.

## Decisions applied to NexaFlow

1. NexaFlow remains WhatsApp-first. Google Business Profile/GMB does not return.
2. Official Meta Cloud API and Embedded Signup are the supported connection
   model. Unofficial QR-session engines, anti-ban claims and “WhatsApp warmer”
   workflows are not copied.
3. Meta approves templates and display names. NexaFlow submits/synchronizes and
   displays status; it does not add a fake admin approval action.
4. Persistent API/provider tokens remain write-only, encrypted and reveal-once.
   Reference screens that expose reusable tokens in plaintext are not copied.
5. Partner/white-label roles may onboard and support their own customers but
   cannot read platform Meta App/Config/Webhook credentials.
6. Published CMS records now drive privacy/contact pages, login/signup/reset/
   OTP experience copy and a dismissible signed-in workspace announcement.

## NexaFlow mapping and result

| Reference group | NexaFlow surface | Result |
| --- | --- | --- |
| Users, tenants, roles and workspace access | `/tenants`, `/platform-staff`, `/platform-support`, secure PIN support access | Implemented with stricter RBAC/audit boundaries |
| Plans, orders, billing, gateways and invoices | `/billing`, `/payments`, `/wallets`, `/recharge-requests`, partner finance | Implemented; live provider onboarding/drills remain external |
| Meta/WhatsApp platform configuration | `/whatsapp-api`, `/display-name-status`, `/provider-routes` | Implemented as SuperAdmin-only |
| Inbox, campaigns, templates and contacts | `/inbox`, `/broadcast`, `/campaigns`, `/templates`, `/contacts` | Implemented |
| Chatbot, forms and visual flows | `/chatbot`, `/whatsapp-forms`, `/flows` | Implemented |
| Team, agents, routing, tasks and reporting | `/settings/teams`, `/team-performance`, `/agent/*`, `/reports/*` | Implemented |
| Commerce and customer integrations | `/commerce`, `/dashboard/integrations`, `/webhooks`, `/developer` | Implemented adapters; provider credentials remain external |
| White label, domains and reseller operations | `/partner/*`, `/domains`, `/preview` | Implemented; Meta platform secrets excluded by design |
| Landing, legal and contact CMS | `/cms`, `/privacy-policy`, `/contact-us` | Implemented |
| Authentication page setup | CMS `auth-login`, `auth-signup`, `auth-reset-password`, `auth-otp` presets consumed by the auth shell | Implemented in this pass |
| Global announcement | CMS `system-announcement` preset consumed by every signed-in AppShell | Implemented in this pass |
| Inbox-only Android/iOS app | `apps/mobile` | Code-complete; signing/push/store submission remain external |

## External APIs required for production

- Meta WhatsApp Business Platform: Embedded Signup, WABA/phone management,
  messaging/media, templates, business profile, catalog, Flows and webhooks.
- Razorpay and Stripe for checkout/subscription/capture/refund/webhooks.
- PostgreSQL, Redis/BullMQ/Socket.io, Elasticsearch and S3-compatible storage.
- Cloudflare for SaaS/DNS/SSL and SMTP for branded transactional email.
- Shopify, WooCommerce, Shiprocket, Google Workspace, HubSpot and Zoho OAuth/
  webhooks; generic signed webhooks cover Zapier, Make and n8n.
- Expo/EAS, Firebase Cloud Messaging and Apple Push Notification service for
  mobile release.

## Remaining work classification

There are no remaining repository capability groups in the current 61-group
WhatsApp portal scope. The remaining launch work is external enablement and
operational evidence: real Meta/provider credentials and review, payment and
payout onboarding, DNS/SSL/email verification, staging restore/DR/load drills,
mobile signing/push credentials, physical-device validation and store review.

