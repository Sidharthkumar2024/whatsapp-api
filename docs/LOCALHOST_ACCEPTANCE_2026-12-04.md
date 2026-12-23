# Localhost verification — 4 December 2026

**Local acceptance passed: 658/658 browser checks, zero skipped, flaky or failed
cases and zero runner errors.**
This report separates real local account/API checks, controlled browser fixtures
and provider acceptance. It does not establish complete MeAPI/WhatsOmni parity,
live delivery, paid-ad launch, company verification or production deployment.
Candidate web build ID: `whRaKgIpBXdFmjMBZWSQs`. Source baseline: `fadc1448`;
the candidate contains uncommitted workspace changes and is not a published Git
release. Independent React best-practices review found no blocker in the four
critical components reviewed.

## Open local portals

| Surface | Local entry |
| --- | --- |
| Customer | <http://127.0.0.1:3032/dashboard> |
| Super Admin | <http://127.0.0.1:3033/dashboard> |
| Partner / white label | <http://127.0.0.1:3034/partner/dashboard> |
| Agent | <http://127.0.0.1:3035/agent/home> |
| Create an account | <http://127.0.0.1:3032/signup> |
| Needs attention | <http://127.0.0.1:3032/needs-attention> |
| WhatsApp Ads preparation | <http://127.0.0.1:3032/whatsapp-ads> |

The four portal sessions and new signup/attention/Ads tabs are open separately;
the root reviewer reloaded all four final-build role landings successfully and
visually confirmed the Customer Home's direct Meta payment copy.
The root reviewer re-entered Customer credentials through the normal login form
at approximately 03:20 local time and reached the actual Dashboard. A separate
normal-credential browser test passed after the natural rate-limit cooldown;
limits and authorization were not bypassed. Credentials are omitted here.

## What the evidence establishes

| Check | Observed result | Boundary |
| --- | --- | --- |
| Earlier real browser screen sweep | 136 role/target combinations: Customer 63, Super Admin 43, Partner 25, Agent 5; all final page responses 200, no client exceptions. | Separate normal-login contexts and actual API data. This predates the final candidate and counts page opens, not every button's outcome. [Full sweep](ACTUAL_SCREEN_SWEEP_2026-12-04.md). |
| Current actual API probe | Anonymous attention/Ads options 401; Customer attention/options/results 200; Agent attention 200 with only unread available; Super Admin/Partner attention 403. | Normal authenticated API requests, not route fixtures. [Probe JSON](../outputs/dec4-final-normal-api-probe.json). |
| Current actual Customer attention | Four unread chats; campaign/plan/number alert counts 0. The plan section truthfully reports no current subscription, rather than a paid or healthy plan. | Saved sample-account state. A zero alert count is not provider setup acceptance. Root confirmed the rendered screen. |
| Current actual WhatsApp Ads | No available connected number, zero saved-attribution results, follow-up explicitly unavailable. | The sample account cannot prove connected Meta sending or a paid advertisement. Root confirmed setup/results/follow-up states. |
| Last completed build and API types | Text-corrected production build exited 0 (`nexa-dec4-copy-final-build.log`); API TypeScript check clean. All four local web processes use the rebuilt candidate. | Production-mode **local** build, not a production release. Earlier combined build also exited 0. |
| Earlier browser baseline | 604 checks passed before this change batch. | Controlled browser fixtures in most cases; historical baseline only. |
| Final expanded browser acceptance | 658/658 passed in 292,436.635 ms (4.9 minutes), exit 0; skipped 0, flaky 0, unexpected 0, runner errors 0. Earlier 649/657 and 657/658 intermediate runs were superseded. The Agent contrast helper now composites transparent ancestors atomically; 24/24 repeat cases also passed at the same 4.5:1 threshold. | Most cases use controlled API fixtures. Product build ID is unchanged by the final test-only corrections. [Durable evidence](../outputs/localhost-acceptance-2026-12-04/verification.json). |
| Focused browser areas in the final run | Auth animation 5/5, temporary auth recovery 12/12, Agent appearance 3/3, navigation/pins 12/12, attention 6/6, Ads 11/11 and Inbox discovery 8/8 all passed. | Fixture-backed interaction, visual and permission-surface checks, distinct from actual normal API/visible-portal proof above. |
| Inbox API/database | 73 focused unit/HTTP checks plus six real PostgreSQL predicate checks passed. | Fresh disposable local PostgreSQL database; no provider messages. [Detailed acceptance](INBOX_ATTENTION_ACCEPTANCE_2026-12-04.md). |
| Attention API | 13 HTTP/permission checks passed, including role narrowing, actor change during aggregation, explicit unavailable/error states and exact date/tenant predicates. | Controlled route dependencies; actual API probe above separately checks running local roles. |
| Ads canonical database proof | 11 integration checks passed on the canonical production migration track (93 migrations). Test cleanup left zero tenants/contacts/messages/setups, then the database was dropped; zero matching databases remained. The guard rejected the legacy calling-test DB name before queries. | Evidence source: `/private/tmp/nexa-whatsapp-ads-dedicated-evidence.json`. A separate disposable database; not the running preview or a provider account. |
| Recorded preview data baseline | Three sample tenants, five contacts, nine messages; no enabled AI/native bindings or pending native/comment/SMS/email/social/flow work. | [Recorded counts](../outputs/final-database-baseline.json), not proof of remote-provider state. |

