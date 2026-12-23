# Learn and developer documentation refresh — 5 December 2026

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

## Scope and ownership

Source-only documentation refresh in the existing public Learn and developer
surfaces. No API, authentication, database, provider configuration, worker,
pricing, customer data or publishing behavior is changed.

- `apps/web/app/learn/guides.ts`: seven searchable walkthroughs and two categories.
- `guideDetails.ts`: prerequisites, roles, ordered step titles, availability,
  completion checks, troubleshooting and related guides.
- `LearnHub.tsx` and `page.tsx`: searchable workflow resource and public metadata.
- `/docs`: expanded workflow index, explicit API boundary and reviewed real
  incoming-webhook setup/example.
- `/api-docs` and `/developer`: links to the new workflow index; key management
  and endpoint explorer behavior are preserved.
- `src/lib/learnGuides.test.ts` and `e2e/learn-channel-workflows.spec.ts`: authored
  consistency and controlled-browser coverage.
- `docs/LEARN_HUB.md`: maintained content architecture and verification notes.

## Contract audit

| Workflow | User-facing destination | Source checked | Documented boundary |
|---|---|---|---|
| SMS | `/sms` | `sms.routes.ts`, `sms.service.ts`, `smsSchedule.service.ts`, `SmsMarketingTools.tsx` | TEAM_MANAGE; sending also CAMPAIGN_SEND and campaigns access. Explicit TWILIO_NATIVE uses fixed Twilio setup; existing TWILIO/MSG91 remain JSON proxies, alongside Generic JSON gateway. Saved gateway starts disabled. Saved text templates and future schedules are explicit actions. SENT is acceptance, UNKNOWN is not resent automatically. |
| Email | `/email-marketing` | `email-marketing.routes.ts`, `emailCampaign.service.ts`, `emailMarketing.service.ts`, `email.service.ts`, page and coordinated readiness addition | TEAM_MANAGE; campaign snapshots/start require send access. Read-only readiness returns no credentials and sends nothing. Missing setup preserves drafts while blocking new Queue/Schedule/Start. Eligible addresses and unsubscribe are rechecked. ACCEPTED is not mailbox delivery. |
| Instagram DMs | `/instagram/chatbots` | dedicated page/draft, existing flow/AI binding and native routing contracts | Draft creation requires explicit name/action. Drafts start inactive, unpublished, WhatsApp off and unassigned. Team Leads retain AI-only access under their base role. Receiving-account and 24-hour guards remain. Existing unrelated bindings are reviewed together. |
| Comment to DM | `/instagram` | existing comment-only UI and archived legacy DM rules | Comment rules remain distinct from native DM chatbots. Legacy DM records are history, not a working incoming-DM bot. |
| Social publishing | `/social` | existing media/platform contracts, composer and publishing controls | Platform-specific text/photo/video/Reel choices; 16 MB app video limit. No Telegram post scheduling, X/TikTok publisher or LinkedIn automated DM promise. |
| YouTube upload | `/youtube?tab=publishing` | YouTube workspace, Social composer, encrypted channel OAuth | Shares Social Publishing entitlement; ordinary video upload for Shorts and no promised classification. |
| YouTube comments | `/social/comment-replies` | comment routes, `socialCommentCore.ts`, exact-channel OAuth | `YOUTUBE_COMMENT_REPLIES_ENABLED` defaults off. Exact-channel `youtube.force-ssl` consent, approved keyword public replies and explicit account enablement. No AI generation or DMs. |
| YouTube live chat | `/youtube?tab=live` | live-chat routes/core/runtime, YouTube workspace | `YOUTUBE_LIVE_CHAT_ENABLED` defaults off. Shares Social Publishing entitlement; one owned active broadcast, explicit public consent, 200-character approved text, two-minute freshness and ten-second channel pacing. No stream creation or automatic broadcast switching. |

Actual deployment configuration, OAuth approval, a live upload, carrier handset
receipt, mailbox delivery, signed Instagram DM response and YouTube public
reply remain separate provider acceptance checks. Documentation content does
not assert that those operations were performed.

## SMS provider clarification

The Learn SMS walkthrough distinguishes Twilio native from the saved legacy
Twilio/MSG91 JSON proxies. Native setup uses Account SID, Auth Token and an
international Twilio From number; its official endpoint is fixed. It starts
disabled and saves incomplete setup only while disabled. Existing credentials
are masked, and a proxy-to-native change needs explicit fresh native setup.
The shared GSM-7 counter counts extension characters as two encoding units;
its parts estimate is not a carrier invoice. SENT remains provider acceptance,
not a delivery callback or confirmed handset receipt. Trial-account and sender
requirements still apply.

## Developer surface and automation examples

The published workspace-key contract remains `/api/public/v1`, as implemented
by `public-api.routes.ts` and the OpenAPI service. It covers the existing
contacts/leads/conversations, WhatsApp messaging, reminder events and flow
trigger/webhook operations. No SMS, email, Instagram binding or YouTube
provider endpoint has been added to that public contract.

Authenticated dashboard routes under `/api/v1` use the verified member,
permission and tenant context. A workspace API key does not authenticate those
routes and cannot replace provider OAuth consent. Public examples use
`NEXAFLOW_API_BASE` and `NEXAFLOW_API_KEY` placeholders only; no saved key,
dashboard token, signing secret or real provider ID is embedded.

The existing incoming-webhook example uses:

```text
POST /api/public/v1/flows/webhook
Authorization: Bearer $NEXAFLOW_API_KEY
```

```json
{
  "eventId": "booking-101",
  "contactId": "ckv89xei00001siv2n7bfqwgg",
  "triggerName": "new_booking",
  "vars": { "bookingReference": "101" }
}
```

The contact ID is an illustrative valid-shaped placeholder. Replace it with an
existing contact in the same workspace. Choose an Any number workspace key;
number-scoped keys cannot invoke these automation endpoints. Supply exactly
one of `triggerName` or `flowId`. Prepare, test, publish and activate the flow
separately. A newly accepted webhook returns 202 and `duplicate:false`; the
same event/contact/target returns 200 and the original run ID. Reuse the stable
event ID after throttling or a transport retry rather than creating duplicate
logical events. This contact-based public flow entry is not an API for
configuring native Instagram DMs or YouTube bots.

## Verification status

Authored two additional guide-consistency checks and six browser scenarios.
They check canonical workspace links exist, guide step/category references,
truthful activation/result boundaries, distinct YouTube/Instagram search,
public articles without protected reads or effects, public API scope and the
real webhook example, authenticated reference navigation, keyboard anchors and
390-pixel containment in both themes. Existing Learn and developer suites stay
in place.

Scoped ESLint completed with zero errors and one pre-existing warning in
`app/developer/page.tsx` for render-time `Date.now()` (the key-count behavior is
unchanged). Whitespace review is clean. The coordinator completed the content
and browser acceptance recorded in the current section above. The six channel
browser scenarios are included in the 266-case accepted run; they are not a
separate cumulative total. This documentation change made no provider,
deployment, commit or push operation and does not establish live delivery.
