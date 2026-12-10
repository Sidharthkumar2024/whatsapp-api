# Cutz & Bangs Inbox and connection warnings

Checked on the new Nexa Flow VPS on 10 December 2026. These are observations, not a completed message-delivery claim.

## Inbox

- Primary number exists and is ACTIVE. Workspace has zero WhatsApp conversations and zero inbound messages in PostgreSQL.
- Runtime receiving-number resolver maps the saved phone to the same workspace.
- Graph WABA subscribed_apps returns the Nexadly app; no callback override is present.
- App subscriptions are active, point to the canonical API webhook and include messages, account updates and template events.
- Six-hour Caddy window contains one GET 200 and one POST 200 on the WhatsApp webhook. One lifecycle account event exists. A POST alone does not prove an incoming text was received.
- A fresh distinct inbound test was requested. Receipt remains pending; no fake event or replay was inserted.

## Messaging and verification

- Phone status CONNECTED, name APPROVED, quality GREEN, phone entity messaging AVAILABLE.
- Overall messaging BLOCKED; WABA entity messaging BLOCKED with payment error 141006.
- Phone code verification EXPIRED is a separate Meta field. No re-registration, OTP request, token rotation or migration was performed.
- Other health errors 138024 and 138025 were observed on phone/app; they must not be conflated with the WABA payment block or incoming-text diagnosis.

## Needs attention fix

- Saved-number category did not include live messaging/verification/billing. Added bounded live connection checks (up to five active numbers, batches of three), payment check only for a visible primary, no persisted cache/schema changes.
- Unknown results do not appear as an all-clear zero. Rechecks preserve fresh actor/role/tenant restrictions and never return provider tokens or raw errors.
- Sixteen route tests pass, API and web TypeScript checks pass.
- Two runtime files only. Source patch and guarded installer pushed to private delivery branch. Main unchanged.
- First installer preflight correctly stopped before writes because bundle generation allowed an older patch hash to overwrite its latest dependency hash. Corrected dependency precedence; corrected checksum verified on VPS; API/web Docker build visibly started.
- Deployment completed. Receipt reports API and web healthy, worker and environment unchanged. API image: sha256:69fb773425bd1dd337e3df14a88d3b932e24e89388938ee24d0e0aaab991f00f. Web image: sha256:e811bb436bc1589aff40b4ce37a3adb7fa7ec469da73269f3714e22e5fe97cf3.
- Authenticated Safari Cutz & Bangs Needs attention page visibly shows two detected issues for one active number: blocked/expired connection and Meta payment error 141006. It distinguishes these from the saved-state number card and does not attribute absent incoming messages to billing.
- Worker, environment, database, APK and credentials were unchanged. Actual fresh inbound test remains pending.

## Additional Inbox checks

Nine targeted API/service suites passed (87 tests). Added and passed two signed plain-text Hi route regressions for primary and secondary receiving numbers, including duplicate-delivery suppression. The combined covered set is 89 tests; external Meta delivery remains unproven. The latest Chrome hosting console shows the correct Nexa Flow host, but the attempted fresh read-only query has not produced output, so no new production inbound count is claimed.
