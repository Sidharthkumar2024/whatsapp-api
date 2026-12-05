# New VPS deployment and Nexadly website migration — 5 December 2026

The user authorized deployment to the new VPS, migration of the corporate
website from the old VPS, and necessary Cloudflare changes. This supersedes
the earlier preparation-only hold. It does not authorize cancelling the old
hosting subscription, deleting its data or changing unrelated projects.
Avoid duplicate archives and caches: one immutable source archive, necessary
verified backup and direct/delta state transfer; no npm/Gradle/Docker caches
from the old host are part of the migration.

| Role | User-confirmed IPv4 |
|---|---|
| New Nexa Flow VPS | `129.121.186.160` |
| Old Nexadly VPS | `129.121.171.118` |

The hosting console identifies the new machine as Enhanced VPS NVMe 8,
`nexadly.whatsapp`, Ubuntu 26.04 and 200 GB disk. External checks found SSH
reachable and HTTP/HTTPS not yet listening. Console authentication and host
fingerprints must be verified before SSH automation or changes. The local SSH
agent has no identity; the browser terminal's shell output has not yet been
verified. No server or DNS mutation has occurred in this migration stage.

## Current topology, checked live

Apex, `www`, `whatsapp`, `api`, `login`, `signup`, `inbox` and `partner` currently
resolve to the old VPS. No AAAA response was observed for those names. The
corporate website responds through Caddy; `www` redirects to apex. Its inspected
contact form uses `mailto:hello@nexadly.com`. Static client inspection does not
establish that the old host has no additional cron/timer/backend dependency.

Corporate source is separate from the Nexa Flow Git release. The current
Compose/Caddy contract mounts `/opt/nexadly/www` (or the existing configured
`NEXADLY_CORPORATE_PATH`) and serves its `current` directory. Copy the actual
old-host tree and the resolved symlink target, preserving the public content;
do not reconstruct the website from its public pages or replace it with the
Nexa Flow landing page.

## Preserve and inspect before transfer

- Existing private production configuration, tenant encryption key, JWT keys,
  provider integrations, session policy and module flags. Do not run fresh
  `init-env` against a migrated database or replace the encryption key.
- PostgreSQL data and migration ledger; Redis/BullMQ pending jobs, schedules,
  deduplication and state. Verify restore and record the final data cutoff.
- Actual media/private-video mounts, partner APK artifacts, Caddy TLS/data/
  downloads/config and any Android signer/master key if its runner exists.
- Corporate static tree/current target; relevant cron jobs, systemd services,
  timer definitions and Cloudflare tunnel configuration.
- Current Cloudflare DNS records/proxy/TTL, SaaS fallback/custom hostnames and
  tunnel Host preservation. `customers.nexadly.com` is proxied and its actual
  origin needs authenticated Cloudflare inspection.

Mail routing is a separate existing service. Preserve MX, SPF, DKIM, DMARC and
unrelated TXT records. The website migration does not require changing them.

## Exact source and migration acceptance

The accepted local build is `i525bEoExkYPu9elVf4Hd`. It passed 266 browser cases,
64 actual normal-login views, 5,695 broad API/helper cases (238 guarded skips),
30 isolated PostgreSQL marketing cases, and a real Website BullMQ flow. Android
has its separate 179-test signed preview artifact. See
[local acceptance](PRE_DEPLOY_COMPLETION_2026-12-05.md).

The reviewed worktree is not equal to branch HEAD. A plain `git archive HEAD`
would omit reviewed source and 17 new production migrations. Prepare an
alternate-index snapshot commit without modifying the user's index/branch,
then one `git archive` with embedded commit and SHA-256. Include the required
new public integration assets. Exclude dependencies, caches, outputs, local
environments, keys and test-result directories. Bind every included file to a
source manifest and verify `prepare-host.sh --dry-run` before transfer.

The 79 previously tracked production migrations match the baseline; 17 added
migrations make 96. Fresh migration and zero drift acceptance proves new schema
reconstruction only. Read the actual old ledger's checksums, failed/rolled-back
states and current schema. Rehearse the upgrade on a protected restored copy
before mutating the live migrated database. A historical db-push/legacy ledger
needs explicit reviewed adoption; do not mark unknown migrations applied.

## Execution order

1. Verify both authenticated hosts, fingerprints, OS, resources, installed
   services, mounts, production revision and actual migration history.
2. Prepare the exact immutable release once. Prepare the new host without
   starting production dispatch or changing live DNS.
3. Transfer the corporate tree and persistent files; restore a protected
   database copy and rehearse the upgrade/verification without provider effects.
4. For the final consistent sync, hold old application writers and workers;
   record the cutoff, produce one verified database backup and preserve queue
   state. Old and new workers must not dispatch against divergent state.
5. Restore final state, apply the reviewed additive upgrade, and verify the new
   origin, corporate assets, application login/API health, media and HTTPS.
6. Change only the reviewed web/API/domain records in Cloudflare, preserving
   mail and unrelated records. Verify actual resolution/HTTPS/tenant routing.
   Move the existing white-label tunnel/origin once, preserving Host handling.
7. Verify one active worker, harmless automation processing and user-facing
   login/inbox/corporate flows on the new origin. Keep provider-specific live
   acceptance distinct from HTTP health checks.
8. Retarget production CI with explicit new host and its independently verified
   host pin. Preserve the old VPS and a rollback route until acceptance; do not
   cancel hosting, delete volumes or wipe the old machine.

The deployment runner starts API and worker automatically. It must not be used
blindly during the rehearsal/final restore. Automatic CI must fail closed when
its target is absent so a later main release cannot silently revive the old
server.
