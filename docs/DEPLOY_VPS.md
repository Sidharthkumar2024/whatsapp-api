# Deploy NexaFlow on a dedicated VPS

Docker Compose runs the web app, API, worker, PostgreSQL, Redis and Caddy on one host. Caddy publishes ports 80 and 443. The API, database and Redis stay on the Docker network. The web image is built with the deployment's API URL so the browser reaches the correct host.

The 5 December preparation checks are complete for the recorded local scope.
The user subsequently authorized deployment and corporate website migration to
the new VPS. Follow [the migration record](VPS_MIGRATION_2026-12-05.md) for the
confirmed source/destination and data/cutover gates. Old root
`DEPLOYMENT_READINESS_FINAL.md` is a historical June record, not permission to
bootstrap its host/branch. Legacy PM2 deploy/redeploy commands are retired and
stop before any remote action. Diagnostic `scripts/vps-*` commands require an
explicit target/base URL; the Compose release
procedure below is the supported path. Preparation does not enable providers.

## Prepare the host and release

Use a supported Ubuntu or Debian systemd VPS with SSH access and a reviewed Git commit. Confirm the host fingerprint before the first connection. Allow the configured SSH port and inbound TCP 80 and 443 in the provider firewall. UDP 443 is optional for HTTP/3. The host installer uses Docker's signed apt repository. [Ubuntu installation](https://docs.docker.com/engine/install/ubuntu/) · [Debian installation](https://docs.docker.com/engine/install/debian/)

Stage the exact release from a clean checkout, a Git archive, or a self-contained Git bundle. A Git archive can carry a local commit without transferring Git history. On the reviewed checkout, run `git archive --format=tar.gz -o nexaflow-release.tar.gz HEAD`, calculate its SHA-256, and transfer it and `prepare-host.sh` over the verified SSH connection. The installer checks the embedded commit and checksum before installing or staging anything. Archive mode requires Python 3.

```bash
sudo bash prepare-host.sh --apply \
  --commit <full-release-commit> \
  --archive /root/nexaflow-release.tar.gz \
  --archive-sha256 <sha256>
```

For a checkout already on the server, pass `--checkout /path/to/clean-checkout` in place of the archive flags. The staged source lives at `/opt/nexaflow/releases/<full-release-commit>` and `/etc/nexaflow` is private to root. Use `--install-docker-only` to prepare the host before the release is available, or `--verify --commit <full-release-commit>` to check Docker and the staged release.

## Automatic GitHub deployments

The `Deploy Nexa Flow to VPS` workflow verifies pushes to `main` and deploys the exact commit to the explicitly configured production `VPS_HOST`.
A missing target fails before deployment credentials or SSH are used. It also supports a manual run from Actions; only `main` can deploy. Verification includes the API tests, fresh production migrations, schema drift, API types and the production Web build. A shared concurrency group lets an active deployment finish before the next one starts. The legacy `Deploy to Vercel and Docker` workflow keeps Vercel deployment manual, so a push cannot invoke that Vercel job.

Configure these secrets in the repository's `production` environment. `VPS_SSH_PRIVATE_KEY` holds the dedicated deployment private key whose public key is authorized for root on the VPS. `VPS_SSH_KNOWN_HOSTS` holds the trusted complete SSH host-key entry, verified through the hosting console. For a custom SSH port, the entry uses `[129.121.171.118]:PORT`. The environment variable `VPS_HOST` is required; `VPS_SSH_PORT` defaults to 22.
After the migration, configure the confirmed new target `129.121.186.160` and
its independently verified host pin. The checked-in pin for the old server is
used only when the operator explicitly selects that old host and port 22; it
is not trust evidence for the new VPS.

The SSH runner uploads a Git archive and verifies its commit and checksum with `prepare-host.sh`, then calls the existing release runner. The VPS must already have `/etc/nexaflow/production.env` and its existing database, media and queue state. Deployment uses that private configuration. Keep the encryption key with the database when moving hosts.

## Connect DNS

