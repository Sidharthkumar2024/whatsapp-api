# UI continuation — 4 December 2026

## Accepted local UI candidate

Build **`t2yZBnuCLfC37sls3GtYO`** passed **107/107 controlled browser
cases**, with zero skipped, unexpected, flaky or runner-error cases. The
production-mode web build, API TypeScript, scoped lint and diff checks passed.
All four localhost previews use this shared web build. Meta/OTP work remains
explicitly deferred; no resend, submission or provider action was part of this
UI continuation. No commit, push or production deployment was performed.

| Changed or related browser scope | Passed cases |
| --- | ---: |
| Agent Queue/Leads readiness, Retry, account replacement and exact chat navigation | 15 |
| Inbox discovery, saved Bot status, scope preservation and mobile label/badges | 11 |
| Plan-restricted channel history | 3 |
| Accessible traffic inspection | 2 |
| Partner Team modal, failed reads and stale-account completions | 7 |
| Admin product/catalog authority and target selection | 14 |
| Number-specific Inbox, drafts, quick replies and service-window controls | 55 |

[Machine-readable receipt](../outputs/dec4-current-ui-backend/ui-continuation-verification.json)
records per-case results, source digests, build provenance and separate actual
observations. Older 111- and 743-case batches are historical overlapping evidence
and are not added to these 107 cases.

## Concrete corrections

- **Inbox:** replace the single Bot active affordance with a labelled selector
  using actual saved state: active, running, waiting, paused, future timed pause
  and pause-until-resumed. Current same-tenant/same-channel visual runs are
  filtered before pagination, within the existing candidate bound. Expired
  pauses do not match. Tenant, Agent, number, hidden-message and other search
  constraints remain authoritative. Conflicting legacy/new queries reject;
  existing active-only clients remain compatible. WAITING can mean a reply or
  delayed step. Saved pause data does not distinguish manual pause from team
  handoff, so separate causes are not invented. Long selected labels now fit
  beside wrapped actions; assignment labels/counts remain within two columns.
- **Agent Queue/Leads:** failed reads no longer appear as zero workload or a
  successful empty board. Loading, unavailable and verified-empty states differ;
  Retry/Refresh is available. Actor-owned results discard late responses. Lead
  moves remain serialized and roll back after failure. Columns use readable
  theme surfaces. Queue rows open the exact conversation and saved channel,
  including Telegram. Counts explicitly cover loaded chats, with a disclosure
  at the 100-chat limit and no claim that the entire account is caught up.
- **Partner Team:** native modal background inertness and Escape/return-to-opener
  behavior are retained. Plain Tab/Shift+Tab now wrap among visible enabled
  controls instead of reaching browser chrome; inherited disabled fieldsets
  and modifier shortcuts are handled. Failed roster reads expose Retry and keep
  effects locked. Verified-actor keys, aborted/revision-owned reads and captured
  session guards reject old-account results. Pending invites lock draft inputs.
- **Admin Product Access:** each action requires the currently loaded product
  and its matching selected target. Guidance explains disabled actions. Existing
  API authority, request payloads, roles and billing terms remain unchanged.

Tax setup already exists within Payments; Partner coupons have their own
workflow. No duplicate pages or reference wallet markup were introduced.

## Actual login and visual checks

Normal password login/current identity passed for Customer, Super Admin,
Partner and Agent on the restarted API; the separate 19-check API receipt
includes all four preview origins and existing channel readiness/redaction.

On this final build, a real Customer browser session selected all six Bot
statuses: each matching actual GET returned 200; a conflicting legacy/new read
returned 400. This sample has zero matching Bot rows, so positive state/race
proof comes from separate fixture/database cases. At 390px, resolved light and
dark captures show full selected labels, contained badges and no horizontal
overflow or client error. No thread was opened or marked read.
[Actual Inbox receipt](../outputs/dec4-current-ui-backend/inbox-actual-final-ui.json).

Final actual Partner/Admin reads verified Team at 390/1440 in resolved light
and dark, modal keyboard wrapping/Escape/opener return, and Product Access's
empty-catalog locked actions. Super Admin intentionally resolves the shared
light console; repeated dark-preference observations are not dark-mode
coverage. The actual White-label plan-required gate, unconfigured manual domain
state and empty Admin catalog were preserved rather than bypassed.
[Actual Partner/Admin receipt](../outputs/admin-partner-visual-final-2026-12-04/actual-verification.json).

The unchanged Agent source was also opened by normal login on the preceding
`PPN5RHyYgex_HyCss5sjA` candidate: eight Queue/Leads theme/viewport observations
had no overflow or client exception. Only the isolated harness's automatic
presence heartbeats were blocked. Its 15 fixtures also pass on the final build
above. The earlier 32-view Customer/Agent sweep preserved the existing inactive
chatbot draft; its baseline provenance remains separate.
[Agent evidence](../outputs/agent-ui-readiness-2026-12-04/verification.json).

Safari's existing normally authenticated Customer session opened a new final
Inbox tab, selected Paused until resumed, displayed its complete label and
matching empty state, then cleared the filter and restored the five sample
chats. No conversation opened; other Safari tabs/forms were preserved. Inbox
remains open for review. This native observation is separate from Chromium
fixtures and is not a provider test.

## Source and database checks

Inbox passed 84 focused API/router cases and eight disposable PostgreSQL
predicate cases: current/expired pauses, running/waiting states, cross-tenant,
channel, number and assignment boundaries, and filtered counts. The temporary
database was removed without changing preview records. API TypeScript passed.
Web scoped lint passed. Scoped API lint exited zero with the existing web flat
config, which emits its monorepo pages-directory notice. The legacy API lint
configuration is incompatible with installed ESLint 9 and is not represented
as a clean legacy-lint result.

Independent bounded Inbox/Agent source reviews found no actionable P1/P2;
Partner actor-state changes and final keyboard handling also received separate
review. Initial UI failures were retained as evidence: three Agent test
selectors matched Next's route announcer as well as the intended alert; two
Team tests caught the real native-modal browser-chrome boundary. The tests and
Team behavior were corrected before the clean final 107-case run.

## Reference coverage and remaining scope

WhatsMax's read-only inventory includes all 26 visible Admin menu destinations
and all 47 discovered Client sidebar routes plus Profile. Safe editors/tabs
were inspected without saving/provider actions. Internal API Docs was readable;
the separate public docs host was paused. This inventory is not exhaustive
button or backend/provider acceptance.
[Reference comparison](WHATSMAX_REFERENCE_COMPARISON_2026-12-04.md).

This batch does not complete full reference parity. Ads automatic follow-up,
the complete Bot cause/enabled/bulk menu, feature-selected recurring quotes,
provider permissions/delivery, full calling/commerce/mobile acceptance and
production deployment retain their documented unfinished boundaries. Customer
WhatsApp payment remains directly with Meta. No live invitation, role change,
message, post, advertisement or provider connection was made in actual accounts.

## Final screenshots

![Final mobile Inbox — light](../outputs/dec4-current-ui-backend/final-inbox-bot-status-actual-mobile-light.png)
![Final mobile Inbox — dark](../outputs/dec4-current-ui-backend/final-inbox-bot-status-actual-mobile-dark.png)
![Final Partner invite — dark](../outputs/admin-partner-visual-final-2026-12-04/partner-team-members-390-dark-dialog.png)
