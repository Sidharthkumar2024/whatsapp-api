# NexaFlow AI Blueprint Phase Audit

## 21 November 2026 Inbox and partner onboarding update

- Android now opens with the Nexadly Inbox welcome tour and uses the existing
  account, recovery and two-factor sign-in flows. The account menu links to
  notification permission and device registration.
- The Web and Android Inbox composers provide emoji search, attachments,
  recorded audio with review, agent signatures, approved templates, and
  one-time location pins. The Meta Cloud API documents static location
  messages. Live Location is unavailable in the composers.
- The public Partner page leads applicants to registration and approved
  partners to sign in. The assigned tier and wallet payment are in Partner
  plan. Public prices are proposals, and the written quote confirms the term
  and included accounts.
- The changes are verified locally. Production release, real device push
  delivery and live WhatsApp media delivery remain open.

## 20 November 2026 release review

- Hosting/data/DNS migration and the Partner/Agent/native-access UI release are
  verified on the dedicated Nexadly VPS. Android remains a downloadable preview;
  Apple signing/distribution and physical-device push acceptance remain open.
- The deployed commerce baseline implements separate partner retail pricing,
  owner-managed Razorpay/Stripe/SwiftUPI checkout, immutable partner invoices,
  wholesale settlement, prepaid account bundles and an opt-in unpaid-account
  policy. No example price is activated. Merchant/tax/provider acceptance and
  explicit rollout configuration remain gates.
- Shopify/WooCommerce signed triggers were rechecked. Shiprocket now has exact
  order/conversation bindings and status-triggered drafts; imports remain
  inactive until configured and published. Inbox gains explicit Razorpay link
  review/send/status controls. A same-graph Razorpay payment-and-wait node and a
  verified WooCommerce abandoned-checkout source remain separate gaps.
- Learn guides have prerequisites, roles, numbered instructions, troubleshooting
  and original screenshots. The reviewed Calling release adds signed durable
  call events, first-answer ownership, browser audio, hours/timezone, local
  closed dates, team/member routing, personal ringing and a standalone Android
  0.2.1 foreground preview. Calling stays off until eligible Meta setup and real
  provider/device acceptance; the settings switch and no-audio demo alone are
  not proof of incoming audio. Locked/background Android ringing and native
  iPhone calling/distribution remain outside this release. See
  [Calling](WHATSAPP_CALLING.md) and [mobile evidence](MOBILE_RELEASE_REVIEW_2026-11-20.md).
- Formal Security diff startup was rejected by its runtime before a scan ID was
  created. Scoped source, payment, tenant and concurrency reviews/tests are
  recorded separately; the older unfinished scan is not a current clearance.
- The local Meta/Google Ads planner now stores tenant-owned draft objectives,
  audience, creative and exact budgets, with revision guards and review
  validation. Its AI helper inserts a suggestion only after operator review.
  This is not live ad publication: provider launch, active spend and acceptance
  remain unverified. Existing Meta paused CTWA creation/optimization and Google
  reporting keep their current behavior. Meta Tech Provider verification is
  paused at the user's request.

See [remaining scope](PENDING_WORK_2026-11-20.md),
[merchant billing](PARTNER_MERCHANT_PAYMENTS.md),
[account commerce](PARTNER_ACCOUNT_COMMERCE.md), and
[calling/commerce comparison](MEAPI_CALLING_COMMERCE_REVIEW_2026-11-20.md).

---

Source of truth: `/Users/sidharthkumar/Downloads/NexaFlow_Codex_FINAL_Full_Implementation_Blueprint_and_Features.pdf`  
Companion gap matrix (Claude FINAL PDF): [`CLAUDE_FINAL_PDF_GAP_MATRIX.md`](CLAUDE_FINAL_PDF_GAP_MATRIX.md)

Last checked: 2026-08-30 (61/61 panel capability closeout, WhatsApp-only route
and API cleanup, governed platform
operations, settlements, white-label automation, Ads OAuth, calling,
connector sync, omnichannel evidence and mobile release checks)

