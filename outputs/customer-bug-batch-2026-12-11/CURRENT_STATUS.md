# Customer bugs — 11 December 2026

## Verified fixes now deployed

- Inbox: a missed realtime receipt remains stale while socket is connected; visible-return refresh now reconciles it. Eleven mocked browser checks pass. This is a reproduced path, not proof of the live incident trigger.
- Website live chat: built-in launcher icon selection reaches the preview and embed URL; existing drag/drop chatbot entry linked. Three browser checks and widget focused tests pass. Preview remains isolated and sends nothing.
- Number health/profile: actual own-test provider GET rejected the stored access token as expired. Structured Meta190 now produces actionable credential guidance, remains unavailable and does not fake healthy. Focused health/profile/widget set67 tests pass; API and combined web type-check pass.
- Multi-number chooser, connection discoverability, social scheduling entry and Meta Ads popup:43 mocked browser checks pass. Existing permissions retained; custom-domain Meta Ads users close the canonical callback popup to refresh saved status.
- Instagram chatbot uses the existing shared visual editor; entry copy/action clarified.15 mocked browser checks pass.

## Saved own-workspace assets

Four relevant Nexadly form drafts, four EDIT quick replies scoped to the one saved test number, one inactive/unpublished WhatsApp-disabled menu chatbot were created atomically via the deployed application validators/services with exact owner/tenant/test-number checks and nine transactional audits. No auth token minted, no publish call, no provider send. Readback verifies exact saved sender/approved recipient conditions and demo/support/callback/typed branches in simulator.

The first readback probe used an invalid simulator input property (id instead of buttonId), and its output reported failed branches despite an overly broad READBACK_PASS label. That probe is retained as first-readback-invalid-simulator-input.json. The corrected verify-saved-drafts.mjs asserts all branch results, and live-readback-receipt.json is the valid final readback. No saved asset needed correction.

## Still unresolved / external verification

- Current Meta test token expired. An asynchronous request asks user to generate and save a replacement through the normal dashboard; never send token in chat.
- Canonical logout: owner and workspace active; bounded Redis read found a valid matching session and refresh binding. The actual failing browser request/cookie remains unobserved. No TTL/security change justified.
- External-account Meta login still unresolved; app review approval incomplete, no browser-only cause proven.
- No new review video exists and no App Review video upload/submission completed.
- Chatbot activation/form publication/live sends remain pending valid test token and exact scoped acceptance.
- Android preview candidate published separately; real phone update/push alert still unconfirmed.
- Campaign guard source104 tests passed; a separately reviewed one-source successor was deployed after the customer release.42 installer guards, actual preflight and idempotent verification passed, with API/one worker sharing the candidate and current web/Caddy/APKs/env preserved.

Final widget browser rerun3/3, final combined web type-check, API type-check, and70 additional core reports/contact/group/template-send tests passed. One local Nexadly MARKETING welcome template draft was created with transactional audit and read back DRAFT/null Meta identity; no submission/send. Independent reviews found no blocking issue in the root source slice or draft maintenance scripts.

## Release completed

The17-runtime-file package passed52 mocked installer checks and both pending/approved actual VPS preflights. Root approved the exact source/template/builder/check hashes, then built and deployed API/web successfully. Worker/Caddy/APK/environment guards passed. Code push and deployment are separately verified.

Root executed the approved customer package769874b79c80f9f2d50b1d3551a2a4cdbdefc14bd1cfe84ad839ab80a0b70ce7. API/web health, source/image provenance, unchanged worker/Caddy/environment/APK and an idempotent post-deploy verification passed. Public widget HTTP200 returns configured support icon/title. Own-test live diagnostics now return unavailable/invalid_credentials with sanitized profile502 recovery copy. Stored test credentials are still expired; there was no provider write. User-facing authenticated-browser acceptance remains distinct from these service/public response and mocked-browser proofs.

Final own-workspace check after campaign rollout retained all four form drafts, four scoped EDIT replies, inactive/unpublished/WhatsApp-off chatbot and unsubmitted DRAFT template. The stored test token still returns invalid_credentials. No provider writes were made by these diagnostics. Integration configuration: Meta publishing/YouTube/Meta Ads configured; Shopify OAuth missing platform credentials; no own-workspace social/integration accounts connected, Instagram DM not connected.
