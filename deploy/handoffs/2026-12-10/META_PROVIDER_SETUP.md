# Meta provider and YouTube setup — 10 December 2026

## Verified production deployments

Target: `129.121.186.160`, current release `76891c3cf2359679c8bb612d543284f7507f9c25`.

1. Eight-file policy patch completed with `POLICY_WEB_DEPLOYED_AND_HEALTHY`. All four routes passed container content checks and external HTTPS HTTP 200 checks, including the registered office and `hello@nexadly.com`.
2. Eight-file Meta Connect patch completed with `META_CONNECT_API_WEB_DEPLOYED_AND_HEALTHY`. API/web healthy, authentication guard passes, policies preserved, worker unchanged.
3. Six-file YouTube OAuth security patch completed with `YOUTUBE_OAUTH_API_WEB_DEPLOYED_AND_HEALTHY`. Both OAuth route authentication guards pass, API/web healthy, policy content preserved, worker unchanged.

No database, APK or environment changes occurred in these source deployments. Small root-only rollback snapshots and existing images were retained. Temporary local delivery URL files were removed after use. Deployment packages are on the private `codex/meta-provider-delivery-20261210` branch of `Sidharthkumar2024/whatsapp-api`, with the executed configuration installer recorded at `ea0d79a63fdb59516532ba0e8275fa7bc71e6038`. This branch is a bounded handoff, not a replacement full application tree; main was not changed.

## Meta saved state

- App: Nexadly Technologies, app ID `1881606356200723`. Business verification approved; app remains unpublished and review remains unsubmitted.
- Embedded Signup: Nexa Flow WhatsApp Direct, configuration `1170633958663948`; Cloud API, Marketing Messages and Click-to-WhatsApp Ads. Customer pays Meta using their own payment method. No Nexadly shared credit line configured.
- Super Admin app/config IDs and encrypted App Secret saved; saved-app Graph API validation succeeded.
- Official icon, Nexadly app domain, privacy/terms/data-deletion instructions URLs and website saved.
- Facebook Login for Business: HTTPS and strict redirects on. JavaScript SDK allowed only for `https://whatsapp.nexadly.com/`; publishing/Ads callbacks and canonical WhatsApp launch routes saved.
- Instagram messaging/content, Facebook Page management and Messenger use cases added. Implemented publishing/comment/messaging permissions are ready for testing. `pages_manage_ads` was missing from app permissions despite appearing in the saved signup config; adding it removed the restricted-permissions banner. Standard access is still limited to app-role users.
- Required external customer access, truthful API tests, feature recordings, reviewer instructions and final submission remain outstanding. Do not equate added permissions with approval.

## YouTube saved state and next step

- Confirmed `nexadly@gmail.com` and existing Nexa Flow Cloud project `nexa-flow-514316`.
- Saved homepage/privacy/terms branding. OAuth remains External Testing.
- Created separate `Nexa Flow YouTube` web OAuth client after user confirmation; existing Google sign-in client preserved. Exact redirect: `https://api.nexadly.com/api/v1/social/youtube/oauth/callback`.
- YouTube Data API v3 enabled.
- Credential values are not included in this document or repository. The stdin-only environment installer completed with `YOUTUBE_CONFIGURED_API_HEALTHY_WORKER_RUNNING; WEB_SOURCE_APK_UNCHANGED`. Both API and the single existing worker confirmed the exact credential pair and enabled comments/live-chat flags without exposing values. Their distinct existing images were preserved; actual owner-channel consent remains pending.
- Saved all three Google Data Access scopes. `nexadly@gmail.com` is confirmed in the persisted Test users table (one test user). Customer Google sign-in returned `google_no_account`; the existing customer must sign in with their password before provider consent testing. No signup or account linking was performed.
- Publishing requires `youtube.upload` and `youtube.readonly`; comments/live-chat add `youtube.force-ssl`. Actual recordings/tests must use the same authorized channel. Live chatbot does not start a stream.

## Webhooks and review limits

- WhatsApp: `https://api.nexadly.com/webhooks/whatsapp`.
- Instagram: `https://api.nexadly.com/api/v1/instagram/webhook`.
- Facebook: `https://api.nexadly.com/api/v1/facebook/webhook`.
- Verify existing token resolution and provider subscriptions before changing tokens. Meta dashboard currently shows WhatsApp callback/token empty and fields unsubscribed. Real delivery and webhook acceptance remain unverified. Unpublished apps are restricted to dashboard test events according to the current console warning.
- Data deletion is configured as an instructions URL. No unsupported deauthorization or signed-request deletion callback was configured.
- Bounded public exposure checks found ten sensitive APIs rejecting unauthenticated access and no bounded credential-pattern matches in sixteen sampled public assets. This is not a full security audit: see `outputs/public-exposure-2026-12-10/bounded-review.md`.

## Reviewed follow-up and operator handoff

- A two-runtime-file API-only follow-up removes the unnecessary Facebook `publish_video` request and strips all Facebook/Instagram webhook query parameters from request/error logs. Source regressions, typecheck and lint passed, with independent source review. Twenty mocked deployment/rollback cases and frozen payload checks passed; production deployment remains pending. The self-contained installer SHA256 is `e916889f8dfb2a04fb092268c02035f48e115de4e4820384c412fe20c6237081`.
- Do not perform real IG/Facebook webhook challenges before the logging fix is deployed. Current Meta App Subscriptions documentation requires WhatsApp and Instagram configuration through App Dashboard rather than its creation edge. No unsupported subscription POST was made.
- Required manual step: the user must finish the existing Business Admin password sign-in in Chrome Nex. Google sign-in was checked and correctly returned `google_no_account`; no new account or Google link was created. Further computer control is deferred until that manual step is returned.
- After configuration, external checks again returned HTTP 200 with the full registered address for all four policy pages and HTTP 401 for both unauthenticated OAuth readiness/enabled routes. Actual provider consent, webhook delivery and review recordings are separate outstanding acceptance.
