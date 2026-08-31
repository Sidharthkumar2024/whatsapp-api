# NexaFlow WhatsApp backend service catalog

**Snapshot:** 2026-08-30  
**Scope:** WhatsApp-first SuperAdmin, White Label/Partner, Business, Team/Agent,
public site and inbox-only mobile application.

This catalog maps product surfaces to code that is mounted in the current
repository. `Code-complete` means a real UI/API/service path exists with RBAC
and tenant scoping; it does not mean an external Meta, payment, DNS, push or app
store account has been approved.

## 1. Platform and SuperAdmin control plane

| Capability | Web UI | Mounted API | Primary backend | External dependency | Status |
| --- | --- | --- | --- | --- | --- |
| Customer workspaces and secure support access | `/tenants`, `/tenants/[id]`, `/platform-support` | `/api/v1/tenants`, `/api/v1/admin/impersonate`, `/api/v1/support-access` | tenant, impersonation and support-access services | None | Code-complete |
| Meta app and Embedded Signup configuration | `/whatsapp-api` | `/api/v1/admin/platform-settings`, `/api/v1/whatsapp/embedded-signup` | `platformSettings.service.ts`, `metaSignup.service.ts` | Meta Graph API | Code-complete; real App Review is external |
| Display-name approval monitoring | `/display-name-status` | `/api/v1/admin/platform-settings/display-name-cases` | `adminWhatsAppDisplayName.service.ts`, `whatsappConfig.service.ts` | Meta Phone Number API | Code-complete; name request is made in WhatsApp Manager |
| Provider routing and incident recovery | `/provider-routes` | `/api/v1/admin/provider-routes` | provider route, circuit and incident services | Meta/Gupshup as configured | Code-complete; production provider credentials required |
| Number migration lifecycle | `/number-migrations` | `/api/v1/admin/number-migrations` | number migration service | Meta registration/OTP operations | Code-complete workflow; live migration is external |
| Plans, products, rates and currencies | `/billing`, `/products`, `/plan-pricing`, `/rates`, `/currency-rates` | `/api/v1/billing`, `/api/v1/admin/products`, `/api/v1/admin/plan-pricing`, `/api/v1/admin/rates`, `/api/v1/admin/currency-rates` | billing, catalog, pricing and rate services | None | Code-complete |
| Payment gateway and ledger operations | `/payments`, `/wallets`, `/recharge-requests` | `/api/v1/admin/payments`, `/api/v1/wallets`, `/api/v1/admin/recharge-requests` | payment-order, wallet, refund and webhook services | Razorpay/Stripe | Code-complete; live drills external |
| Platform health, monitor, audit and releases | `/platform-health`, `/platform-monitor`, `/audit-logs`, `/platform-operations` | `/api/v1/admin/platform-monitor`, `/api/v1/audit-logs`, `/api/v1/admin/platform-operations` | platform health/monitor/operations and audit services | Redis, PostgreSQL, Elasticsearch, deployment/backup orchestrator | Code-complete; staging restore/DR drill external |
| CMS, legal, contact, auth experience and announcements | `/cms`, `/privacy-policy`, `/contact-us`, auth shell, signed-in shell | `/api/v1/admin/cms`, `/api/v1/public/cms` | CMS service, public CMS routes, auth experience and announcement consumers | None | Code-complete |

## 2. White Label and Partner operations

| Capability | Web UI | Mounted API | Primary backend | External dependency | Status |
| --- | --- | --- | --- | --- | --- |
| Partner dashboard and customer provisioning | `/partner/dashboard`, `/partner/customers` | `/api/v1/partner` | partner and tenant-provisioning services | None | Code-complete |
| Branding, modules and live preview | `/partner/whitelabel`, `/partner/theme`, `/partner/menu`, `/preview` | `/api/v1/partner/whitelabel`, `/api/v1/user-features` | white-label and product-access services | None | Code-complete |
| Custom domains and email/DNS remediation | `/partner/domains`, `/domains` | `/api/v1/domains` | domain and white-label infrastructure services | Cloudflare, DNS, SMTP | Code-complete; propagation external |
| Team and owner-governed access | `/partner/team`, `/partner/team-members` | `/api/v1/partner`, `/api/v1/teams` | partner team/capability services | Email delivery | Code-complete |
| Wallet, transactions, commissions, invoices and coupons | `/partner/wallet`, `/partner/commissions`, `/partner/invoices`, `/partner/coupons` | `/api/v1/wallets`, `/api/v1/partner-commissions`, `/api/v1/partner` | wallet, commission, settlement and coupon services | Payment/payout provider | Code-complete; payout onboarding external |
| Demo, proposal and conversion lifecycle | `/partner/demos`, `/partner/proposals` | `/api/v1/partner/demo`, `/api/v1/partner/proposals` | demo and proposal services | Email/WhatsApp delivery when enabled | Code-complete |
| Partner API keys, audit and support | `/partner/api-keys`, `/partner/audit`, `/partner/support` | `/api/v1/api-keys`, `/api/v1/audit-logs`, `/api/v1/support-tickets` | API-key, audit and support services | None | Code-complete; secrets reveal once only |

