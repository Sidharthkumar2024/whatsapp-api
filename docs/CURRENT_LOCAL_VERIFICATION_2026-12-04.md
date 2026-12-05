# Current local UI/backend verification — updated 5 December 2026

## Current local acceptance — 5 December 2026

Final shared Calling-guide build: **`i525bEoExkYPu9elVf4Hd`**. Exact build/source hashes are recorded in the
[pre-deployment completion report](PRE_DEPLOY_COMPLETION_2026-12-05.md) and
[accepted verification receipt](../outputs/pre-deploy-completion-2026-12-05/accepted-verification.json).
The accepted checks below are separate results, not totals to add to older
or overlapping candidate runs.

| Check | Accepted local result |
|---|---|
| API, Node 24 | **5,695 passed, 0 failed, 238 guarded skips; 5,933 total**. Skips are explicit guarded coverage, not passed cases. |
| Real PostgreSQL marketing | **30/30 passed**. The production migration path was rehearsed on a fresh disposable local database with zero schema drift; the database was cleaned up. No production database was migrated. |
| Browser | **266/266 passed**, zero skips, flaky cases, retries or runner errors. |
| Normal local login | **64 observed states**, no document overflow, client errors or non-authentication writes. |
| Separate actual Website Chat worker check | **Two BullMQ jobs and two replies**, including published-version pinning; controlled records were cleaned up and the prior queue/scheduler state restored. |
| Android | **179 tests passed**; preview **0.2.6 / code 7** APK accepted. This does not establish physical-device or native iPhone acceptance. |

Native Twilio setup/transport and scheduling validation, Email sender readiness,
real Meta account daily metrics, shared API/worker OAuth/flags/media configuration,
and seven Learn/developer channel guides are complete for this local scope.
No external provider action, production release, commit or push was performed.

Current sample prerequisites remain explicit: SMS is disabled without
credentials; Email reports `TRANSPORT_NOT_CONFIGURED`; Instagram has zero
connections; YouTube setup returns 404 for missing product provisioning. A
private test mobile number and mailbox were supplied, but no Instagram/YouTube
target or physical device was supplied. These local results do not prove carrier
or mailbox delivery, provider OAuth/DM/reply acceptance, deployment or the
broader historical blueprint/reference backlog.

Earlier dated evidence below is retained with its original candidate and
scope; this section supersedes its old pending status for the work above.

## Earlier fresh marketing and chatbot candidate — historical

Build **`8ZLjXkunC9AjAt0vg1rEI`** passed **167/167 browser cases** with zero
failures/skips/flakes/retries/runner errors. SMS/Email workspaces, separate
Instagram visual/AI DM chatbots, shared navigation and all three YouTube
workflows are covered. YouTube live chat adds approved keyword replies with
durable settings/receipts and an additive two-table migration. Separate API
checks passed **166/166** and real disposable PostgreSQL checks **8/8**. The
paused Redis registration and fresh/upgrade migration rehearsals passed.

Normal local password login covered **40 actual views**, without document
overflow/client errors/non-auth writes. The final protected preview snapshot
is unchanged. Build/types, scoped lint (three existing Instagram warnings),
whitespace and all four local preview login pages passed. See
[the accepted report](FRESH_MARKETING_CHATBOTS_2026-12-05.md) and
[per-case/source receipt](../outputs/marketing-chatbot-refresh-2026-12-05/accepted-verification.json).
No actual provider effect, OAuth grant, Meta/OTP, production deployment or
repository publish occurred. Actual sample provider/product setup is missing;
YouTube flags and local API workers remain off. Native Safari is not re-certified.

## Previous Commerce and SMS candidate

Build **`V45vYeEdlrxecGBMoPC1m`** passed **64/64 related browser cases**,
zero skipped/flaky/unexpected/runner errors. Catalog products/settings, Orders,
Stores and SMS views now follow the additional screenshot references using
existing APIs. Normal customer login covered 28 actual light/dark 390/1440px
views without document overflow, client exception or non-auth mutation attempt.
Build/TypeScript, scoped lint (zero warnings) and whitespace checks passed.
No API/schema/provider/OTP/production or repository publishing action occurred.
See [comparison, captures and remaining backend gaps](COMMERCE_SMS_UI_ALIGNMENT_2026-12-05.md)
and [per-case receipt](../outputs/commerce-layout-2026-12-05/accepted-verification.json).
Native Safari is not re-certified. Earlier counts below remain their own build
evidence and are not added to this slice.

## Previous screenshot UI candidate

Build **`LhqpiDMiqxak8f6BmNrMl`** passed **119/119 related browser cases**,
zero skipped/flaky/unexpected/runner errors. It aligns the supplied Comment to
DM, Channels Connect, Social Posts/composer, Ad Analytics overview and AI
Chatbot editor layouts while preserving current APIs, roles and send boundaries.
The shared web build/TypeScript stage and scoped lint (four recorded warnings)
passed. No API/schema change or production release occurred.

