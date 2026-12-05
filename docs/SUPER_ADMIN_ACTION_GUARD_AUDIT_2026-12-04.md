# Complete Super Admin action-policy source audit — 4 December 2026

Scope: all 43 curated Super Admin surfaces and their relevant child components. This is a source audit of visible actions against effective server guards, not a provider action or a real mutation test. No API authorization, price, grant or fee rule was changed.

## Effective policy order

`requireRole(SUPER_ADMIN)` invokes `platformRoleCanAccessRequest(method, baseUrl + path)` before a later route capability middleware. Unknown mutations default to Owner-only; an explicit later tenant/finance capability cannot reopen that earlier denial. Express mount order also matters: the dedicated global channel-availability router mounts before the generic `/admin` router and relies on its explicit Operations capability. Do not classify it as an Owner-only fallback solely from its URL.

The new bounded pass found four remaining mismatched screens together before any fix. Products, Credit Engine, tier controls and the other recent guard fixes were rechecked rather than assumed from old reports. Null legacy platform roles keep the existing Owner semantics.

## Complete finding list

| Screen | Visible mismatch before this batch | Effective API result | Owner |
|---|---|---|---|
| Partner applications | All readers could edit review fields and invoke Approve/Reject | Owner only: unknown-path fallback then tenant capability | This task: UI/source fix, 17 controlled cases pass |
| Customer referrals | All readers could invoke wallet/bank payout or void | Owner only: unknown-path fallback then finance capability | This task: UI/source fix, 17 controlled cases pass |
| Commercial pricing | All readers could edit/add/save legacy planning rows | Owner / Finance | Delegated owner |
| Billing | Assign Plan/Create Subscription and Activate request available to all readers | Owner only for `/admin/subscriptions`; plan editor already Owner-only | Root |

Separate stale copy was reported for the global channel panel claiming Telegram is unimplemented; root owns that copy correction. No policy expansion was proposed. Narrower navigation/read links and workflow prerequisites are not treated as permission grants.

## All 43 mapped surfaces