Platform Meta App ID, App Secret, Config ID and webhook verification settings
are intentionally absent from partner responses and navigation. They remain
SuperAdmin-only even when a partner launches a customer onboarding flow.

## 3. Business/customer WhatsApp workspace

| Capability | Web UI | Mounted API | Primary backend | External dependency | Status |
| --- | --- | --- | --- | --- | --- |
| First-run onboarding and WABA connection | `/onboarding`, `/channels`, `/whatsapp-settings` | `/api/v1/onboarding`, `/api/v1/whatsapp` | onboarding, Meta signup, WhatsApp config/profile services | Meta Embedded Signup and Graph API | Code-complete; production credentials/App Review external |
| Shared inbox, media and realtime updates | `/dashboard/inbox`, `/inbox` | `/api/v1/conversations`, `/api/v1/media`, `/webhooks/whatsapp` | conversation send, media storage, channel ingest and Socket.io services | Meta Cloud API, object storage, Redis | Code-complete |
| Contacts, groups, segments and lead pipeline | `/dashboard/contacts`, `/contact-groups`, `/segments`, `/leads`, `/kanban` | `/api/v1/contacts`, `/api/v1/contact-groups`, `/api/v1/segments`, `/api/v1/leads`, `/api/v1/kanban` | contacts, groups, segmentation, lead and pipeline services | Optional connector imports | Code-complete |
| Templates and Meta approval tracking | `/dashboard/templates`, `/templates/create` | `/api/v1/templates` | template and template-status-sync services | Meta Message Templates API | Code-complete; Meta owns approval |
| Broadcasts, scheduling, retry and A/B experiments | `/broadcast`, `/broadcast/create`, `/campaigns` | `/api/v1/campaigns` | campaign, experiment, retarget and worker services | Meta messaging API, Redis/BullMQ | Code-complete |
| Drip sequences and marketing automation | `/drip-sequences`, `/dashboard/workflow-builder` | `/api/v1/drip-sequences`, `/api/v1/automation-rules` | drip and automation services/workers | Redis/BullMQ | Code-complete |
| Chatbot, flow canvas, form fields and WhatsApp Forms | `/chatbot`, `/flows`, `/settings/custom-attributes`, `/whatsapp-forms` | `/api/v1/chatbot`, `/api/v1/flows`, `/api/v1/custom-attributes`, `/api/v1/whatsapp-forms` | chatbot runtime, flow execution, attributes and forms services | Meta Flows API where published | Code-complete |
| QR, website widget and lead magnets | `/qr-codes`, `/chat-widgets` | `/api/v1/qr-codes`, `/api/v1/chat-widgets` | QR and widget services | Public web host | Code-complete |
| Commerce/catalog/orders | `/commerce`, `/commerce/orders` | `/api/v1/commerce` | commerce and catalog synchronization services | Meta Catalog API; Shopify/WooCommerce/Shiprocket connectors | Code-complete; real store credentials required |
| Integrations and webhook delivery | `/dashboard/integrations`, `/webhooks`, `/developer` | `/api/v1/integrations`, `/api/v1/webhooks`, `/api/v1/api-keys`, `/api/public/v1` | integration OAuth/credential/sync/event, webhook and API-key services | Shopify, WooCommerce, Shiprocket, Google, HubSpot, Zoho, Zapier/Make/n8n | Code-complete adapters; provider OAuth apps external |
| Analytics, reports and exports | `/dashboard/analytics`, `/reports/*` | `/api/v1/analytics`, `/api/v1/reports`, `/api/v1/csat` | analytics, scheduled reports, attribution and CSAT services | Elasticsearch/object storage/email | Code-complete |
| Wallet, subscriptions, invoices and checkout | `/dashboard/wallet`, `/dashboard/billing` | `/api/v1/wallets`, `/api/v1/billing`, payment webhooks | wallet, billing, payment, coupon and refund services | Razorpay/Stripe | Code-complete; live transaction drill external |

