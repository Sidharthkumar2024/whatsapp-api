# Meta provider and YouTube setup — 10 December 2026

## Verified production deployments

Target: `129.121.186.160`, current release `76891c3cf2359679c8bb612d543284f7507f9c25`.

1. Eight-file policy patch completed with `POLICY_WEB_DEPLOYED_AND_HEALTHY`. All four routes passed container content checks and external HTTPS HTTP 200 checks, including the registered office and `hello@nexadly.com`.
2. Eight-file Meta Connect patch completed with `META_CONNECT_API_WEB_DEPLOYED_AND_HEALTHY`. API/web healthy, authentication guard passes, policies preserved, worker unchanged.
3. Six-file YouTube OAuth security patch completed with `YOUTUBE_OAUTH_API_WEB_DEPLOYED_AND_HEALTHY`. Both OAuth route authentication guards pass, API/web healthy, policy content preserved, worker unchanged.

No database, APK or environment changes occurred in these source deployments. Small root-only rollback snapshots and existing images were retained. Temporary local delivery URL files were removed after use. Deployment packages are on the private `codex/meta-provider-delivery-20261210` branch of `Sidharthkumar2024/whatsapp-api`, with the executed configuration installer recorded at `ea0d79a63fdb59516532ba0e8275fa7bc71e6038`. This branch is a bounded handoff, not a replacement full application tree; main was not changed.

## Meta saved state (earlier setup snapshot)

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

Follow-up delivery verified on private branch commit `cdf1125c4194b754bb7f52c7c75c1c1a4a2e8ca9`. Main unchanged by this work. The two-runtime-file API follow-up and read-only subscription inspector are prepared and pushed, not executed on production.

Current user handoff: Business Admin is now signed in on Safari, and Chrome showed the customer YouTube page. WhatsApp Settings launcher entered Connecting without a visible provider popup; Home currently links to Settings. User requests direct Home Meta signup plus recovery and matching Learn Hub/developer documentation. These web changes are being prepared. The two-file API follow-up remains not deployed; the private temporary artifact view was opened during manual interaction, then closed. Repository private/visibility private was freshly confirmed. That artifact contains no actual credentials, and the task-created local delivery page was removed.

API-only follow-up subsequently executed successfully on the verified new VPS: `META_PUBLISHING_SCOPE_API_DEPLOYED; ENV_WEB_APK_WORKER_UNCHANGED`. Receipt status deployed, source payload `f28c3df46ed0c8d878c088cb69805a3cacfa9a40cb06654b68b9839d4b2fbc10`, configuredEnvironmentUnchanged true. API health/auth guards and exact two runtime hashes passed; web/APK/worker identities preserved. Direct Home Connect + Learn/docs web follow-up is still pending.

Read-only server Meta subscription inspection completed successfully after the API logging fix. Fixed-host Graph GET succeeded; the complete response did not list WhatsApp, Instagram or Page subscriptions. Runtime logging helper confirmed query redaction for all three callback paths. No POST, callback challenge, token rotation or customer-data call was performed. For WhatsApp/Instagram, absence from this GET is not alone proof of Dashboard state; WhatsApp Dashboard had separately been observed empty.

## Latest Meta publication

The live Publish page showed all required app settings complete and enabled Publish. On the user's explicit current publication instruction, Publish was selected; subsequent dashboard screenshot and fresh accessibility state both show Published for Nexadly Technologies. No new terms dialog appeared. This is app publication, not Advanced Access approval: the App Review draft remains unsubmitted. Earlier notes saying unpublished are historical. User asks actual Meta connection testing last while the other launch flows are checked.

## Latest web rollout and WhatsApp acceptance

The guarded eleven-file Home Connect and Learn/developer Docs rollout completed on the new VPS with `HOME_META_LEARN_WEB_DEPLOYED; ENV_API_APK_WORKER_UNCHANGED`. The root-only receipt reports deployed payload `5c051def0bc1be01c8b992124dd2d56751e2fa669a4e28b2e8745cde21f60e3a`, running web image `sha256:0453b634ed4cbb08f7726454342bc3f7762e2d9c95b0d9cce1a2bac6d7bfea81`, exact selected-source build labels, and unchanged configured environment, API and single worker. Receipt: `/root/nexaflow-migration/home-meta-learn-20261210/result.json`.

Fresh authenticated Safari Home shows the direct Connect now button and Other setup options. Clicking Connect now enters Connecting and offers immediate Cancel plus delayed popup guidance. No separate Meta window was observed; Safari's Window menu listed only the customer window. Cancel returns control. This does not prove whether the browser, SDK, or provider prevented the popup; no permission was granted and no WhatsApp connection saved.

Latest user order supersedes the earlier defer-until-last instruction: finish actual WhatsApp connection/testing first, then Instagram. The user reports test numbers are available. Meta publication is complete, but webhook configuration, real consent/message delivery and customer Advanced Access remain separate acceptance steps.

Authenticated Email marketing reports saved mail transport configured and a saved platform sender. This is readiness only; no test email or inbox delivery was observed in this check.

## WhatsApp callback verification completed

