# YouTube and LinkedIn reply automation — implementation plan

Design and implementation checked on 4 December 2026. Scheduling and publishing
remain the separate accepted Social Publishing flow. The code below is now
implemented behind a default-off provider-effect flag. Parent integration,
database and browser acceptance remain separate from the focused unit checks.

## Verified provider boundary

| Provider | Current connector | Supported next step |
|---|---|---|
| YouTube | `youtube.upload` + `youtube.readonly`; exact verified channel and encrypted refresh token | Explicit re-authorization for `youtube.force-ssl`, then opt-in public replies to new comments on that owner's videos. |
| LinkedIn | `openid profile w_member_social`; verified personal author, expiring token | Keep scheduling available. Comment automation is unavailable with these grants. Current Comments API requires feed read/write permissions; the read grant is restricted. |
| LinkedIn messages | No approved messaging product or grant | No automatic DM/inbox implementation. The documented partner Messages API also requires a specific affirmative member action, excluding scheduled/automated actions. |

Primary sources:
[YouTube thread listing](https://developers.google.com/youtube/data/reference/rest/v3/commentThreads/list),
[reply creation](https://developers.google.com/youtube/data/reference/rest/v3/comments/insert),
[comment implementation](https://developers.google.com/youtube/data/guides/implementation/comments),
[push events](https://developers.google.com/youtube/data/guides/push_notifications),
[YouTube developer policy](https://developers.google.com/youtube/terms/developer-policies),
[LinkedIn Comments](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/comments-api?view=li-lms-2026-10), and
[LinkedIn Messages](https://learn.microsoft.com/en-us/linkedin/shared/integrations/communications/messages).

YouTube reply insertion uses the actual top-level comment ID as `parentId` and
plain reply text. Thread listing supports channel/video filters, pagination and
plain-text output. Its documented channel push feed covers video changes, so
the proposed comment ingress is polling, not an invented comment webhook.
Community-post comments remain outside this video-only slice. YouTube requires
prior specific consent for automated actions and user control of published
content. Stored comment data must be refreshed/deleted within its retention
requirements; user-requested deletion must complete within seven days.
LinkedIn's current Comments documentation names `w_member_social_feed` and the
restricted `r_member_social_feed`; post-publishing permission is not sufficient.

## Existing source and reuse

| Current file/function | Reuse or limit |
|---|---|
| `socialYouTubeOAuth.service.ts`: `startYouTubeOAuth`, `completeYouTubeOAuth`, `refreshYouTubePublisherCredentials`, `verifiedChannel` | Reuse PKCE, one-use state, encrypted credentials and exact channel verification. Add an explicit comment-consent intent; preserve the existing upload-only path. |
| `socialLinkedInOAuth.service.ts`: `SCOPES`, `assertActor` | Existing scopes do not enable comment monitoring. Reuse its stricter actor/custom-role/session recheck as the model for YouTube re-authorization. |
| `socialPublishAccess.service.ts`: workspace and claim checks | Reuse active tenant/parent checks; new reply authorization must additionally check the saved enabling actor and comment-policy revision. |
| `commentAutomation.service.ts`: `CommentPlatform`, `CommentEvent`, `COMMENT_PLATFORMS` | Strictly Meta-only. Do not append YouTube strings or route comments through Meta Graph calls. |
| `enhancedCommentAutomation.service.ts`: `enqueueEnhancedCommentReply`, `processEnhancedCommentReply`, `reconcileStaleEnhancedComments` | Reuse the durable claim, fingerprint and interrupted-action design, not its Meta payload/account resolution or tables. |
| `commentAutomation.worker.ts`: `scanEnhancedCommentReplies`; `queue.ts`: `getCommentAutomationQueue` | Existing Meta outbox scanner. Add a separate bounded Social comment queue; leave Meta ingestion untouched. |
| `instagram.service.ts`: `matchAutoReply` | The deterministic matching approach can be extracted/reused without changing Meta rule behavior. No automatic AI generation in the first reply slice. |
| `index.ts` worker startup/stop; `app/social/page.tsx` | Root registers a separate worker. Add a Comment replies surface beside publishing, not a fake YouTube/LinkedIn conversation in the WhatsApp Inbox. |

`InstagramAutoReply`/`CommentReplyLog` contain Meta DM, moderation and continuation
semantics; they are not a safe generic YouTube policy store. `SocialAccount`
currently stores no granted-scope list. The new slice must not infer comment
consent from existing upload credentials, saved post targets or a selected bot.

## Minimal additive data contract

Root should finalize names, migrations and retention with the existing
Prisma-direct architecture. No account deletion may cascade away delivery
history silently; a missing account always stops future work.

- Add verified OAuth-grant metadata to `SocialAccount` (granted scopes and
  authorizing actor). Legacy empty grants mean comment access unavailable;
  existing upload scheduling continues unchanged.
- `SocialCommentSettings`: tenant/account/provider-channel binding, default-off
  enablement, consent timestamp, enabling actor, explicit video scope, daily
  cap and an independent policy revision. Poll cursor/lease, last successful
  scan, next poll, backlog and error state can live here; polling timestamps
  must not increment the policy revision.
- `SocialCommentRule`: tenant/settings, disabled-by-default rule, name,
  CONTAINS/EXACT keywords, user-approved public reply text, priority and revision.
  First slice requires keywords; no unsolicited top-level posts, likes or DMs.
- `SocialCommentReceipt`: tenant/account/channel/video, thread ID and actual
  top-level comment ID, published time, bounded plain text/hash, rule/settings
  revision snapshots, final reply text, status, CAS claim version, provider
  reply ID, sanitized reason and timestamps. A unique
  `(tenantId, accountId, providerCommentId)` permits at most one automated reply
  across rule versions. READY rows are the durable outbox; no parallel ad-plan
  JSON or WhatsApp message/wallet entry is used.

Indexes must support tenant history and bounded READY work scans. Terminal
SKIPPED/HANDOFF rows prevent old comments becoming newly eligible after a rule
edit. Restrict first-slice eligibility to comments published after explicit
enablement and within seven days (an app freshness limit, not a YouTube limit).
Refresh/purge provider data within 30 days; receipts outlive eligibility, so
purging old dedupe rows cannot cause resends. Requested data deletion first
disables this automation; re-enablement establishes a new start boundary.

## OAuth and dispatch sequence

1. A Social manager selects the exact saved channel and requests comment
   permission. Bind target account, intent, actor/custom role and normal browser
   session to one-use OAuth state. Request the added force-SSL scope explicitly;
   verify returned grants, active tenant/parent and the same channel on callback.
   A different channel fails rather than replacing the selected account. OAuth
   completion never enables replies; saving an explicit consented policy does.
2. Poll authenticated channel threads with `order=time`, plain text, published
   moderation status and bounded pages. Verify every selected video is owned by
   the exact connected channel. Ignore own-channel comments, old comments,
   disabled comments, unsupported/private resources and rules that do not match.
   Do not treat a thread ID as the parent comment ID.
3. Persist receipt/outbox decisions transactionally before advancing a cursor.
   Deduplicate repeated pages, edited comments, overlapping scans and workers.
   Retain an overlapping watermark and durable page state. If the bounded scan
   cannot reach its prior boundary, show backlog and keep catching up; do not
   silently report a complete scan or discard older unprocessed comments.
4. Claim READY once. Refresh credentials and verify the same channel. Recheck
   active tenant/parent, saved actor/custom-role permission, current connection,
   grants, enabled policy/rule revisions, daily cap and claimed receipt. Fetch
   the original comment again and its replies before dispatch: changed/deleted
   text, `canReply=false`, STOP/unsubscribe intent or an existing channel-owner
   reply goes to SKIPPED/HANDOFF. If reply pagination exceeds the inspection
   budget, hand off rather than assume no human replied. Native human activity
   after that final read cannot be locked atomically; do not promise zero races.
5. Commit SENDING/UNKNOWN protection before `comments.insert`. Use the exact
   parent ID and saved user-approved text. Only an acknowledged matching reply
   ID/parent/channel becomes SENT. An explicit provider rejection can be FAILED;
   timeout, reset, ambiguous response or interrupted SENDING becomes UNKNOWN.
   Never automatically retry UNKNOWN. Read failures may back off; quota or
   permission failure pauses polling/sending with a truthful actionable error.
6. Manual handoff cancels unclaimed work. UNKNOWN resolution is read-only:
   inspect a supplied native reply ID and verify its parent/author, or dismiss
   without resending. A matching text/timestamp alone does not prove delivery.
   No automatic conversion, contact, private message or chatbot enrollment is
   inferred from a public comment.

## UI/API and acceptance slices

Use existing `SOCIAL_MANAGE` gates and fresh custom-role checks for every route.
Add scoped settings/rule/attempt endpoints plus dry-run text matching and an
explicit YouTube comment-authorization start route. Show selected channel,
public-reply scope, exact approved text, new-comments-only boundary, cap, last
poll, backlog and actual attempt states. Provide Pause and Mark handled; test
matching never sends. LinkedIn displays the missing approved read/write access
with an official requirements link and no usable enable/reply/DM control.
Scheduling remains independently usable for both providers.

Implement in order: additive schema/grants and OAuth intent; deterministic
rule/attempt API; bounded polling/dispatch/outbox; Comment replies UI; then
acceptance. Required focused checks include cross-tenant/foreign-video denial,
revoked actor/custom role/parent/grants, changed account or policy during awaits,
OAuth state/channel substitution, no retroactive enrollment, duplicate pages
and racing workers, owner-reply/STOP/handoff, edited/deleted/disabled comments,
quota/backlog behavior, crash/unknown replay refusal and retention/deletion.
Browser checks cover consent and re-authorization, both themes, keyboard/mobile,
dry run, truthful disabled LinkedIn, save/reload and error preservation. Use an
isolated canonical database and intercepted provider responses first. Real
YouTube reply acceptance is a separate explicitly initiated test on a designated
owned test video; no provider writes occur during this design task.


## Implemented local slice and remaining acceptance

The concrete implementation now uses `SocialAccount.oauthGrantedScopes`,
`oauthAuthorizedUserId` and `oauthGrantedAt`; default-off
`SocialCommentSettings`, `SocialCommentRule`, and durable `SocialCommentReceipt`.
Root generated the canonical additive migration
`20261204020000_social_comment_automation`; no destructive migration or live
OAuth grant was performed by this task.

| File | Implemented responsibility |
|---|---|
| `socialCommentCore.ts` | Strict settings/rule inputs, exact/contains keywords, STOP, seven-day post-enable eligibility and saved-grant fingerprint. |
| `socialCommentActor.service.ts` | Current active actor, base/custom permission, tenant/parent, browser session and the existing `social_scheduling` product resolver including disabled/expired partner/customer access. |
| `socialYouTubeOAuth.service.ts` | Explicit comment intent with PKCE, exact existing account/channel/revision, verified force-SSL grant metadata and current actor checks. Ordinary publishing authorization does not acquire implicit comment consent. |
| `socialYouTubeComments.ts` | Fixed Google reads, bounded response/reply pages, exact video ownership and separate top-comment/thread IDs; pinned HTTPS insert with a post-DNS authorization callback and matching receipt checks. |
| `socialCommentAutomation.service.ts` | Scoped read/settings/rules, default disabled rules, optimistic revisions, handoff and stored-data deletion. Sensitive mutations and sanitized audit are in the same transaction. |
| `socialCommentRuntime.service.ts` | Bounded durable scan/cursor, unique permanent decisions, lease/CAS dispatch, fresh post-DNS guards, cap, native-owner/STOP/edit handoff, interrupted/ambiguous UNKNOWN and retention cleanup. |
| `socialCommentAutomation.worker.ts` | One 30-second scanner, retry-safe startup and awaited close. |
| `social-comment-automation.routes.ts` | Authenticated tenant/permission contract; impersonated effects blocked; deterministic dry-run never sends. |
| `/social/comment-replies` | Account selector, re-authorization, exact public text, independent draft/rule forms, explicit enable consent, new-comment scope, cap, scan/backlog/error state and recent attempts. |

`YOUTUBE_COMMENT_REPLIES_ENABLED` defaults off. The queue scanner deliberately
continues provider-free retention/deletion cleanup while it is off; the flag
blocks token refresh, polling and posting. This is not a claim that the queue
itself is absent. Explicit disable, handoff and stored-data deletion retain the
current actor/custom permission and tenant/parent checks but skip the product
entitlement so expiry cannot prevent a user stopping or deleting stored data.
None performs a provider request. New rules, enablement and authorization still
require the existing product access.

A polling pass scans at most two pages of 50 comments; a system scan processes
at most five settings and 20 due receipts. Each account has at most 20 rules and
1,000 pending rows. The daily limit is a conservative maximum of 1–50 claimed
attempts in the prior 24 hours, including uncertain attempts. Native reply
inspection reads at most two pages of 100 replies; excess or unknown authors
hand off. Data expires within 30 days. Revoked authorization clamps remaining
provider-data lifetime to seven days, and explicit deletion removes it in the
same request. Missing/disconnected accounts are cleaned by bounded scans even
when provider effects are disabled. Account disconnect does not delete native
YouTube comments or alter scheduling.

SENT requires the exact acknowledged reply ID, parent and author. A request
that may have opened a socket without that acknowledgement becomes UNKNOWN;
no automatic replay or resend button exists. Interrupted SENDING is marked
UNKNOWN after ten minutes. The UI can mark an uncertain attempt handled
without resending; native-reply-ID reconciliation is not part of this slice.
The unavoidable race with a human reply after the final native read remains.
No likes, private messages, AI-generated replies, contact/bot enrollment or
conversion inference were added. LinkedIn remains explicitly unavailable for
comment automation because its current publishing grant is insufficient.

Focused verification: **110 tests passed across 10 test files** using intercepted
provider responses, plus scoped API/web lint. The cases include OAuth channel,
grant, state/session substitution, owner/tenant/product denials, atomic audit
error propagation, concurrent claims, terminal replay refusal, post-DNS
revocation, STOP/native owner/changed text, daily cap, quota, durable cursor,
backlog, interrupted claims, retention, route impersonation and worker lifecycle.
The transaction unit cases prove audit uses the transaction and rejection is
propagated; actual PostgreSQL rollback and migration preservation need parent
integration acceptance. Five browser cases pass on build `9hnrAhBO5qhz3cjPsCMZQ`, within the
16-case combined fixture run (10.5 seconds, no skipped/flaky/error cases). No compiler/server was started and no live channel/comment was touched.
See [durable focused evidence](../outputs/social-comment-replies-2026-12-04/verification.json).

CTO pipeline review: this additive provider-write/auth/schema change has HIGH
integration risk. The bounded worker and capped reads avoid unbounded scans;
all provider effects recheck the exact saved actor/account/policy. Release still
needs the parent's type/build, isolated migration/data-preservation and database
concurrency/rollback checks, new browser cases and a designated owned-video
provider acceptance. Roll back by disabling the flag/new entrypoints or
reverting application code while retaining additive tables/history. Production
is unchanged; do not drop stored delivery history as a rollback.


Local UI acceptance: [combined 16-case evidence and screenshots](../outputs/social-comment-catalog-2026-12-04/verification.json). These tests intercept API responses and do not prove real OAuth/provider delivery. The actual local workspace currently lacks the `social_scheduling` catalog entry; the new API correctly returns NOT_FOUND rather than silently granting access. No grant or seed was added to bypass that configuration. Parent owns the additional initialization advisory lock and real PostgreSQL transaction acceptance; the web build is unchanged by that API-only correction.


Follow-up UI acceptance on `RpdpZFssJTCxFwnkUsLTf`: a missing Social Publishing catalog entry returns the same backend denial, but the comment page now explains that workspace access is unavailable, offers Retry and the Social publishing link, and renders no fabricated accounts or enable controls. All six controlled comment-browser cases, including this 404 state and retry, pass within the separate 22-case plan/Contacts/readiness run (17.7 seconds, zero skips/flakes/errors). See [durable targeted evidence](../outputs/telegram-plan-contacts-readiness-2026-12-04/verification.json); this is separate from the prior five passing cases. No catalog or grant was seeded.


Final UI-only verification: all seven comment-browser cases pass on `7ImTnrCkxkZs7ua1s6hEP`, within the separate 40-case plan/Contacts/comment/review run (27.2 seconds, zero skipped/flaky/unexpected/errors). The new server `canManage=false` case keeps history/Refresh while refusing configure, OAuth, preview, handoff and stored-data effects. Updated default-off, unavailable-catalog and dark/mobile UNKNOWN captures use synthetic fixtures; they do not establish real provider or authorization acceptance. [Final durable UI evidence](../outputs/final-plan-contact-review-2026-12-04/verification.json).
