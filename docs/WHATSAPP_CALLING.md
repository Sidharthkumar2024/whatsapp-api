# Inbound WhatsApp browser calling — implementation and activation

Implementation date: 20 November 2026. This is an isolated, default-off browser/API vertical slice on `codex/whatsapp-calling`, based on `55d504f`. It is separate from legacy Twilio telephony. It is not evidence of Meta approval, a deployed/activated feature, a real phone call, or native Android/iPhone calling support.

## What is implemented

| Control or behavior | Current behavior |
| --- | --- |
| Incoming call | A signed Meta `calls/connect` offer is committed to a dedicated call-session record before webhook acknowledgement. The browser shows eligible incoming calls; no synthetic provider call is created. |
| Answer | A browser microphone permission prompt precedes a database atomic claim. One agent/browser tab wins. The owner alone obtains the offer, using a one-time per-tab secret whose hash is stored. |
| Audio connection | Native browser `RTCPeerConnection`, audio only. ICE gathering is bounded. The API sends `pre_accept`, the browser waits for an actual connected peer, and the API sends `accept` with the same answer. Local microphone and remote playback remain muted until Meta confirms success. |
| Mute / Unmute | Changes the actual local audio track, without recording it. |
| Decline | Calls Meta `reject`; the result is recorded and audited. |
| Not now | Hides this incoming prompt locally. It does not reject or end the provider call. |
| Hang up | Stops local media immediately, requests Meta termination and shows pending/unconfirmed end truthfully when the provider has not confirmed. |
| Open chat | Opens the linked, existing chat in another tab, retaining the audio call in its original tab. |
| Call timer | Uses the confirmed connection timestamp. |
| Recent calls | Latest 50 calls plus up to 10 currently owned ongoing calls, with number and status filters. The original panel remains bounded; the 15 December follow-up below adds a separate paginated history page. Export remains outside this slice. |
| Number calling status | Business Admin can explicitly check the current Meta status. No number is enabled automatically. The existing number-setting request uses uppercase `ENABLED` / `DISABLED`. |
| Multi-agent race | Database compare-and-set; claimant user and per-tab token are both required for signalling/heartbeat/end. A timeout during provider acceptance never makes the call answerable again. |
| Missed/declined/failed | Unaccepted calls become `MISSED`, explicit declines remain `REJECTED`, and failed/unconfirmed states remain distinct across duplicate/out-of-order events. |

The separate number-policy follow-up below adds business/custom hours, local closed dates, everyone/team/selected-member routing and an explicit browser ringtone. Outbound calls, transfers, recordings and full server-side calling reports remain outside this slice. The UI does not expose nonfunctional substitutes for them.

## Permissions and identity

`whatsapp_call:answer` is granted to the base Business Admin, Team Lead and Agent roles. Existing custom roles receive no new grant: their owner must explicitly add **Inbox → Answer WhatsApp calls** in the custom-role editor. Chat read, chat reply, current assignment/team policy and receiving-number access are additional requirements. Calling operations reread the current member, tenant/parent status and custom role instead of relying solely on the general auth cache. Support/impersonated sessions do not join the call-notification room, discover calls, retrieve SDP or control calls.

Calls bind to the verified receiving phone-number ID and exact WABA from the signed webhook. An existing WhatsApp conversation is linked only when its tenant, contact identity and receiving number match. No contact or E.164 number is invented for phone-less/BSUID callers; initially those standalone calls are visible only to the workspace Business Admin. Calls never update `lastInboundAt`, open the text service window or trigger message chatbots. No opt-in is fabricated.

All async browser results and signalling operations bind to the tenant, user, role and identity generation. Account changes/sign-out immediately stop local tracks and clear call details. Same-account token rotation preserves the call. Signalling uses a fresh same-account bearer with automatic HTTP auth replay disabled, so a 401 never retries an action as another account.

## Persistence, privacy and failure handling

Apply the additive `20261120143000_whatsapp_inbound_calls` migration from the appropriate migration track. Both `prisma/migrations` and the VPS `prisma/production-migrations` contain the same generated SQL. It adds `WhatsAppCallSession`; it does not modify Twilio's `CallLog` or existing messages. Integrate this additive change into the current schema; do not replace a newer release's schema/index with this branch's older base.

The offer/answer use existing envelope encryption (`TENANT_TOKEN_ENCRYPTION_KEY`). SDP has a 60-second setup lifetime; it is cleared on confirmed connection, termination, failure or expiration. SDP, claim tokens and caller identity are not placed in realtime hints, audit values or application error text. The telemetry policy explicitly disables request-body collection and removes request bodies/auth/query data plus nested signalling/merchant secrets before Sentry error or transaction export. Neither audio nor recordings are stored.

