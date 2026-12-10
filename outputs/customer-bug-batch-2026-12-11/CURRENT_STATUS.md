# Customer bugs — 11 December 2026

## Verified source changes, not deployed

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
- Campaign guard source104 tests passed earlier but is not deployed. Its immutable installer must be re-based after any new customer web/API rollout.

Final widget browser rerun3/3, final combined web type-check, API type-check, and70 additional core reports/contact/group/template-send tests passed. One local Nexadly MARKETING welcome template draft was created with transactional audit and read back DRAFT/null Meta identity; no submission/send. Independent reviews found no blocking issue in the root source slice or draft maintenance scripts.
