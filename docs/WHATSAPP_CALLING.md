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
| Recent calls | Latest 50 calls plus up to 10 currently owned ongoing calls, with number and status filters. There is no date-range pagination/export yet. |
| Number calling status | Business Admin can explicitly check the current Meta status. No number is enabled automatically. The existing number-setting request uses uppercase `ENABLED` / `DISABLED`. |
| Multi-agent race | Database compare-and-set; claimant user and per-tab token are both required for signalling/heartbeat/end. A timeout during provider acceptance never makes the call answerable again. |
| Missed/declined/failed | Unaccepted calls become `MISSED`, explicit declines remain `REJECTED`, and failed/unconfirmed states remain distinct across duplicate/out-of-order events. |

Full MeAPI-style business/custom calling hours, holidays, everyone/team/selected-agent routing, an audible ring preference, outbound calls, transfers and recordings are outside this slice. The UI does not expose nonfunctional substitutes for those features.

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
