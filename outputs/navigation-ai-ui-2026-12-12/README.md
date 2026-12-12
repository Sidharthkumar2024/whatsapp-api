# Navigation feedback and compact AI drafting

The Draft with AI launcher used a large rounded pill and the open panel occupied too much workspace. It now uses a 32px AI draft button and a compact 28px Hide control. The open nonmodal panel is capped at 512px, scrolls within the viewport, and allows interaction outside it. The launcher slot remains mounted to prevent page jumps. Close/Escape and repeated shortcuts restore the original focus target. Generation, draft handoff, storage, credits and error controllers are unchanged.

No artificial global page transition delay was found. The root loading boundary provides an immediate fallback and permits Next dynamic-route partial prefetch. Existing sidebar/mobile links use a same-size pending icon, color-only transitions and reduced-motion support. Authentication is still revalidated on page entry; no stale authorization cache was added. A measured production speedup is not claimed.

## Reviewed source delivery

`web-ui-batch.patch` combines nine runtime files: current navigation/AI improvements plus the previously reviewed Inbox live/filter, template category contrast and compact flow editor fixes. It applies cleanly against the exact preimages recorded in `web-ui-batch-manifest.json`; the Inbox change uses the earliest snapshot so both prior patches are included once. Extensive unrelated dirty worktree changes are excluded. The website-chat launcher lives in the API service and is outside this web-only batch.

Typecheck and scoped current-task lint passed. Local CUA acceptance exercised actual AI component/styles at 320/390/687/1512px in both themes, focus/shortcuts/hide/show, retained page position and zero API attempts. Full FlowEditor lint retains six existing errors, and full repository lint was not declared green. Prior flow acceptance was local/fictional, not provider verification.

## Deployment state

NOT DEPLOYED. The existing root console is authenticated, but an incomplete paste is awaiting shell input and browser keyboard control cannot interrupt it. No installer/build/restart ran. A manual Ctrl+C in that terminal is the remaining access step before fresh baseline reconciliation. Release scaffolding is staged under `release/`; it requires the actual server observation before it can produce an approved, guarded installer. Main is unchanged.
