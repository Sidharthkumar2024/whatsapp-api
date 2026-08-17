# Panel Feature Audit - 2026-08-13

This audit counts **testable capability groups**, not pages or API endpoints. A
page is not counted as complete when it is only a shell, uses manual credentials
for a promised OAuth flow, or lacks the lifecycle/security controls needed to
operate it.

The canonical blueprint PDFs referenced by `AGENTS.md` and `docs/ROADMAP.md`
were not present at their recorded `/Users/sidharthkumar/Downloads/...` paths
during this audit. The counts below therefore reconcile the repository's live
pages, routes, services, tests, `TASKS.md`, `docs/ROADMAP.md`, and
`docs/BLUEPRINT_PHASE_AUDIT.md`. Re-run this matrix when the PDFs are restored.

## Executive count

| Panel | Capability groups | Complete | Partial | Not started | Remaining |
| --- | ---: | ---: | ---: | ---: | ---: |
| SuperAdmin | 15 | 10 | 4 | 1 | **5** |
| Business / customer | 20 | 15 | 5 | 0 | **5** |
| Team / agent | 12 | 12 | 0 | 0 | **0** |
| Partner / reseller | 14 | 11 | 3 | 0 | **3** |
| **Total** | **61** | **48** | **12** | **1** | **13** |

`Remaining` is `Partial + Not started`. It is not an estimate of engineering
days: production voice transport is materially larger than an agent presence
toggle even though each is one capability group.

## 1. SuperAdmin panel - 5 groups remain

### Complete

1. Platform dashboard and tenant-level analytics.
2. Tenant and partner lifecycle management.
3. Tenant impersonation with dangerous-action protection.
4. Plans, pricing defaults, products, and customer product access.
5. Billing, payment, recharge-request, credit-line, and wallet operations.
6. Provider routing configuration and platform health summaries.
7. Platform settings, secret vault, SMTP, storage, Google, language, and
   currency configuration.
8. Audit logs, security signals, platform monitor, and wallet-risk views.
9. CMS/help-center and managed-service administration.
10. Review-request, number-migration, and template/compliance operations.

### Remaining

1. **Partial - global support operations:** business and partner ticket
   workspaces exist, but SuperAdmin lacks one consolidated cross-tenant support
   and escalation console.
2. **Partial - provider operations drill-down:** routing, circuit health, and
   summaries exist; deeper per-provider incident timelines and guided recovery
   controls remain.
3. **Partial - financial settlement automation:** commissions, invoices, wallet
   ledgers, and manual actions exist; automated payout/tax settlement and
   reconciliation sign-off are incomplete.
4. **Partial - production operations UI:** monitoring exists; backup restore,
   disaster-recovery drills, and deployment controls are not exposed as a
   governed admin workflow.
5. **Not started - platform operator/team lifecycle:** no dedicated SuperAdmin
   staff invite, role, suspension, or operator-seat UI.

## 2. Business/customer panel - 5 groups remain

### Complete

Auth/onboarding, dashboard, Meta Embedded Signup and manual WABA setup, shared
inbox, contacts/groups/segments, templates and Meta submission, campaigns and
broadcasts, review requests, leads/pipeline/follow-ups, workflows/chatbots,
AI agents/knowledge/creative tools, appointments, wallet/billing, analytics
exports/scheduled reports, developer API/webhooks, and business settings all
have working end-to-end slices.

### Remaining

1. **Partial - campaign experimentation:** campaign creation and analytics are
   live; a complete A/B allocation, winner-selection, and statistical result
   lifecycle is not.
2. **Partial - ads OAuth:** Meta Ads and Google Ads have substantial working
   reads/actions, but parts of setup still depend on manually supplied tokens or
   refresh tokens instead of first-party consent flows.
3. **Partial - production calling:** call logs, numbers, assistants, and flow UI
   exist; live telephony provider transport and operational call controls are
   still incomplete.
4. **Partial - connector depth:** the integration catalog and several sync
   paths are live; full OAuth/refresh and bidirectional sync parity across CRM,
   calendar, sheets, and commerce connectors remains.
5. **Partial - omnichannel parity:** WhatsApp is production-deep; Instagram,
   Facebook, web chat, email, and SMS do not yet have identical real-time,
   outbound, compliance, and analytics depth.

## 3. Team/agent panel - complete (12/12 groups)

### Completed in the 2026-08-13 team-first slice