See [the screenshot comparison and captures](SCREENSHOT_UI_ALIGNMENT_2026-12-04.md)
and [accepted evidence](../outputs/reference-layout-2026-12-04/accepted-verification.json).
The final populated Comment table is contained on mobile; saved private LinkedIn
photo preview is restored. Daily Ads series/full funnel and AI commerce/hour
capabilities remain explicit backend gaps. Actual normal-login receipts retain
the preceding candidate's provenance; the final Safari attempt timed out and
is not certified. Meta/OTP remains deferred. Prior batches below overlap this
scope and are not added.

## Prior UI continuation candidate

Build **`t2yZBnuCLfC37sls3GtYO`** passed **107/107 targeted browser cases**
with zero skips, flaky cases, unexpected failures or runner errors. This covers
Inbox discovery/number/history/traffic, Agent Queue/Leads, Partner Team and
Admin Product Access. The production-mode web build and scoped checks passed.
All four previews share the new build. The restarted API passed 19 actual
checks and four normal role logins; Inbox predicates separately passed 84
API/router and eight disposable PostgreSQL cases.

Actual final Customer Inbox selections, mobile light/dark layouts, Partner
modal keyboard cycles and empty-catalog Admin controls were verified. Safari's
existing customer session opened the final Inbox; selecting/clearing the pause
filter worked without opening a conversation. The existing user forms and
chatbot draft were preserved. Meta/OTP remains deferred, and no live provider
effect or production release occurred.

See [the current UI report and screenshots](UI_CONTINUATION_2026-12-04.md) and
[its receipt](../outputs/dec4-current-ui-backend/ui-continuation-verification.json)
for exact acceptance boundaries and remaining reference gaps. The 111 and 743
results below are historical, overlap this pass and must not be added.

## Prior targeted candidate

Build `7ImTnrCkxkZs7ua1s6hEP` passed **111 targeted browser cases**, with no
skips, unexpected failures, flaky cases or runner errors. The four disjoint
sets cover the final Admin role/read/session corrections, channel-policy labels,
comment readiness and Billing controls:

| Accepted set | Cases | Evidence |
| --- | ---: | --- |
| Plan policy, Contacts identity, Social comment controls and Owner-only reviews/referrals | 40 | [Receipt and captures](../outputs/final-plan-contact-review-2026-12-04/verification.json) |
| Content/finance, commercial planning and partner retail pricing | 43 | [Receipt and captures](../outputs/admin-content-finance-2026-12-04/verification.json) |
| Operational/setup controls, including held-response filter races | 17 | [Receipt](../outputs/dec4-current-ui-backend/operational-controls-final-check.json) |
| Owner-only Billing edits, subscription assignment/activation, failed-read retry, pending drafts and late-session completion | 11 | [Receipt](../outputs/dec4-current-ui-backend/subscription-controls-final-check.json) |

The source audit maps all 43 curated Admin mutation surfaces against the
existing central API policy. The final fixes preserve that policy, block writes
after failed reads, retain drafts after rejected writes and discard results
from a previous actor or superseded filter. Ordinary plan and subscription
effects remain Owner-only. Planning prices preserve paise precision; the
untouched displayed commission amount now submits that same amount. No live
price, subscription or payout was changed. See the
[action-policy record](SUPER_ADMIN_ACTION_GUARD_AUDIT_2026-12-04.md).

Normal password login and current identity passed for Customer, Super Admin,
Partner and Agent on the final API, with all four preview origins permitted.
The 19 actual API checks also verified redacted Tenant/Social reads, Telegram's
disabled capability and history, anonymous denial, webhook secret rejection,
128 KiB body rejection and sanitized malformed JSON. The sample lacks the
`social_scheduling` product catalog entry; the new YouTube comment endpoint
correctly returns NOT_FOUND instead of bypassing entitlement. Its UI/provider
workflows are therefore not enabled in this actual sample workspace.

Safari's existing normally authenticated customer session opened the final
Website Chat editor and expanded the ready preview. Its greeting was visible
and its preview Message and Send controls were disabled. Chatbots opened in a
separate tab with the existing inactive one-step `hi` draft unchanged. Website
Chat remains open for review; the user's other tabs and forms were preserved.
This native Safari observation is separate from the Chromium fixture runs.

The separate final actual Super Admin pass opened all 43 curated screens,
matched the visible menu, verified one main landmark on every page and
exercised 38 safe interaction flows: no client exceptions, failed safe flows or
non-auth mutations. Its 314 browser API requests had no Admin API failures;
43 optional unpublished system-announcement reads returned 404 without a page
alert. See [the per-control record](SUPER_ADMIN_ACTUAL_ACCEPTANCE_2026-12-04.md).
Empty/configuration-dependent write workflows remain explicit there.