**Final full-suite acceptance:** independently read the completed root-owned
`/private/tmp/nexa-dec4-accepted-final-browser.json`: 658 expected, zero skipped,
unexpected, flaky or runner errors. The [durable verification record](../outputs/localhost-acceptance-2026-12-04/verification.json)
retains its stats, report hash, build ID, actual baseline and dedicated Ads
database proof. These 658 cases are one completed run, not a sum of earlier passes.

## Final-build actual interaction checks

The root reviewer exercised the normal signed-in Customer workspace against the
actual local API, separately from fixture tests. Pinning Needs attention created
a Pinned pages shortcut; reload preserved it, and unpin restored the original
state. The actual Inbox showed five chats and counts All 5 / Mine 0 / Unassigned 0 /
Assigned 5 / Unread 4. Searching Priya returned one chat; Clear restored five.
From ads returned no chats for the sample's zero attribution, and Bot active
returned no chats for its zero active runs; Clear restored five after each.
No chat was opened/read and no message was sent during these checks. These
outcomes verify the observed sample workflow, not every possible button or
provider-backed feature.

## Implemented changes in this batch

- Temporary authentication failures retain credentials/drafts while protected
  content remains locked. Confirmed denial still revokes access. Account-switch
  guards are included in the final regression run.
- Restored role-filtered setup/workflow navigation; corrected the real broken
  Drip contact link to the existing searchable Contacts screen and handled soft
  navigation without losing its URL search.
- Original Nexa Flow authentication feature illustration: animation controls,
  keyboard scenes, focus pause, reduced motion, hidden-tab handling and existing
  partner/CMS branding. The illustration does not own credentials.
- Inbox server-side search before pagination, scoped call/missed/ad filters,
  explicit Bot active semantics and visible assignment totals. Bot active means
  unpaused RUNNING/WAITING visual flows; the reference's full Bot-status menu is
  still a separate gap.
- Permission-scoped Needs attention with independent unread, failed-attempt,
  software-expiry and saved-number sections. Unavailable/error never means zero.
- Browser-local personal page shortcuts, constrained by current navigation and
  account/role; Agent hover/focus palette corrections in both themes.
- Saved WhatsApp Ads preparation, explicit Meta handoff and bounded first-touch
  reporting/CSV. Customers pay Meta directly; setup saves do not create ads,
  spend money or enable the selected bot. [Ads acceptance](WHATSAPP_ADS_HANDOFF_ACCEPTANCE_2026-12-04.md).

