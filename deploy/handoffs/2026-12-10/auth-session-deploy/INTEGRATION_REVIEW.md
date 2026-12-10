# Separate web auth rollout proposal

**Root approval pending. No auth installer has been packed, pushed or executed.**

Runtime selection: `apps/web/src/lib/api.ts` only.

| Revision | SHA256 |
|---|---|
| Exact production preimage | `8ed76d422faedea93147c76a1edc6b388415af5fbcf6a385dd47360404f08849` |
| Independently reviewed after source | `0f9062c4acab94bf6c67033084edea62f753c1216e5891435f30c16473d16012` |

The owner reports 69 auth unit cases, 15 production-mode browser cases, the full web production build and web types passed. Independent source review and the three real two-tab synthetic browser cases approve this exact runtime hash. This rollout does not claim to explain canonical-domain production logout; the canonical cookie branch remains unchanged. Browsers without Web Locks keep the fallback path.

The installer requires the actual successful combined-release receipt and its baseline. It preserves the exact API and worker container identities/configuration, environment, local image tags, all eight combined after-source hashes, and 319 unchanged dependency facts. Root reported the combined release success; the installer independently checks its actual server receipt before any write.

Only web is built, started or restored. New web labels bind the selected auth source and guarded context; the old combined labels and image identity prove the rollback baseline. Source/manifest modes and owners are preserved. Nineteen local real-guard/rollback scenarios and eight mocked combined/auth provenance checks pass. No Docker/server commands ran in these checks.

No source runtime files were changed in preparing this package. Root must review the proposal and the exact bound packaging code before creating a separate approval artifact.