Current panel-by-panel counts and the team-first implementation status are in
[`PANEL_FEATURE_AUDIT_2026-08-13.md`](PANEL_FEATURE_AUDIT_2026-08-13.md).
The canonical blueprint PDF was unavailable at its recorded local path during
the 2026-08-13 pass, so that dated audit clearly marks the fallback sources.

The 2026-08-21 UI pass is intentionally capability-neutral: it replaces the
visual system across all live interfaces while preserving every existing route,
tenant boundary, RBAC decision, feature flag, and API contract. The supplied
HTML files were visual references only. NexaFlow remains WhatsApp-only; legacy
GMB compatibility routes and the retired `business.manage` OAuth API were
fully removed on 2026-08-30. Historical encrypted configuration is retained in
a rollback-only database table, outside the Prisma schema and runtime.

The authenticated reference audit also clarified terminology: the HexBytes
`partner` host is its platform SuperAdmin control plane. NexaFlow therefore
keeps platform Meta onboarding credentials in the SuperAdmin-only WhatsApp API
control centre. That screen now combines redacted app readiness, webhook and
Embedded Signup configuration, customer connection/quality/token counts,
provider routes/incidents, required Meta permissions, and live app validation.
White Label Admins can manage their brand, customers, team, wallet, domains and
enabled modules, but receive `403` from the platform onboarding configuration
API and never receive its secrets.

## Summary

See the [MeAPI feature comparison and completion checklist](./MEAPI_FEATURE_PARITY.md) for the current portal, automation, mobile and Shopify work.

The old PRD and the final blueprint are aligned on the core product: multi-tenant WhatsApp SaaS, customer admin portal, inbox, campaigns, contacts, templates, automation, AI, SuperAdmin, partner/white-label support, billing, compliance, and APIs.

They are not identical in priority:

- The final blueprint gives more priority to Partner Portal, White Label Portal, custom domains, wallets/credits, Meta Embedded Signup, provider abstraction, AI agents, and compliance intelligence.
- The old PRD included Android mobile app, ads integrations, full DevOps/Kubernetes, and broad OAuth/2FA work as explicit later phases. These remain valid future work, but they are not front-loaded in the final blueprint.

## Final Blueprint Phase Status

| Phase                  | Blueprint focus                                                                                                          | Current code status                                                                                                                                                                                                                                                               | Main gaps                                                                                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Phase 1                | Core customer product: auth, dashboard, WhatsApp Cloud API, inbox, contacts, templates, campaigns                        | Code-complete panel slice. Auth, dashboard, contacts, leads, template create/sync/submit, campaigns, inbox, media/interactive messages, canned replies, SLA, opt-out and throttling are present.                                                                                   | Production WABA credentials, live delivery drill and production-scale load evidence are external release gates                                                |
| Phase 2 | Meta onboarding: Embedded Signup, WABA connection, phone number connection, webhook automation, business profile manager | Embedded Signup verifies the primary account and number, stores encrypted credentials, and subscribes the webhook. The workspace can register the number, open WhatsApp Manager to pay Meta directly, and recheck Meta messaging eligibility. Verified primary sends bypass the NexaFlow WhatsApp wallet and BSP failover. | Approved Meta Tech Provider app and Embedded Signup configuration, public HTTPS webhook, live number registration, and verification of direct billing on a customer WABA. |
| Phase 3                | Partner portal: partner dashboard, customer management, wallet, transactions, team, demo system                          | Code-complete panel slice. Dashboard, provisioning, wallet/transactions, invoices, immutable commissions, tax documents, signed payout dispatch/callbacks, reconciliation, coupons, demos, products, support and governed Team & Access are present.                                | Production payout/bank credentials and live settlement drill are external gates                                                                               |
| Phase 4                | White label portal: custom domains, logo/colors, email branding, module control, preview mode                            | Code-complete panel slice. Theme/branding, email sender/domain, modules, preview, encrypted Cloudflare config, DNS ownership/remediation, SSL evidence and SPF/DKIM/DMARC remediation history are present.                                                                         | Production zone/API/SMTP credentials and DNS/SSL propagation are external gates                                                                                |
| Phase 5                | AI automation: AI workflow builder, AI agents, AI compliance, AI partner assistant, AI onboarding assistant              | Partial. AI copy, smart segmenting, reply suggestions, sentiment, lead scoring, autopilot, flow runtime, visual editor, and AI nodes exist.                                                                                                                                       | AI Agent Builder, AI Knowledge Base, compliance auditor, partner assistant, onboarding assistant                                                              |
| Phase 6                | Enterprise scale: provider routing, developer/API portal, marketplace, advanced analytics, omnichannel expansion         | Early. Platform health, webhooks, API-key model, API-key management UI, analytics summary, rate throttling, and a signed Shiprocket tracking connector exist. Provider routing ✅ (T-005).                                                                                        | API logs/docs/sandbox polish, outbound order correlation for commerce connectors, marketplace (T-142), advanced exports/reports, omnichannel, CI/CD hardening |
| Workflow (PDF Phase 5) | React Flow builder, runtime, triggers, action/AI nodes, marketplace                                                      | Partial → stronger. Event triggers + SEND_TEMPLATE + CREATE_LEAD shipped 2026-05-20 (T-060, T-061).                                                                                                                                                                               | AI nodes (T-050), WAIT_FOR_REPLY (T-062), marketplace templates (T-142)                                                                                       |

