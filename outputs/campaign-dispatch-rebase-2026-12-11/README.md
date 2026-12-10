# Campaign dispatch successor — local candidate

Prepared separately from the live customer installer. No product source, VPS source/config, image, service, provider or database was changed by this work. One SSH session read existing receipts, manifest, identities and hashes only. No archive or duplicate build cache was created.

## Frozen selection and predecessor

- Only `apps/api/src/services/campaign.service.ts`:58ba22910704266dd042e86854d0cebfa5b8c7b1560f154433002907fde259e8 →6ec8dbc6a059259fe42d9fb0a31a485721186f4cd5f1bb6afc612800ac742404. Existing source approval and 104-test evidence remain unchanged; this preparation did not rerun provider delivery.
- Successful customer payload769874b79c80f9f2d50b1d3551a2a4cdbdefc14bd1cfe84ad839ab80a0b70ce7. Exact result7b28a837abbcef05e06f1662bfcf415ed972b1e17b7a189c4fb2bf944b4baf82; baseline223afb1f40dc6b84f47465715166a4f7ac6ad8d263e59262c0e392a5ac5f9a16; source manifest802ba284d6b5abdc5b08f8f95b029928b41a4dffb0c8a7d8020900bb0a4a04fe.
- New logical payload `d239768fc876c436e3c7e0804c9ec19f70e7298561ba8da00d17ddf6f4ffe3cf`. Self-contained `deploy-campaign-successor.py`, SHA256 `54635b275634540a03a63eb99479f696e38c69d91b677e9b41254fe26e9e8640`, 229572bytes. All other artifact hashes are in artifact-checksums.json.

## Guards and operation

2,593 nonselected dependencies are frozen from the successfully deployed customer build context. API-before and candidate API/worker use18 material source proofs; the existing older worker retains its distinct9-file proof before/rollback. Both new services must use the same immutable built image. New campaign-specific API/context labels describe the new image; preserved web and original API retain verified customer provenance.

Only API is built; only API and exactly one worker are recreated. Separate original API and worker images are pinned for rollback. The exact before source and whole reviewed manifest are backed up privately once, preserving mode/uid/gid. Only the campaign manifest entry and owned campaign metadata are changed. Foreign source, ownership, manifest, service contract, receipt, provenance or image changes refuse overwrite.

Every preserved-state guard checks web identity/labels, Caddy identity/source/active JSON, actual APK026 and027 bytes/hashes, environment metadata/hash, default aliases, dependencies and receipt chain. API/worker proof code only reads source/runtime mode; the networkless proof process imports no app and starts no worker. Successful idempotence requires an exact payload+baseline-bound receipt, shared API/worker image and owned candidate-image record. Rolled-back state is likewise bound and verified.

## Review and execution gate

The installer is pending independent and root review. `approval-proposal.json` is a proposal, not approval. Default execution refuses before backup/locks/source/service mutations unless a root-owned600 sidecar named `deploy-campaign-successor.review.json` beside the delivered installer contains status `APPROVED_FOR_GUARDED_EXECUTION`, this exact payloadSha256 and the exact delivered installerSha256. Root must produce that attestation after reviewing this candidate. Changing the installer bytes invalidates it.

`--preflight` performs bounded read-only verification without creating a deployment directory, lock, source or image. It also checks every preserved-state guard; it does not require the execution approval sidecar. This candidate’s live preflight has not been executed. Root alone owns transfer, approval and production execution.

Future owned deployment directory: `/root/nexaflow-migration/campaign-dispatch-rebase-20261211`. The old20261210 campaign installer remains untouched and must not be rerun. The candidate reuses existing Docker cache and creates no repository archive.

## Local verification

`python3 prepare-bundle.py` deterministically packs frozen artifacts only. `python3 check-installer-guards.py` passed 42 disposable offline guard scenarios with all Docker/network/service actions mocked: success and shared-image idempotence; full read-only preflight; every preserved-state drift; API18/worker9 distinction; build/proof failure; missing/stopped partial-start restoration to separate originals; concurrent-state refusal; source/manifest metadata; foreign completed/rolled-back receipts; owned image record; and exact installer/payload review gating.

No live provider delivery, campaign send, build or deployment is claimed by this evidence.

## Root execution receipt

Root subsequently ran this exact reviewed installer. The live production result is saved in production-result.json, and post-deploy-idempotence.txt records an actual successful re-verification. The candidate/package metadata remains the immutable preparation snapshot; it is not overwritten to mimic a new build. Provider delivery and video approval remain separate.