| Screen | Effective mutation group | Audit finding |
|---|---|---|
| `/dashboard` | Read-only Super Admin home; customer-only send actions do not render here | No additional visible-action mismatch confirmed |
| `/tenants` | Read directory and editor links; no direct mutation in directory | No additional visible-action mismatch confirmed |
| `/white-label-customers` | Read directory and editor links; no direct mutation in directory | No additional visible-action mismatch confirmed |
| `/partner-overview` | Owner / Finance: add partner credits | No additional visible-action mismatch confirmed |
| `/partner-health` | Owner / Operations: domain countdown; Owner / Finance: tier fee | No additional visible-action mismatch confirmed |
| `/trials` | Read-only filters | No additional visible-action mismatch confirmed |
| `/partner-applications` | Owner: approve/reject (central fallback before explicit tenant capability) | Confirmed mismatch; Owner-only source fix + actor/read-ready guards verified in this task’s 17 controlled cases |
| `/billing` | Owner: plan/entitlement edits and subscription create/activate | Confirmed mismatch in Assign/Activate; root owns correction |
| `/partner-tiers` | Owner: ordinary tier/bundle/assignment/level; Owner / Finance: fee-paid date | No additional visible-action mismatch confirmed |
| `/plan-pricing` | Owner / Finance: saved legacy planning matrix | Confirmed mismatch in legacy matrix write controls; delegated owner owns correction |
| `/products` | Owner / Operations: product/access/add-on mutations | No additional visible-action mismatch confirmed |
| `/payments` | Owner / Finance: payment/tax/template configuration | No additional visible-action mismatch confirmed |
| `/invoices` | Owner / Finance: invoice template; record viewing stays read-only | No additional visible-action mismatch confirmed |
| `/wallets` | Owner / Finance via PlatformWallets; account-wallet branch is not used by Super Admin | No additional visible-action mismatch confirmed |
| `/recharge-requests` | Owner / Finance: approve/reject requests | No additional visible-action mismatch confirmed |
| `/credit-rules` | Owner / Operations: credit-rule mutations | No additional visible-action mismatch confirmed |
| `/rates` | Owner / Finance: create/deactivate rates | No additional visible-action mismatch confirmed |
| `/currency-rates` | Owner / Finance: create/deactivate rates | No additional visible-action mismatch confirmed |
| `/partner-commissions` | Owner / Finance: rate/tax/settlement actions | No additional visible-action mismatch confirmed |
| `/customer-referrals` | Owner: pay/void (central fallback before explicit finance capability) | Confirmed mismatch; Owner-only source fix + actor/detail/read-ready guards verified in this task’s 17 controlled cases |
| `/platform-settings` | Owner / Operations: general and global-channel setup; legacy credit-line card UI is deliberately Owner-only | No additional visible-action mismatch confirmed |
| `/template-starters` | Owner / Operations: starter mutations | No additional visible-action mismatch confirmed |
| `/chatbot-starters` | Owner / Operations: starter mutations | No additional visible-action mismatch confirmed |
| `/display-name-status` | Owner / Operations: sync saved cases | No additional visible-action mismatch confirmed |
| `/number-migrations` | Owner / Operations / Support: migration effects | No additional visible-action mismatch confirmed |
| `/domains` | Owner / Operations: domain mutations | No additional visible-action mismatch confirmed |
| `/storage-config` | Owner / Operations: storage and chat-media configuration | No additional visible-action mismatch confirmed |
| `/ai-routing` | Owner / Operations: routes/settings | No additional visible-action mismatch confirmed |
| `/ai-providers` | Owner / Operations: provider/model/vault setup | No additional visible-action mismatch confirmed |
| `/ai-prompts` | Owner / Operations: prompt effects including preview POST | No additional visible-action mismatch confirmed |
| `/ai-template-categories` | Owner / Operations: category mutations | No additional visible-action mismatch confirmed |
| `/cms` | Owner / Operations: CMS mutations | No additional visible-action mismatch confirmed |
| `/platform-health` | Owner: queue/job operations (unknown-path fallback) | No additional visible-action mismatch confirmed |
| `/platform-monitor` | Owner / Operations: monitor effects | No additional visible-action mismatch confirmed |
| `/provider-routes` | Owner / Operations: provider incidents/routes | No additional visible-action mismatch confirmed |
| `/platform-operations` | Owner / Operations: request/approve/dispatch/cancel, with separate workflow constraints | No additional visible-action mismatch confirmed |
| `/platform-support` | Owner / Operations / Support: replies/status/priority | No additional visible-action mismatch confirmed |
| `/audit-logs` | Read-only filters | No additional visible-action mismatch confirmed |
| `/platform-staff` | Owner: staff/seat policy mutations | No additional visible-action mismatch confirmed |
| `/smtp-config` | Owner / Operations: SMTP save/test | No additional visible-action mismatch confirmed |
| `/google-login-config` | Owner / Operations: login configuration | No additional visible-action mismatch confirmed |
| `/secret-vault` | Owner / Operations: store/test/rotate/delete; Owner: plaintext reveal | No additional visible-action mismatch confirmed |
| `/languages` | Owner / Operations: language/settings/job mutations | No additional visible-action mismatch confirmed |

## This task's final two-page source change

Partner applications now uses the existing Owner predicate, a verified actor/role keyed workspace and captured browser-session guard. A failed or outdated list/tier read keeps review inputs and handlers blocked; tabs/refresh stay available for reading. Already displayed one-use invite results hide immediately on session invalidation, and late results cannot restore them.

Customer referrals keeps listing/open/detail reads for other platform roles while payout/void fields and handlers require Owner plus current list and earnings reads. A failed refresh disables a previously opened payout. Selected totals follow the latest list. Old account callbacks cannot update earnings, display a financial result or start a follow-up read after replacement. No financial API or payload policy is changed.

Seventeen controlled browser cases pass in `platform-review-owner-policy.spec.ts`: six role variants across both pages, explicit synthetic approval/rejection and wallet/bank/void flows, three failed-read gates, two late-account-result cases and existing invite-result removal. Scoped React/Next lint and diff check pass. All 17 pass on final build `7ImTnrCkxkZs7ua1s6hEP`, within the separate 40-case plan/Contacts/comment/review run (27.2 seconds, zero skipped/flaky/unexpected/errors). Success cases also verify that paid/cancelled earnings remove stale unpaid controls. No real invite, credit or payout was performed. See [durable controlled evidence and screenshots](../outputs/final-plan-contact-review-2026-12-04/verification.json).

API references: `middleware/rbac.ts`, `routes/partner-applications.routes.ts`, `routes/referrals.routes.ts`, `routes/admin-plan-pricing.routes.ts`, `routes/admin.routes.ts`, and the mount order in `index.ts`. UI-only rollback is a page revert; there is no migration or data rollback for this batch.