## Remaining scope

The Ads lead follow-up runtime is **design only and off**. Its dedicated policy,
ingress persistence, enrollment, outbox/UNKNOWN recovery, trusted conversion
events and worker acceptance are described in the [implementation plan](WHATSAPP_AD_FOLLOWUP_IMPLEMENTATION_PLAN.md).
Current primary-only direct-billing/template constraints must not be bypassed by
switching sender or falling into a message wallet.

Other reference gaps and feature-selected recurring software pricing remain in
[Product scope](PRODUCT_SCOPE_2026-12-04.md) and the [MeAPI comparison](MEAPI_FEATURE_PARITY.md).
No real Meta delivery/receipt, live calling, paid ad launch, provider payment,
Meta Tech Provider submission or Google Business approval was completed by this
local verification batch. Existing production deployment was untouched.

## Local screenshot evidence

Four focused screenshot scenarios passed on the final runtime (one worker,
4.1 seconds); the final login/signup stills were then recaptured in two passing
cases after manual Automation selection, with the preview paused and actual
opacity 1. These capture Nexa Flow localhost with empty login/signup forms or
synthetic Agent data; no reference data or real credentials. The Agent queue row
is actually hovered at capture, with foreground/background contrast checked at
4.5:1 or greater. These fixture screenshots are visual evidence, not real login
or provider-delivery proof.

- [Original desktop login](../outputs/localhost-acceptance-2026-12-04/nexa-login-desktop.png)
- [Original desktop create-account](../outputs/localhost-acceptance-2026-12-04/nexa-signup-desktop.png)
- [Agent queue hover — light](../outputs/localhost-acceptance-2026-12-04/nexa-agent-queue-hover-light.png)
- [Agent queue hover — dark](../outputs/localhost-acceptance-2026-12-04/nexa-agent-queue-hover-dark.png)

## PR REVIEW SUMMARY

**What changed:** Auth recovery/race protection, portal navigation and original
auth illustration, Inbox discovery/counts, attention summary, personal shortcuts,
Agent readability and saved WhatsApp Ads preparation/reporting.

**Why:** Correct observed local breakages and reproduce verified reference
workflows while retaining Nexa Flow branding and direct customer Meta billing.

**Risk level:** **HIGH integration risk**: authentication/session handling and an
additive schema migration cross multiple portals, despite focused passing checks.
The full local suite passed; connected-account and release acceptance remain
separate gates.

**Security notes:** Current tenant/actor/custom-role/number boundaries, fresh
scope rechecks, stale-response protection, explicit anonymous denial, scoped
exports and no provider write from ad handoff actions. No auth bypass or secret
credentials are introduced by the local preview.

**Performance notes:** Debounced search precedes pagination; Bot discovery has an
explicit 5,000 eligible-chat limit and Ads reports 10,000, with narrowing errors
instead of partial totals. Attention returns bounded examples and independent
aggregate counts; new queries still need deployed-scale observation.

**Tests added:** Focused unit/HTTP/database cases and browser interaction,
scope, account-change, recovery, theme and keyboard cases. Exact executed results
are recorded above; the final full run passed 658/658 with no skipped/flaky cases.

**Migration required:** Yes: additive `WhatsAppAdSetup`, its tenant/request-key
uniqueness and lookup indexes, in
`production-migrations/20261204010000_whatsapp_ad_setups/migration.sql` (with the
repository's canonical migration handling). Applied only to isolated local
verification databases in this pass.

**Rollback plan:** Revert the application release or disable the new entrypoints
and runtime flags; preserve the additive table, saved setups and audit history.
Do not drop data as an application rollback. Restore the prior static auth
illustration if needed, retaining existing forms and normal authorization.

**Docs to update:** This acceptance report's final result, Product scope, Inbox
acceptance, Ads handoff acceptance and the follow-up implementation plan.

**Version bump:** Minor when promoted as a feature release; no release/version
publication was performed here.
