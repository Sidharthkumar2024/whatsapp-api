# Inbox discovery and Needs attention — 4 December 2026

## Implemented scope

Inbox name, normalized phone and visible-message search now runs in the API
before pagination, within the existing tenant, number, assignment, channel,
status and snooze boundary. Phone-masked roles cannot query numeric identities.
Debounced browser searches discard earlier-query and earlier-account results.
The existing quick-reply and reply workflows remain separate.

Calls and Missed calls use stored, currently permitted WhatsApp call records.
Missed means `MISSED`; rejected, failed and ended calls do not count as missed.
The controls stay hidden when calling capability is disabled. Opening a filter
does not request a microphone, contact Meta or control a call. From ads uses
saved ad/click attribution rather than inferred acquisition.

Bot active means an unpaused conversation with a same-tenant, same-channel
`RUNNING` or `WAITING` visual-flow run. Timed pauses that have expired do not
remain paused. Historical AI-generated replies and AI-only configuration are
excluded. The candidate lookup is bounded at 5,000 permitted conversations;
larger sets return `FILTER_TOO_BROAD` with narrowing/clear guidance. No new
FlowRun foreign key or conversation deletion behavior was introduced.

MeAPI additionally exposes Enabled, Paused, pause reasons, Handed to team,
Waiting reminder and bulk bot controls. Their underlying semantics have not
been established and are not claimed by this explicit first-slice filter.

Needs attention reads four independent categories:

- Visible, unread WhatsApp chats within the current operator's Inbox scope.
- Failed outbound campaign attempts created in the past rolling 30 days, only
  for unrestricted campaign-report viewers. A successful later retry does not
  erase a historical failed attempt. Total attempts and campaign counts are
  distinct; examples link to the existing campaign report.
- A current software subscription ending within seven days or overdue, only
  for Billing viewers. Free nontrial plans have no paid renewal alert.
- Saved WhatsApp number states requiring action, only for WhatsApp managers.
  Unknown saved health is disclosed, and no live Meta health/card status is
  inferred.

Agent access is unread only. Unavailable and failed sections carry no invented
zero count. A fresh primary-database actor/custom-role check precedes queries
and is repeated before returning, discarding results if access changed.
Refresh/retry uses the current account and shared theme tokens. No resolve,
send, dismiss, payment, provider or schema mutation belongs to this surface.

## Verification evidence

- 73 focused API unit/HTTP checks passed for Inbox predicates, permissions,
  hidden-message search, current number/Agent restrictions, flag-off calling,
  pause/channel membership and explicit lookup overflow.
- Six additional real PostgreSQL checks passed in a newly migrated disposable
  local database. They exercise a match older than the first 50, phone and
  visible-message queries, scoped saved attribution, visual-run state, actual
  call statuses and combined predicate intersection. That database was dropped
  afterward; the running preview database was unchanged.
- 13 Needs attention HTTP/permission checks passed, including restricted-role
  nonqueries, current actor/parent constraints, revocation during aggregation,
  explicit section errors and exact failed-attempt date/tenant predicates.
- Web lint reports no errors. Existing Inbox React Compiler memoization
  warnings remain separate from this acceptance.
- All eight Inbox discovery cases and six Needs attention cases passed in the
  final local production-build run of 658/658, including stale searches and
  account changes. Their route fixtures isolate UI behavior; they do not prove
  real provider delivery. [Durable final evidence](../outputs/localhost-acceptance-2026-12-04/verification.json).
- Actual normal-login API checks separately confirmed Customer and Agent
  summary scope, anonymous 401 and platform/partner 403. The visible Customer
  Inbox showed five chats with All 5 / Mine 0 / Unassigned 0 / Assigned 5 / Unread 4;
  a name search returned one chat, and clear restored five. Saved ad/Bot filters
  correctly showed no results for this sample's zero attribution/active flows.
  No chat was opened/read and no message sent during that check. [Local report](LOCALHOST_ACCEPTANCE_2026-12-04.md).

The earlier actual screen-open sweep is in
`ACTUAL_SCREEN_SWEEP_2026-12-04.md`; opening a route does not prove that every
button, saved workflow or external provider operation works. The Ads contract
and its separate implementation status are recorded in
`MEAPI_WHATSAPP_ADS_GAP_DESIGN_2026-12-04.md`.
