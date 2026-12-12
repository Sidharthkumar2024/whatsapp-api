# Navigation feedback and compact AI drafting

The Draft with AI launcher used a large rounded pill and the open panel occupied too much workspace. It now uses a 32px AI draft button and a compact 28px Hide control. The open nonmodal panel is capped at 512px, scrolls within the viewport, and allows interaction outside it. The launcher slot remains mounted to prevent page jumps. Close/Escape and repeated shortcuts restore the original focus target. Generation, draft handoff, storage, credits and error controllers are unchanged.

No artificial global page transition delay was found. The root loading boundary provides an immediate fallback and permits Next dynamic-route partial prefetch. Existing sidebar/mobile links use a same-size pending icon, color-only transitions and reduced-motion support. Authentication is still revalidated on page entry; no stale authorization cache was added. A measured production speedup is not claimed.

## Reviewed source delivery

`web-ui-batch.patch` combines nine runtime files: current navigation/AI improvements plus the previously reviewed Inbox live/filter, template category contrast and compact flow editor fixes. It applies cleanly against the exact preimages recorded in `web-ui-batch-manifest.json`; the Inbox change uses the earliest snapshot so both prior patches are included once. Extensive unrelated dirty worktree changes are excluded. The website-chat launcher lives in the API service and is outside this web-only batch.

Typecheck and scoped current-task lint passed. Local CUA acceptance exercised actual AI component/styles at 320/390/687/1512px in both themes, focus/shortcuts/hide/show, retained page position and zero API attempts. Full FlowEditor lint retains six existing errors, and full repository lint was not declared green. Prior flow acceptance was local/fictional, not provider verification.

## Deployment state

NOT DEPLOYED. Bluehost hosting login/email verification was restored using existing credentials. The old terminal link expired and is closed. The correct Online nexadly.whatsapp VPS was opened through the hosting card, but its fresh terminal is at the root Password prompt. Existing root password entry is required before the read-only collector, fresh source/service reconciliation, installer guard tests and guarded web-only build/install. No installer/build/restart has run. The release scaffolding under `release/` is preparation only. Main remains unchanged.

Current authenticated Meta App Review shows the December12,2026 12:58GMT+5:30 submission APPROVED, including both WhatsApp business permissions. The empty new submission card is separate. Flow Integrity support case29939505882341073 remains Open with no unblock confirmation. See `meta-approval-observed.json`.
