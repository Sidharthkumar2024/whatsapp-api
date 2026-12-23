# Website live chat — 4 December 2026

## Scope and current acceptance

The current Website live chat editor is `/webchat`. Its appearance settings are encoded in the copied installation script URL; there is no server-side widget-settings save API. Editing the preview does not update an already installed website. The editor now states that the customer must copy and replace the website embed code. This change adds no fake Save action or installation-status claim.

Source search found no separate Live Visitors page, visitor-presence endpoint or navigation destination. Website messages create WEBCHAT contacts/conversations and appear in the shared Inbox; this is not a sitewide live-visitor tracker. No tracker was invented as part of this fix.

**Verified:** 28 focused widget/stream/HTTP-fixture tests passed. Both complete browser files passed **11/11**, zero skipped/flaky, on the compiled local app. Per-theme HTML navigation receipts identify build `yI7oayEdzEW96dpanA0L7` (the root runtime advanced from the earlier requested `n9B8z7BJKZaobvAmEPMxw`). Generated-widget endpoints and authenticated editor API reads remain isolated fixture responses. No CUA, live Safari navigation, real message/provider call, account write, compiler, server restart or deployment was performed by this task. The user's existing unsaved editor and inactive chatbot were not touched.

## Control and workflow record

| Control / path | Behavior and correction | Evidence / remaining proof |
| --- | --- | --- |
| Header title | Up to 60 characters; blank/whitespace defaults to Chat with us so the launcher retains a name. Text is rendered through DOM textContent, not HTML. | Pure normalization, native generated-script and compiled editor tests pass. |
| Greeting | Up to 200 characters; empty greeting is retained in the embed URL instead of silently restoring the default. | Compiled editor retry/empty-field and escaped-text cases pass. |
| Colour | Valid 3/4/6/8-digit hex is normalized to opaque RGB; alpha composites on white, so host background cannot destroy contrast. Invalid lengths fall back to the default. Header, Send and visitor-message foreground selects black/white using relative luminance. | Unit grid covers 4,096 RGB combinations at contrast >=4.5; real DOM tests cover white/black on a dark host. |
| Position | Bottom left/right is encoded in the script URL and applied to launcher and conversation panel. | Native left-placement and compiled editor embed round-trip cases pass. |
| Refresh preview | Recreates only the sandboxed iframe; appearance fields stay intact. It never removes shared portal controls or sends test messages. | Compiled ready/error/retry and shared Search preservation cases pass with zero public message requests. |
| Preview load/error | Current iframe window plus exact preview revision is checked before accepting ready/error postMessage. Script failure or bounded load timeout shows a readable retry message. Listeners/timeouts clean up on replacement/unmount. | Source + React/lifecycle review; compiled ready/error/retry cases pass. Forged/stale-frame injection and the full timeout are not separately browser-exercised. |
| Embed copy | HTML-safe script attribute, including ampersands. Copy success is announced; blocked clipboard selects the code and shows manual-copy instructions. Timers clean up; an old clipboard result does not mark a newer snippet copied. | Compiled manual fallback/selection, successful copy and decoded URL assertions pass. |
| Launcher / Close / Escape | Named launcher exposes expanded state; Close and Escape return focus to it. Message input has a label, max length and explicit light foreground/background so host dark mode cannot create grey/low-contrast fields. | Native browser tests pass with blocked localStorage and keyboard interactions. |
| Visitor session | Valid existing session IDs remain; blocked/disabled localStorage falls back to an in-memory session for that document instead of crashing the whole widget. | Native blocked-storage test sends twice through fixture endpoints using one session. No live storage/account data changed. |
| Typed message / quick choice | Explicit pending placeholder; confirmation reconciles it with the returned message ID. If polling rendered the saved inbound first, the pending node is removed; otherwise it becomes the confirmed row. This covers HTTP-ack/poll ordering, not only ack-first behavior. | Held-ack and poll-before-ack browser regressions cover typed and quick-choice paths. Unknown-ack errors remove pending nodes, preserve a newer unsent draft and do not automatically resend. |
| SSE / polling lifecycle | Close, document hide and page hide stop the stream, poll and typing timer; reopening resumes through the existing session. API installs disconnect cleanup before awaiting Redis, releases late subscriptions and avoids writes after response close. | Browser stream-close tests; HTTP fixtures test both pending-subscription disconnect and established close; existing Redis fallback tests pass. |
| Read-only preview | Disabled message input/Send; no visitor storage, polling, stream or message writes. Greeting/title/colour are appearance-only. | Native and compiled editor cases pass with zero poll/stream/post work. |

## Focused verification

Commands run from the current worktree:

```sh
./node_modules/.bin/vitest run apps/api/src/services/webchatWidget.service.test.ts apps/api/src/routes/public-webchat.routes.test.ts apps/api/src/services/webchatStream.service.test.ts --maxWorkers=1 --minWorkers=1
```

Result: **28/28 passed** (13 widget normalization/rendering checks, 4 public-route checks and 11 stream checks). Redis-unavailable warnings belong to the intentional bounded-fallback tests.

```sh
cd apps/web
PLAYWRIGHT_SKIP_WEB_SERVER=1 PLAYWRIGHT_BASE_URL=http://127.0.0.1:3032 ../../node_modules/.bin/playwright test e2e/webchat-widget.spec.ts e2e/webchat-preview.spec.ts --grep native --workers=1 --output=/private/tmp/nexa-dec4-webchat-widget-results
../../node_modules/.bin/eslint app/webchat/page.tsx e2e/webchat-preview.spec.ts e2e/webchat-widget.spec.ts
```

Result: **9/9 native cases passed**. This includes both confirmed and unknown delayed acknowledgements after polling has already shown the stored inbound, for typed messages and quick choices. The native browser fixture serves generated script source directly; it neither depends on nor proves that the running app includes the new editor. Fixture HTML declares UTF-8 to match the actual script response, including Unicode pending labels.

API scoped lint could not run with the workspace's installed tooling: ESLint 9 first rejects the legacy config; selecting legacy mode reaches the older TypeScript plugin's `context.getScope is not a function` incompatibility. No lint configuration/dependencies were changed. Root owns final API types and combined build. `git diff --check` passes for this slice.

## Remaining acceptance

The root harness completed both full files with one worker: `/private/tmp/nexa-dec4-run-final-browser.mjs e2e/webchat-preview.spec.ts e2e/webchat-widget.spec.ts --workers=1`, unique report `webchat-compiled-accepted`. Its machine-readable result is `/private/tmp/nexa-dec4-webchat-compiled-accepted-browser.json`. Initial editor failures came from exact label matching through native select options and the empty Next route announcer sharing role=alert; selectors now target the actual combobox and expected alerts. No product change was needed for those failures.

Light/dark editor screenshots and per-theme build receipts are in `outputs/webchat-2026-12-04/`. Captures return the document to the top so the heading is not hidden behind the sticky header. Only dummy fixture users/drafts are shown; zero real sends/settings writes occurred. Root still owns normal-account and installed-site acceptance without replacing the user's existing draft. The isolated HTTP tests use mocked persistence/Redis; they do not establish deployed cross-origin/CSP behavior, an installed customer site's connectivity, external storage or real Inbox/AI delivery. Current channel availability, tenant ownership, native chatbot bindings and human handoff rules remain unchanged.
