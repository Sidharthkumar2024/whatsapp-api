# Reviewed Retention and Drip dispatch follow-up

Prepared locally only; no VPS, Docker, provider, environment, database or Git action was executed by this preparation. This artifact is separate from the urgent single-source Meta SDK web follow-up.

- Self-contained installer: `deploy-retention-drip-20261210.py` (73,753 bytes), SHA256 `ebd9e7dc7ca6e535567f75bddb704e8ff915a2aad49462e2bdfeb8d0fffca037`.
- Logical payload SHA256: `fe24ff0e93cba74d45a560d5f741f0d85d88c9d0aa5107b8dce6ba6b139e642f`.
- Runtime source: exactly three reviewed API files; two existing sources plus one new helper. Final Drip source is `430502d88d962809e0cb3eeca5836b6f3e9b74b43ad6d938b74c74bec198e7f2`.
- Guards: 310 source/build dependencies, all prior reviewed patch metadata and completed receipts, current release/IP, APK source and current environment fingerprint. The SDK receipt `/root/nexaflow-migration/meta-sdk-readiness-20261210/result.json` must already be deployed with the frozen SDK logical payload `05ab31a1e153dc149fc348ad29d3a211bfe73d3e9313d277afc660db2d269a1d`.

The installer builds the API image once under a unique payload-specific candidate name. A networkless read-only Node filesystem check verifies eight source hashes without importing the app or starting another worker. API and the existing single worker are then recreated from that same immutable image ID. Web, APK, environment and database are untouched. Exactly one Compose worker is required before and after application.

The previous running API and worker images are recorded independently. Existing `nexaflow-api:local` and `nexaflow-web:local` aliases are separately captured and preserved; neither must equal a current running image. Source-only rollback data and exact original manifest are stored privately under `/root/nexaflow-migration/retention-drip-20261210`. Partial startup rollback pins each service to its own original image and recognizes an original container left stopped or removed during this install. Unknown concurrent source, manifest, environment, image-tag or container identity changes refuse overwrite.

A successful result is `/root/nexaflow-migration/retention-drip-20261210/result.json`, status `deployed`, exact logical payload hash, current `api` and `worker` identities, `originalApi`, `originalWorker`, `unchangedWeb`, `configuredEnvironmentUnchanged: true`, eight `runtimeProofFiles`, `singleWorker: true` and verification time. Source metadata is added only as `automationDispatchGuardPatch` while preserving all prior patches.

Local validation: 20 disposable mocked deployment cases passed, including success and idempotency with distinct old aliases/images, receipt/config/source/dependency guards, built-source proof failure, source/manifest rollback, API/worker partial startup recovery and foreign-change refusal. These tests use no real Docker, VPS or provider calls. Source correctness was reviewed separately: 50 focused API tests, API typecheck and scoped lint passed. Real dispatch/provider delivery has not been exercised by this installer preparation.