## Old PRD To Final Blueprint Mapping

| Old PRD area                    | Final blueprint equivalent                          | Status                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------- | --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Phase 1 Foundation              | Phase 1 Core customer product                       | Mostly implemented: Turborepo, Docker services, Prisma schema, Express API, Next app, shared packages                                                                                                                                                                                                                                                                                                                                                                                           |
| Phase 2 Auth/RBAC               | Phase 1 Core + Team & Permission System             | Implemented for email/password, JWT refresh, verification, reset, RBAC; OAuth/2FA remain pending                                                                                                                                                                                                                                                                                                                                                                                                |
| Phase 3 SuperAdmin              | SuperAdmin Portal                                   | Code-complete panel slice: dashboard, tenants, billing, audit, support access, granular operator roles/seats, provider incidents/recovery, settlements and governed backup/restore/DR/deployment workflows are present. External orchestrator credentials and production drills remain release gates.                                                                                                                                                                                               |
| Phase 4 White Label Admin       | Partner + White Label Portal                        | Code-complete panel slice: hierarchy, customers, wallet, checkout, settlements, demos, branding, domain/DNS/SSL/email remediation, products, support, team and endpoint capability matrix are present. External provider credentials and propagation remain release gates.                                                                                                                                                                                                                       |
| Phase 5 Business Admin Core     | Customer Admin Portal                               | Code-complete panel slice: contacts, leads, templates, campaigns/A-B lifecycle, dashboard, inbox, appointments, defaults, first-party Ads OAuth, connector OAuth/sync ledgers, Twilio transport and awaited non-WhatsApp delivery evidence are present. External account approval/credentials remain gates.                                                                                                                                                                                         |
| Phase 6 Chatbot & Automation    | Automation Layer + AI Workflow Builder              | Strong working slice: runtime, worker, visual editor, nodes, sandbox, AI agents, knowledge base, connector events and audit trail are present. Marketplace breadth remains part of the wider aspirational blueprint rather than a panel completion gap.                                                                                                                                                                                                                                          |
| Phase 7 Analytics               | Business Operating Layer + Enterprise Analytics     | Strong working slice: campaign/contact/lead/revenue views, exports, scheduled reports and conversation channel distribution are present. Enterprise-scale attribution validation remains a production data/operations gate.                                                                                                                                                                                                                                                                   |
| Phase 8 AI Creative Studio      | AI Intelligence Layer                               | Strong partial: copy, segments, scoring, reply, sentiment, autopilot, agents and knowledge tools are present; provider-backed creative generation depends on configured external AI credentials.                                                                                                                                                                                                                                                                                                |
| Phase 9 Ads Integration         | Not front-loaded in final blueprint                 | Implemented code-side with first-party Meta and Google OAuth state/PKCE, refresh lifecycle, account reads/actions and UI; real provider credentials and review remain external gates.                                                                                                                                                                                                                                                                                                             |
| Phase 10 Agent Portal           | Agent Portal                                        | Implemented: secure member invites/seats/roles/status, teams, responsive shell, scoped inbox/tasks/leads, workforce presence/shifts/time-off/capacity, routing eligibility, manager appointment assignment, dedicated personal schedule, AI tools, manager reporting, and self-only performance metrics.                                                                                                                                                                                        |
| Phase 11 Android/iOS Mobile App | Not front-loaded in final blueprint                 | Code-complete inbox-only app on Expo 57/RN 0.86: secure auth, realtime chat search/filtering, WhatsApp-style timeline, emoji, gallery/camera/documents, replies/reactions/copy, AI suggestions, foreground/deep-linked push UX and offline text outbox. ESLint, TypeScript, tests, Expo Doctor 21/21 and Android/iOS/Web bundles pass. Broader workday modules are intentionally web-only. Store signing, Firebase/APNs files, physical-device delivery and store review remain external gates. |
| Phase 12 Public API & Webhooks  | Webhooks/API Layer                                  | Partial: outbound webhooks, API-key model, and API-key management UI exist; OpenAPI docs, SDK, API logs, and sandbox pending                                                                                                                                                                                                                                                                                                                                                                    |
| Phase 13 Billing & Payments     | Wallet, Transactions & Credit Line System + Billing | Code-complete panel slice: plan/subscription/invoice models, wallet/credits, Razorpay/Stripe orders and signed webhooks, coupon lifecycle, refunds, billing UI, partner tax/withholding, signed payout orchestration and reconciliation are present. Production credentials and live financial drills remain external gates.                                                                                                                                                                      |
| Phase 14 DevOps/Security        | Enterprise scale                                    | Partial: Docker Compose; CI/CD, Sentry/APM, backups, Kubernetes pending                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Phase 15 Testing/Onboarding     | Enterprise quality                                  | Early: smoke tests manual; Playwright/E2E and isolation tests pending                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Phase 16 Launch/GTM             | Launch                                              | Not started                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