## 4. Team Lead and Agent services

| Capability | Web UI | Mounted API | Primary backend | Status |
| --- | --- | --- | --- | --- |
| Team directory, invitations and roles | `/settings/teams` | `/api/v1/teams` | business team-member and team services | Code-complete |
| Presence, shifts, time off and routing eligibility | `/team-performance`, agent header/status | `/api/v1/workforce`, `/api/v1/agent-performance` | agent workforce, router and performance services | Code-complete |
| Assigned inbox and conversation actions | `/agent/inbox`, `/dashboard/inbox` | `/api/v1/conversations`, `/api/v1/canned-replies`, `/api/v1/macros` | conversation assignment/send, canned replies and macro services | Code-complete |
| Tasks, follow-ups and schedule | `/agent/tasks`, `/agent/appointments`, `/follow-ups` | `/api/v1/agent-tasks`, `/api/v1/follow-up-tasks`, `/api/v1/appointments` | task, follow-up and appointment services | Code-complete |
| Team and personal reporting | `/reports/agents`, `/reports/team`, `/team-performance` | `/api/v1/agent-performance`, `/api/v1/reports` | performance and report services | Code-complete |

Every customer-facing query is tenant-scoped. Agent access is further scoped
to assignment/permission rules; Team Lead receives management operations but
not SuperAdmin/partner configuration.

## 5. Inbox-only Android/iOS application

| Capability | Mobile route/module | Backend | Status |
| --- | --- | --- | --- |
| Login and refresh | `app/login.tsx`, `src/lib/authRefresh.ts` | `/api/v1/auth` | Code-complete |
| Conversation list | `app/(tabs)/inbox.tsx` | `/api/v1/conversations`, Socket.io | Code-complete |
| Conversation thread and send | `app/conversations/[id].tsx` | conversation/media APIs | Code-complete |
| Emoji, camera, gallery and document composer | conversation components | media upload + send APIs | Code-complete |
| Offline outbox and reconnect | `src/lib/outbox.ts`, `src/lib/socket.ts` | idempotent message send + Socket.io | Code-complete |
| Push registration | `src/lib/push.ts` | `/api/v1/devices` | Code-complete; Firebase/APNs and physical-device validation external |

Android/iOS signing, store metadata, Firebase/APNs files and Apple/Google review
are release gates rather than missing repository features.

## 6. External APIs required for production

1. **Meta WhatsApp Business Platform:** Embedded Signup, WABA/phone-number
   management, phone-number registration, message send/media, templates,
   business profile, catalog, Flows, webhooks and display-name status.
2. **Payments:** Razorpay for India and Stripe for international checkout,
   subscriptions, capture, refund and verified webhooks.
3. **Storage/realtime/search:** S3-compatible object storage, PostgreSQL,
   Redis/BullMQ/Socket.io and Elasticsearch.
4. **White label:** Cloudflare for SaaS/DNS/SSL plus SMTP email branding.
5. **Commerce/connectors:** Shopify, WooCommerce, Shiprocket, Google Workspace,
   HubSpot, Zoho and generic signed webhooks for Zapier, Make and n8n.
6. **Mobile:** Expo/EAS, Firebase Cloud Messaging and Apple Push Notification
   service.

## 7. Security invariants

- WABA tokens, Meta secrets, payment secrets and connector secrets are
  encrypted/write-only and never included in ordinary list responses.
- All mutations use authenticated RBAC and sensitive mutations write an audit
  event.
- Meta and payment webhooks require signature verification and idempotency.
- Template and display-name approval are Meta-owned; NexaFlow submits/syncs and
  reports status, but never invents an admin approval action.
- GMB/Google Business Profile is intentionally excluded. Google Login, Google
  Ads and optional Google Workspace connectors remain separate products.
