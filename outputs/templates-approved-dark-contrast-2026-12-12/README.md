# Reviewed Approved-template contrast source

This source-only artifact fixes one Approved-style line in `apps/web/app/templates/page.tsx`. A sidebar CSS hex-class wildcard incorrectly muted the saved list's content-aside badge. The same intended light RGB is expressed without matching that wildcard; dark mode uses emerald-200. List and details share StatusPill. Other statuses, labels, font, size, background, selection, permissions and behavior remain.

Exact before/after snapshots and patch reconstruction, changed-file lint and independent source/visual review passed. The faithful isolated .nx-console/main.ag-content/ASIDE preview reproduces root's actual old gray colors and verifies corrected green/mint. The source review receipt records all four light/dark list/detail variants; no application build or new provider call was performed for this evidence.

This publication does **not** deploy the style, contain an approved deployment installer or establish actual post-deployment browser acceptance. Root owns a separate guarded successor and must bind the exact source preimage to the latest production manifest and verify real Templates in both modes. See UI_ACCEPTANCE.md. The earlier candidate that omitted ASIDE is superseded and excluded.

The artifact branch's older base is not a complete buildable production snapshot. Do not deploy the branch as a whole or apply the patch to a different preimage. No main merge, unrelated source, raw environment, credential, cache, dependency tree or authenticated screenshot is included. The preceding WhatsApp deployment remains separate evidence.
