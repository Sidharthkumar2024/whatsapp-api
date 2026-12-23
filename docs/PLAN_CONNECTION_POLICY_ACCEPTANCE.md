# Supported channel and catalog connection policy

Local acceptance on 3 December 2026; ADR-102. Existing prices and direct Meta
primary-number billing are unchanged. Root owns the additive optional
`Plan.entitlements` migration and the owner-only, revision-checked plan editor.

## Connection and dispatch behavior

- Null policy preserves legacy behavior. Configured malformed policies fail
  closed. Current plan/tenant/parent/global/product restrictions intersect.
- Instagram and Messenger connection checks run with their connection write
  under the tenant/subscription/plan lock. Instagram Inbox and Social Publishing
  views of the same provider account ID count once. A zero cap blocks new rows
  and reactivation, including a disabled duplicate view. Only an already-active
  identity can refresh after a cap is lowered.
- Active catalog integrations include recoverable `ERROR` rows; `DISABLED`
  releases a slot. Ordinary connect, reactivation and final OAuth persistence
  check current capacity/allowlist in the same transaction as credential and
  connection writes. Every OAuth callback rechecks the requesting operator's
  current permission before saving; browser binding stays provider-specific.
- The actual eleven-provider connector catalog defines this policy. Dedicated
  payment and incoming-webhook modules keep their existing setup and guards;
  they neither consume the catalog cap nor require an unavailable whitelist
  option. The common connect route does not accept those provider enums.
- Credential resolution, native sync, Shopify Graph requests, automation HTTP,
  Sheets/Calendar batch operations and CRM bulk dispatch recheck the exact
  owned active connection and current policy. Sheets row sending also rechecks
  the saved rule configuration immediately before provider I/O. An optional
  internal template-send callback makes that final check without changing the
  ordinary WhatsApp billing path. A rejected callback causes no provider write,
  acceptance record or ledger debit.
- Reaching a count cap alone preserves allowed existing active sends. Explicit
  channel exclusion/connector removal stops new effects. Website chat currently
  has one implicit workspace account and supports an access switch only; visitor
  sessions and chatbot bindings are not fabricated connection counts.

## Saved Inbox history

The private history availability helper omits only the plan's channel mask.
Global/product/tenant/parent restrictions, assigned-Agent scope and WhatsApp
number scope remain. Conversation GET/list/counts use that helper; mutations
continue to use sending availability. `/api/v1/conversations/channels` returns
server-derived `history` and `sending` flags with no bypass query parameter.
Inbox shows plan-excluded saved messages with a readable warning and removes
the composer, attachments, templates, payment and commerce send tools. Direct
POST remains forbidden. A globally or workspace-disabled channel remains shut.

## Local evidence

- The separate Owner plan-policy editor/API pass 15 focused unit/PostgreSQL
  cases and 5 browser cases: explicit save without price changes, revision 409
  with retained draft and confirmed reload, legacy/invalid configuration,
  read-only staff, caps and light/dark mobile controls. Plan switching and the
  existing price editor cannot overwrite each other's in-flight drafts.
- Ten real PostgreSQL connection tests pass against the guarded loopback fixture
  database, including concurrent cap-one writers, lowered zero caps, shared IG
  identity, recoverable integrations, dedicated modules, allowlists, malformed
  policies and suspended parents. Only owned fixture rows were deleted.
- 102 focused API/service checks pass, including actual HTTP history GET/list,
  assigned-Agent denial, blocked reply POST, all-provider OAuth demotion,
  disconnect during a cached CRM batch and a final DNS/write-boundary check.
- 296 reverse-dependency API regressions pass. The ten PostgreSQL tests and four
  unrelated PostgreSQL fixtures are deliberately opt-in in that ordinary run.
- Three Chromium browser cases pass: saved Instagram history with no composer
  in light/dark mobile, warning contrast at least 4.5:1, no horizontal overflow,
  and global/workspace restrictions retained. API/web typechecks pass. Scoped
  ESLint has no errors and four existing Inbox compiler-memoization warnings.

Evidence logs: `/tmp/nexa-plan-connection-db.log`,
`/tmp/nexa-plan-final-focused.log`, `/tmp/nexa-plan-hooks-regression.log`,
`/tmp/nexa-plan-history-browser.log`, `/tmp/nexa-plan-hooks-types.log`,
`/tmp/nexa-plan-history-web-types.log`, `/tmp/nexa-plan-history-lint.log`.

No live provider write, production migration or deployment is established by
these local checks. Broader monthly credits/resource quotas remain outside this
bounded policy until their owning runtime has durable usage enforcement.