Point the intended web and API hostnames at the VPS public IP. Use an `A` record for IPv4 and an `AAAA` record only if IPv6 reaches this VPS. Check existing records at those exact names, including conflicting aliases and stale IPv6. For the initial direct Caddy setup in Cloudflare, use DNS only. Verify resolution before the HTTPS checks. [Caddy automatic HTTPS requirements](https://caddyserver.com/docs/automatic-https#overview)

Use `no-www` for a generic web/API pair. `legacy-www` also needs the `www` alias for the web host. The `nexadly` profile uses these records, all pointing to the dedicated Nexadly VPS:

| Record name in the `nexadly.com` zone | Service |
|---|---|
| `whatsapp` | Landing, Business, Super Admin, Partner and Agent workspace |
| `login` | Sign-in and password reset |
| `signup` | Signup and email verification |
| `inbox` | WhatsApp Inbox, including the Agent variant |
| `partner` | Partner workspace entry point |
| `api` | Express, realtime, provider callbacks and the browser session |
| `@` | Nexadly corporate static website |
| `www` | Redirect to the Nexadly corporate website |

The corporate website is mounted read-only from `${NEXADLY_CORPORATE_PATH:-/opt/nexadly/www}` and served from its `current` directory. Preserve those static files separately from the WhatsApp Git release when replacing the host. The Products navigation links to `https://whatsapp.nexadly.com/`. Existing deployments on `nextedly.com` can still use the `nextedly` split profile with their original hostnames.

## Initialize the stack

From the staged release on the VPS, generate a private environment file once. Replace `whatsapp.example.com` and `api.example.com` with the selected hostnames. For Nexadly, use `whatsapp.nexadly.com`, `api.nexadly.com` and `nexadly` as the profile.

```bash
cd /opt/nexaflow/releases/<full-release-commit>
sudo bash deploy/vps/deploy-release.sh init-env /etc/nexaflow/production.env \
  whatsapp.example.com api.example.com no-www
sudo bash deploy/vps/deploy-release.sh check /etc/nexaflow/production.env
sudo bash deploy/vps/deploy-release.sh deploy /etc/nexaflow/production.env
```

The environment file has mode `0600` and lives outside the Docker build context. Keep its secrets when upgrading. In particular, the tenant encryption key is needed to read stored provider credentials. The [environment example](../deploy/vps/.env.production.example) lists optional SMTP, Meta, Shopify, media and monitoring settings.

Deployment validates Caddy, builds the images, waits for PostgreSQL and Redis, takes a PostgreSQL backup and applies the production migrations. It then checks for schema drift before starting API and worker. On a fresh database the interactive prompt creates the first Super Admin and seeds the Free plan. Use the production owner's real email and a new password. The prompt hides the password and the initializer never prints it.

The deploy command finishes by checking HTTPS on the web entry point, API readiness, the public plan catalog and the relevant login, signup and inbox hosts. To repeat those checks, run:

```bash
sudo bash deploy/vps/deploy-release.sh verify /etc/nexaflow/production.env
```

Sign in as the new owner. Configure SMTP under Super Admin and verify signup and password recovery with a test mailbox. Confirm the worker consumes a harmless test job. When Google login is enabled, register `https://<api-host>/api/v1/auth/google/callback` in Google Cloud and use the configured login origin. Verify signed Meta webhook delivery with a test number when Meta setup resumes.

### Configure Meta Tech Provider onboarding

Follow [Tech Provider readiness](TECH_PROVIDER_READINESS.md) for the exact
Embedded Signup launch URL, signed callback, v4 configuration and webhook
subscriptions. The customer pays Meta directly for the verified primary
number. Apply the additive account-event migration before enabling the new
webhook handler; lifecycle warnings retain credentials and billing ownership.
Local configuration readiness is separate from Meta approval and live delivery.

### Optional YouTube replies and Telegram

Apply the reviewed production migrations listed in [Migrations](../MIGRATIONS.md)
before serving the new channel routes or workers. YouTube public replies remain
off unless `YOUTUBE_COMMENT_REPLIES_ENABLED=true`, the existing Social Scheduling
product is available to that workspace, the exact channel grants comment access
through OAuth, and an operator separately consents and enables saved rules.
Upload scheduling does not grant or enable comment replies. The local preview
currently lacks that product catalog entry and correctly refuses access; the
verification work did not seed a grant to bypass the product policy.

Live-stream chat replies are a separate opt-in:
`YOUTUBE_LIVE_CHAT_ENABLED=true`. Apply `20261205010000_youtube_live_chat`
before serving that worker. Both YouTube clients use
`YOUTUBE_OAUTH_CLIENT_ID`/`YOUTUBE_OAUTH_CLIENT_SECRET` and the callback
`https://<api-host>/api/v1/social/youtube/oauth/callback`; save this exact callback
in the provider console. Each owned channel needs the corresponding explicit
comment or live-chat consent; reconnecting does not enable rules. Approved
keyword replies require an owned active live room. They do not start streams.

Compose forwards these policy switches, the YouTube/LinkedIn OAuth clients,
`CAMPAIGN_RECURRENCE_ENABLED` and `META_NATIVE_GIF_ENABLED` to API and worker
together. Optional effect switches default false. Forwarding settings is not
proof of a grant or delivery. Validate configuration without starting services:
`node --test scripts/tests/deployment-config.test.mjs` uses synthetic values
and an explicit empty env file, renders Compose configuration only, and never
contacts a host/provider. Never paste `docker compose config` output containing
real production secrets into tickets or logs.

API and worker mount the same `media_data` volume at `/tmp/nexaflow-media`.
Scheduled YouTube/LinkedIn posts must read the private media the API accepted;
flow workers can also persist generated media. Separate empty container-local
directories cannot serve that workflow. Preserve this named volume across
releases and rollbacks; an HTTP API readiness response alone does not prove
that the worker can access uploaded files or consume jobs.

Telegram has no implicit legacy enablement. Its platform channel switch and
workspace plan/channel entitlement must both be explicitly enabled. Configure a
public HTTPS `API_URL` before installing a verified bot's webhook. Setup, an
observed private-chat destination and a saved AI/flow binding are separate
actions. Initial transport supports private plain text and application-managed
scheduling; groups, media and delivery/read receipts are not advertised. Review
[backend acceptance](TELEGRAM_ACCEPTANCE_2026-12-04.md) and
[UI acceptance](TELEGRAM_UI_ACCEPTANCE_2026-12-04.md). Local fixtures and migration
rehearsals do not verify a real bot, webhook or provider send. Disabling a
channel leaves authorized local cancellation/disconnection available without
pretending remote webhook cleanup was confirmed.

### Enable Google signup

Set up a Google OAuth Web application in the Nexadly-owned Google Cloud project. Register `https://api.nexadly.com/api/v1/auth/google/callback` as the production redirect URI. Add the client ID and secret in Super Admin → Google Sign-In and enable the configuration. Test a linked account on the canonical Login host. [Google OpenID Connect setup](https://developers.google.com/identity/openid-connect/openid-connect)

On staging, set `GOOGLE_SIGNUP_ENABLED=true` in the API environment and recreate the API. Open Create an account, choose Google, complete the company name and check that the workspace opens with Free Forever. Try a paid plan from Pricing and confirm it remains an upgrade request. Verify that an existing account must use its sign-in or linking flow. Use an authoritative Google mailbox for this check. [Google email verification](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token)

Set `GOOGLE_SIGNUP_ENABLED=false` and recreate the API to roll back new Google registration. Workspaces created with Google can still sign in while Google login stays enabled. Keep the API release that protects their Google connection until they set a local password through Forgot password.

### Enable browser passkeys

Verify that `20261111000000_user_passkeys`, `20261113080000_passkeys` and `20261113180000_merge_legacy_passkeys` are applied before setting `PASSKEYS_ENABLED=true` and recreating the API. The merge carries legacy credentials into the workspace-scoped table and removes the obsolete table. Take a verified backup before upgrading. If rolling back to a release that still reads the obsolete table, keep passkeys disabled until returning to a compatible release. The Nexadly split deployment uses `nexadly.com` as the relying party ID for both the workspace and Login. The API verifies the exact workspace origin for management and the exact Login origin for sign-in. On a supported browser, the Account owner tab shows **Sign in with a passkey** when the availability endpoint enables the current Login origin.

On HTTPS staging, sign in as an active direct Business Admin with an account password. Open **Security → Passkeys** and enroll a device. Sign out and verify the passkey opens the same workspace from Login. Repeat with email or authenticator two-factor enabled and verify the account still asks for its code. Verify a removed key can no longer sign in. Password sign-in and account recovery remain available.

Set `PASSKEYS_ENABLED=false` and recreate the API to suspend passkey sign-in and management. Existing credential records are kept for reactivation. [WebAuthn server verification](https://simplewebauthn.dev/docs/packages/server)

### Enable browser notifications

In the staging API environment, set `FIREBASE_SERVICE_ACCOUNT_JSON` to the service account JSON, `FIREBASE_WEB_CONFIG_JSON` to the web app's `apiKey`, `projectId`, `messagingSenderId`, and `appId`, and `FIREBASE_WEB_VAPID_KEY` to the public web push key. Use one Firebase project for all three. Put the JSON on single lines in the private environment file. The API supplies only the web app settings and public key to the browser. Recreate the API container after changing these values. [Firebase Web setup](https://firebase.google.com/docs/cloud-messaging/web/get-started)

On HTTPS staging, sign in to a test account, open Notifications, and enable notifications on this device. Send an inbound WhatsApp message to the approved test number and check that a generic notification appears on the opted-in browser. Click it to open Inbox. Turn browser notifications off and repeat the inbound check. On split hosts, sign out from Inbox and verify that the ended session stops receiving alerts and another signed-in device still receives them. The browser asks for opt-in again after a new sign-in. [Firebase Web receive behavior](https://firebase.google.com/docs/cloud-messaging/web/receive-messages)

Apply the additive browser session migration before starting the API. Existing device rows remain available to the previous schema. Keep Firebase push disabled if rolling back to an API release that predates browser session enforcement.

### Connect white-label customer domains

Point `WHITELABEL_CUSTOMER_CNAME_TARGET` at the Cloudflare for SaaS fallback target that serves the web app. Set `CLOUDFLARE_ZONE_ID` and the zone-scoped custom-hostname token in the API and worker environment. Keep the customer hostname in the HTTP Host header at the web app. Configure the Cloudflare-to-origin route and TLS for that origin before inviting customers. Existing domain records keep their saved target. [Cloudflare fallback setup](https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/start/getting-started/) · [Host and SNI behavior](https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/reference/connection-details/)

Partner Owners enter the hostname in White-label Setup. The portal gives them a CNAME and ownership TXT to add at their DNS provider. With a connected Cloudflare zone and automation enabled, they can add the records from the same form. Pending DNS and TLS are checked automatically. Before opening access, verify that a test hostname shows the correct brand, the partner's customer can sign in, and credentials from a different workspace are refused. Confirm a partner fee or customer renewal through the existing billing flows.

### Enable automatic White-label Android builds

The APK is a separate ₹35,000 platform SwiftUPI purchase. A partner owner needs an active paid White-label term, a verified customer hostname and an enabled, verified partner SMTP connection. The signed payment and build request are recorded together. Temporary failures retry the same order. The partner receives a portal notification when the artifact is published.

Deploy the API, worker and Tunnel configuration together. The API reads APKs from the shared `partner_apk_data` volume and the worker writes to it. The private Tunnel exposes `/app/android` and `/app/android.apk` only through the verified branded hostname. Keep the artifact volume in the release backup policy.

Provision the Android runner on a non-public Linux AMD64 build network. The optional `docker-compose.partner-android.yml` supplement builds the SDK image and attaches the runner to the Compose network. Use a persistent restricted signing volume and stable signer master key. Back up the signer volume and master key independently of the release archives. [Android app signing](https://developer.android.com/studio/publish/app-signing)

Configure `PARTNER_ANDROID_RUNNER_URL` and a private `PARTNER_ANDROID_RUNNER_TOKEN` in the API and worker. On the runner, configure the same token and `PARTNER_ANDROID_SIGNER_MASTER_KEY`, a persistent 32-byte hexadecimal key. The runner validates the release package, version, signer and checksum before returning the APK.

In the API and worker, set `PARTNER_ANDROID_FCM_PROVISIONER_JSON` to a server-side service account restricted to Android app management in the Firebase project used by `FIREBASE_SERVICE_ACCOUNT_JSON`. The runner receives the generated Android client config for the exact package. Verify provider permissions and capacity for adding apps before opening checkout. [Firebase Management API](https://firebase.google.com/docs/reference/firebase-management/rest/v1beta1/projects.androidApps)

Keep `PARTNER_ANDROID_BUILD_ENABLED=false` until the private runner readiness check, a test signed build and a branded HTTPS download work. Enable it in the API and worker together. Verify device login, WhatsApp push and SMTP from a paid test workspace before opening access to partners.

### Publish the customer plans

Fresh installations can publish missing Free, Solo, Growth and Pro rows through the guarded launch publisher below. It only changes recognized, unreferenced launch rows. Existing subscriptions, customer checkouts and partner retail references prevent in-place term changes; do not remove those guards.

```bash
sudo docker compose --project-name nexaflow --env-file /etc/nexaflow/production.env \
  -f deploy/vps/docker-compose.prod.yml exec -T api \
  node --import tsx apps/api/src/scripts/initialize-production.ts --publish-customer-plans
```

For an existing annual catalog, use the separate versioned publisher. It retains the original plan IDs, paid subscriptions, invoices, pending payment links and partner retail prices. It creates three new plan revisions with the same limits and entitlements and new annual amounts: Solo ₹4,999 with one connected number, Growth ₹6,999 with five, and Pro ₹8,499 with ten. Free remains unchanged. The configured checkout tax rate and Meta/provider billing rules are unchanged.

First deploy and verify the **selector-capable API**. `GET /api/v1/pricing/plans` must return `X-NexaFlow-Catalog-Selector: customer-annual-2026-12-13`. Keep that tested API image as the financial-safe rollback target. Once revised rows exist, a pre-selector API image would expose old and new offers together and must not be restored. Later application rollbacks must retain selector support and the saved revisions.

Run the read-only proposal in the deployed API container:

```bash
sudo docker compose --project-name nexaflow --env-file /etc/nexaflow/production.env \
  -f deploy/vps/docker-compose.prod.yml exec -T api \
  node --import tsx apps/api/src/scripts/reprice-customer-plans.ts --dry-run
```

Review every source plan and proposed clone, including the previous prices, IDs, connected-number limits, features and references. The proposal refuses ambiguous, customized, partial or conflicting catalogs. Its SHA-256 binds the exact commercial terms and update timestamps; reference counts are read-only observations. Apply only that reviewed proposal hash:

```bash
sudo docker compose --project-name nexaflow --env-file /etc/nexaflow/production.env \
  -f deploy/vps/docker-compose.prod.yml exec -T api \
  node --import tsx apps/api/src/scripts/reprice-customer-plans.ts \
  --apply --expected-proposal-sha256 <reviewed-64-character-hash>
```

Apply requires the production/external-schema environment and a verified active platform owner for its audit. It rechecks the live API capability, locks the catalog and validates the proposal in a serializable transaction. A changed proposal stops publication. All three revisions and their audit entries commit together; an exact rerun is a no-op. No schema migration is involved in repricing.

After publication, compare Public Pricing, Business Billing and a new direct checkout: they must select only the revised annual offers. A retired plan ID must be rejected for a new purchase. An existing paid subscription must still display its saved original amount, and an already-created pending checkout must retain its original payment snapshot. An active historical Plan ID cannot self-serve an early same-tier renewal onto the revised ID; use Support until the paid period expires. This release does not widen renewal settlement rules. Partner-owned custom retail catalogs stay separate. Do not cancel those pending checkouts or delete referenced historical plans to change the advertised price.

Hosted checkout remains subject to configured production Razorpay credentials, a verified signed `payment_link.paid` webhook and the approved `CUSTOMER_PLAN_CHECKOUT_TAX_BPS` rate. A fresh public signup creates a Free workspace; a paid Pricing selection remains upgrade intent until the authorized Billing flow activates it. The Monthly view only shows configured monthly offers. Eligible WhatsApp usage is billed separately by Meta.

Keep `WHATSAPP_TEMPLATE_PLATFORM_FEE_ENABLED=false` on the VPS until the Meta callback and INR settlement are accepted. The option records an 8-paise platform fee assessment once per eligible delivered template on a verified primary number. Billing displays assessed and settled totals separately. Recording a delivery does not debit the wallet. Leave the same setting on both the API and worker so campaign sends and webhook processing agree.

### Enable recurring broadcasts

Deploy the web, API and every campaign worker from a release that understands recurring broadcasts before setting `CAMPAIGN_RECURRENCE_ENABLED=true` in the VPS environment file. Recreate the API after editing the environment and verify that an authorized test workspace can open Campaigns → New broadcast → Schedule → Repeat. Test delivery with an approved Meta test number and opted-in recipients before opening the feature to customers.

Setting the flag to false blocks creation of new recurring broadcasts. Previously scheduled runs continue. Before rolling back to a worker or API from before recurrence support, disable creation, stop every pending series, and wait for already claimed runs to finish. Confirm no recurring run remains scheduled or running. Older workers cannot apply the recurring send window or series controls.

## Upgrades and recovery

### Persist WhatsApp attachments

The API downloads inbound attachments with the receiving number’s Meta credentials. Inbox and automation uploads also write to the API media directory. The production Compose file mounts that directory as `media_data` at `/tmp/nexaflow-media`. PostgreSQL retains the attachment reference. Back up both the PostgreSQL data and the media volume. Existing links under `/api/v1/media/file/` grant access to anyone holding the exact link, so treat them as confidential. The S3/R2 settings in this file serve a different upload workflow.

For the first upgrade from container-local media, hold inbound webhooks and media uploads during the cutover. The deploy command checks for files on an older unmounted API container and stops before replacing it if they exist. Run the following as root from the staged release if the guard reports existing files. Keep the archive private and retain it for recovery.

```bash
compose=(docker compose --project-name nexaflow --env-file /etc/nexaflow/production.env \
  -f deploy/vps/docker-compose.prod.yml)
old_api=$("${compose[@]}" ps --all --quiet api)
docker stop "$old_api"
umask 077
archive=$(mktemp /etc/nexaflow/legacy-media.XXXXXX)
docker cp "$old_api:/tmp/nexaflow-media/." - > "$archive"
tar -tf "$archive" > /dev/null
"${compose[@]}" run --rm --no-deps -T --entrypoint sh api \
  -ec 'tar -xf - -C /tmp/nexaflow-media' < "$archive"
```

Verify that a saved attachment exists and is readable in the mounted volume. Then remove the stopped old API container and repeat the deploy command before resuming traffic. If the old API has no media directory or files, skip the archive step after inspecting the stopped container. Keep the volume across deployments and rollbacks.

### Backups and recovery

Stage the next reviewed release and run its deploy command with the same environment file and Compose project name. The release runner uses [the production migration history](../MIGRATIONS.md). An existing database without that baseline needs a reviewed adoption step. Keep the previous release and preserve PostgreSQL, Redis and Caddy volumes.

The deployment stores a verified PostgreSQL archive in a private directory next to the environment file. For a live service, back up PostgreSQL and the environment file separately to private off-host storage and rehearse a restore on a separate instance. Keep the encryption key with the recovery materials.

Use Compose logs and status from the selected release and project:

```bash
sudo docker compose --project-name nexaflow --env-file /etc/nexaflow/production.env \
  -f deploy/vps/docker-compose.prod.yml ps
sudo docker compose --project-name nexaflow --env-file /etc/nexaflow/production.env \
  -f deploy/vps/docker-compose.prod.yml logs --tail 100 api worker caddy
```

If the HTTPS checks fail, check the selected DNS records, provider firewall and Caddy's certificate log. If the browser reaches the wrong API host, check `DOMAIN_API` and rebuild the web image through the release runner. The legacy bootstrap and PM2 scripts describe earlier deployments and are outside this procedure.
