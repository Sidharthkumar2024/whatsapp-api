# Meta Ads daily trend — 5 December 2026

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

## Delivered source

Meta Ads now has a separate **Daily ad performance** panel below its existing
campaign overview. **Load daily trend** is an explicit read. Changing the
selected date range or account discards the old panel result and requires a
fresh read. This does not create, edit, enable, fund or publish an ad and does
not require AI.

The account-level daily report is separate from the existing summary of loaded
campaigns. It reports only spend, clicks and impressions that Meta returned.
It does not infer leads, purchases, revenue, conversion stages or a CRM funnel.
The date buckets are Meta account dates; the saved account timezone is shown
when available, and currency is never guessed.

The metric selector changes the accessible SVG chart. Missing values create
chart gaps. Non-adjacent calendar dates are not joined by a line, and no omitted
date is filled with zero. A zero actually reported by Meta remains zero. The
keyboard-focusable, horizontally contained table exposes exact dates and all
three metrics in both themes. A dash means unavailable.

## Authenticated read contract

```text
GET /api/v1/meta-ads/analytics/daily?datePreset=last_7d
```

This is a signed-in tenant endpoint with the existing `META_ADS_VIEW`
permission, including custom-role restrictions. It is not a workspace API-key
operation under `/api/public/v1`. Only `today`, `yesterday`, `last_7d`,
`last_28d` and `this_month` are accepted, with `last_7d` as default. Strict query
validation rejects account IDs, tenant IDs, tokens, arbitrary cursors, larger
limits and unknown date presets supplied by a client. Success is private and
no-store.

The service loads only the authenticated tenant's saved connection and decrypts
its existing token. It reads the saved account’s fixed insights edge with:

```text
level=account
time_increment=1
date_preset=<validated preset>
fields=date_start,date_stop,spend,clicks,impressions
limit=100
```

A response contains the saved `accountId`, requested `datePreset`, normalized
`rows` and `truncated`. Each row has `dateStart`, `dateStop`, and nullable numeric
`spend`, `clicks` and `impressions`. Dates must be valid single-day buckets;
invalid or conflicting buckets cause an explicit failed read, not an empty
report. Missing/invalid/unsafe metrics remain null. Numeric strings are
normalized without converting currency to micros or inventing absent values.

Paging is capped at three requests and 100 unique rows. Only a bounded `after`
cursor is carried to the same fixed saved-account edge; `paging.next` is never
requested. Repeated/missing/oversized cursors and limits set `truncated:true`.
Identical repeated buckets are deduplicated. A failure on a later page rejects
the report rather than presenting an apparently complete partial result.

The new read reuses the existing Meta client and token transport. Its returned
DTO and masked failure messages contain no credential, raw provider response,
provider pagination URL or unrelated fields. After all provider pages, the service rechecks the same tenant’s saved ad
account and credential value. A deleted connection, account replacement or
credential rotation returns a masked 409 conflict without returning the old
report. No data mutation occurs in the service.

## Account and browser state

The child workspace is keyed by verified member/tenant, permission list, saved
connection identity/revision and selected date. It captures the existing scoped
browser session, aborts on unmount and refuses late updates after principal
changes. A response whose account or date differs from the visible selection
is rejected. No automatic follow-up read or provider retry is started on an
account change.

Loading, a verified empty report, a failed read, missing metrics and a bounded
incomplete report have distinct feedback. Refresh removes the prior result
before requesting a replacement, so a failed read does not retain old values
under a new success heading.

## Graph default alignment

`metaAds.service.ts` formerly defaulted to v19.0. It now imports the repository’s
shared `META_GRAPH_BASE` (currently v25.0, or `META_GRAPH_BASE_URL`) when an
explicit `META_GRAPH_VERSION` is absent. An explicit version continues to win.
This also aligns the existing Meta Ads operations that use the same local
client/base; their auth, mutation and billing policies are unchanged. Review
this shared default alignment separately from the additive report.

The [official Ad Account Insights reference](https://developers.facebook.com/docs/graph-api/reference/adaccount/insights/)
was checked on 5 December 2026 for account level, daily increment, presets,
requested fields and paging. Its current selector displays v27.0; this change
uses the approved repository shared base rather than independently upgrading
the entire integration to that version. Root also aligned the Ads OAuth fallback
from v20.0 to v25.0 without changing its authorization policy. There was no authenticated Graph call,
live account read or provider effect during implementation.

## Verification status

Authored regression coverage:

- `apps/api/src/services/metaAds.daily.test.ts`: tenant connection/credential
  scope, exact read parameters, normalized missing values, fixed-edge cursors,
  three-page/100-row bounds, duplicate/conflicting dates, empty versus invalid
  responses, masked failures, connection validation and shared/explicit version.
- `apps/api/src/routes/meta-ads.daily.routes.test.ts`: authentication, read and
  custom-role permission, tenant ownership, all five presets/default, no-store,
  rejected scope/credential/paging overrides and propagated failure.
- `apps/web/e2e/meta-ads-daily.spec.ts`: explicit reads without mutations,
  missing/zero data and chart gaps, empty/error/incomplete states, held old date
  and principal responses, mismatched account rejection, denied controls and
  keyboard/mobile containment in light and dark.

Web ESLint completed with zero errors and one pre-existing unused suppression
warning in `app/meta-ads/page.tsx`. The initial root-ESLint-9 invocation could not load the legacy configuration;
the existing API-local ESLint 8.57.1 uses the compatible legacy configuration.
This was a command/configuration mismatch, not missing tooling; no dependency
or configuration change was required. Whitespace review is clean.

The coordinator completed API and browser acceptance, recorded in the current
section above. Those checks are local evidence, not a live Meta account read or
provider acceptance. The additive report changes no schema, provider
configuration, deployment, commit or push.

Root subsequently verified 40/40 Ads and OAuth checks: 38 daily-report API
cases (including post-page connection rotation) and two OAuth default cases.
The eight daily browser cases are included in the accepted 266-case browser
run above; their count is not added again. Live Meta provider acceptance remains
separate and was not performed.
