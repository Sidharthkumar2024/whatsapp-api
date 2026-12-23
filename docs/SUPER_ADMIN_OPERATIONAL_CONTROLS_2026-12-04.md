# Super Admin operational/setup controls — 4 December 2026

This slice covers six existing pages using controlled browser fixtures. No real Meta sync, OTP, provider recovery, storage write, notification push, translation job or customer account mutation was performed. The API role policy and its provider effects are unchanged.

| Page | Meaningful local workflow | Correction |
| --- | --- | --- |
| Display-name status | Account search + review-state intersection; disconnected row; failed Sync Meta then exact scoped retry/reload | Sync authority matches Owner/Operations; actor/session-owned requests and list response sequencing. |
| Number migrations | Exact manual eligibility/OTP/resend/cancel payloads and state reload; failed transition; account-list failure/retry; read-only roles | Mutation authority matches Owner/Operations/Support; failed customer reads keep creation blocked; catch/retry replaces the unhandled load promise. These UI records are explicitly manual and do not claim live Meta OTP/migration. |
| Platform Monitor | Failed/accepted acknowledgement, resolution, status filter, summary/dismiss; read-only controls; delayed send callback after role downgrade | Owner/Operations effects, session ownership and owned/cleared delayed refresh. GET retries remain usable for read-only roles. Fixture summary and enqueue responses create no actual push/job. |
| Storage | Exact bucket update with blank secret omitted, provider choice and reload; independent read failure/retry; read-only fields; late save after downgrade | Existing Owner/Operations fieldsets preserved; main settings Retry, blank-write lock and actor/session ownership added. Provider choice is saved configuration, not a verified external upload. |
| Provider routes | Create intent, active toggle, delete cancellation/confirmation; incident note validation, failed acknowledgement/retry, exact recovery binding; latest tenant Apply results | Existing Owner/Operations controls preserved; handler/session ownership, mutation field locking and combined route/incident read sequencing. Fixture recovery does not contact a provider. |
| Languages | Master save failure/draft retention/retry, customer-default payload, translation-job intent and persisted reload; read-only controls; latest Active-only results | Owner/Operations effects, actor/session ownership, initial-read readiness and master response sequencing. Fixture job rows do not prove actual translation. |

All six workspaces are keyed by verified actor/access. The shared scoped request hook captures the browser session, sends its explicit token without auth replay, and rejects late completion after removal/account change. Existing API guards remain authoritative; no new permission engine was introduced.

## Source verification and bounded runtime evidence

Scoped ESLint passed with no warnings. Seventeen browser cases are defined in `apps/web/e2e/platform-operational-controls.spec.ts`. The earlier owner-workflow smoke on `9hnrAhBO5qhz3cjPsCMZQ` passed six named existing flows after selector corrections; it did not verify the subsequent source fixes.

On `RpdpZFssJTCxFwnkUsLTf`, the initial 15-case run established 14 passing cases. Its one remaining native-select accessible-name fixture was corrected and passed separately. Two added held-response regressions then reproduced real source defects: an earlier tenant Apply response overwrote the newer tenant results, and an earlier all-language response inserted an inactive row while Active-only remained checked. The approved narrow read-sequence fixes were included in the final build below. Old response completion and two browser animation frames are awaited before asserting that stale rows remain absent.

Final compiled-build acceptance on `7ImTnrCkxkZs7ua1s6hEP`: **17/17 passed**, zero failures, skips or flaky cases, in **13.6 seconds**, using one worker against localhost3032. This includes both held-response regressions, the current role boundaries, exact fixture payload/reload checks, and the late-response session/timer checks. No product source changed after this build. Command: `NEXA_BROWSER_REPORT=final-operational node /private/tmp/nexa-dec4-run-final-browser.mjs e2e/platform-operational-controls.spec.ts --workers=1`.

Final artifacts: `/private/tmp/nexa-dec4-final-operational-browser.json`, `/private/tmp/nexa-dec4-final-operational.log`, and `outputs/dec4-current-ui-backend/operational-controls-final-check.json`. Historical partial artifacts remain `/private/tmp/nexa-dec4-admin-operational-accepted-browser.json` and `/private/tmp/nexa-dec4-operational-read-races-browser.json`; their results are not added to the final count.

## Explicit limits

These cases exercise named controls and payload/state boundaries, not every possible input combination across six pages or the full 43-page console. They do not provision storage, send a real OTP, alter DNS/provider routing, spend AI credits, enqueue a real notification/translation job, settle money or prove external delivery. Production and actual-provider acceptance remain separate.
