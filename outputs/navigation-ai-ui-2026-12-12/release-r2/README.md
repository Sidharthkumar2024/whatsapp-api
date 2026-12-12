# Web UI R2 — deployed and live verified

Root observed successful installation and verified the live AI panel, template categories, compact desktop/mobile flow editor and Inbox controls/green Live dot. Actual result fingerprint and selected fields are in `actual-deployment-observation.json`; the full raw server receipt was not downloaded by this preparer. Live interactions are documented in `../live-ui-acceptance.json`.

The running web image is `sha256:db0dec6c…`, the source manifest is `b6d624e8…` with 2601paths, and the actual server receipt is `2f10088b…` (4678 bytes,root0600). API/worker/Caddy and environment remained unchanged. All retained and additive compiled UI/CSS/root-loading assertions passed.

R1 built but its isolated homepage assertion saw the loading placeholder as the document's first main. Root reproduced the failure with actual React SSR and the retained proof. R2 changes that placeholder to div; the other eight runtime postimages and all legacy assertions remain unchanged. Sixty-five actual-function guards, five actual SSR/homepage regressions,21 UI probe tests and13 transport guards passed. These are distinct from real provider acceptance.

The R2 installer/proof catch also retains bounded private stdout/stderr and exception details on failures. Logs are root0600 outside the rollback directory, and long inline proof code is represented by its hash/length. The failed R1 directory and local `../release/attempt-1` archive are preserved.

Exact final installer and payload checksums are in `package-manifest.json`. The rollback entry is `python3 /root/nexaflow-migration/deploy-navigation-ai-ui-r2-20261212.py --rollback`; it refuses foreign concurrent state rather than overwriting it. Later API/source changes require their own current-state review before rollback.

No production latency benchmark, message delivery or Meta Flow publication is claimed. The website-chat launcher belongs to a separate API release.