1. Business member roster with tenant-scoped `AGENT` / `TEAM_LEAD` lifecycle.
2. Secure email invitation and password activation flow.
3. Agent-seat limit enforcement and seat usage UI.
4. Role, status, and primary-team assignment with actor/target guards.
5. Audited team CRUD and membership changes.
6. Dedicated responsive agent shell with queue, inbox, tasks, leads, and
   appointment navigation.
7. Agent task creation/assignment for managers and own-task-only progression
   for agents.
8. Assigned lead board with agent-owned status updates.
9. Assigned inbox with AI reply/summary/sentiment/extraction, notes, labels,
   media, SLA, and follow-up tools.
10. Manager team-performance dashboard.
11. Manager workforce console for availability, routing pause, capacity,
    timezone-aware weekly shifts, time off, and optional live-presence gating.
    Round-robin and AI routing exclude inactive, unavailable, offline,
    off-shift, on-leave, and at-capacity members before choosing an assignee.
12. Dedicated `/agent/appointments` workday surface with own-assignment-only
    appointments, safe status progression, personal response/resolution/CSAT
    metrics, shift visibility, and live availability controls.

The supplied visual reference can still be applied as a styling pass without
changing these tenant/RBAC contracts.

## 4. Partner/reseller panel - 3 groups remain

### Complete

Partner dashboard, customer provisioning, wallet and transactions, invoices,
commissions reporting, demo workspaces, proposals, product/module controls,
domains, white-label theme/preview, support tickets, channels, review requests,
API keys/audit/account, partner AI, and a consolidated owner-governed Team &
Access workspace all have working slices.

### Remaining

1. **Partial - partner permission matrix:** owner/admin/staff guards exist, but
   the endpoint-by-endpoint product permission matrix still needs final product
   sign-off and regression coverage.
2. **Partial - automated settlements:** commission calculation/reporting exists;
   payout execution, tax documents, and settlement reconciliation remain.
3. **Partial - white-label infrastructure automation:** brand, email sender,
   domains, health, and preview exist; fully automated DNS/SSL/email
   deliverability remediation remains external-operator dependent.

The 2026-08-14 product direction activated reseller work after the team-first
slice. Team consolidation is now closed; permission-matrix sign-off, automated
settlements, and external white-label infrastructure automation remain.

### Partner team consolidation completed on 2026-08-14

- `/partner/team-members` is the canonical Team & Access workspace; the old
  `/partner/team` page permanently funnels users into it.
- The UI now has role counts/filters, search, status and last-active context,
  owner/admin/staff explanations, role changes, removal guards, and an
  accessible invite dialog.
- All lifecycle mutations use the owner-only, tenant-scoped, audited
  `/api/v1/partner/team` route family.
- The duplicate legacy `/api/v1/partner/team-members` route family was retired;
  it did not enforce the canonical owner-only sub-role guard.
- Last-owner and self-removal protections remain enforced in the API, not only
  hidden in the UI.

## Verification evidence for the team slice

- API TypeScript build passes.
- Web TypeScript check passes.
- Web production build passes, including the dedicated `/agent/tasks` route.
- Full API suite passes: 241 test files and 2,032 tests after the workforce
  slice (counts changed because the repository also gained/removed unrelated
  tests in the same worktree).
- Focused workforce/routing/performance suite: 35 tests pass, including legacy
  routing compatibility, shift/time-off/capacity exclusion, Redis cursor
  behavior, tenant-pinned assignees, and self-only metrics.
- Web lint completes with no errors. Existing repository-wide warnings remain;
  the new team and agent-lead screens add no lint warnings.
- Browser verification passes on desktop and 390 px mobile for member/team
  management, workforce controls, agent schedule, agent leads, and agent tasks,
  with no page errors or horizontal overflow.

## Verification evidence for the 2026-08-14 reference/UI slice

- API TypeScript build passes.
- Web TypeScript check and the Next.js production build pass; all 182 app pages
  are collected/generated successfully.
- The full API regression suite passes with bounded concurrency: 241 test files
  and 2,033 tests. The default high-concurrency run exposed a resource-sensitive
  `flow/aiNodes` timeout; that file passed in isolation and the complete bounded
  rerun passed.
- Focused review-destination coverage passes: 9 tests, including HTTPS-only
  acceptance and rejection of HTTP, JavaScript URLs, and localhost.
- ESLint passes with zero errors on the changed landing, dashboard, agent shell,
  partner shell, Team & Access, partner portal, and backend route/service files.
- Local production browser verification confirms the NexaFlow landing is
  WhatsApp-first with no GMB/Google Business Profile copy, legacy `/gmb-admin`
  redirects to `/tenants`, and the design index plus partner preview contain no
  retired GMB surface. The landing emitted no browser errors.
