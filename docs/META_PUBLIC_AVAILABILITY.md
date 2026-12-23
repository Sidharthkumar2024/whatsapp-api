# Public Meta connection availability

This is a presentation rollout control for the WhatsApp-first release. It does not query Meta's approval state, grant permission, remove App Review requests, bypass API authorization or fix Facebook's Feature unavailable response. Existing server checks remain authoritative.

Set each workflow independently at the **web build and web runtime**:

| Variable | Explicit `false` behavior |
| --- | --- |
| `NEXT_PUBLIC_META_WHATSAPP_SIGNUP_PUBLIC_ENABLED` | Primary and extra-number public Embedded Signup controls show Coming soon / Meta approval pending and do not load or launch the signup SDK. |
| `NEXT_PUBLIC_META_SOCIAL_PUBLIC_ENABLED` | Facebook/Instagram publishing Connect controls are disabled. Their promotional channel names, social/Ads crossover story, social feature links, marquee items and FAQ claims are omitted from the public homepage. IG/Messenger cards are omitted from the shared public channel capabilities component. |
| `NEXT_PUBLIC_META_ADS_PUBLIC_ENABLED` | Public Meta Ads OAuth Continue is disabled; Ads promotion, channel/orbit item and marquee copy are omitted from the homepage. |

Only explicit `false` pauses a workflow; unset or empty values preserve previous deployment behavior. `true` means the deployment has chosen to display the entry control. It does **not** establish provider approval or successful account consent. Do not infer readiness from saved app credentials.

The normal VPS Compose file forwards these values into the web Docker build and the running web container. Next.js freezes `NEXT_PUBLIC_*` values in browser bundles during its build. Changing only container environment cannot update an already-built browser bundle. A reviewed web rebuild and a matching runtime configuration are required. Custom guarded installers must forward all three build arguments too.

## Preserved behavior

- Existing saved accounts, manual credential setup, Inbox history, messaging and chatbot dispatch are unchanged.
- The extra-number chooser remains openable so operators can reach manual setup. Its automatic Meta action is disabled when the WhatsApp signup flag is false.
- Already-issued, actor-bound publishing asset selection remains readable and can complete through the existing API checks. A paused new Connect action does not cancel a saved connection.
- Deferred Instagram chatbot/comment and Meta Ads/WhatsApp Ads customer navigation links are hidden. The general Social workspace and independent YouTube/LinkedIn tools remain available.
- Inbox hides deferred IG/Messenger discovery choices without changing history or sending access; an already-selected historical channel remains in the chooser. Existing saved accounts remain reviewable in Connected channels.
- Super Admin app credential settings, API permission checks, tenant/number limits, provider token validation and approval requirements remain unchanged.
- The pending Social setting does not disable LinkedIn/YouTube modules or call the global channel-off switch.
- Homepage copy and navigation are projected without deleting feature definitions or routes. The legal footer's existing Meta trademark attribution is not a product capability claim.

## Verification and release boundary

`node --test scripts/tests/meta-public-availability.test.mjs` mounts the real changed React controls with test-only application/provider edges. It checks disabled entry controls, absence of new SDK/start requests, legacy behavior, manual access, existing asset selection, independent workflow flags, customer navigation/discovery, saved account/history access and WhatsApp-first rendered homepage copy.

These are local, network-free checks. They are not a production browser acceptance, a Meta approval, a real Facebook/Instagram/Ads API test or a working Chrome connection proof. No build, deployment, production configuration change or Meta permission mutation is performed by this patch.

Before release, independently review the exact patch, verify all three values in the actual web build and runtime, inspect the resulting public homepage and customer controls, and retest the existing authorized WhatsApp conversation. Do not change the default mobile APK as part of this rollout.

To restore the previous presentation, unset the relevant false value and rebuild web, or roll back the exact prior web image/configuration. No data migration or API/worker change is required.
