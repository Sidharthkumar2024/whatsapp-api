# Telegram Bot API implementation and acceptance — 4 December 2026

The Telegram module is implemented behind a new explicit-off gate. This is local source and fixture acceptance, not real Telegram delivery or production acceptance. Existing WhatsApp, Instagram, Messenger and Website chat defaults are preserved.

## Delivered scope

- Four tenant-bound durable models: verified bot connection, individual webhook update receipt, observed chat destination and outbound intent. Root generated the canonical `20261204030000_telegram_bot_pipeline` migration and reported successful isolated upgrade/FK checks plus a preserving local upgrade. No Telegram connection or feature was enabled in the existing sample workspace.
- Token verification through the fixed Telegram Bot API transport, encrypted token/secret storage, globally unique bot ownership, credential/secret epochs, explicit external-webhook replacement and safe connection summaries. Tokens, webhook secrets and raw provider errors never appear in API DTOs or audit values.
- Secret-authenticated, bounded webhook updates commit an individual receipt before acknowledgement. Replay and conflicting update IDs are handled independently, including out-of-order updates. Receipt claims retry internal ingestion safely; provider sends are owned by the separate outbound claim.
- Private human text messages create bot-qualified contacts and Inbox threads. Bot echoes and edits never enroll automatic replies. Group/channel destinations remain observed and unavailable; media and paid broadcasts are unavailable.
- Plain-text Inbox and scheduled outbounds recheck the exact original bot, credential revision, authorized destination, requesting actor, assignment, role, tenant/parent, channel and plan. They do not use WhatsApp's wallet or Meta session window. SENT means Bot API acceptance; Telegram delivered/read states are not fabricated.
- Stable request-key/hash replay, draft and scheduled revision edits, cancellation before claim, one durable claim and no automatic replay of UNKNOWN or interrupted SENDING rows. Confirmed 429 alone can wait for Telegram's bounded retry_after; native AI/flow attempts do not become unguarded scanner jobs.
- UNKNOWN pauses automatic replies and hands the chat to the team. A new public send after UNKNOWN requires explicit acknowledgement of the saved uncertain message. Previously queued messages also fail closed behind an unreviewed UNKNOWN.
- Exact private STOP/UNSUBSCRIBE is applied inside ingestion before native enrollment: Telegram contact opt-out, destination revocation, queued cancellation and chat pause. A private /start restores recipient authorization only; an operator's chatbot pause remains in force.
- Published AI agent/visual flow bindings are opt-in per exact bot, with existing latest-turn, human takeover, pause and immutable credential/binding guards. WhatsApp-number restricted or otherwise unauthorized editors cannot see or change Telegram bindings; omitting hidden Telegram bindings preserves their state. Telegram-affecting binding changes share their database transaction with a mandatory audit. Initial Telegram flow transport permits text and rejects image/button steps; its capability reports no Meta service window.
- Disabled installations/plans allow authorized local history and local disconnect/cancel only, with zero provider I/O. Disconnection preserves history/bot ownership, clears stored credentials, disables bindings and cancels unclaimed work. Remote webhook cleanup is explicitly unconfirmed when unavailable.
- The new shared Telegram router applies the existing platform method/path policy. Fresh platform subroles also govern service/worker effects and capability flags: the unchanged central unknown-path fallback is Owner-only. HTTP actor checks retain the middleware auth-session version and platform session; durable scheduled/internal actor reads intentionally use current account authority without retaining a browser session. A downgraded platform operator cannot dispatch a stored send.
- Root owns public parser/limiter registration before the global JSON parser, authenticated mount, one durable scanner queue/worker, reporting label/number restrictions, navigation and combined builds.

## Verification evidence

Scoped fixture command (one worker) ran the Telegram transport/access/connection/inbound/outbound/native-editor test files plus existing channel/native/plan and authenticated route regression files: **239/239 passed across 15 files**. Scoped API ESLint 8 passed for all new Telegram files and the changed service integration paths. The pre-existing native AI reply regex lint warning was not altered as part of Telegram.

Root subsequently reran the final real PostgreSQL functional slice on a newly created dedicated `nexaflow_telegram_functional_*` database: **9/9 passed**, zero failures or pending cases, then removed that database. Actual Prisma transactions/advisory locks/CAS covered concurrent webhook dedup/conflict, request-key replay/conflict, revision edit/cancel/no revival, audit foreign-key rollback, one simultaneous dispatch claim, UNKNOWN no replay/handoff, interrupted-send reconciliation, STOP plus /start, and scheduled dispatch after a platform-role downgrade. Provider boundaries were fixtures; no real bot call occurred and the sample database was unchanged. Artifacts: `outputs/dec4-current-ui-backend/telegram-functional-check.json` and `/private/tmp/nexa-dec4-telegram-functional-vitest.json`. The final JSON result was independently read to confirm its nine passing cases.

`telegram.integration.test.ts` refuses preview/shared databases and requires `NEXAFLOW_TELEGRAM_DB_TEST=1`, loopback with an explicit port, a dedicated `nexaflow_telegram_*` database and matching read/pooled overrides. The normal test command skips this explicitly gated suite.

Frontend implementation and fixture discovery are recorded separately in
`TELEGRAM_UI_ACCEPTANCE_2026-12-04.md`. The earlier combined candidate passed
its Telegram/native/shared-Admin fixture set; the final
`7ImTnrCkxkZs7ua1s6hEP` build passed the later channel-label, policy and Admin
control changes in its 111 targeted cases. The normal API also returned
disabled capabilities and empty local history without a bot connection. See
`CURRENT_LOCAL_VERIFICATION_2026-12-04.md` for the exact source/build boundaries.
Real bot/webhook/send acceptance remains open. Route opens and mocked provider
responses do not establish production delivery.

## Official provider references

[Telegram Bot API](https://core.telegram.org/bots/api) and [Bot FAQ](https://core.telegram.org/bots/faq) were checked for text limits, secret header, webhook/getUpdates exclusivity, update IDs, rate-limit responses and the absence of a send idempotency/schedule parameter. The application scheduler and UNKNOWN policy supply the durability that a provider send endpoint alone cannot provide.