The existing runtime verification token resolves from `WHATSAPP_WEBHOOK_TOKEN` for WhatsApp, Instagram and Facebook; the encrypted Meta App Secret remains configured. On the published app's WhatsApp Production setup page, the canonical callback and existing verification value were entered and Verify and save completed. The subsequent screenshot shows a green Configure Webhooks check and automatic subscription success toasts, including account_update. No token was rotated, added to this document, committed or spoken. Individual messages/template field rows still need a fresh saved-state check; WABA-specific subscription and actual inbound delivery remain separate.

The current two-stage public Facebook SDK creates an early buffered object. The old loader could return that object and retain it in prepared setup even after the real global SDK replaces it. Both Safari and Chrome reproduced Connecting without a provider window. The scoped one-file correction waits for real readiness rather than accepting the bootstrap object. Its unit/browser checks and peer review are recorded separately under outputs/meta-sdk-readiness-2026-12-10; production rollout remains pending.

Fresh post-save server inspection confirms the WhatsApp app subscription is listed, active, canonical callback matches, and all three required fields are subscribed: messages, message_template_status_update and account_update. This was a read-only Graph verification using the existing app credentials. No WABA-specific grant or real message delivery is implied. The same read does not list Instagram/Page subscriptions; their setup remains separate.

The separate SDK source correction passed 15 unit and 17 owner browser cases, plus independent 15-unit/10-browser review. The backend automation correction passed 50 focused Retention/Drip tests and independent source review; it now preserves newer cancelled/completed/advanced enrollment state in the new pre-send rejection path. Neither candidate is recorded as deployed yet. The SDK deploy preflight review caught a stale mutable image-alias assumption and is correcting it while retaining immutable running-container guards; no failed rollout was attempted.

The corrected SDK installer passed all 20 independent mocked deployment guards with the distinct old local alias preserved. The exact self-contained package SHA256 `c6396dfb0a34620b272bf867831e55df2aba31ab863733299899f57928708df4` was pushed with the source patch/inventory to the private handoff branch, commit `1eaad928b22f0c2457c4bc1282394e76bfb2ad27`. HTTPS one-file transfer to the verified new VPS returned the same SHA256. Execution then reported `SDK_SOURCE_PATCH_VERIFIED; BUILDING_WEB_ONLY`; final restart, receipt and real browser popup are not yet confirmed.

SDK rollout subsequently completed: `META_SDK_READINESS_WEB_DEPLOYED; ENV_API_APK_WORKER_UNCHANGED`. Receipt status deployed, payload `05ab31a1e153dc149fc348ad29d3a211bfe73d3e9313d277afc660db2d269a1d`, running web image `sha256:85ba6479f92193bd6368b841fee0ad17b4b053d57f00384e2f53c05e0ebfdcbb`; unchanged API/worker/environment and exact one-source build proof confirmed.

Fresh Chrome Home navigation and click now open the actual Facebook OAuth window. Chrome's Facebook session reports Feature unavailable / login temporarily unavailable for this app. Fresh Safari Home navigation and click also open a separate provider window, and its existing Meta admin session reaches Facebook Login for Business's actual WhatsApp onboarding. Required Actions dashboard reports no current required actions. The browser-specific access difference is observed; exact Chrome role/access diagnosis remains pending, so do not attribute it solely to an unverified access-level gate.

Safari onboarding Continue explicitly accepts Meta's Cloud API, WhatsApp, Marketing Messages and Business Tools terms, including event activity sharing for marketing optimisation. The action-time confirmation is pending in the current chat; Continue has not been selected. Number selection, WABA grant and real message delivery have not occurred.

The approved Retention installer/source patch/inventory were pushed to the same private handoff branch at `6caecb1cd3e498d7ea9804473daeeec60a8f0a4e`. It requires the completed SDK receipt. Main is unchanged; production Retention execution remains pending.

Retention standalone SHA256 `ebd9e7dc7ca6e535567f75bddb704e8ff915a2aad49462e2bdfeb8d0fffca037` was transferred over HTTPS and matched on the verified VPS. Running it then reported `THREE_SOURCE_PATCH_VERIFIED; BUILDING_SHARED_API_WORKER_IMAGE`. Final API/worker restart, source proof and receipt remain unconfirmed at this point. The pending Meta Terms confirmation is independent and has not been accepted.

Retention rollout subsequently completed with `RETENTION_DRIP_API_WORKER_DEPLOYED; ENV_WEB_APK_UNCHANGED; ONE_WORKER`. The root-only receipt `/root/nexaflow-migration/retention-drip-20261210/result.json` has status deployed, exact payload `fe24ff0e93cba74d45a560d5f741f0d85d88c9d0aa5107b8dce6ba6b139e642f`, API and single worker running image `sha256:0084d399f24d9005a8820effe280cfeb5880d3027575a4a539baac27c54c3be6`, and unchanged configured environment/web. Eight runtime source proofs match the reviewed three-file change and earlier API overlays. Real Retention dispatch is not accepted by this health/source check; it still requires a connected number, approved template, configured active sequence and authorised test recipient.
