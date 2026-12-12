# Navigation feedback and compact AI drafting — live

The nine-file web UI batch is deployed and root verified the affected live screens. The 32px AI draft launcher and compact panel are live; the desktop/mobile flow editor has 32px header settings, a 46px toolbar and more canvas space. Inbox filters/assignment controls are 44px and Live uses a green dot. Utility and Marketing template category badges were checked in both light and dark themes. See `live-ui-acceptance.json` and `release-r2/actual-deployment-observation.json`.

Navigation now has a root loading fallback, same-size pending icons, color-only link transitions and reduced-motion support. No artificial global transition timer was found or removed. Required authentication revalidation is preserved; no measured backend latency improvement is claimed.

The AI panel is capped at 512px and scrolls within the viewport. It preserves the launcher layout slot, retains focus behavior for open/close/Escape/repeated shortcuts and permits interaction outside it. Existing generation, handoff, storage, credit, session and tenant/permission controllers remain unchanged. Root exercised the live UI without sending messages or mutating the chatbot graph/published status.

## Source and verification

`web-ui-batch.patch` is the exact nine-runtime-file R2 patch. It applies cleanly against the recorded preimages in `web-ui-batch-manifest.json`; unrelated dirty worktree changes are excluded. The Inbox patch uses its earliest preimage so Live/filter changes are included once. The separate API website-chat launcher is outside this web release.

Combined web typecheck and scoped current-task lint passed. Full FlowEditor lint retains six pre-existing errors and Inbox four pre-existing warnings; full repository lint is not declared green. Local CUA fixtures covered light/dark responsive controls, focus, shortcuts, retained page position and zero API attempts. R2 additionally has 65 actual-function disposable release guards, 21 UI-probe tests,13 transport guards and five root-executed actual React SSR/retained homepage regressions. Actual server compiled UI/CSS/root-loading proofs passed. These checks and live UI acceptance do not establish customer onboarding, message delivery or Meta form publication.

## Release evidence

R2 installer `23f84b50…`, payload `6f577c85…`, server result `2f10088b…` (4678 bytes) and running web image `sha256:db0dec6c…` are recorded in sanitized deployment evidence. API, one worker, Caddy and environment were preserved. The preparer received root-observed selected fields and did not download the raw full server receipt.

R1 built successfully but its isolated homepage proof found the loading placeholder as the first `main` landmark. It automatically rolled back. R2 changes only that placeholder tag to `div`; the actual page main and all legacy homepage assertions remain required. Private bounded command/proof diagnostics were also added. Exact R1 artifacts and the failed release directory remain preserved.

## Meta status

The authenticated App Review submission is **approved** for `whatsapp_business_messaging` and `whatsapp_business_management`. Flow Integrity support case 29939505882341073 remains **Open** without unblock confirmation. Permission approval and web UI deployment do not establish that a Meta Flow can now be published.
