# Reference Feature Parity Plan

This brief maps the public reference repository at
https://github.com/Sidharthkumar2024/whatsapway to NexaFlow work without
copying source code, UI, names, layouts, or proprietary text. Treat it as a
feature checklist only; all implementation in this repo must be original and
match the NexaFlow architecture, branding, RBAC, tenancy, and audit rules.

## Current Status

- Immediate local runtime issue is fixed by syncing Prisma to the local
  database so `Conversation.snoozedUntil` exists.
- API tests pass after making the Google-login test provide a local
  `JWT_SECRET` before importing the auth-dependent module.
- Monorepo lint now has a root ESLint config, so `npm run lint` runs across
  API, web, mobile, shared, and UI workspaces.
- NexaFlow already has broad coverage beyond the reference app: partner
  portal, white-label routes, GMB/Google modules, AI providers/routing,
  wallet risk, public proposals, advanced reports, secret vault, and
  multi-wallet billing.

## Reference Feature Surface

Admin and platform features seen in the reference app:

- Dashboard and analytics
- User management
- Plan management and subscription management
- Payment gateway settings and payment verification flows
- Transaction logs and message logs
- Language management
- Global notifications and user notifications
- Support tickets
- App update/status tooling
- Channel and WhatsApp configuration management
- SMTP, storage, AI settings, and panel configuration
- Public API documentation

Business/user features seen in the reference app:

- Contacts and contact management
- Contact groups
- Bulk import and segmentation
- Campaigns and campaign analytics
- Template management and template sync
- Inbox, chat hub, unread counts, pins, and message composer
- Automation rules and seeded automation templates
- Chatbot builder, workflow builder, bot flow builder, and widget builder
- Website/widget chat and embeddable widget code
- WABA connection, multi-number, QR codes, and webhooks
- CRM system and lead management
- Reports and health monitor
- Account, billing, plans, and team management

## NexaFlow Mapping

Already present or strongly overlapping in NexaFlow:

- Auth and panel users: `apps/api/src/routes/auth.routes.ts`,
  `apps/web/app/(auth)`
- Dashboard and analytics: `apps/web/app/dashboard`,
  `apps/web/app/dashboard/analytics`, `apps/api/src/routes/analytics.routes.ts`
- Contacts: `apps/web/app/contacts`,
  `apps/api/src/routes/contacts.routes.ts`
- Campaigns and broadcast: `apps/web/app/campaigns`,
  `apps/web/app/broadcast`, `apps/api/src/routes/campaigns.routes.ts`
- Templates: `apps/web/app/templates`,
  `apps/api/src/routes/templates.routes.ts`
- Inbox/conversations: `apps/web/app/inbox`,
  `apps/web/app/agent/inbox`, `apps/api/src/routes/conversations.routes.ts`
- Automation and flows: `apps/web/app/flows`,
  `apps/web/app/settings/automation`,
  `apps/api/src/routes/automation-rules.routes.ts`
- Leads/pipelines: `apps/web/app/leads`, `apps/web/app/pipelines`,
  `apps/api/src/routes/leads.routes.ts`
- Teams: `apps/web/app/settings/teams`,
  `apps/api/src/routes/teams.routes.ts`
- Webhooks and public API: `apps/web/app/webhooks`,
  `apps/web/app/developer`, `apps/api/src/routes/public-api.routes.ts`
- Billing, wallets, payments, pricing: `apps/web/app/billing`,
  `apps/web/app/wallets`, `apps/web/app/payments`,
  `apps/api/src/routes/billing.routes.ts`
- AI modules: `apps/web/app/ai-agents`, `apps/web/app/ai-studio`,
  `apps/web/app/ai-providers`, `apps/web/app/ai-routing`
- Admin/platform: `apps/web/app/tenants`, `apps/web/app/platform-monitor`,
  `apps/web/app/platform-health`, `apps/web/app/audit-logs`
- Partner and white-label: `apps/web/app/partner`,
  `apps/api/src/routes/partner.routes.ts`,
  `apps/api/src/routes/whitelabel.routes.ts`

High-value gaps to finish or polish:

- Contact groups UI/API parity and group membership workflows
- Notification center for admin and user roles
- Public API docs page with examples for messages, contacts, templates,
  campaigns, account usage, and webhooks
- App update/status admin page, if needed for this deployment model
- Multi-number/channel management UX around WhatsApp settings
- Health monitor page tied to platform checks and WABA quality
- User-facing support ticket experience and admin support queue
- Widget builder polish: preview, training panel, code snippet, and public chat
- Campaign analytics drilldown and export ergonomics
- Admin user management bulk actions and export

## Recommended Build Order

1. Stabilize foundation
   - Keep Prisma schema and local database in sync.
   - Keep lint, API tests, API build, and web type-check green.
   - Do not start feature work from a broken verify baseline.

2. Admin side slice
   - User management: list, search, status, role/plan assignment, export.
   - Plans/subscriptions: CRUD, sync hooks, subscription detail, billing status.
   - Platform messages: message logs, audit logs, health monitor.
   - Settings: language, SMTP, storage, AI, WhatsApp/channel settings.
   - Support: support ticket queue, assignment, status, internal notes.

3. Business/user side slice
   - Inbox: conversation list, thread, composer, templates, pins, unread,
     assignment, labels, snooze, private notes.
   - Contacts: CRUD, group membership, bulk import, segmentation, attributes.
   - Campaigns: create, schedule, recipients, analytics, exports.
   - Templates: create, preview, sync, status tracking.
   - Automation: rules, flow builder, test mode, SEND_MESSAGE action,
     webhook/action nodes.

4. Growth/advanced slice
   - Widget builder and public widget chat.
   - Public API docs and API key management.
   - Multi-number/provider routing UI.
   - AI assistant, AI replies, creative studio, and knowledge/training flows.
   - Reports, retention, CDP, pipelines, GMB/ads modules.

## Implementation Rules

- Do not copy source, styling, component structure, text, or names from the
  reference repository.
- Use the reference only to identify user workflows and missing product
  capabilities.
- Keep all queries tenant-scoped.
- Use NexaFlow route/service patterns instead of importing reference patterns.
- Log mutations through audit infrastructure where the existing codebase does
  so.
- Prefer small PR-sized slices with tests before adding more screens.