The cleanup worker always runs after migration, including when new calling is disabled. It clears expired SDP, closes setup after 60 seconds, and requests provider termination when an answered browser stops heartbeating for 45 seconds. A narrowly scoped terminate-only path can use the exact retained sender's credentials after a number or tenant is disabled; it cannot borrow a different/rebound number's credentials or permit a new answer. Provider end is retried from durable state. After five minutes without confirmation, the record becomes `FAILED` with `termination_unconfirmed`; the API does not report a confirmed end. Missing/deleted credentials remain an explicit operational failure, not proof that Meta hung up. A late verified termination can confirm the provider end without resurrecting a call.

## API and deployment configuration

The authenticated `/api/v1/whatsapp-calls` endpoints are:

- `GET /discovery`: default-off availability; ICE settings only after fresh authorization.
- `GET /`: last 50 authorized calls plus up to 10 owned ongoing calls and accessible numbers. The browser separately rechecks its current call if it falls outside this bounded result, and stops media on lost scope or a terminal outcome.
- `GET /:id`: scoped summary; no SDP.
- `POST /:id/claim`: atomic claim and encrypted-offer decryption for that winner only.
- `POST /:id/pre-accept`: bounded audio-only answer plus claim token.
- `POST /:id/accept`: same stored answer, claim token, confirmed provider result.
- `POST /:id/heartbeat` and `POST /:id/end`.
- `GET /numbers/:id/status`: `waba:configure` permission required.

All responses are `Cache-Control: no-store`. Realtime is a tenant/user direct-session refresh hint; polling is the fallback and also closes media after permission/assignment/number revocation removes a call from the authorized result.

API and worker Compose services include:

```dotenv
WHATSAPP_CALLING_ENABLED=false
WHATSAPP_CALL_ICE_SERVERS_JSON=[]
```

Do not turn on the flag as part of an ordinary portal deploy. There is no hard-coded external STUN/TURN service. Configure operator-controlled ICE servers only when required and tested. TURN credentials are exposed only to authorized call-capable members and must be appropriately scoped/short-lived; this slice does not implement a TURN credential-minting service. A rollback/flag-off still needs the migrated cleanup worker while sessions exist.

## Live acceptance gates

No Meta portal changes, application permissions, webhook subscriptions, live calls or Android/iOS native dependency changes were made by this slice. Before activation, verify the current Meta eligibility for the specific business number (including the documented 2,000 messaging-limit prerequisite and restrictions around Coexistence/SIP), required token permissions and app access. Subscribe the app to the `calls` webhook field and use the existing signed `https://api.nexadly.com/webhooks/whatsapp` receiver. Enable the selected eligible number explicitly at Meta only when authorized and ready.

The Meta action contract is `POST /<PHONE_NUMBER_ID>/calls` with `pre_accept`, `accept` (identical answer SDP), `reject`, or `terminate`. The current implementation assumes the stored per-number token addresses the selected messaging account without the optional `messaging_account_id`; tokens requiring that disambiguation must remain gated until the exact account ID is supported and tested. It does not guess that value from a WABA ID.

A real acceptance pass must prove incoming calling from a real WhatsApp user, mic permission/denial, two eligible agents answering together, actual two-way audio, mute, provider-confirmed hangup, caller hangup, permission revocation, token rotation, NAT/ICE behavior, browser navigation/tab closure, and missed-call history. Local two-peer WebRTC tests exercise real browser media-track state but simulate Meta's API and webhook responses. They do not establish live eligibility or delivery.

## Native Android/iPhone follow-up

The current native project uses Expo 57 / React Native 0.86. This slice does not add a fake native calling UI or silently choose native dependency versions. React Native WebRTC's official guide says it is unavailable in Expo Go and requires a custom development client plus config plugin. React Native CallKeep wraps Android ConnectionService/iOS CallKit; its actual compatibility with this project's Expo/RN versions, native architecture, required permissions and audio routing must be verified before installation. Existing Firebase messaging does not by itself prove a killed/locked app can receive or answer a VoIP call.

Next native work is a separately reviewed transport adapter using these same claim/signalling permissions, supported native WebRTC/OS-call integration, properly scoped FCM/APNs wake-up notifications without SDP, and physical-device acceptance with foreground/background/locked/killed states, Bluetooth/audio focus, revoked permissions, concurrent-answer and network-loss tests. iOS signing/TestFlight and APNs prerequisites remain separate. Do not label the current APK as background-call capable.

Primary references reviewed on 20 November 2026:

- [Meta user-initiated calls](https://developers.facebook.com/documentation/business-messaging/whatsapp/calling/user-initiated-calls)
- [Meta call settings](https://developers.facebook.com/documentation/business-messaging/whatsapp/calling/call-settings)
- [React Native WebRTC with Expo](https://react-native-webrtc.github.io/handbook/guides/extra-steps/expo.html)
- [React Native CallKeep](https://github.com/react-native-webrtc/react-native-callkeep)
- [Expo push notifications](https://docs.expo.dev/push-notifications/overview/)

## Minimal Learn addendum for the current release

Append to the current Calling guide rather than replacing newer guide source:

> **Browser calling preview:** Incoming WhatsApp audio calling has a separately reviewed, default-off browser/API implementation. When activated for an eligible Meta number, authorized members can answer, mute, decline and hang up, with first-answer ownership and scoped recent history. An unanswered call does not open the WhatsApp text-reply window. The feature is not active just because the portal is deployed. Meta subscription/eligibility, real audio acceptance and any required ICE configuration must be completed first. Native Android/iPhone calling, background ringing and full calling-hours/team-routing controls are separate pending work; the current APK does not promise them.

## Local verification evidence

- 65 focused API/service tests passed, including 15 lifecycle/ownership/race tests on a newly created, guarded local Calling-only Postgres database, plus the existing number-management/custom-role regressions.
- Nine browser tests passed using actual `RTCPeerConnection` instances and fake local audio devices. Meta HTTP responses were mocked; no provider or customer was called. The tests cover muted-until-confirmed media, mute/hangup track state, lost claim, unconfirmed acceptance, token rotation, sign-out, stale account response, disabled feature, delayed microphone permission and scope removal.
- API and Web TypeScript checks, Prisma schema validation and whitespace checks passed. The final generated production migration was applied to the local baseline-shaped schema and all 15 database tests passed again. The legacy development migration directory does not include an initial empty-database baseline; this verification used a generated baseline schema plus the additive calling migration, not a claim that every historical development migration replays on an empty database.
- Actual rendered local dark/light/mobile screenshots: `/private/tmp/nexa-calling-browser-connected-dark.png`, `/private/tmp/nexa-calling-browser-connected-light.png`, `/private/tmp/nexa-calling-browser-connected-mobile.png`. The caller is a synthetic local test fixture.
- No Android build, physical-device call, external Meta action, provider approval or production activation was performed.


## Number-policy follow-up — separate additive release

The settings follow-up is independently reviewed/integrated after the core slice. `20261120150000_whatsapp_calling_policy` adds versioned per-number configuration and member-owned panel-ring preferences to both migration tracks. It does not activate the global feature or enable a Meta number.

**Settings:** the Business Admin can review/show/hide Meta's call button; choose Any time, a snapshot of workspace Business hours, or custom same-day ranges; choose an explicit IANA timezone in every mode; and select everyone with call access, a tenant-owned team or selected permitted members. Existing chat/assignment/number and explicit answer permissions remain additional requirements. Custom hours allow at most two non-overlapping ranges per day. Overnight workspace ranges cannot be copied silently; use a supported same-day schedule. The form keeps unsaved changes, disables a second save while a provider outcome is uncertain, and offers explicit Recheck/Retry actions. The active/muted call and timer remain visible on the floating control when the panel is closed.

**Closed dates:** up to 20 explicit local dates prevent Nexa Flow answering in the selected timezone. Meta documents `holiday_schedule` as dated hour overrides, while the comparison UI's closed-holiday semantics are ambiguous. This implementation does not invent a remote closed-day encoding: existing Meta holiday overrides are preserved exactly when full `call_hours` are replaced. Local closed dates are labelled as such. Remote holiday-closure parity still needs real provider acceptance; no live settings were changed for this implementation.

**Provider confirmation:** the API reads the selected number's current Meta settings, reserves an optimistic version in Postgres, posts only `call_icon_visibility` and, when needed, the full owned `call_hours`, and rereads the result. When Meta already reports 24/7 calling, inactive hours are not rewritten just to save a local timezone. A disabled-hours response may omit its inactive timezone/ranges; verification does not invent those values. It does not post `status`, SIP, audio-codec, voicemail, callback or permission-mode settings. An immutable pending-operation baseline fingerprints the unrelated known settings and exact holiday overrides. Recheck cannot replace that baseline or promote an uncertain save after an unrelated concurrent change; an explicit Retry starts a new versioned operation against the newly observed baseline. A saved label also requires preserved holiday overrides; SIP credentials/hosts and voicemail details are never returned in the public settings DTO. A saved label requires matching owned readback. A known 4xx rejection permits correcting the draft. An ambiguous failure remains pending; active and pending hours/routing are intersected so the pending request cannot broaden answering. The initial baseline is copied from actual Meta settings, preventing a first uncertain save from replacing existing restricted hours with an unrestricted default. Existing supported Meta hours populate the initial form after Recheck.

**Availability and ringtone:** current busy/offline/shift/time-off settings, role/assignment/number permission, policy routing and own panel-ring preferences determine eligible recipients. An authenticated calling-panel heartbeat is separate from general Inbox presence. It expires after 90 seconds. A Redis generation sentinel and process/recovery grace keep empty presence unknown for 90 seconds after startup/recovery/flush. Redis errors/timeouts never prove nobody is available. After stable healthy presence, absence of fresh eligible panels can mean unavailable. Explicit busy/offline or no eligible member can be known immediately. Automatic decline is queued durably and processed on the background cleanup sweep; it is not a provider network call before webhook acknowledgement. Unknown availability lets the caller ring. These are browser-panel semantics, not proof of OS/locked/killed-app background ringing.

My panel rings changes only the member's own per-number notification preference and does not grant call access. Audible ringing requires clicking **Enable ringtone in this tab** to unlock Web Audio. It is not requested automatically or confused with microphone permission. A locally dismissed prompt and a muted panel do not reject the provider call.

Additional API endpoints (same feature gate/fresh authority/no-store policy):

- Business Admin `GET/PUT /numbers/:id/policy`, with the current version on save.
- Business Admin `POST /numbers/:id/policy/recheck` with an explicit retry boolean.
- Own-member `POST /numbers/:id/ring-preference` and `POST /panel-presence`; no other member ID is accepted.

Focused local verification now includes 84 API tests (33 on the guarded isolated Postgres database, including 16 policy tests) and 13 browser tests (10 core audio/lifecycle and 3 settings/ringtone/mobile tests). The latter use synthetic users and simulated Meta responses. The new generated policy migration was applied only to the isolated test database. Final release integration, real Meta configuration/audio acceptance, native foreground/background physical-device acceptance remain separate gates. The 15 December follow-up below implements read-only calling-history pagination and date filtering.

Native foreground clients use the same scoped `POST /panel-presence` contract: a random per-session `panelId`, `ready: true` while foreground and call-capable, heartbeat at most every 15 seconds, and `ready: false` on background/sign-out/disable. A heartbeat does not grant permission. Incoming prompts must respect server `answerAvailable` and `ringForMe` flags; a disabled audible preference must not falsely mark a foreground member offline. Old-backend 404 compatibility does not imply background or OS calling readiness.


## 15 December 2026: scoped call history

This follow-up adds read-only history to the existing incoming human WhatsApp Calling implementation. It does not activate the rollout flag, change a number at Meta, request permissions, create a call or verify live audio. The original dated validation counts above describe their respective slices.

- `GET /api/v1/whatsapp-calls/history` requires the same current calling, conversation-read and conversation-reply authorization as the existing panel. It rereads the active actor and applies current tenant, visible-number and assigned-conversation access before filtering or pagination. Support/impersonated sessions remain excluded.
- Optional scalar filters are `numberId`, `status` (`ANSWERED`, `MISSED`, `DECLINED`, `FAILED`), `from` and `to`. Timestamps require an offset; `from` is inclusive and `to` is exclusive. `page` defaults to 1 and `pageSize` to 25 (maximum 100). Unknown query fields, inaccessible numbers and invalid ranges fail rather than broadening access.
- The response contains the safe call summary, permitted number labels/phones, tenant-owned agent name, linked conversation ID, totals and pagination. SDP, claim tokens, stored credentials and routing policies are never selected. Phone masking follows the current member's custom-role settings.
- Web `/whatsapp-calls` checks discovery before requesting records. It displays number/status/date filters, server pagination, time, contact, agent, number, outcome and duration. Dates include the selected local end day, including daylight-saving changes. The existing call panel links to history. Open chat uses another tab so browser audio stays in its original tab. `/calling` remains the separate Twilio/AI product.
- Android WhatsApp Calling links to a matching foreground history screen with filters, pagination and the authorized linked chat. Reading history never opens microphone/audio or starts signalling. It does not add background, locked-device or killed-app ringing.
- Answered history requires a confirmed connection on a connected/ended call. A failed hangup with `termination_unconfirmed` still reads **End unconfirmed**. Outgoing WhatsApp calls, AI voice, recording and transfer remain outside this follow-up.

The Meta enable control remains **WhatsApp numbers → selected number → Calling → Check calling status → Enable calling**. It uses the existing `GET/PUT /api/v1/whatsapp/numbers/:id/calling` route, current number/actor checks, configuration permission and audited explicit update. Saving hours/routing/call-button policy does not enable calling. No provider setting or feature flag was changed while implementing history.
