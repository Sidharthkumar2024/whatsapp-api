Current successor: **R2 deployed and root live UI verified**. See `../release-r2/actual-deployment-observation.json`. This directory preserves the R1 attempt.

# Web UI release

**R1 installation failed and automatically rolled back, as observed by root.** The candidate image exists, proving the build completed. The original installer lost the failed command stderr/stdout, so its exact failure cause is not yet confirmed. Root has prepared an isolated proof diagnostic against the immutable candidate image; its result must be read before constructing a retry. The failed release directory and result remain preserved. No new UI is claimed live.

Historical preparation: Root supplied fresh authenticated console reconciliation for the correct VPS. The current manifest is `d6ba0925…`, Auth receipt is `b1a79dba…` (3412 bytes), and current web image is `sha256:e7744a30…`. All seven existing selected sources matched the current manifest with root0600 metadata; the two new files were absent. These actual fingerprints and metadata are in `server-observation.json`. The expected Auth payload hash is explicitly derived from the pinned preceding installer, rather than claimed as freshly printed.

The nine-file candidate preserves API, one worker, Caddy, environment and three existing false flags, published APKs, Auth preview, WhatsApp popup, Approved badge and customer menu policy. It changes only the scoped UI sources. The API website-chat widget is excluded and requires a separate release.

## Verification

Independent candidate review passed. Sixty actual-function disposable release guards cover successful web-only installation, idempotence, failed builds/cutovers, exact rollback, source/manifest/metadata/environment/service drift and the additive compiled UI proof. Twenty-one UI probe mutation/selftests passed, and actual source plus actual Tailwind CSS smoke checks passed. The actual built-image probe remains mandatory: presence/CSS/root-loading checks do not establish browser behavior or provider acceptance. Thirteen staging-transport guards passed against the candidate. No child executed SSH, Docker, provider calls or production writes.

## Finalize and deploy

1. Root verifies `independent-installer-review.json` and approves exactly `review-proposal.json.inputs` in `release-review.json`. Run `python3 prepare-release.py` from this directory. This creates the final approved installer and new checksums; candidate checksums must not be reused for final transfer.
2. Run `python3 prepare-transfer.py`, then `python3 test-transfer-hydrator.py`. The self-contained transport reconstructs the exact installer using pinned current server manifest/inventory and seven existing source preimages, plus two new files. Use the numbered files under `transfer-commands/` one physical command per Enter; each is below4096 bytes. The final `hydrate.txt` stages the exact installer, with checksum verification, and never executes it.
3. Root confirms the staged installer SHA equals the final `package-manifest.json` and `transfer-package.json`. Run `python3 /root/nexaflow-migration/deploy-navigation-ai-ui-20261212.py --preflight`. This must report read-only preflight passed.
4. Run the same reviewed installer without arguments. It snapshots the selected sources and manifest, builds only web, runs old and new isolated compiled proofs, cuts over only web, verifies runtime and restores the pinned previous web on guarded failures. Explicit recovery uses `--rollback`; foreign concurrent writes are refused rather than overwritten.
5. Root captures the actual deployment receipt and checks the live affected screens in light/dark themes and narrow/desktop viewports. Publishing source or successfully staging the installer is not a live deployment.

## Console input constraint

Native terminal input strips literal newlines. Use only the prepared one-line commands, followed by a separate Enter. `reconcile-console-one-line-clear.txt` is available for future read-only reconciliation; it clears visible display only, not scrollback. Do not paste heredocs into this console.

The old expired terminal and its incomplete input were closed. Root has authenticated the new correct-VPS console; `root_login_required` is historical, not the current blocker. No password or token is included in these files.
