# Home Meta connection + Learn/developer docs web release

Prepared locally only. This agent did not execute on a VPS, publish Git or call a provider.

- Self-contained delivery file: deploy-home-meta-learn-20261210.py
- Readable transaction: deploy-web-home-learn.py
- Runtime inventory and before/after hashes: selected-files.json
- Source/dependency/receipt inventory: web-payload-review.json
- Frozen artifact hashes: artifact-checksums.json
- Dummy-only local checks: check-installer-guards.py

Exactly11 web runtime files: the reviewed Home/primary/secondary Embedded Signup slice (6) and Learn/developer content (5). Two UI files are new. Tests, repository documentation, environment files, API source, schema and APK assets are not deployed. All291 existing dependency hashes and41 direct relative imports were verified locally against the known production patch chain or base76891c3.

Prerequisites include the completed policy, Meta publishing, YouTube handoff and API-only follow-up receipts and source metadata, plus completed YouTube runtime configuration with its unchanged environment fingerprint. API and worker identities must match the completed API-only receipt and remain exactly unchanged. The installer acquires the configuration lock and its own web release lock.

Only web is built and recreated. A payload-specific candidate image and immutable image ID govern startup. Docker build labels bind the selected11-source SHA map and payload SHA to the built image. Host source is checked before/after the fixed, hash-guarded Dockerfile build. Next standalone does not ship original TSX, so this proof is build context + image labels, not a claim that original TSX exists inside the runtime image.

Rollback restores exact source/manifest bytes and pinned original web image; it removes the2 newly added files. Unknown source, manifest, environment, API, worker or image-tag drift is refused before rollback writes. Partial startup covers a new image, a temporarily missing web container and the original container stopped before replacement; the latter is bound to original ID/image/StartedAt and only allowed after this install began restart.

Postchecks require all4 existing public policies, the new Home Meta Learn guide, public developer Meta/YouTube sections and built selected-source proof labels. Actual Business Admin provider authorization, phone registration, customer Meta payment and live delivery remain separate acceptance.

Local results:20/20 mocked deployment guards passed and independently rerun by backend reviewer. Review found and verified the stopped-original recovery fix; no actionable issue remains. UI owner reports its focused unit/browser acceptance separately. Documentation has5/5 integrity tests,6/6 focused browser cases, a further affected public-article case after final Cancel wording, web typecheck, scoped lint and independent truth/link review. Lint retains one existing Developer Date.now purity warning; there are no new lint errors.

Use root's authorized HTTPS delivery flow. No local-file browser transfer or file URL is part of this bundle.