The YouTube and Telegram additive upgrades passed tenant/bot/duplicate-boundary
checks and preserved the preview's 3 tenants, 5 contacts, 5 conversations,
9 messages and one chatbot. Fourteen functional PostgreSQL cases passed on
separate fresh disposable databases (YouTube 5, Telegram 9), including real
transaction/audit rollback, concurrent initial policy saves, webhook receipt
deduplication, schedule CAS, UNKNOWN no replay and a platform role downgrade
before dispatch. Provider responses were
fixtures; both databases were removed. The complete production migration
history also passed a fresh local deployment and an old-release upgrade,
with no schema drift, retained legacy records and empty new channel tables.
This is not a production deployment.

The final Telegram scope passed 239 focused API/provider-fixture cases and
YouTube comments passed 140. These suites overlap existing integration areas
and are recorded separately. API types, the production-mode web build and
scoped lint passed. New provider effects remain default-off. No provider was
connected and no live send, comment, post or advertisement was made.
[Current machine-readable evidence](../outputs/dec4-current-ui-backend/channel-admin-verification.json)
separates final targeted acceptance, actual API checks, database rehearsal and
older broad-run evidence.

## Earlier broad candidate

Build `9hnrAhBO5qhz3cjPsCMZQ` passed **743 browser cases**, with no skips,
unexpected failures or flaky cases: 44 Website Chat/Inbox/Social/navigation,
14 Ads planner, 16 YouTube/catalog, 73 Telegram/shared Admin/AI, and the
remaining 596 portal scenarios. These are controlled browser fixtures, not
743 real-provider transactions. The subsequent final build above received
targeted acceptance for its changed surfaces; the entire 743-case suite was
not rerun on it. The 743 and 111 figures overlap and must not be added.
The preceding 67-case batch below is also separate historical evidence.

## Preceding UI batch

The accepted UI batch runs on build `yI7oayEdzEW96dpanA0L7`. Its **67 focused
browser cases passed**: 44 Growth Tools/Inbox/Website Chat/Social cases and 23
customer AI/Ads/provider cases. The earlier `n9B8z7BJKZaobvAmEPMxw` candidate
passed the unchanged Website Chat/Social slices before the final AI corrections.
The historical 658-case report predates these changes and is separate evidence.

The current batch fixes sidebar scroll restoration, assignment-label/count
overlap in both themes, Website widget storage/contrast/preview/clipboard and
transport races, private LinkedIn photo/video publishing paths, explicit
platform formats, and customer-owned copywriting/Ads optimizer readiness.
Both polling-before-ack and ack-before-poll have one visitor echo; uncertain
sends do not retry automatically. AI assistance requires its own selected
provider; manual Ads controls remain independent.

Eight Social save/edit/schedule/publish-receipt tests passed on a newly created
isolated PostgreSQL database, which was removed afterward. No provider request
or sample database mutation was involved. Four normal-role logins, all four
local preview origins, redacted Social-account reads and unavailable AI
capabilities were verified on the local API. Safari's actual customer session
opened Chatbots and the updated read-only Website widget preview; the user's
existing inactive draft was preserved.

Evidence:

- [Combined receipts and Inbox screenshots](../outputs/dec4-current-ui-backend/verification.json)
- [Website Chat acceptance](WEBSITE_CHAT_ACCEPTANCE_2026-12-04.md)
- [Social media acceptance](SOCIAL_PLATFORM_MEDIA_2026-12-04.md)
- [Customer AI acceptance](CUSTOMER_AI_SETUP_2026-12-04.md)
- [Animation acceptance](AUTH_FEATURE_PREVIEW_2026-12-04.md)
- [Landing motion acceptance](LANDING_MOTION_2026-12-04.md)

## Provider and remaining product boundaries

Super Admin staff guards and explicit Tenant DTOs passed their source/route
checks and current focused browser acceptance; actual Tenant reads were also
redacted. Each write, popup and provider state still needs its recorded evidence
rather than inheriting a page-open result. YouTube public keyword-comment
replies and Telegram private plain-text bot transport/scheduling have local
implementation evidence and remain default-off behind their account, plan,
permission and provider-acceptance gates. Post scheduling
does not establish automatic replies. LinkedIn's current grants do not support
comment monitoring; its Messages API does not permit automated/scheduled member
DMs. Ads automatic follow-up, the complete reference Bot-status dropdown and
feature-selected recurring software pricing remain product gaps. Native mobile
and real calling/commerce integrations need their own acceptance. Live provider
delivery, full WhatsOmni button parity and production deployment are not
established by this local batch.