## Recently Added From Final Blueprint

- `Domain` data model for partner/customer/demo/API/tracking domains.
- `/api/v1/domains` API for create/list/update/delete/check.
- DNS record generation with CNAME and TXT ownership verification.
- `/domains` UI for SuperAdmin and White Label Admin.
- Sidebar section: White Label -> Domains.
- `Wallet` and `WalletTransaction` ledger models for partner/customer credits.
- `/api/v1/wallets` API for wallet listing, settings, manual adjustments, transfers, and transaction history.
- `/wallets` UI for SuperAdmin, White Label Admin, and Business Admin credit visibility.
- Wallet billing hooks for successful WhatsApp sends and successful AI calls.
- Per-feature AI credit pricing through env vars such as `AI_CALL_COST_CREDITS_CAMPAIGN_AUTOPILOT`.
- Inbound WhatsApp webhook idempotency and Meta signature verification.
- SuperAdmin `/whatsapp-api` control centre with Meta app connection test,
  Embedded Signup/webhook readiness, workspace health and provider routing
  visibility. App secrets, verify tokens and tenant WABA tokens remain redacted.
- SuperAdmin `/display-name-status` workspace for platform-wide, redacted Meta
  display-name review monitoring. It reuses the tenant WhatsApp status sync,
  persists Meta's verified name, exposes no token and correctly leaves name
  approval/change submission to WhatsApp Manager.
- Codex implementation workflow captured from `/Users/sidharthkumar/Downloads/NexaFlow_Codex_Playbook.pdf` in `CODEX.md`.
- Developer/API Portal first slice: tenant-scoped API key create/list/update/revoke API and `/developer` UI. Secrets are returned only once; only SHA-256 hashes are stored.
- Developer/API Portal second slice: key-authenticated `/api/public/v1/status`, `ApiRequestLog`, last-used tracking, and recent-call viewer.

## Rules For Future Work

1. Build in the final blueprint phase order unless the user explicitly asks for a different feature.
2. Do not remove old PRD features; mark them as later-phase if the final blueprint de-prioritizes them.
3. Every new route must enforce auth/RBAC and tenant scoping.
4. Every mutation should write an audit log when a user action changes durable state.
5. Prefer real working slices over broad placeholder pages.
