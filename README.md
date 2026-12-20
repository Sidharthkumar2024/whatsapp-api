# WhatsApp worldwide reach

Web-only incremental release for 42fe4dcf477fa6264994509f90d773d6828fda99. Use scripts/stage-reach.py with the new commit and scripts/seats-compose.sh from the new release directory. Build and replace only web. Keep the existing API and worker images. Verify both counters and reduced motion on the public page. The following notes refer to the previous release and its own manifest.

# WhatsApp workspace navigation, product stories and seat catalog

Incremental source overlay for 8ec5cad5e24fc47a06aed6068b0c4a1b8af213ef. Do not merge this sparse tree into main. Stage from a dedicated nx-<short-sha> directory with scripts/stage-seats.py and the full commit. It checks tour-files.json against the running source before copying. Use scripts/seats-compose.sh for the existing production project. Build the API and web, verify the production migration list and run only the additive PRO_PLUS migration, then deploy API, worker and web with the current production settings. Verify readiness and the selector header before publishing.

Run node --import tsx apps/api/src/scripts/publish-seat-plans.ts --dry-run in the API container. Review source, annual terms and hash. Use --apply --expected-proposal-sha256 HASH. This adds rows and audit records atomically. Historical subscription and checkout IDs remain unchanged. After publishing, keep a catalog-aware API and worker for any rollback. Never downgrade the schema or overwrite historical plans.

Personal menu preferences are scoped to browser, tenant, user and role. The shared frame retains group state on same-origin navigation. The server still authorizes each request. Hindi demos are illustrative. The renderer uses the original poster artwork, Pillow, imageio-ffmpeg and macOS speech.
