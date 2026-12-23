# Telegram UI — source freeze, 4 December 2026

This page uses the real `/api/v1/telegram` contract. Source and fixture coverage are distinct from a connected bot or real Telegram delivery. No provider calls, saved tokens, or production configuration were used for this UI work.

## Implemented controls

- `/telegram`: private bot token input, new/replacement token choice, revision-based replacement confirmation, explicit webhook installation, external-webhook replacement checkbox and second confirmation, saved status/check timestamps, Check bot and confirmed Disconnect.
- Connection saves verify identity only. They do not install a webhook, enable an AI/flow binding, or send a message. Installation explains the public HTTPS prerequisite. Token input is masked, cleared after success, never echoed or persisted in browser storage, and retained only in local component memory after a failure.
- A server-owned, observed PRIVATE chat selector supplies the destination. There is no arbitrary chat ID field. Unavailable/revoked/group destinations cannot be selected for sending.
- Plain-text composer: draft, queue now with confirmation, or future local-time schedule stored as UTC. Create retries keep the same request key for unchanged content. Pending edits/cancellation use the saved revision; failed writes and conflicts preserve local input. Replacing an unsaved composer requires confirmation.
- History: inclusive local date inputs become exclusive UTC bounds, up to 93 days and 500 server rows. Status distinguishes Draft, Queued, Sending, Accepted by Telegram, Failed, Outcome uncertain and Cancelled. API acceptance is explicitly separate from customer delivery/read. UNKNOWN needs a checked-chat acknowledgment ID before creating a new message; it is never replayed automatically.
- Installation/plan disabled: authorized saved history remains readable; only distinct `canDisconnect`/`canCancel` stop permissions expose local cleanup. Setup, testing, editing, sending and the composer remain unavailable. Remote webhook cleanup is described as unconfirmed unless the API explicitly confirms removal.
- Connected Channels adds the enabled Telegram setup/status card. Telegram remains off unless the verified effective feature is explicitly true.
- AI agent and published visual-chatbot channel controls display actual Telegram choices returned by the server. Selection requires explicit save. Inactive drafts cannot enable a new bot. Capability copy says observed private plain text, no media/reply buttons and no Meta service-window countdown; it does not apply Website session requirements to Telegram.

The workspace is keyed by verified identity and access. Session-scoped requests check the browser principal before dispatch and after completion; mutation requests are not automatically replayed after authentication changes. Removed pages abort requests and discard late feedback. All server permissions, tenant/assignment scope, plan limits, recipient opt-out and current connection checks remain authoritative.

## Source verification

- Focused pure tests: **11/11 passed** across `telegram.test.ts` (7) and `channelAvailability.test.ts` (4).
- Scoped ESLint: **passed** for the page, client, Connected Channels, registry, AI/flow controls and related specs.
- Playwright discovery: **49 cases in four files**, including **18** new Telegram page cases, **1** new AI Telegram binding case and **2** new flow Telegram cases. Remaining cases are existing native-channel/availability regressions.
- Browser runtime on root build `9hnrAhBO5qhz3cjPsCMZQ`: **49/49 passed**, within the **73/73** passing Telegram + SA/AI run, one worker, 44.0 seconds. This includes explicit revision/payload checks, saved/reloaded state, failed-write draft retention, role boundaries, UNKNOWN acknowledgment, keyboard rejection of a disabled group destination, mobile themes and account-switch isolation. Mock route tests do not verify a live bot token, public webhook registration or real message acceptance.

Logs: `/private/tmp/nexa-telegram-ui-unit.log`, `/private/tmp/nexa-telegram-ui-final-lint.log`, `/private/tmp/nexa-telegram-ui-discovery.log`.

Runtime set: `e2e/telegram.spec.ts`, `e2e/ai-bot-channel-bindings.spec.ts`, `e2e/flow-channel-bindings.spec.ts`, `e2e/channel-availability.spec.ts`. The separate Super Admin action set has 24 discovered cases and its own acceptance document.

Current browser evidence: `/private/tmp/nexa-dec4-tg-sa-actions-accepted-browser.log` and `.json`. Earlier failing fixture reports remain separate. Selectors were corrected for wrapping native labels and Next’s route announcer; native disabled-option behavior is proved through its DOM property and keyboard selection. Third-party font assets remain blocked; their attempted static requests are counted separately from provider effects. No product source changes were needed after the combined build.

Safe screenshots and metadata: `outputs/telegram-admin-ui-2026-12-04/`. The Telegram mobile warning/composer is captured in both actual themes; the disabled desktop view shows saved history and local stop controls. All content is synthetic and token inputs are empty.
