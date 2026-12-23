# New VPS deployment and Nexadly migration — 5 December 2026

The main production deployment is live. Nexadly corporate website and Nexa Flow
now run on the new VPS. Cloudflare web DNS was changed and checked through
Google DNS-over-HTTPS and public HTTPS requests. This report distinguishes
that deployment from provider delivery and authenticated-login acceptance.

## Servers and release

| Role | Address | State |
|---|---|---|
| New production VPS | `129.121.186.160` | API, web, Postgres, Redis, one worker, Caddy and white-label tunnel running |
| Previous VPS | `129.121.171.118` | Preserved; API, worker, Redis and old tunnel stopped; Caddy forwards cached web traffic to the new VPS |

The new host was verified in the authenticated Bluehost console and through
strict SSH host-key checking: Ubuntu 26.04.1, 4 CPUs, 7.7 GiB RAM, 193 GB root
disk. Official Ubuntu Git/rsync and official Docker Engine/Compose were installed.
No unrelated VPS was changed and the previous hosting subscription was not cancelled.

Final source: `76891c3cf2359679c8bb612d543284f7507f9c25`, staged at
`/opt/nexaflow/releases/76891c3cf2359679c8bb612d543284f7507f9c25`, with
`/opt/nexaflow/current` pointing there. All 2,582 manifest-listed files were
verified by SHA-256. The original accepted application source is preserved;
the final snapshot adds the runtime packaging fix and Android download route.
The user's working branch and normal index were not changed. The snapshot
branch is local; GitHub main was not updated.

The one source archive was replaced with the final snapshot, rather than keeping
duplicate archives. Its SHA-256 is
`ad021e4ca6522210e57267572d6dc97dff8ddd78a2bb29583ce2557221559acc`.

## Preserved data and cutover

Final source-data cutoff: **5 December 2026, 17:16:37 IST**
(`2026-12-05 11:46:37 UTC`). Old writers and worker were stopped before the
final Postgres dump and Redis AOF/RDB transfer. Only the new worker was then started.

The original production ledger contained 72 successful migrations. Their checksums
matched the reviewed source. A protected restored copy applied the 24 pending
migrations to reach 96, with no Prisma schema difference. The same upgrade then
passed on the final restored production database. The rehearsal database was removed.

The copied database retained 2 tenants, 2 users, 0 contacts and 0 messages at
cutover. A private digest comparison verified all original User records,
including authentication fields, were identical after migration. Passwords
were not reset or extracted. Existing encryption/JWT keys and SMTP/provider
settings were preserved; fresh encryption keys were not generated.

Persistent files preserved: the 13 MB corporate website with its current symlink,
updater script and systemd timer; media and partner APK volumes; Caddy certificates,
configuration and 522 MB of existing downloads; Redis state; white-label tunnel
configuration/token. Existing download checksums were verified, including a
resumed partial APK transfer. No old dependencies or build caches were migrated.

The corporate updater timer is active on the new server and stopped on the old.
The old Caddy configuration has a private rollback copy at
`/etc/nexaflow/Caddyfile.before-new-vps`. The old edge forwards the eight canonical
web hosts to the new HTTPS origin with certificate validation and Host preservation.

Do not roll DNS back to the old database after new production writes without
first reconciling the new data. Preserve the old VPS until acceptance.

## DNS and runtime verification

Cloudflare A records for apex, www, whatsapp, api, login, signup, inbox and partner
now point to `129.121.186.160`; existing proxy/TTL settings were retained.
The active customers fallback remains routed through the existing Cloudflare
Tunnel. Its new connector registered four connections and received the original
`http://caddy:8080` ingress configuration. The old connector is stopped.

Public HTTPS checks passed for corporate home/contact/sitemap, app home, login,
signup, inbox, API readiness, Learn Hub and developer docs. www redirects to apex;
partner login redirects as configured. API readiness confirms Postgres and Redis.
One worker is active on the new host. Media write access was checked. The final
web BUILD_ID is `dRXgYY2JZ97gbnGX406eP`.

