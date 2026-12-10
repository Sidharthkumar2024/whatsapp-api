# Customer bug release candidate — local only

Status: candidate_pending_root_review. No installer, build or rollout was executed on production. Default installation refuses the embedded pending review before writing production source, creating its deployment directory or recreating services. The read-only --preflight path is permitted while pending. Parent owns approval, publication and rollout.

Exactly17 runtime sources: root six widget/Meta-token-display files; nine connection-discovery sources; the Inbox visible-return receipt catch-up hook; and Instagram chatbot visual-builder copy/action. Four API and thirteen web files, one new web helper. No tests/docs from the dirty worktree are copied. Campaign remains its confirmed production preimage58ba22910704266dd042e86854d0cebfa5b8c7b1560f154433002907fde259e8; its separate pending worker patch is excluded.

The actual deployed predecessor is UI payload f194f4d8e1f53993d7f2699e296966f2ed5dd46bb5c29a910a7892fbdbaf5fb2, after the combined Inbox/admin release and auth refresh-lock release. The later APK0.2.7 recovery publication is also required. Captured production source manifest SHA ff4045f501492d6f03185d8d996e4fec53bb2da31148802a6851cb93d0c27ea2 contains2593 tracked entries, all verified against actual source without drift. The payload preserves2577 unselected source hashes and adds only the selected17 after-images.84 direct relative imports match this frozen context. Unknown manifest metadata is retained, including APK0.2.7 publication data.

Seven exact predecessor receipt/baseline hashes, API/web identity and service contracts, unchanged worker/Caddy identity, unchanged environment hash, default image tags, active Caddy configuration hash and both APK0.2.6/0.2.7 files are guarded. Caddy source remains9190c625216205fa682a76c08697f388e4621065ee08427f269046481a2c7d00. API/worker image source proofs retain all prior material runtime patches. New API and web images receive separate selected-source labels plus the complete frozen context label. Externally managed schema mode is required; no migration, secret rotation, provider message or worker/Caddy recreation is included.

Validation:52 actual-function installer checks passed using temporary files and mocked Docker, including real captured receipt field names, metadata/APK preservation, source/receipt/container/config drift rejection, new-file rollback removal, idempotent rollback/completion and old/new image provenance. Final web tsc --noEmit --incremental false passed. Root six-file independent review passed71 focused unit checks; parent and connection reviewer own their additional browser/unit evidence. Receipt catch-up passed eleven focused Chromium UI/scope cases. These are local tests, not live provider acceptance or a fix for the unresolved canonical logout.

Local checks:

```
python3 outputs/customer-bug-deploy-2026-12-11/check-installer-guards.py
python3 outputs/customer-bug-deploy-2026-12-11/prepare-deploy.py --candidate
```

The reviewed executable is deploy-customer-bugs.py. On the intended VPS only, --preflight performs bounded source/receipt/service/image checks without installation. After explicit root approval, copy approval-proposal.json to runtime-review.json with both status and rootReview set to approved, then run prepare-deploy.py without --candidate. The builder rejects any changed template, guard script, builder, runtime patch or source hashes; root must review any such change again. Repacking changes the final payload/installer hashes and requires fresh publication review.

Automatic failure recovery restores only the exact selected preimages and old manifest and recreates only API/web from their prior images. The new helper is removed only under its exact after-hash guard. --rollback supports a completed matching deployment, retaining worker/Caddy/APK/env guards; repeated rollback does not restart already-restored services. Re-running a successful identical installer verifies its receipt, saved baseline, source, images and preserved state before reporting already deployed. Foreign or incomplete deployment directories fail closed. No source archive or duplicate build cache is created; one small source backup set exists only if an approved installation later begins.

The current campaign installer depends on the predecessor UI image identity; it must be reviewed/rebased separately after this release and cannot be used unchanged. Canonical portal logout remains unproved and auth/expiry/TTL source is unchanged.

## Root execution receipt

Root subsequently ran this exact reviewed installer. The live production result is saved in production-result.json, and post-deploy-idempotence.txt records an actual successful re-verification. The candidate/package metadata remains the immutable preparation snapshot; it is not overwritten to mimic a new build. Provider delivery and video approval remain separate.