Actual Docker startup caught a missing shared-workspace Zod dependency. The API
Dockerfile now copies that workspace's production dependencies and checks the
shared import with the same tsx loader used by the runtime. The rebuilt image
passed API startup/readiness. Ten deployment configuration checks passed.

The signed Android preview 0.2.6 (version code 7) is available at:
https://whatsapp.nexadly.com/downloads/Nexa-Flow-Preview-0.2.6.apk
Its 103,398,449-byte file was checked on the server against SHA-256
`d62c4aba0df4f742ef7dc838812a610fb95c9d13c3de339a94a401f6b85fb024`;
the public route returns HTTP 200 with APK content type and correct length.
Physical-device, push and call-audio acceptance remain outstanding.

Unused new-host build cache was cleared (7.539 GB reclaimed). No persistent
volume or old-server data was pruned. Final observed new-host usage was 3.9 GB,
with 189 GB available and zero Docker build cache.

## Incoming Google mail

Correct account: hello@nexadly.com. Google Admin showed an active user, an assigned
Business Starter license and Gmail ON for everyone. The user's earlier test mail
had bounced at Hostinger because that recipient did not exist there. DNS had
preferred Hostinger ahead of Google.

The existing Google MX was changed from priority 10 to priority 1. Google and
Cloudflare DNS-over-HTTPS both confirmed `1 smtp.google.com`. Existing Hostinger
fallback records, SPF, DKIM and DMARC were retained. Local UDP DNS queries continued
to show an older answer during checking, so the fresh encrypted DNS checks were used.
No new test email was sent, and new inbox delivery is not yet verified. A Gmail
domain-activation screen and subscription billing were not separately verified.

The app's saved platform SMTP settings were preserved and successfully authenticated
with the provider using a connection-only verify; no message was sent. Email marketing
readiness is configured for both migrated tenants. This does not prove email delivery.

## Remaining acceptance and access

- A real authenticated login after cutover was not performed; login-page HTTPS and
  preservation of existing User authentication fields were verified.
- SMS settings on both migrated tenants are disabled and have no gateway keys.
  SMS delivery needs the provider configuration. Instagram/YouTube provider tests
  and the specified external test accounts/channel remain outstanding.
- The currently deployed optional YouTube replies/live-chat flags remain off until
  matching OAuth configuration and explicit saved channel/rule activation are ready.
- GitHub production environment target/SSH credentials were not retargeted: no
  authenticated CLI credential or connector administration capability was available.
  Local source requires an explicit target, but GitHub main was not updated.
- The temporary migration key is IP-restricted and expires on 6 December at
  09:05 UTC. Its exact tagged entry is removed from both servers at handoff;
  other authorized keys and root passwords are preserved. See the private receipt
  for actual cleanup confirmation.

Live SMS/email receipt, social delivery and physical Android acceptance must not
be described as complete from HTTP health checks. See the private output receipts
for release, DNS, access cleanup and source verification evidence.

Temporary migration-key cleanup completed on both VPSs, preserving all other
authorized keys. Private cleanup receipts and the final verification record are
stored under `outputs/vps-migration-2026-12-05/`. App SMTP authenticated successfully
without sending a message. The historical Gmail bounce explicitly identified
Hostinger as the rejecting mail server.

## APK landing page correction — 6 December 2026

The new APK had been uploaded while the public download label/link still used
0.2.4. The shared portal download constants now use Preview 0.2.6 and
`Nexa-Flow-Preview-0.2.6.apk`. The web-only image rebuilt successfully and its
container restarted. Public HTML confirms the new label/link and no 0.2.4;
the APK responds HTTP 200 with 103,398,449 bytes. The production source
manifest records this bounded runtime patch. The prior web image tag
`nexaflow-web:before-apk026` and original portalLinks file are retained for
rollback. A repeated command stopped at the old-source hash guard after the
first successful build; it made no second change. GitHub branch
`codex/android-preview-026-links` and draft pull request 10 contain the bounded
fix; the complete production source snapshot has not yet been pushed.
