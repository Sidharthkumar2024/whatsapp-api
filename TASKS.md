## Functional local review and glossy refinement — 13 December 2026

User requested a further landing refinement, subtle glossy app presentation,
and real localhost sign-in with test credentials to exercise each portal.
Prepare a fresh isolated Postgres/Redis/API stack and role-specific demo users;
keep existing user databases, servers, production identity and provider keys
untouched. Actual web uses127.0.0.1:3430 and isolatedAPI4430; mobile web may use3431.
API_BIND_HOST permits explicit loopback binding while the unset listener behavior
is preserved. Only this localstack may be seeded. Workers, external dispatch and
provider credentials remain absent. UI fixture previews stay clearly separate.
No Git push or VPS deployment before the user's concrete visual review.
Evidence/preimages: `outputs/local-functional-review-2026-12-13/`.

## Public, mobile and portal design review — 13 December 2026

User requested a second UI skill combined with UI UX Pro Max, a refresh of the
Nexadly corporate and Nexa Flow landing/auth experiences, mobile UI and app icon,
and local previews of all portal roles before any GitHub push or VPS deployment.
Both skills are installed from pinned revisions. Local work is split into four
bounded batches: public product/auth presentation, corporate site presentation,
mobile presentation/assets, and Inbox header spacing with a truthful Live pulse.
Existing portal polish remains in the review candidate. Provider/auth/tenant
behavior and partner branding are preserved. Local review evidence and links:
`outputs/public-ui-refresh-2026-12-13/`. No publication is authorized until the
user has seen the concrete local result and approved it.

## Portal UI polish with UI UX Pro Max — 13 December 2026

User requested the linked skill installation and light UI improvements across
portals, prioritizing Super Admin and an Inbox control area taking too much room.
Installed the requested skill globally from a pinned upstream revision and
applied its dense-dashboard/accessibility guidance with existing Nexadly tokens.
Three bounded UI batches: shared portal chrome/navigation, Super Admin dashboard,
and collapsible secondary Inbox controls. Inbox controls measure 503→261px in the
actual-component fixture; active scopes and all existing API calls remain intact.
Independent source reviews, scoped lint (four unchanged Inbox warnings), full web
TypeScript and optimized build pass. Final responsive/keyboard evidence lives in
`outputs/portal-ui-polish-2026-12-13/`. This is local reviewed source; no Git push
or production deployment has been performed for this batch.

## Play Store preparation — 13 December 2026

User authorized production Android bundle and store listing/assets preparation
while the organization D-U-N-S request is pending. Stop before payment and public
publication. D&B request receipt and status enquiry are distinct from an issued
D-U-N-S number. Listing, static assets, guarded build preparation and Account menu
privacy/deletion source access are prepared and independently reviewed. The app
display name follows Expo configuration while preserving partner branding.
Final mobile typecheck and 13 root-focused tests pass; the earlier 200-test
baseline also passed (counts overlap). No production AAB, upload, payment or
publication occurred. Production signing, Firebase client, native screenshots,
physical-device checks and final Data safety declarations remain separate release
gates. Evidence: `outputs/play-store-preparation-2026-12-13/README.md`.

## Current UI fix — Chats filter layout

## Current Meta approval and VPS access — 12 December 2026

Authenticated Meta App Review page after reload shows the12December12:58GMT+5:30 submission APPROVED, including whatsapp_business_messaging and whatsapp_business_management. The empty new-submission card still says Not submitted; do not confuse it with the approved previous submission. Separate Flow Integrity case29939505882341073 remains Open, with no unblock confirmation. Bluehost login/email verification was restored through existing credentials; correct nexadly.whatsapp VPS is Online. Old terminal link expired; fresh provider terminal now requires root password entry. UI release remains NOT deployed, and no installer/build/restart started. Fresh read-only reconciliation and guarded release checks remain required after root login. Evidence: outputs/navigation-ai-ui-2026-12-12/meta-approval-observed.json.

## Navigation feedback and compact AI drafting — 12 December 2026

Current source and local UI acceptance complete: compact32px AI launcher, max512px viewport-scrollable nonmodal panel, stable launcher layout slot and focus return; static route loading boundary and Next useLinkStatus sidebar/mobile feedback. No artificial global transition delay found and no measured production speedup claimed. Auth/tenant/provider behavior retained. Nine-file web batch includes earlier reviewed Inbox/category/flow UI fixes; API website chat launcher is separate. Typecheck and scoped lint pass; FlowEditor retains six baseline lint errors. Git publication uses bounded patches/evidence, excluding unrelated dirty worktree content. VPS deployment has not started: authenticated console has incomplete input that browser keyboard cannot interrupt; manual Ctrl+C then fresh release reconciliation is required. Evidence: `outputs/navigation-ai-ui-2026-12-12/validation.json`.

Scoped styling fix reviewed in WhatsAppInbox.tsx: consistent44px filters, equal Autoassign/Quick replies, white switch thumb, neutral assignment cards/green selection, aligned From ads, four status columns. Web types/lint pass (four existing warnings).16 isolated source-rendered browser cases across two themes/four widths/calling filters/big counts pass. Logic, permissions/count aria and prior Live fix retained; thread toolbar unchanged. See outputs/inbox-filter-ui-2026-12-12. NOT DEPLOYED; authorized server command access remains blocked.

## Current UI fix — Template category contrast

Utility, Marketing and Authentication shared badges fixed in light/dark using three style-string changes. Web types/lint and independent review pass; actual shared React/Tailwind/global/console CSS browser contrast6.65–12.42:1 across the three categories. Existing labels/backgrounds/size/fallback preserved. See outputs/template-category-contrast-2026-12-12. Source only, NOT DEPLOYED; previous server access blocker remains.

## Current UI fix — Website chat launcher

User requested launcher UI polish. Implemented static SVG icons, explicit centering, border removal and lighter shadow; independent review approved.14 widget unit tests, API/web type checks, changed E2E lint and actual generated-script browser checks pass. Bounded source/test patches are in outputs/webchat-launcher-ui-2026-12-12; unrelated service diffs excluded. NOT DEPLOYED: requires API release and restored authorized server command access. Prior Live badge patch is also source-only, not deployed.

## Current UI fix — Inbox Live badge

User requested green Live text and dot. Exact local styling hunk implemented in WhatsAppInbox.tsx and independently approved; web types pass, lint has zero errors/four existing warnings, actual Tailwind/global/console CSS browser acceptance passes in both themes with neutral Polling retained. See outputs/inbox-live-badge-2026-12-12. NOT DEPLOYED: host pin matched but direct SSH authentication was rejected. Do not ship unrelated dirty component changes.

## Current verified update: Auth web release live

The reviewed Auth preview update deployed successfully; actual VPS console reported deployed and returned root prompt. Fresh live login and signup checks both show and open Campaigns. API/worker/Caddy/APKs and environment preservation passed in the installer result. Meta App Review is submitted / Review in progress, not approved. Evidence: `outputs/auth-whatsapp-first-preview-release-2026-12-12/live-deployment-observation.json`. Older status below is historical.

# TASKS.md

## Current work — 12 December 2026

### Latest completion and remaining blockers

Meta App Review is now SUBMITTED and actual Meta UI shows Review in progress. This supersedes every earlier Not submitted checkpoint below. Root completed allfive steps, independently tested the user-supplied existing application login in a fresh private Safari window without OTP, saved it only in Meta's private reviewer field after explicit user instruction, and updated the reviewer walkthrough to disclose the current raw messaging block and Open support case. No new reviewer account/number or Facebook credentials were created/shared. User explicitly confirmed the final terms acknowledgement at action time; root checked it and clicked final Submit. Only the two WhatsApp scopes and public_profile are requested. Both videos, both API-test Completed badges and allthree data-use declarations were reopened and observed. Bluehost entry now includes India plus vendor-published United States/Philippines, with source/basis explained in instructions; no account-specific remote-access contract or full production processor inventory was obtained. Approval and Flow unblock are NOT established. Exact credential-free receipt: `outputs/meta-whatsapp-only-2026-12-11/meta-review-submission-receipt-2026-12-12.json`.

Fresh authenticated Meta check12December05:06UTC: owner Facebook login succeeded. App Review remains Not submitted, Submit disabled, Reviewer instructions Needs your review, dedicated application reviewer credentials blank. Saved instruction draft is present. App Published/0 required actions is separate from permission approval. Existing support case29939505882341073 is Open; latest visible Meta reply00:35 assesses STANDARD severity, without account-specific unblock/approval or verified human assignment. No form answers, scopes, credentials, sends or support comments changed. Exact current observation: `outputs/meta-whatsapp-only-2026-12-11/meta-live-review-check-2026-12-12.json`.

Corporate website/SEO polish is LIVE at exact main `e71812793028a2d1ba6d2e85caa53fb1d6c29479`. Official CI run48884168259 and release assets passed; one anonymous acceptance run matched74/74 public files byte-for-byte. Root also verified the actual public desktop1280x720 and mobile390x844 homepage, navigation, title/H1, no horizontal overflow, content-versioned CSS and keyboard focus rule. Evidence: `outputs/nexadly-public-release-validation-2026-12-12/public-acceptance-e718-01.json` and `root-actual-public-ui-acceptance.json`. Original dirty corporate checkout and its13 existing legal/contact changes are preserved. Ranking/CWV, VPS updater timer/current-pointer readback and Meta Tech Provider approval are not established by this release.

The SaaS authentication preview copy/icon cleanup is privately pushed and independently verified at `91ad74e615b03d1948128db957d7cdd5bd3e269d`; it is READY, NOT DEPLOYED. Its exact approved installer/helper remain bound to M6ee and need restored hosting authentication plus a fresh guarded preflight. Existing user deployment permission is complete. This is the remaining own-code install blocker; do not request deployment approval again.

Fresh own-account campaign UI check found approved `hello_world`, exactly one own recipient with recorded START consent, and the expected primary test sender. No campaign was saved or queued; consent remained unchecked. Root left the builder and freshly observed `No campaigns yet`, with all campaign totals0, then closed that temporary tab. Number Health check12December03:49:07India showed Messaging BLOCKED, Phone CONNECTED, Quality GREEN, TIER250, name AVAILABLE_WITHOUT_REVIEW and code VERIFIED. Separate Sync Meta status03:54:17 succeeded with GREEN/TIER250/AVAILABLE_WITHOUT_REVIEW and token expiry9February2027. These are distinct provider fields; no expired-token claim or causal link to App Review/form integrity has been inferred. Health-source diagnosis is in progress; do not bypass the restriction or submit the test campaign.

Health source audit is complete: seven relevant sources match recorded production M6ee; Messaging maps only raw `health_status.can_send_message`, independently of name/phone/quality/code. No normalization bug was demonstrated and no source change is needed for this mapping. The legacy diagnostic Account status label maps a separate name/code/platform fallback and is not messaging eligibility. Exact audit: `outputs/campaign-single-recipient-readonly-2026-12-12/health-classification-source-audit.json`, SHA5b853e0d721a4558004f641810a0609bf00e6230adc20a239116f9cd3a743b21. No new tests or external requests were needed for the source-only diagnosis. Root sent the new factual health evidence in the existing authorized Meta thread, SENT message1a26737b73e74bae, reread verified. Fresh inbound search found no new human resolution. No duplicate ticket, clone or publish retry.

Meta App Review is still NOT SUBMITTED. Form publication remains unresolved; reviewer access and complete processor remote-access countries remain factual blockers. Welcome/away and business hours stayOff pending the actual schedule. Actual Partner/white-label identities, SuperAdmin policy save and physical Android notification/tap tests remain unverified; shared deployed source/controlled coverage must not be presented as those live tests.

### Current access and final-release handoff

Hosting access expired after the successful runtime-menu deployment. IAB20 showed "The requested connection does not exist" and was closed; IAB10 Bluehost is freshly confirmed as a blank login form. Native Safari is running but its window control returns cgWindowNotFound. A fresh pinned BatchMode SSH attempt to the same VPS returned permission denied. No password was guessed, no credential reset or new access granted. User deploy/push authorization is already complete; this is an authentication-session blocker, not a permission question. Hosting page10 is marked for handoff. Independent work is complete; authentication takeover is the final browser handoff step. Check the latest conversation/tool result for whether takeover is pending and do not make CUA calls while waiting for the user to return control.

Current live SaaS remains M6ee23294500e8c7004e57fbdee1c1e6000db2c4c6aa6e478d168e728d2ee1436 / webf97219c9440c9539e1bd5017ce15125902af85a85512a403fcfc9a143f042497. Auth preview exact19 inputs are independently reviewed and root-approved; final installer cfa6a270bc068efb57aee65c8f19c6a5b29895cde332bc27bda9f0abe786e8e1 (297695B), payload d6c786c9306d2f6a1e9dcd360bda0449f33a7e9cda59707a32da605b6860f1f4. Offline stage helper is independently approved: pastecccf93ff8d34d951eac20da24427952159e019af0ed9bf9bc7b1099d982e8bba (41316B/540lines),11 guards passed; private Git publication is verified at91ad74e615b03d1948128db957d7cdd5bd3e269d. This installer has NOT been transferred or executed; fresh host-pinned preflight is required after login restoration. Fresh anonymous public login fetch still shows the old Social promotion, confirming the source fix is not live.

Corporate predecessor248afbad50e7254c7bd72c1d23372dff891a37e4 was verified against all74 server/Git files. The accepted successor is nowe71812793028a2d1ba6d2e85caa53fb1d6c29479, public main and exact official release. Source promotion, CI and all74 public bytes plus actual desktop/mobile acceptance are complete. Only four reviewed public source paths changed. The dirty original checkout and13 legal/contact changes are preserved. Content-versioned CSS prevents stale unversioned stylesheet reuse. Root actual public UI confirms the changed stylesheet and focus rule. VPS updater/timer/current-pointer internal readback was not available after hosting authentication expired; public deployment is proven independently. Rollback remains a new expected-head revert restoring the four previous blobs, never a main rewind. Private WhatsApp evidence must never enter the public corporate repository.

### Latest verified checkpoint — runtime customer presentation deployed

The exact eight-path runtime presentation update is DEPLOYED. Receipt `outputs/customer-tool-presentation-release-2026-12-12/deployment-result.json` is4032bytes, SHA0394476dc7fe90acabb7cebc8931b28412bd041e71e80f9d960a4ef1aeb11f94; independently reconstructed to the server hash. Root observed exact stage, fresh read-only preflight PASS, successful installer3601796 and repeat already_deployed_and_verified. Current manifest6ee23294500e8c7004e57fbdee1c1e6000db2c4c6aa6e478d168e728d2ee1436 / web sha256:f97219c9440c9539e1bd5017ce15125902af85a85512a403fcfc9a143f042497. API/one worker/Caddy/environment/APKs, restored WhatsApp popup and template contrast proofs preserved.

Fresh own-customer browser reload retained login. Ads planner/Google Ads/Ask for Reviews/generic Social entries are absent from the actual mobile web drawer and Ads search returns no matching page. All four DOM presentation flags are hidden. Channels omits the generic Social tile while WhatsApp and independent YouTube remain; primary Add number/Reconnect are enabled and existing number usage stays1/10. Five Approved badges retain light RGB18/98/72 on236/253/243 at11px/600. This is mobile WEB acceptance, not a phone/APK test. Partner/white-label share the deployed source and have independent controlled coverage; their real identities were not opened in this browser. The SuperAdmin editor/API boundary has source, compiled and controlled tests; an actual CMS save remains untested because native Safari's window control is currently unavailable. No CMS policy write or provider send occurred; absent policy uses hidden defaults.

Next own fix: one-file authentication preview copy replaces Social publishing with Template library and Ad preparation with WhatsApp campaigns. Exact source patch fdd5969cd8a00173d4da7d2a7f0531e7e57901df79c48c5e4e2554476469225f independently approved; full web types and changed-file lint pass. Fresh actual preimage6414c262…7958B0600root:root verified. Source is NOT deployed yet; independently approved guarded installer and offline stage helper are ready, and exact private Git delivery is verified. Credential forms, motion lifecycle, keyboard, branding and CMS text are unchanged.

Final corporate phase is COMPLETE in isolated `/Users/sidharthkumar/.codex/worktrees/nexadly-website-polish-20261212/nexadly`: accepted main e7181279… and74 public files match the official release. Preserved direct WhatsApp navigation and reduced header, added bounded copy/SEO/focus refinements and CSS content versioning, and verified the actual public desktop/mobile page. Original `/Users/sidharthkumar/Desktop/backup/nexadly` and its13 pre-existing dirty legal/contact paths remain untouched. Ranking/CWV and Meta Tech Provider approval are not asserted. See the final acceptance paths above.

### Verified popup and contrast checkpoints — predecessors

The four-file WhatsApp signup restore is deployed. Exact server receipt `outputs/whatsapp-signup-restore-release-2026-12-12/deployment-result.json` is3138bytes with SHA8e25ba7fb4d389c92ebf7ef4292d9152acea813e336f0d72d842db737fbd5cf1; independently reconstructed byte-for-byte from observed server fields. Fresh host-pinned console preflight passed, actual candidate compiled/runtime proofs passed, and exact installer repeat returned already_deployed_and_verified. Its manifest c092743125d8c3dd1465d99de4e3ed40ac657840d87e559ab413096284df8c98 is now the predecessor of the contrast release below. API, one worker, Caddy, full environment and all3 APKs were preserved. Do not rerun older installers.

Root reloaded the authenticated own Nexadly portal: Add number now offers enabled Continue with Meta; clicking opened the real Facebook login popup using the current Core configuration. Cancel returned the button to ready without changing the existing number. Primary Reconnect is enabled, Channels says Meta sign-in is configured, while deferred Facebook/Instagram controls stay paused. No Facebook sign-in, new grant, new-number connection or external Meta approval was performed; the separate provider refusal is not declared resolved. Popup restoration has no dependency on form approval, business hours, reviewer login or any tracking snippet. User has repeatedly authorized reviewed deploy/push; do not ask again.

Template Approved contrast is now deployed and live-verified. The one-line RGB/portal-dark fix removes the content-ASIDE gray override; exact after-source c3e312e79613364666c69cae577c8487c5555ac8af24c1fef147fc4e61d9f6b4. Server receipt `outputs/templates-approved-dark-contrast-release-2026-12-12/deployment-result.json` is2960bytes, SHA868acee5fe08e48764d79f4776d49288323d9506ab68237fb94cde0dd33d16e6. Separate root-observed preflight passed, mandatory compiled/image guards passed, and exact repeat returned already_deployed_and_verified. Root verified five list badges plus read-only details in both modes: dark RGB167/243/208 on18/38/26; light18/98/72 on236/253/243;11px/600 retained. Original Light theme restored. Current production manifest83faf99003aa59b375f6bf4983b94879b728b098745d7586cb98acee2232b381 and web image sha256:da4b43f3fb50e7bb4afff0c3b42969700bc0189b4567d882a4bcab4d7dd722dd replace the older popup baseline. API/worker/Caddy/environment/APKs and restored popup are preserved. Final source and actual deployment evidence were pushed and remotely byte-verified on private contrast branch commit50d540f52af63724c5950f25518ed0af9a707526; main unchanged.

Form read-only live check: own Import from WhatsApp GET listing shows Nexadly demo enquiry as draft. No Import POST, publish retry, clone or ownership stamp occurred. Actual WhatsApp form delivery/fill/submission remains unverified. New Meta case29939505882341073 still Open; Gmail contained only the old automated case reply. At user's explicit request, replied in that verified email thread, referencing the open human-review case and requesting specialist assignment/required remediation. SENT receipt is `outputs/meta-whatsapp-only-2026-12-11/meta-support-email-followup-receipt-2026-12-12.json`; no secrets transmitted.

Partner/white-label audit: Partner main menu omits the four customer tools, but Review usage reporting shortcut remains. White-label customer workspaces share AppShell, where Ads planner/Google Ads/Ask for Reviews/Social entries remain discoverable. Keep independent YouTube and administrative products/branding/domains/history intact; hiding is not yet complete. Corporate landing/revamp/SEO stay last, followed by any verified Meta Tech Provider wording. Never invent approval/certification. Earlier chronological notes below are superseded by this checkpoint where they conflict.

### Active implementation — runtime customer presentation controls

Eight-path frontend candidate is frozen under `outputs/customer-tool-presentation-runtime-2026-12-12`; exact patch d6abfa7504abe050adaba125c58402031800e64b63ea8f49fdf03df11cc43f4d.39 focused checks, full web types and changed-file lint pass. Independent source review is underway; it is not deployed. Existing audited CMS JSON supports later presentation-only toggles without a rebuild. Default/malformed/failed reads hide all four named tools; existing authorization, records, independent YouTube/LinkedIn and branding remain separate. Public auth/landing promotion remains a documented final-website consistency gap.

Own Nexadly live settings readback12December: business-hours enforcement Off, displayed timezoneUTC, Mon-Fri09:00-17:00 with weekendsclosed and noholidays. Actualdays/hours requestedfromuser beforechanging/enabling. Welcome/away bothOff andempty; savednewNexadlycopy throughnormalownerUI, keptbothOff andwelcomecontinuationunchanged, retainedawayinterval4h. ObservedSaved andfreshreloadverifiedtexts+Offstate. Receipt `outputs/own-automation-acceptance-2026-12-12/live-settings-readback.json`. Thisisnotlivewelcome/awaydelivery proof.

Priority steering12December: user first requested complete Meta developer audit, then explicitly prioritized restoring the still-Comingsoon Add number button. Narrow primary/secondary signup pause removal is implementing independently of larger runtime controls. OAuth EmbeddedBrowser mismatch confirmed from current official v4 guide. After user's action-time authorization, currentOn state was Saved; Changes saved and reload verified all6required switchesOn, ForceReauth/DeviceLoginOff, existingdomains/redirects unchanged. Receipt `outputs/meta-whatsapp-only-2026-12-11/oauth-saved-verification-2026-12-12.json`. This does not prove either browser's provider Featureunavailable fixed. User now reports it inSafari too; foreground captures at that moment showedGmail/login ratherthanthepopup, so do not invent a capturedprovidererror.

Read-only configuration panel for saved NexaFlowWhatsAppCore lists WhatsAppEmbeddedSignup, CloudAPI plus MarketingMessagesAPIforWhatsApp, WhatsAppassets,2WAscopes,60daySystemUserToken. Earlier "CloudAPIonly" wording is too narrow; product/versionselection still needs precisev4verification. No config edit performed. Builtinwelcome/away aretenantwide anddonotinheritthebot'sOnlyIfguards; donotenablegloballyfortest. RecordedbotgraphhasMESSAGEbranchesbutnoSEND_FORM. Demoformremainslocal/providerDRAFTafterIntegrity; SendFormselectorrightlyexcludesituntilPUBLISHED+metaFlowId.

Latest user authorization resolves the earlier constraint: use judgment to make the product operational, keep WhatsApp signup popup On on our side, and avoid future code edits/redeploys for ordinary availability changes. Implement one frontend runtime policy backed by an existing audited SuperAdmin CMS PAGE JSON document, with fixed validated presentation keys. Keep WhatsApp signup independent from Form Integrity and Meta review decisions. Hide the four explicitly named customer tool entries consistently while preserving existing records, API authorization, queues, billing, channels, independent YouTube access and SuperAdmin configuration. No schema or credential changes. Add a small SuperAdmin editor through the existing CMS permission/session controls; runtime fetch refreshes on navigation/focus without persisting any credentials. Review changed TSX, run focused regression/type checks, reconcile exact current production sources, push reviewed private branch, and deploy a guarded web-only update with rollback. Provider approval is not fabricated or inferred from this policy. Actual provider/configuration audit continues independently.

### 12 December follow-up and runtime visibility constraint

User explicitly requested a new private Meta support case. Submitted once and verified case29939505882341073, subject Human account review requested: test WABA restriction remains unresolved; Open at creation12December00:20India. Full persisted description, exact own test WABA/phone, previous case and retainedFlow IDs verified in UI/screenshot. Human assignment/resolution/ETA not confirmed. Receipt: `outputs/meta-whatsapp-only-2026-12-11/meta-human-review-followup-2026-12-12.json`.

User wants subsequent availability enablement without code edits/redeployment. Read-only source audits found no existing safe presentation-only runtime setting for the four named customer routes. Current product/feature switches affect actual permissions or shared WhatsApp/YouTube capabilities; GoogleAds navigation has no binding. Existing Meta public pauses are NEXT_PUBLIC build-time values and do not lift automatically on approval. Source and DB unchanged during this audit. A one-time runtime-policy adapter/control is the proposed approach, subject to resolving the user's no-code-change constraint; later toggles can then be config-only. Developer setup checklist audit is in progress separately.

### 12 December live recheck supersedes earlier support status

Meta support case29621109117509355 now shows Closed following an automated AI response, with no proof the Integrity restriction is resolved. Switch to comment reports the case cannot be reopened; no duplicate support request, clone or publication retry created. SuperAdmin owner dashboard/WhatsApp setup opened and Test saved app validated Nexadly Technologies against Meta. AppID unchanged, WhatsApp-only config still present, callback displayed unchanged. No credentials/settings saved. Meta test panel showed recent message events; production webhook panel rendered blank, so its full subscription remains unverified in this pass. Source audits found the four additional customer entries Ads planner/Google Ads/Ask for Reviews/Social publishing outside the current Meta-only hiding projection. The Android build has no native direct entries for these four; full SuperAdmin provider acceptance remains separate.

### Meta Integrity support submitted with explicit authorization

The prepared private support case was submitted once through the authenticated Nexadly Technologies Direct Support UI after the user explicitly approved sending it. Case29621109117509355 was created11December2026 at23:16India and verified Open at its resulting case-detail URL. Screenshot confirmed the full saved description, including exact app/WABA/test-phone/retainedFlow IDs and the separate141006 observation. No token, password, app secret or private message transcript was transmitted. Receipt: `outputs/meta-whatsapp-only-2026-12-11/meta-integrity-support-submission.json`. This does not submit App Review or resolve the Integrity restriction; no provider draft was deleted or publication retried.

Meta's automated support panel subsequently confirmed specialist escalation and registered-email follow-up, then ended the chat. No resolution or deadline is claimed.

Final read-only campaign check: one normal broadcast to the own existing approved recipient is statically eligible with recorded consent and locally approved hello_world; no campaign, reservation or send was created. Platform message-wallet billing and template fee flags are off, but total provider zero cost is unconfirmed. Auto-assign remains off and there are0 active Agents/Team Leads. Evidence: `outputs/own-campaign-eligibility-2026-12-11/result.json`.

### Final code release and real-browser acceptance checkpoint

Current private Git deliveries are verified: mobile c8185f5a, web patch artifacts6c7dab6, reconciled deployed API artifacts93f185b. Main unchanged. Final unused VPS build-cache cleanup reclaimed6.79GiB while preserving all31 image identities and running services; public API/landing/mobile200. No phone notification proof or Meta submission/approval is claimed.


The remaining Inbox-template diagnostics and rejected BUTTONS status fixes are now DEPLOYED, superseding all pushed-not-deployed statements below. Exact current-live runtime patchb9db5cd8… passed167 focused tests with no skips, reproduced8 failures before the fix, and API noEmit before0/after0. The corrected installer passed41 independent guards, actual server preflight, exact659-file runtime image proof, health and completed idempotence. Receipt `outputs/inbox-bot-runtime-release-2026-12-11/deployment-result.json` SHAd27cb0ea…; API and one worker use imagee461afd5…; new reviewed web5dc95c23…/environment/Caddy/threeAPKs preserved. No schema, role or credential change was part of this runtime release.

Real same-chat acceptance after deployment: the template picker now shows the verified-primary requirement instead of the wrong empty approved-list message, and the owner stayed logged in with the composer available. Actual approved-template sending is still intentionally ineligible on this manual developer-test connection; no ownership/billing guard was bypassed. A fresh nativeWhatsApp hello at22:58India reached Inbox, produced a new welcome menu on WhatsApp, and its Inbox status became Read on the updated API/worker. Negative send-failure behavior was tested with controlled inputs; no live provider failure was deliberately induced.

Android0.2.8 is publicly published with full HTTP SHA proof, and the live mobile landing page now links to0.2.8. Pending Meta public feature claims are removed from homepage/navigation/catalog; social/comment public details404 and their sitemap entries are absent. Physical Android install and notification receipt remain unverified. The corporate Nexadly site revamp/SEO remains last. Meta App Review is NOT submitted; reviewer access/consent evidence and full processor-country confirmation remain incomplete. Own form publication was rejected by Meta account Integrity despite zero JSON validation errors. Chrome external onboarding remains unverified/unresolved and public new Meta signup is paused pending approval.

### Latest Meta and public availability checkpoint

This current checkpoint supersedes older full-scope-review, expired-token, inactive-bot and recording-pending notes below. Earlier own-test messaging and the published exact hi/hello bot were genuinely demonstrated. Both WhatsApp review videos and allowed-use declarations are saved; the paired-client messaging attachment was reopened and verified in Meta.

Following the user's explicit WhatsApp-only scope, the 16 deferred Facebook/Instagram/Ads requests were removed from this review draft. Exactly whatsapp_business_messaging, whatsapp_business_management and public_profile remain. Fresh UI shows Allowed usage complete; Reviewer instructions still need a legitimate separate reviewer login and an authorized recipient arrangement, and Submit remains disabled. No review submission or Advanced Access approval is claimed. Government-data history No, only the two user-confirmed handling processes, and Bluehost/India are saved. The actual hosting server is Mumbai, India; provider-wide remote-access locations are not established.

The new Cloud-API-only `Nexa Flow WhatsApp Core` configuration was created and its ID saved to the existing platform setting using reviewed, audited compare-and-set maintenance. Other settings and provider credentials were preserved. Its own-administrator signup launch opened the real onboarding screen; no new Terms were accepted and no phone was replaced. Official Meta documentation excludes developer-app-created test accounts from Embedded Signup. The separate external Chrome Feature unavailable refusal remains unresolved and must not be called fixed by a working administrator popup or a token refresh.

The approved 17-file WhatsApp-first web package is now DEPLOYED. Receipt: `outputs/meta-public-availability-release-2026-12-11/deployment-result.json`, SHA dbe2f921c94244e7db40101e83cea5ef60258d2c90a72288ba3bd8c03a33efb5. Actual isolated candidate-image compiled checks passed before cutover; the installer repeat returned already_deployed_and_verified. All three public-workflow flags are false. API, one worker, Caddy, old APKs, rollback images and unrelated environment bytes were preserved. Native Safari after reload retained the owner login, hid deferred navigation and showed Meta reconnect Coming soon / approval pending. Public homepage and feature-menu copy are WhatsApp-first. A live follow-through found residual Instagram/Messenger claims on `/features/channels`; a separate minimal correction is being prepared, with the deployed installer frozen.

A freshly generated same-scope test token was saved through the own-account UI and Meta accepted it for the exact test phone. The independently reviewed server-side exchange then succeeded with identical app/user/grants and sender ownership; the encrypted token now expires 8 February 2027 at18:31:55UTC (9 February00:01:55India). Thirty-six mocked maintenance guards passed. No Never-expiring claim is made. Fresh WABA health still reports BLOCKED with error141006, despite CONNECTED/VERIFIED phone and GREEN quality; The actual post-release delivery test passed despite this test-account health status: the unique manual Inbox verification message reached native WhatsApp and became Read; a newly sent hi reached Inbox at22:16India, produced a new welcome menu on native WhatsApp, and its Inbox receipt became Read. This is actual own-test evidence, not a claim that141006 is fixed for ordinary customer accounts.

Actual own demo-enquiry form publication was attempted once with the valid token. Meta created draft asset1425997997072073 but rejected publication with Blocked by Integrity. All four local forms remain DRAFT; no form was sent and no submission response was fabricated. Official Meta Flows error guidance identifies this as an account-integrity restriction needing provider support. Do not automatically retry/create another asset: the local service did not retain the failed provider draft association, and Meta names are unique per WABA. The exact asset is retained in form-publication-attempt.json for reconciliation.

Android Preview0.2.8 is signed, independently reviewed, pushed to its private delivery branch and now PUBLISHED at its exact new URL. The full104391264-byte public HTTP response SHA matchesbc601d6d…; HEAD/range/MIME/filename and026/027 routes also verified. Publication receipt8807c2b…; no container/env change. It is not installed or physically accepted. Its deferred Meta discovery options are hidden while existing history and Firebase/signing identity are preserved. The add-only publisher froze all six imported Caddy inputs and active routing before transfer/reload/rollback and passed68 independent local guards. The default mobile page still selects0.2.6; physical notification acceptance remains unverified. The Inbox template eligibility and bot BUTTONS failure fixes are pushed on a separate private branch and are not deployed. Corporate Nexadly revamp, animation and SEO remain last.

### Latest real demo acceptance — evening follow-up

This supersedes the expired-token and zero-recording notes below. Using the existing authenticated Safari session, the previously authorized WhatsApp-only token refresh completed and the token was saved to the same Nexadly test connection; no credential is retained in evidence. A new manual Inbox message reached the authorized recipient and became Read. A fresh `hi`/`hello` started the published welcome menu, the Demo or quote button produced its branch reply, and a subsequent operator reply reached WhatsApp. Only the approved own test sender and recipient were used.

Meta template sync imported five approved test-account templates. The existing Nexadly welcome draft was submitted through the application and visibly changed to In review; this is not approval. The Inbox picker still shows no eligible templates after exact-primary selection and refresh. Source investigation found that manual token replacement intentionally clears the ownership-verified direct-billing marker, while the Inbox approved-template path requires that marker. Preserve this boundary; do not stamp a marker or bypass billing/ownership checks to manufacture a passing send. A backward-compatible eligibility explanation is under local review, not deployed.

Real recording files now exist under `outputs/app-review-recordings-2026-12-11/`. The final corrected 75-second messaging MP4 shows the new hello, chatbot reply, visible operator compose/Send and blue double ticks. It has no audio; all 26 sampled frames match the untouched MOV after passthrough conversion. The 150-second management video records successful Meta sync and submission to In review, followed by the unresolved picker state; it is not a template-send proof. Both videos were uploaded and saved to their matching WhatsApp permissions in Meta App Review. Root reopened each dialog and verified View uploaded screencast. Both allowed-usage declarations remain unchecked, other permission/data-handling/reviewer requirements are incomplete, and the review is NOT submitted. Earlier cropped takes and whole-display diagnostics are excluded from delivery. Native WhatsApp background interaction is not proof that its window appeared in the recorded foreground. Chrome's separate Facebook refusal remains unresolved. The 17-permission Meta configuration draft must not be saved without a new user instruction.

Latest own-test incident: the user's fresh `Hi` arrived on the approved test-number conversation and started published welcome bot version3. The BUTTONS menu recorded a Meta authentication failure in `trail[].result.error`, created no outgoing message, but the run incorrectly ended COMPLETED. Root owns the live trace and credential verification; chatbot reply reviewer owns a narrow BUTTONS failure-status correction and regressions, preserving intentional message continuations and existing skip rules. No customer sends, replay, sender changes, credentials in artifacts, or token-validation bypass. Fresh Meta phone read still returns token-expired190/463; changing run reporting does not renew that token.

Logout successor is now DEPLOYED and verified, superseding the pending packaging note below: `/root/nexaflow-migration/gate-session-reattach-20261211/result.json`, receipt SHA `5aba82379411e485581b32a4f23a0bf1ab728c99ab3669520ff323ebec4819d2`. Installer repeat returned ALREADY_DEPLOYED_AND_VERIFIED.97 unit checks,10 mounted browser cases and3 controlled checks of the actual public post-deploy scripts passed; those controlled API inputs are not the user's real Chrome acceptance. API/worker/Caddy/APKs/environment were unchanged. Latest post-build cache cleanup free181.40→184.72 GiB, Build Cache0B; running and rollback images preserved.

The later THREE-file catalog/default-Android/picker-opt-in web release is now deployed and repeated-verification passed. Receipt18c68517… protects028 publication and prior17-path rollout; environment stayed byte-identical and API/worker/Caddy were preserved. Actual browser checks show /mobile downloading0.2.8, linked /features/channels no longer advertising pendingMeta channels, and normal owner Inbox login retained. Template eligibility guidance still awaits its separate API update; the new query currently receives the legacy empty list.

The own Nexadly welcome bot is active/published with WhatsApp enabled, exact `hi`/`hello`, runtimeVersion3/editRevision3. Both sender and approved recipient restrictions remain. Simulator branches pass; live reply failed as described above. Old inactive-bot notes below are historical. Chrome's separate Facebook Feature unavailable refusal remains unresolved; test-token renewal does not establish its cause or fix.

Current user priority: unexpected logout before Chrome/Meta work. Reproduced stale bearer + valid cookie returning a fresh platformSessionId for the exact same normal tenant account: existing auth gate rejects the changed full session identity and signs out. New gate-only reattachment receipt is frozen in api.ts SHA4ec01eec5dd2e6a23da31fb3818777253eded799c7b5b6b84136e7850d1c863c and useAuth.ts SHAeb8f7948507bf2835712a4bac0269c650525f61203b8203945331d8c0536e969.33 new regressions plus64 neighboring tests pass (97 total), full web typecheck/lint pass, and root10 mounted React/browser cases pass against exact files. Full ordinary session identity, stale-action cancellation, cross-account/tenant/role/version refusal, real revocation and support limits remain. Tenant-less SuperAdmin reattachment deliberately stays on its existing path. Root controlled test of actual current production UI assets reproduced the old redirect (all API/provider traffic mocked); this is not attribution to the user's native browser. Source/test pushed and verified on private delivery commitcc48565f15668c0fcd45ef5e9f797ba5287bbfee. Web-only successor packaging/review pending; NOT deployed yet. Own saved server sessions remain active; no expiry/security-duration changes justified. Chrome/Facebook native sessions are user-confirmed but not connected to the available browser automation.

Latest user-visible incident: Safari remained signed in and Quick reply populated the composer, but the own-test send returned provider `Authentication Error` as HTTP401/BAD_REQUEST. Actual sender resolution confirms Meta. The shared Meta send boundary now converts upstream401/403 and Meta190/102 to fixed, actionable502 connection guidance; other statuses and retry behavior remain unchanged. Before patch14 regression failures/6 controls; after patch126 focused tests, API typecheck and lint pass, with independent review. The one-file successor is DEPLOYED and verified: payload `5d08a1f6ec35fca16fa0e50309b95cbafe58f2c8664383860f2efdf28d5e6d33`, receipt `/root/nexaflow-migration/meta-auth-status-20261211/result.json` SHA `34362b7172e6e5c84cf69aa025b04017ecda29f7c4fb15ed6929fb3f364e0f34`. Root44 installer guards and live preflight passed; actual built image passed8 network-disabled compiled-provider cases before cutover; repeat installer returned ALREADY_DEPLOYED_AND_VERIFIED. API and one worker share the new image,31 runtime proofs pass, and existing web/Caddy/APKs/environment are preserved. Public health/customer/login return200 and actual anonymous Inbox access still returns401. No extra provider send or token renewal has occurred; this incident does not prove the earlier unexpected-logout cause. Draft forms and response/trigger services additionally passed57 focused tests; no genuine Meta form submission was performed.

This section supersedes older deployment/pending notes below. Current production customer and campaign receipts are in `outputs/customer-bug-deploy-2026-12-11/production-result.json` and `outputs/campaign-dispatch-rebase-2026-12-11/production-result.json`; both deployments completed and were verified. Do not rerun older installers.

After the latest Meta error-classification build, unused build cache was cleaned again: free181.50→184.86 GiB, Build Cache0B, with service identities and all images unchanged. No volume or rollback image cleanup. Fresh browser-automation connection list still has no Facebook sign-in; a Continue connection card is offered for normal sign-in/save, distinct from the existing native Safari session. Do not extract Safari cookies or reuse VPS credentials for Meta.

- User authorized a fresh code/security/bug pass, test-sender-only verification, reviewed fixes, and unused VPS cache cleanup after builds/checks. One Standard offline source security scan is sealed with eight source-validated findings. All eight remediations plus a support credential-router sibling follow-up are now reviewed and DEPLOYED through the exact12-source guarded successor. Payload `a869d6cf6e62e6039ea8f22e3e80172cf8fd32b840ecfe27f612fe99b1916f27`; installer `8c0a8989c4e8531366202df5401ffa688b9ae0ebf93e262db46c9bee83b09f23`. Actual receipt is `/root/nexaflow-migration/security-controls-20261211/result.json`; root idempotent rerun returned ALREADY_DEPLOYED_AND_VERIFIED. API and one worker share the verified new image; web/Caddy/APKs/environment and30 runtime source proofs passed. No schema or customer data migration.
- Final local tests:5,947 passed, zero failed,238 skipped across589 files; no-emit API typecheck and changed-runtime lint pass. Both independent reviews, root66 installer-guard rerun and actual VPS read-only preflight passed. Source/tests/policy are pushed to private delivery commit `4a50493fc0221ec69900c9c61df4b7084b0d937a`; main unchanged. Skipped/integration/provider tests are not live acceptance.
- VPS unused build-cache cleanup completed after the build. Free space increased from175.05 to185.48 GiB. Services, all tagged images and rollback images were unchanged; no volume/image/data prune was used. Post-deploy saved-form/quick-reply/test-bot simulator readback passes; current Meta health still reports invalid credentials.
- Current own-test diagnostics still return `unavailable / invalid_credentials`. The saved Nexadly chatbot remains inactive/unpublished with WhatsApp disabled, and its template is an unsubmitted draft. No new provider sends, video recording, upload or App Review submission is verified. Chrome/external Meta refusal and the unexpected browser logout remain unresolved operational symptoms.
- Latest additional request, explicitly **last after all current work**: revamp the corporate Nexadly website, improve its visuals and animations, and improve SEO. Inspect canonical site/source, indexing directives/sitemaps, brand discovery and website-development service pages before edits. Verify actual indexing/search evidence; do not promise a ranking or confuse the corporate site with the WhatsApp portal. Preserve the current fix/test/release priority, then execute this website work.

## Latest verified Dashboard and Android alert checks

- Dashboard sibling-key and manual token-control corrections are DEPLOYED, payload `f194f4d8e1f53993d7f2699e296966f2ed5dd46bb5c29a910a7892fbdbaf5fb2`. Fresh Safari reload and All-to-primary selection each showed one health card. Unsaved token-form acceptance passed without changing saved credentials. API/worker/environment were preserved.
- User confirmed Android Preview **0.2.6**. The retained published APK disables both native push flags. Live API Firebase sender fields/project match the preview client, and a bounded Google sender-authentication check returned 200 with a token; no token was logged or saved. The account's one Android registration is from November 22. Physical alert delivery is unverified.
- Android token-rotation registration correction is reviewed locally; focused mobile checks passed. Successor Preview0.2.7/code8 is built and published at `https://whatsapp.nexadly.com/downloads/Nexa-Flow-Preview-0.2.7.apk`;187 mobile tests/types/lint, independent signature/flags and full public checksum pass. Physical phone update/alert acceptance remains pending; public default link stays0.2.6 until that acceptance. The Expo clean-by-default incident is recovered with exact original signer and existing Firebase public identity; build docs now require `--no-clean`. Publication basename-hash error was resolved through separate proof-only recovery without changing original failed evidence.
- Campaign installer receipt-schema mismatch was caught and corrected before execution; 32 mocked guards pass. Root-approved read-only live preflight passed against the exact current API/worker baseline;32 installer guards pass. Campaign changes are not deployed.
- Real Meta recordings/uploads remain zero, review remains unsubmitted, and Chrome/external-account login remains unresolved. Native recording still needs the unconfirmed manual Record step. See `outputs/own-workspace-audit-2026-12-10/CURRENT_STATUS.md` and `latest-live-checks.json`; older sections below are historical when they conflict with these verified results.

## Latest live Nexadly tests and remaining review work — 10 December 2026

This section supersedes older pending-delivery/session notes below. User wants the real review videos completed first, then comprehensive feature tests, and explicitly retains Ads/Marketing permissions. All changes must be shared fixes, never a hard-coded customer-number workaround.

- Own Nexadly workspace: Meta-issued test sender saved after unchecking an inadvertently selected Clear stored token option. Root then used the existing Re-subscribe webhook action and observed Meta confirmation. A fresh native recipient reply reached Nexa Flow Inbox; an app text reply and a location message reached native WhatsApp. These are genuine live results. The original customer-number Hi incident remains distinct.
- Recipient verified: user explicitly authorized using their own native WhatsApp profile number with Meta. Meta API Setup sample template was sent and visibly received. No tokens or OTPs belong in task artifacts.
- Review: ten intended-use descriptions saved incomplete, and public-profile allowed-use declaration saved after exact user approval. Responsible company and country entered. Data handling facts, reviewer access, additional permission-specific real evidence and final submission remain incomplete. No new review recording or upload has happened. Native recorder startup is not available through the current controls; user was asked to start a credential-free selected-portion recording. Do not claim recording has started until actually verified.
- Current live Dashboard bug: only one number is configured (quota1/10), but three identical Selected number health cards are visible. VPS source has one HomeNumberHealth call, so do not delete numbers. Candidate is identical React sibling keys for health and primary-payment components. UI reviewer owns reproduction/fix/regression, not yet deployed.
- Local WhatsApp Settings UX correction: replacement and removal token actions are mutually exclusive, removal control only appears for a stored token, and conflicting submit states get specific feedback. Web typecheck passed. Not deployed.
- Campaign audit:13 local suites/218 checks passed; additional isolated audit reproduced one-time dispatch lacking current tenant/parent/campaign-feature checks. Campaign reviewer implemented a narrow service/test correction; six related suites/104 checks passed, including11 new regressions. Root independent review in progress; no worker rollout/push yet. Keep worker release separate from Dashboard/UI.
- Small Nexadly keyword bot, app template send/create, real campaign, eligible-agent round robin, Instagram DM and Android device checks remain pending. Business Admin alone is not an eligible auto-assignment agent; use actual permitted test agents/leads without inventing results.
- Chrome/Edge Feature unavailable: popup works, Meta external login is still unproven. Exact saved signup config requests eight permissions and explicitly limits Standard Access to app-role users. App publication and saved declaration are not Advanced Access approval. Do not remove scopes, bump versions or disable security on speculation.


## Super Admin plan actions and WhatsApp feedback — 10 December 2026

User additionally requests fixing manual plan-request Activate, making customer plan assignment easy to find, correcting a deregistration dialog that does nothing after typing the phone ID, and a distinct full WhatsApp number/data reset control.

- Billing owner: exact pre-edit snapshots, request-bound and retry-safe plan activation through the existing Owner-only subscription endpoint; live request state and feedback on its own row; prominent plan assignment and a customer-detail shortcut preserving the selected customer. Preserve existing payment/invoice/tax rules, authorization, tenant lock and subscription lifecycle behavior. No live plan activation is authorized merely for testing.
- Number UI owner: exact pre-edit snapshots of number details and WhatsApp settings; make disconnected/unknown registration state explicit, retain CONNECTED plus exact typed-ID safeguards, keep pending/result feedback visible at the action, and do not label known Meta-disconnected registration as healthy Connected. No real deregistration/re-registration/reset as a browser test.
- Full WhatsApp data reset: user distinguishes this from the existing connection reset which preserves history. Map WhatsApp-only rows, shared contacts, billing/audits, inbound callbacks and queued sends before implementing a separate preview/confirmation flow. No live data erase or generic tenant purge. Preserve the frozen durable-Inbox API package.
- Validation: share one Next development instance at port 4317, reuse existing cache, mock provider actions, run meaningful focused tests and appropriate typechecks. Independent final review precedes guarded rollout; local checks are not production acceptance.

Current terminal access: user completed a fresh Bluehost/in-app VPS login. Correct host/IP verified. Native terminal hidden inputs are unsuitable for selector actions; clicking the visible terminal canvas and using focused input works. Provider output appears after a short transport delay, so verify visible command/prompt/result before dependent actions. No extra user test command is needed. Docker unused build-cache cleanup completed successfully (14.41 GB reclaimed); database, media volumes, running services and rollback images were not pruned.

Final plan patch independently passed14 API and20 browser checks. Eight-file combined Inbox/plan/number-feedback release was root-reviewed, packed, pushed as private delivery artifacts at6419754e51bf129c653e4ff4d183a66c9f722636, and DEPLOYED successfully. VPS receipt and console report deployed with matching payloadd59c96e205ab68857a1489bcee283ce0664ed7938318d4444e3daf7724fd59aa, worker/environment unchanged; guarded source/image provenance, service contracts and API/web health passed.

Separate one-file auth refresh-lock correction also DEPLOYED successfully. Receipt payload `0d236881b14de74f6e269a25fe5cc9e0242421bdb7404c5e17358d438024be18`, API/worker/environment unchanged. Source hash0f9062c4acab94bf6c67033084edea62f753c1216e5891435f30c16473d16012;69unit and15production-mode browser checks, types, full web build and independent review passed. Canonical production logout cause remains unproved: live origins/CORS metadata all match, and aggregate401 counts are not user-bound. Private delivery artifacts and safe probes are at432450721a7aeb3ed655a4e89d591f7b27b84cd8. Full reset remains design-only; custom-role session-hour parity in the canonical cookie path remains a separate follow-up.

Post-rollout public checks: API /ready, login and all four policy pages return200. Final disk usage16GB/193GB with178GB free after cleanup and both builds. Keep essential build cache and rollback images; do not repeatedly prune. See outputs/meta-current-primary-2026-12-10/LIVE_RESULTS.md for actual provider/token/count findings. User has not yet sent the requested new-primary test message, so real incoming delivery remains pending.

Meta Connect now external-access investigation: user confirms DIFFERENT Facebook accounts in Chrome vs Safari. Fresh dashboard shows Published, but Embedded Signup production approval pending and App Review draft Not submitted with final Submit disabled. Own app-role success does not prove external customer access. Launch core matches current official v4 sample; no Chrome-engine or request-parameter bug is established. Do not grant a customer an app admin/developer role as a workaround. Required review descriptions, permission-specific videos/data handling/reviewer instructions and external approval remain. See outputs/meta-login-availability-2026-12-10/EVIDENCE.md.

User replaced the primary number: old cmxhmobul00138xq99xo67par is disabled, current cmxhq11fk0016oqtt3p87i4pj is primary in the same workspace. Current Safari shows phone CONNECTED, quality GREEN, messaging BLOCKED and a billing warning. Old fixed-row probes correctly refuse the primary change; use the new read-only current-primary probe and verify live WABA health/grants before attributing cause. Earlier zero-inbound/old-number findings below are historical.

## Missing inbound Hi and Meta setup alerts — 10 December 2026

User explicitly requests diagnosing and fixing the migrated Cutz & Bangs WhatsApp number's missing inbound message and missing Needs attention payment warning. First verify same workspace/phone, provider webhook delivery/subscription and durable Inbox persistence; never attribute inbound loss to a billing error without delivery evidence. Reuse existing tenant/number permission checks and signature validation. No blind token rotation, phone re-registration, payment/card changes, replayed customer messages or new schema.

Observed: Safari Cutz & Bangs Inbox has zero chats with All numbers/All statuses; saved primary Active. Live number health returns phone verification EXPIRED and messaging/WABA BLOCKED. WhatsApp Settings confirms Cloud API connected and billing action_required (141006). Needs attention still counts zero requiring-action numbers. Its service only reads saved number status/quality/accountStatus and does not aggregate live health/payment. Correct health reporting must preserve unknown/provider-unavailable states and number access, without falsely labelling card absence as proven.

Production trace prerequisite: current Chrome terminal is an unrelated Adgrowly server. Existing hosting sign-in was restored, but its visible inventory does not include target 129.121.186.160. User asked to open the correct existing console; no commands or changes were made on the unrelated server. Code investigation continues independently.

Latest live acceptance: [Meta/WhatsApp acceptance snapshot](docs/LIVE_META_ACCEPTANCE_2026-12-10.md). SDK popup fix and Retention API/single-worker correction deployed and verified; Meta terms action-time confirmation, account onboarding and real provider tests remain pending. Earlier build-pending notes below are chronological.

Verified follow-up: correct new VPS access restored; zero stored WhatsApp inbound/chats; exact receiving-number mapping, WABA app subscription, canonical callback and messages event subscription confirmed. Live health block is WABA payment error 141006; phone remains CONNECTED despite code verification EXPIRED. Needs attention live checks deployed and verified in authenticated Safari (two detected issues). Sixteen route tests and API/web typechecks passed. Private delivery branch includes source patch and installer. See outputs/inbox-attention-2026-12-10/live-findings.md.

Latest incoming investigation: the user confirms a new Hi was sent and shows two ticks. Do not ask them to send it again without a concrete reason. A subsequent 40-minute Caddy webhook aggregate was empty and API error-pattern counts were empty; this does not establish why Meta did not deliver this particular event. Inspect the stored customer token's actual WhatsApp grants and the completed-signup Messaging account, rather than assuming app publication or a saved subscription proves delivery. Meta's sending-health payment block and separate OTP code status do not prove incoming delivery failure.

Shared reliability correction is reviewed and packaged: ordinary messages previously received HTTP 200 before durable persistence. The scoped correction waits for the full inbound batch, returns 503 on persistence failure, saves consent atomically in message order, and defers media/notification/automation work. Missing or invalid sender phone identifiers fail before contact writes instead of merging username senders as +undefined; full BSUID identity/reply support remains a separate follow-up. Eighty-six tests across seven suites and API typecheck passed, as did independent review and four rollback checks. Three API runtime files only; guarded deployment is pending. This confirmed code defect is not yet proven to explain the user's Hi. Exact pre-edit snapshots and validation live under outputs/inbox-durable-ack-2026-12-10. The immutable API installer and review artifacts are pushed to the private delivery branch at d565a5ed77846b5899acb6d52d93358bacdd9f64. The read-only actual Meta grant probe is also pushed. Neither was executed in production. A fresh Bluehost terminal for the correct VPS is open in the in-app browser at its password prompt; authentication takeover was requested. Do not make browser calls until the user returns control. Resume with the grant probe, then the guarded installer and actual delivery verification; do not request another Hi merely because local tests passed.

Meta review evidence status: outputs/meta-app-review-2026-12-10/review-description-and-evidence.md is a written draft and recording checklist. It is not a completed video, upload or review submission. The authenticated Embedded Signup Builder still reports that production approval is incomplete. Record real authorized provider outcomes before attaching scope-specific evidence.

## Meta provider setup and automatic customer connections — 10 December 2026

User explicitly authorizes completing Nexadly independent Tech Provider setup, public privacy/terms/refund/deletion pages, live Super Admin credentials and customer Connect now flows while retaining manual fallback. Customer WABA payment stays with Meta using the customer payment method; do not attach a Nexadly shared credit line.

Bounded implementation plan (authorized scope reconciliation):
- Root: Meta/Super Admin UI, exact credential/domain/config matching, policy review and bounded deployment. Verify saved state and final customer/reviewer flow; do not equate app review draft with submission or approval.
- Policy owner: four factual public legal pages, shared links, sitemap and focused tests; preserve current order terms and CMS precedence, with no invented refund promises.
- Backend owner: existing-service-pattern Facebook Login OAuth for publishing via /api/v1/social/meta/oauth: readiness, start, public callback, actor-bound attempt inspection and explicit asset selection. Use Redis one-use expiring state plus per-attempt HttpOnly browser nonce; encrypted pending/provider tokens; tenant/user/session/role/product/channel checks at persistence; no schema change. Retain manual SocialAccount APIs.
- Frontend owner: shared Connect now flow in Social and Connected Channels publishing section, full-page allowlisted Meta redirect, explicit Page/professional-Instagram selection, return IDs only and Advanced manual fallback. Do not present it as a native IG-DM/Messenger connection without corresponding backend support.
- Verification: wrong/expired/replayed state and browser/actor/tenant binding; denied/revoked scopes and assets; no credential leakage; no overwrite without selection; existing manual flow plus focused local browser checks. Real Meta grants, publication and provider approval remain separate acceptance.

Current verified progress:
- Meta app credentials and Embedded Signup configuration saved through Super Admin; saved-app Graph validation succeeded. No Nexadly shared credit line configured.
- Official 1024px app icon uploaded and saved. Meta app is now Published, verified on its dashboard after explicit user instruction. Implemented publishing/messaging permissions appear in the review request list; evidence and reviewer access are incomplete and the draft is not submitted.
- Eight-file public policy patch deployed to the verified new VPS. All four routes passed container checks and independent external HTTP 200/content/address checks. Database, environment and APK were excluded.
- Frozen Meta Connect now package deployed successfully: API/web healthy, policy content correct, OAuth route auth guard passes, worker unchanged. Real Meta authorization remains separate acceptance.
- User additionally authorized Nexadly-owned Google/YouTube API setup for publishing, comments and live chat. Isolated six-file browser credential inclusion, strict HTTPS callback nonce handling and callback-query log redaction patch deployed successfully; API/web and both OAuth auth guards pass, policies preserved, worker unchanged. Separate YouTube client and Data API are configured; stdin-only four-key env installer succeeded, API healthy and one existing worker running with distinct original images preserved. Actual channel consent remains pending. Preserve separate Google Login credentials.
- Nexadly Google account and existing Nexa Flow Cloud project confirmed. Homepage/privacy/terms URLs saved; OAuth app remains External Testing. Meta app icon, domain, terms/deletion instructions, publishing callback and SDK launch origin saved. Ads/signup redirects saved. WhatsApp dashboard webhook callback/token and subscriptions remain empty; provider verification, real connection tests, evidence and final submission remain outstanding.
- Follow-up API scope/logging fixes are reviewed (65 connector tests, 14 logger tests and 20 mocked deployment/rollback cases). Self-contained artifact and read-only subscription inspector pushed to private delivery commit `cdf1125c4194b754bb7f52c7c75c1c1a4a2e8ca9`; this follow-up is not deployed. Existing Business Admin password login is a required manual step before provider consent testing; further browser control waits for the user to return.
- Bounded public exposure checks: ten sensitive APIs deny unauthenticated access, sixteen sampled public scripts had no bounded credential-pattern matches, and serializers omit secret values. This is not a full security audit. Evidence: outputs/public-exposure-2026-12-10/bounded-review.md.


### Critical automation authorization check — current user-directed launch review

- User explicitly asks all critical flows working and code checked, with actual Meta connection testing last.
- Verify Retention autopilot/Drip dispatch rechecks active business and parent, product/module/automation entitlement and contact consent before provider sends. If the suspected omission is confirmed, add the smallest existing-pattern dispatch guard and focused regressions without database changes or changing opt-out/UNKNOWN/idempotency behavior. Keep live autopilot acceptance pending real configured sends.
- UI owner may implement this bounded fix after confirming the full worker path. Root owns shared build/deployment and preserves currently configured credentials and single-worker execution.

### WhatsApp SDK readiness correction — 10 December 2026

- Root authorized correcting the shared SDK loader after public-source reproduction showed that bootstrap onload returns a queued FB stub, whose captured reference can remain stale even after window.FB becomes real. Wait for documented fbAsyncInit readiness, preserve the 15-second timeout/retry, coalesce concurrent loads and initialize each ready SDK/app pair safely. Add delayed-real-SDK, stale-reference, timeout/retry and existing-real-SDK regressions. Do not change signup options, grant assets, register a phone, attach billing or claim the live provider connection succeeded. Root owns deployment and live browser acceptance.

## New VPS deployment and corporate migration — 5 December 2026

APK landing-page follow-up: the deployed `/mobile` still referenced Preview
0.2.4 after the new 0.2.6 APK upload. The shared download URL/version are now
corrected locally; both focused desktop/mobile browser cases pass. The bounded
fix is pushed on `codex/android-preview-026-links`. Live web deployment is complete: `/mobile` shows 0.2.6 and the new APK URL
returns HTTP 200 with 103,398,449 bytes. The old label/link are absent.

Main deployment and DNS cutover are live on `129.121.186.160`. The corporate
website, original production data, queues, media/downloads and white-label tunnel
were migrated from `129.121.171.118`. The old worker/API/tunnel are stopped and
its web edge forwards to the new HTTPS origin. Final source snapshot:
`76891c3cf2359679c8bb612d543284f7507f9c25` (local snapshot branch; no main push).

Actual production-image startup caught a missing shared Zod dependency; the
Dockerfile now copies shared production dependencies and validates imports.
The final 96-migration upgrade, 10 deployment checks, public HTTPS, DNS,
one active worker, SMTP connection and APK download checks passed.

Incoming Google MX preference was corrected; new inbox receipt, real provider
sends, authenticated post-cutover login and physical Android tests remain.
SMS has no configured gateway keys. GitHub production target/SSH retarget is
still an access-dependent follow-up. Full evidence and rollback constraints:
`docs/VPS_MIGRATION_2026-12-05.md`.

## Complete current launch work before deployment — 5 December 2026

Active user instruction: finish incomplete product, automation/live readiness,
Android, Learn Hub and developer documentation first; deployment starts only
after that work. This does not authorize a production rollout in this stage.
Preserve stored customer data, drafts, prices, explicit channel assignments and
provider consent. Source implementation, configuration, local verification and
real provider/device acceptance must be reported separately.

- Root: reconcile current gaps against code, repair production API/worker
  configuration forwarding, prepare reproducible release acceptance and preserve
  isolated data. Shared builds, API/runtime and browser runners have one owner.
- Mobile owner: fix forward-compatible channel parsing and native Inbox search/
  unread behavior, align role-aware workspace/help handoffs, verify Android
  tooling/artifact without changing signing identity or publishing.
- Learn/docs owner: update actual Learn Hub and public/authenticated developer
  pages and examples to match SMS/Email, Instagram DM and all three YouTube
  workflows. Preserve public-key versus browser-session API boundaries.
- Automation owner: audit dispatch/startup/stop contracts and close the concrete
  unconfigured Email transport queueing gap with metadata-only readiness; retain
  draft saves, UNKNOWN handling and recipient permissions.
- Complete the existing Ad Analytics daily-data gap with account-scoped Meta
  daily buckets, date/account/session guards and accessible chart/table; do not
  infer an unrecorded CRM conversion funnel.
- Add an explicit native Twilio SMS connection while preserving older generic
  proxy presets. Fixed provider transport, encrypted credentials and existing
  claim/UNKNOWN protection remain; no fake handset delivery status.
- Local implementation and acceptance completed for the bounded current slice.
  Final evidence, Android APK and explicit remaining provider/device/product
  blockers: `docs/PRE_DEPLOY_COMPLETION_2026-12-05.md`. Deployment has not begun.
  Broad blueprint backlog remains explicit; do not label missing grants, real
  delivery or physical-device checks as completed.

## Fresh marketing/chatbot workspaces and complete YouTube scope — 5 December 2026

Accepted local build **`8ZLjXkunC9AjAt0vg1rEI`: 167/167 browser cases passed**,
with zero failures/skips/flakes/retries/runner errors. Separate API checks
passed 166/166 and disposable PostgreSQL cases 8/8. Normal login covered 40
actual theme/viewport views with no overflow, client error or non-auth write.
Build/types, scoped lint (three existing Instagram memoization warnings),
migration/worker rehearsal and unchanged protected-data snapshot are recorded
in `docs/FRESH_MARKETING_CHATBOTS_2026-12-05.md` and its accepted receipt.

Implemented under the user's explicit instruction to retain SMS marketing and
email marketing, provide Instagram DM chatbots, remove broken/duplicate UI and
freshen the workflows. The user clarified YouTube requires all three: video/
Shorts publishing, public comment automation and live-stream chat chatbot.
Root owns shared navigation, integration, canonical additive schema/migrations,
runtime/build and acceptance. Disjoint owners handle SMS/Email, Instagram DM
workspace, and YouTube respectively. Existing drafts, tenant permissions,
prices, stored history and valid legacy routes remain. Remove misleading or
nonfunctional entry points, not customer data. Instagram reuses the durable
native flow/AI engine and explicit account bindings. YouTube reuses encrypted
same-channel OAuth and publishing/comments; live chat gets separate durable
settings/receipts, explicit enable/stop, provider-paced polling and uncertain
send protection. No actual provider grant, message, upload, Meta/OTP action,
production migration/deployment or repository publish occurred in QA. Actual
provider acceptance remains pending configured senders, account connections,
Social Publishing provisioning and explicit enabled rules/flags. Meta/OTP stays
deferred. Previous 64/119-case results below retain their historical scope.

## Commerce and SMS screenshot continuation — 5 December 2026

Accepted local build **`V45vYeEdlrxecGBMoPC1m`: 64/64 browser cases passed** with
zero skips, flakes, failures or runner errors. Normal customer login covered 28
non-mocked light/dark desktop/mobile views with no document overflow, client
exception or non-auth mutation attempt. Build/TypeScript, scoped lint (zero
warnings) and whitespace checks passed. See
`docs/COMMERCE_SMS_UI_ALIGNMENT_2026-12-05.md` and
`outputs/commerce-layout-2026-12-05/accepted-verification.json`.

Under the user's screenshot comparison request, Catalog owns product/
settings views, search, availability and table/grid while retaining current edit,
Meta ID and number preference actions. Orders owns search/source/status filters,
table and existing detail/status/create/delete workflows. Stores adds a saved
connection table with canonical setup links and reported metadata. SMS separates
compose, templates/schedule, history and provider settings while retaining drafts
and existing request/permission boundaries. Root owns shared navigation, runtime,
build and acceptance; delegated owners use disjoint files. No fake stock counts,
Meta approval, separate payment/fulfillment state or unsupported sync controls.
No schema, provider/OTP, price, production or repository publishing changes.
The preceding 119-case result remains evidence for its prior immutable build;
those overlapping older counts are not added to the new 64-case acceptance.

## Accepted screenshot UI corrections — batch begun 4 December 2026

**Shared build `LhqpiDMiqxak8f6BmNrMl`: 119/119 related browser cases passed**,
zero skipped/flaky/unexpected/runner errors. Screenshot hierarchy now covers
Comment to DM, Channels, Social list/composer, Meta campaign overview and AI bot
editor. Mobile hidden-label overflow and retained private LinkedIn photo preview
are corrected. Existing API/schema/roles/prices/send boundaries are preserved.
Build/TypeScript, scoped lint (four recorded warnings) and diff checks passed.
No commit/push/provider action/production release; Meta/OTP remains deferred.
Native Safari final check timed out and is not certified. Full daily Ads/funnel,
AI commerce/hour capabilities and other documented backend gaps remain open.
See `docs/SCREENSHOT_UI_ALIGNMENT_2026-12-04.md` and
`outputs/reference-layout-2026-12-04/accepted-verification.json`. Prior 107/111/743
counts are separate overlapping evidence, not additive results.

## AI chatbot configuration hierarchy — 4 December 2026

**Source frozen; shared-build verification pending.** The supplied reference
maps to `/ai-agents`. Reorganize only its existing bot editor into a wider native
dialog with Basic settings, Persona, Model/response, RAG, Allowed actions,
separate reply-channel setup and Fallback sections. Persona starters require
explicit replacement confirmation for nonempty text and retain the other draft
fields. Show actual saved KB entry count and truthful stored-order lookup help.
Preserve existing provider/model/custom values, payload, DRAFT/publish lifecycle,
Playground and native channel binding flow. Four meaningful UI preservation/
save-retry/mobile cases are authored; scoped lint/diff checks pass. No invented
store stock/cart/coupon/checkout, per-bot hours or unsupported channel fields.
See `docs/AI_BOT_EDITOR_UI_2026-12-04.md` for those backend gaps. No API/schema,
provider action, user draft mutation or server/build operation by this task.

## Screenshot-driven UI correction plan — accepted below

User supplied WhatsOmni Comment to DM, Channels Connect and Social Posts/list/
composer references and identified the visual mismatch. Root owns Comment to DM
listing layout; delegated owners handle Channels Connect and the bounded Social
comparison. Preserve existing APIs, roles, saved-state semantics, editor/send
boundaries and Nexa Flow/partner branding. Match the reference hierarchy through
summary strip, toolbars, semantic tables/cards and previews; do not invent live
monitoring, provider delivery counts, unsupported connectors or post metadata.
One root-owned shared build follows source freeze, then meaningful controlled
UI checks plus actual read-only local observations. Earlier 107 acceptance is
historical for this new source. Meta/OTP stays deferred.

## Final UI continuation acceptance — 4 December 2026

**Build `t2yZBnuCLfC37sls3GtYO`: 107/107 browser cases passed**, zero skipped,
flaky, unexpected or runner-error cases. Inbox saved Bot status and long-label
layout, Agent readiness/exact-chat links, Partner modal/account safety and
Product Access target selection are accepted for this bounded local slice.
All four previews share the build. Final actual Inbox and Partner/Admin reads
and Safari's existing customer Inbox were checked; no actual message, invite,
provider effect or production release occurred. Meta/OTP remains deferred.

Inbox passed 84 API/router and eight disposable PostgreSQL predicate cases;
API types, shared build, scoped lint and diff checks passed. Older 111/743 runs
and preceding Agent captures retain separate provenance and are not added.
See `docs/UI_CONTINUATION_2026-12-04.md` and
`outputs/dec4-current-ui-backend/ui-continuation-verification.json`. Full
reference parity, modular recurring quotes, Ads follow-up and live-provider
acceptance remain explicit unfinished scope.

## Customer and Agent UI readiness follow-up — 4 December 2026

**Accepted local slice on `PPN5RHyYgex_HyCss5sjA`.** A separate normal-login
Customer/Agent pass opened 32 page/theme/viewport combinations on the existing
`7ImTnrCkxkZs7ua1s6hEP` baseline: Website live chat, Chatbots list/dialog/existing
editor, Social Publishing, Contacts/import dialog, Agent Queue/tasks/leads.
No client exception or document overflow occurred; the existing chatbot draft's
before/after hashes match. A request-only guard blocked automatic Agent presence
heartbeats; no API response or authentication was fabricated in this actual pass.

Controlled 503 fixtures reproduced false “caught up” Queue success and empty
Leads columns without Retry. My leads also had unreadable grey surfaces in dark
mode. The two Agent pages now distinguish loading/error from true empty data,
provide Retry/Refresh, preserve captured account/abort boundaries, serialize lead
moves and use shared column surface tokens. Fifteen focused browser cases are
authored, including exact thread/channel links and a 100-chat cap disclosure;
scoped lint/diff checks pass. All 15 pass in a corrected tests-only run on the
same build (5.5 seconds, zero skips/flakes/errors); eight new normal-login Agent
Home/Leads captures confirm current light/dark desktop/mobile layout. This does
not inherit or add to the preceding 111-case acceptance. No Inbox/API policy/source,
existing draft, provider connection or live data was changed. See
`docs/CUSTOMER_AGENT_UI_REVIEW_2026-12-04.md`.

## Prior local acceptance — 4 December 2026

Final build **`7ImTnrCkxkZs7ua1s6hEP`** is locally accepted for the bounded
follow-up slices below:

- **111 targeted controlled browser cases passed**: 40 plan/Contacts/comment/review,
  43 content/pricing/retail, 17 operational and 11 Billing/subscription cases.
- **Actual normal-login Super Admin**: all 43 visible menu screens, headings and
  one main landmark each; 38 safe control flows; no failed flow, client exception
  or non-auth write. This is separate from intercepted browser fixtures.
- **Final actual API**: 19 checks and Customer, Super Admin, Partner and Agent
  logins. **Disposable PostgreSQL**: 9 Telegram and 5 YouTube acceptance cases.
- The **743-case broad pass on earlier candidate `9hnrAhBO5qhz3cjPsCMZQ`** is a
  historical baseline, not a rerun of the final edited source. Do not add it,
  earlier overlapping batches or actual reads to the 111-case count.

Existing API policy, tenant boundaries and published prices remain unchanged by
these UI alignments. Telegram transport and YouTube comment provider effects
stay default-off. The actual sample has no `social_scheduling` product entry;
its denial/readiness state remains truthful. No real provider grant, reply,
invitation, credit/payout, paid ad or production deployment occurred. Direct
verified customer WhatsApp billing remains with Meta. Remaining reference gaps
and live-provider acceptance are not marked complete by these local checks.

See `docs/CURRENT_LOCAL_VERIFICATION_2026-12-04.md`,
`docs/SUPER_ADMIN_ACTUAL_ACCEPTANCE_2026-12-04.md` and
`outputs/dec4-current-ui-backend/channel-admin-verification.json`. Older task
implementation notes below retain their dated context; this reconciliation is
the prior accepted summary and does not sum overlapping historical runs.

## Final Super Admin action-policy alignment — 4 December 2026

Complete 43-surface source audit found four remaining write-affordance mismatches
(Partner applications, customer referrals, legacy commercial planning and Billing
subscription assignment/activation). See `docs/SUPER_ADMIN_ACTION_GUARD_AUDIT_2026-12-04.md`.
This task's two Owner-only review/referral pages pass all 17 controlled
role/read-failure/late-actor cases on final build `7ImTnrCkxkZs7ua1s6hEP`.
They are part of the 40-case plan/Contacts/comment/review run (27.2 seconds,
zero skips/flakes/errors); scoped lint and diff checks pass. See
`outputs/final-plan-contact-review-2026-12-04/verification.json`. No policy
expansion or real invite/credit/payout occurred. Root/delegated owners handle Billing/pricing.

## Super Admin catalog controls — 4 December 2026

Follow-up source: the plan policy panel renders all five backend channels with
Telegram explicitly default-off and a bot cap; Contacts exposes the Telegram
source; Social comment load denial has useful readiness copy and Retry. New
five-channel/CAS/contact/readiness fixture cases pass on build
`RpdpZFssJTCxFwnkUsLTf` (22 targeted cases, 17.7 seconds, no skips/flakes/errors).

**UI alignment, P2.** Products and Credit Engine edits follow the existing
OWNER/OPERATIONS tenant-mutation policy. Ordinary Partner tier, bundle,
assignment and plan-level edits remain OWNER-only; fee-paid dates remain
OWNER/FINANCE. Keep read selectors/refresh, block writes after failed reads,
and remount editors on verified actor/role changes. Three page changes and
11 focused browser cases pass on build `9hnrAhBO5qhz3cjPsCMZQ`; scoped web
lint passes. No API policy, rule or price was changed.

## Super Admin permissions and response contracts — 4 December 2026

**Implementation, P1; follows the accepted UI batch.** Apply the existing
platform staff method/path policy to the shared provider, vault and domain
routers. Plaintext platform-key reveal is OWNER-only, including case-insensitive
Express path variants. Preserve customer/partner/custom-role and first-term
guards. Replace raw tenant/user management responses with explicit public
query projections and DTOs; preserve directory/detail/create/update workflows.
Verify synthetic secret canaries and real-router denials before a runtime check.
No live settings, credential reads, provider actions or pricing changes.

## YouTube comment replies and Telegram transport — 4 December 2026

**Implementation, P1; newly requested scope.** Follow
`docs/SOCIAL_REPLY_AUTOMATION_IMPLEMENTATION_PLAN.md` for explicit same-channel
YouTube re-authorization and default-off public keyword replies. Root owns the
canonical additive migration, client generation, isolated old-to-new upgrade,
local data-preservation check and worker/route registration. The Social comment
implementation and five browser cases are now authored;
110 focused intercepted-provider tests and scoped API/web lint pass. The combined web build passes; parent
canonical database rollback/concurrency acceptance and designated real-provider
acceptance remain separate. The five browser cases pass on
`9hnrAhBO5qhz3cjPsCMZQ`. The provider flag stays off; no live reply occurred.
Existing upload
scheduling is separate. LinkedIn comment monitoring lacks required approved
grants and automated member DMs are outside its published API contract; expose
that boundary instead of enabling a nonfunctional action.

Follow `docs/TELEGRAM_IMPLEMENTATION_PLAN_2026-12-04.md` for verified bot
connections, durable update receipts, authorized destinations and actor-bound
send/schedule ownership. Start with a tested fixed-host, bounded Telegram text
transport while root finalizes the additive model/channel contract. Telegram
stays unavailable until real ingest/send/handoff/scheduling and permission
checks pass. No actual bot connection, OAuth grant or public reply during QA.

## Inbox assignment badge overlap — 4 December 2026

**Implementation, P2.** The supplied screenshot confirms assignment labels and
count badges overflow the four-column chat-list layout. Keep the four actions
and API-derived counts, use two columns with wrapping within each button, and
check 320/390/1024/1440 widths in both themes with large counts. Preserve exact
accessible totals, selection semantics and number/assignment permissions.

## Growth tools navigation, Website chat and Social Publishing — 4 December 2026

**Implementation, P1; authorized UI/backend follow-up.** Preserve the desktop
sidebar viewport during client-side page navigation, scoped to the current
workspace/user/role, without changing authorization or preventing content loads.
Reproduce the Growth tools jump and verify navigation does not reload the page.
Audit Website live chat editor, embed preview, public widget, transport lifecycle
and error/contrast behavior. Preserve user drafts; explain URL-based embed
configuration and do not invent saved settings or a live-visitor tracker.

Extend the existing LinkedIn member connection from text to image/video with
private workspace uploads, provider processing and safe scheduling/recovery.
Use official current platform requirements and platform-specific composer fields
for existing Facebook, Instagram, YouTube and LinkedIn adapters. Unsupported
channels/formats remain explicit. Preserve account/media ownership, current
token refresh and uncertain-delivery handling; no live publication during QA.

## AI Studio purpose and customer-owned Ads AI — 4 December 2026

**Implementation, P1.** Retain the functional Studio copywriting workflow and
explain that it drafts copy rather than publishing. Make customer copywriting
and Ads optimization use explicitly selected customer text providers through
the existing Provider Hub, without silently falling back to platform secrets.
Expose safe readiness information, actionable setup links and clear errors;
keep image generation's existing separate provider requirements. Preserve
existing Agents/Voice bindings, permission/feature checks and unrelated AI
consumers. Explain Meta Ads account tools versus WhatsApp Ads chat-entry setup
and first-touch results, and label Google Ads' current read-only capabilities.
No live AI/provider calls, paid ads or billing changes during verification.

## Public landing motion — 4 December 2026

**Implementation, P2; marketing only.** Reuse the active v3 homepage and the
shared pixel renderer for an original microphone/equalizer illustration,
traveling Meta pixel frame, local illustrative catalog carousel and final CTA
pixel field/halo. Keep current pricing, Nexa Flow branding and truthful calling
availability; do not advertise live voice agents, voice campaigns or latency.
Provide keyboard-operable pause/product controls, pause hidden/offscreen and
respect reduced motion. No authentication, provider, billing or API changes.
Root owns the shared build; focused motion/navigation checks follow that build.

## WhatsApp Ads durable lead follow-up — next slice

**Design only, P1; runtime not implemented.** Follow
`docs/WHATSAPP_AD_FOLLOWUP_IMPLEMENTATION_PLAN.md` for the exact ingress,
human-reply, consent, template, quiet-time and worker hooks. Add a dedicated
default-off per-number/versioned policy, signed acquisition/stop events,
enrollment and delivery outbox; five acquisition-relative steps; fresh dispatch
authorization and UNKNOWN-never-resend semantics. Fix durable pre-ACK event
persistence/replay handling before enrolling leads. Current direct Meta billing
and approved Inbox templates prove only the primary sender: secondary-number
automation remains unavailable until separately extended and tested, with no
wallet/failover or primary substitution. Preserve setup flow selection as
metadata and require trusted server events for trial/purchase. No product,
schema, UI or compiler change belongs to this design task; root owns the later
ADR/migration and enablement acceptance.

## Personal pinned pages and Agent hover readability — 4 December 2026

**Implementation, P2.** The reference pin control creates navigation shortcuts.
Add up to eight browser-local personal page pins, scoped by workspace, user and
role and intersected with current filtered navigation. Render the same shortcuts
on desktop and mobile, with visible keyboard pin/unpin controls and an explicit
browser-storage description. Stored strings must not reopen hidden or external
routes. This does not pin conversations or change permissions. Fix the reported
Agent My Queue hover background/text pair using shared theme tokens, including
keyboard focus. Verify persisted shortcuts, account/feature boundaries and
light/dark row contrast on the rebuilt application.

## Feature-selected software pricing — requirement captured 4 December 2026

Keep the published launch plan prices and existing paid subscriptions intact.
The newly requested model lets customers choose eligible modules and capacity,
with the software price calculated by the server from an administrator-published
catalog. Do not invent module prices, accept browser-supplied totals, or mix Meta
usage charges into that quote. Existing add-ons are a separate one-time catalog;
they do not yet implement a recurring feature bundle. Review plan entitlements,
partner-owned catalog/activation and immutable checkout terms before implementing
the new quote-to-checkout path. No pricing or payment mutation is authorized by a
mere preview or checkbox selection.

## Needs attention — 4 December 2026

**In progress, P1.** Add a read-only customer action summary using saved data:
permitted unread WhatsApp chats; failed outbound campaign attempts created in
the past 30 days for unrestricted campaign-report viewers; current software
subscription expiry within seven days for Billing viewers; saved number health
requiring action for WhatsApp managers. Apply fresh user/workspace/parent and
custom-role checks before queries and before returning. Unavailable and failed
sections remain explicit, with no fabricated zeroes. Use bounded examples and
exact existing destinations, refresh/retry and shared theme tokens. Agent access
is unread only. No Meta calls, inferred missing card, mutation or migration.
Root owns navigation and route registration; permission/API and browser checks
must pass before reporting local acceptance.

## WhatsApp Ads preparation and first-touch results — 4 December 2026

**In progress, P1; ADR-106.** Reproduce the confirmed MeAPI preparation workflow
as a separate Nexa Flow customer surface. Save a scoped number, display labels,
300-character pre-filled text and an optional reviewed published-flow reference
only on explicit request. Saving never creates an ad, changes a bot trigger or
authorizes a send or spend. Preserve the customer's own Meta billing. Add
revision/idempotency/audit controls and retain unavailable saved choices for
explicit correction. Meta Ads Manager and a pre-filled phone link remain
external handoff actions. Existing Marketing API and AdPlan workflows remain.

Report saved signed first-touch referrals with exact date/visible-number filters,
honest ad/day grouping and same-scope CSV; do not infer placement, spend, trials
or a purchase from an ad ID or link click. Current number/assignment/custom-role
and export restrictions apply. Root owns the additive setup model/migration,
route registration and combined build; Ads reviewer owns services/UI and tests.
The dedicated default-off durable lead follow-up policy is designed separately;
neither this table nor a future tab establishes its runtime acceptance.

## MeAPI Inbox search and activity discovery — 4 December 2026

**In progress, P1; ADR-105.** The authenticated reference shows Unread, Calls,
Missed calls, From ads and Bot controls. Extend the existing conversation list
with bounded server search/activity predicates before pagination, preserving
tenant, current number, assignment, custom-role and channel restrictions.
Calling filters require current calling-history capability; the flag-off surface
stays hidden. Bot active explicitly means unpaused RUNNING/WAITING visual-flow
conversations, not old AI-generated replies or AI-only configuration. Bound its
eligible-ID lookup and fail explicitly when the search is too broad. No schema,
provider write, pricing or Meta billing change. Keep quick replies intact;
debounce searches and prevent old-query results from replacing newer results.
Verify API predicates/permissions/overflow and mobile keyboard/theme controls.

The separate read-only WhatsApp Ads contract is documented in
`docs/MEAPI_WHATSAPP_ADS_GAP_DESIGN_2026-12-04.md`; it is not implemented by this
Inbox task. Root owns any later additive Ads schema and combined build.

## Authentication feature preview — 4 December 2026

**Visual follow-up, locally verified.** The supplied morning reference shows a
near-black panel, white pixel artwork, green halo, centered scene copy and a
bottom feature marquee. Replace the initial feature cards with original Nexa
Flow pixel scenes on login and signup; preserve form state, published CMS and
partner branding, Pause/Resume, keyboard access and reduced-motion behavior.
The rebuilt application passed eight focused pixel/motion cases and 15 existing
auth cases, including normal local password sign-in. Desktop login/signup were
also inspected in the browser. See `docs/AUTH_FEATURE_PREVIEW_2026-12-04.md`.

**Implementation, P2.** Add an original Nexa Flow animated feature illustration
to the shared desktop authentication aside, reflecting the supplied reference's
moving chips/glows and rotating scenes. Preserve published CMS copy, official
or partner branding and the unchanged form subtree. Use supported Inbox,
Automation and ad-preparation copy; add manual keyboard scenes, Pause/Resume,
reduced-motion and hidden-tab handling. No auth/API/backend or dependency change.
Verify retained typed login/signup values, motion controls, partner/CMS content
and mobile bounds on the combined build before reporting browser acceptance.

## Temporary session-check recovery — 4 December 2026

**Local implementation; combined browser acceptance pending, P1; ADR-104.** A
normal-login sweep reproduced an authorized session being erased after a 429
from `/auth/me`. Distinguish confirmed 401/403 from 429, network, 5xx and unreadable
responses in identity/renewal helpers. Retain credentials and saved drafts on
temporary failure without returning cached users or permissions. A shared
locked recovery surface provides explicit bounded, Retry-After-aware retry;
there is no automatic request loop. Preserve original-session race checks,
terminal logout/denial, role routing, Google/passkey completion and all API
rate limits. Verify temporary errors, real denials, saved draft recovery,
replacement accounts and delayed platform redirects before root's combined
rebuild. No API, database, provider or pricing changes.

## Existing screen navigation repairs — 4 December 2026

**Implementation, P2.** The normal-login screen sweep confirmed that a Drip
enrollment contact link opened a nonexistent detail route. Use the existing
Contacts page with a bounded phone search instead. Restore the five explicitly
curated Customer/Admin links omitted by the base navigation registry, keeping
current role/channel/feature/product and platform-staff shortcut restrictions.
No API, database, prices or provider writes change. Verify enrollment click to
the selected contact, URL search limits, owner/staff/Team Lead navigation and
the existing translated search/menu regressions on root's combined rebuild.

## Supported channel and connector plan policy — 3 December 2026

**Local implementation verified, P1; ADR-102.** The reference Plan editor exposes per-channel
access/caps and an integration allowlist/count. Add a strict optional versioned
policy to existing plans; null/omitted policy preserves legacy behavior. Keep
all prices, software billing and direct Meta billing unchanged. Only supported
channels/connectors can be configured. Zero cap prevents new active connections;
reconnecting the same account consumes no extra slot. Retain history/disconnect.
Apply channel enabled flags through existing feature intersections so current
send/worker guards observe plan changes. New/enable/OAuth-complete writes must
lock the tenant and count exact active owned identities in the same transaction.
Integration allowlists must also gate sync/delivery jobs. The new UI ships only
after enforcement and stale/current role/tenant/capacity tests pass. Broader
monthly resource quotas need separately enforced counters, not decorative fields.
Root owns schema, typed policy foundation, feature intersection, existing WA cap
intersection and separate Admin policy panel/API; channel reviewer owns native
connection/integration hooks after the current ticket safety slice.

Local connection/dispatch/history acceptance: [policy checklist](docs/PLAN_CONNECTION_POLICY_ACCEPTANCE.md). Native/catalog enforcement is frozen after ten concurrent real-DB cases, 102 focused API checks, 296 dependent regressions and three mobile browser cases. Broader resource quotas remain explicitly out of scope.

## Partner support safety and Admin list controls — 3 December 2026

**Local implementation verified; ADR-101.** Root approved closing the demonstrated Partner ticket
late-response/draft isolation defect and adding existing-data priority/search/
clear controls, Platform Staff roster search/status/role filters, and the
SuperAdmin Support workspace filter supported by its existing tenantId API.
Preserve role/tenant restrictions, prices, quotas and direct Meta billing.
No assignee model or new quota/entitlement schema is included. Add focused
browser/route tests for stale responses, account changes, per-ticket drafts,
mutation failures and authorized filter options before the combined build.

Acceptance: [Admin/Partner control checklist](docs/ADMIN_SUPPORT_CONTROL_ACCEPTANCE.md).
28 API checks and 14 browser cases passed; web types, scoped ESLint and diff
checks are clean. No schema/pricing/provider change. Larger quota/user-directory
and any verified named-assignee requirements stay separate.

## Native visual chatbot channel controls — 3 December 2026

**Local implementation verified, P1; ADR-100.** Complete the existing native-flow backend with
explicit channel selection in the visual editor. Keep WhatsApp enabled by
default; selecting Instagram, Messenger or Website chat never changes it
implicitly. Show saved bindings, connection availability, ordering priority and
capabilities. Enable new bindings only for a published active flow; unavailable
saved assignments can be removed. Save is explicit, session-scoped and guarded
against stale saved configuration. Preserve an unsaved selection after failure.
Root owns this component, flow list/editor integration, additive API revision
guard and tests; messaging reviewer checks the design independently. Existing
provider runtime, consent, billing, pricing and flow graph architecture remain.
Acceptance: load/save/reload, draft and unavailable states, explicit WhatsApp
choice, priority validation, stale save/session rejection and both themes.

## Email visual content and SMS reference workflows — 3 December 2026

**Local implementation verified, P1; ADR-099 and ADR-103.** Complete the recorded Email template block
editor gap (heading/text/image/CTA/divider) and the confirmed SMS reusable
template/scheduling controls. Retain Nexa Flow branding, existing plain-text
email templates, transport acceptance checks, opted-out contact exclusion and
existing audiences. Do not change WhatsApp consent, billing, prices or providers.

- Email: optional versioned block design on saved content; fixed escaped server
  rendering and plain fallback, safe links/images, preview, save/reopen/reuse,
  upload through existing storage with the email-management permission. Never
  persist or render caller-supplied arbitrary HTML.
- SMS: tenant-scoped reusable content and per-recipient durable scheduled rows.
  A due-time atomic claim precedes the HTTP write. Recheck tenant/partner,
  channel/product, original actor permission and exact contact/opt-out status.
  Cancel only unclaimed sends; uncertain/interrupted writes require review and
  never auto-resend. A gateway acceptance is separate from handset delivery.
- Preserve existing static/plain clients. Use additive generated migrations,
  isolate fixture data, verify race/rejection/cancel cases, and exercise actual
  controls, modal focus, validation, retry and both themes on mobile/desktop.
- Messaging reviewer owns Email/SMS services/routes/web/tests and button
  checklist. Root owns shared schema/migrations and worker/index registration,
  fresh reference inspection and the final combined preview build. No live
  email/SMS delivery, external account change or deployment is authorized.

The owner extended this slice to durable Email campaign history and dispatch.
Snapshot/deduplicate the existing segment's eligible email addresses (up to500),
pin subject/body/design, and save explicit Draft/Send/Schedule intents with a
stable request identity. A per-recipient durable claim precedes mail transport;
recheck original actor, tenant/partner, product access and address-level
email-only opt-out at the final write boundary. Record transport acceptance,
definite rejection, skipped policy, unknown outcome and cancellation separately.
Never retry uncertain SMTP/provider writes or fall back to a second transport
after an uncertain first attempt. Root owns the two additive Email models and
queue/index registration; messaging reviewer owns service/API/UI/test acceptance.

Acceptance: [Email/SMS control checklist](docs/MARKETING_REFERENCE_ACCEPTANCE_2026-12-03.md).
66 focused backend tests, 26 isolated PostgreSQL/HTTP cases and 12 Chromium
cases passed. These include actual LOCAL image upload/save/preview, both themes
on mobile and independently authored draft/upload/send races. Scoped web ESLint
is clean. Root separately verified real BullMQ scanner/claim/result persistence
and duplicate-job suppression against an isolated database and Redis namespace.
No real provider request or deployment occurred; external delivery remains open.

## Social Publishing reference controls — 3 December 2026

**Local implementation verified, P1.** The owner authorized completing confirmed WhatsOmni
screen/control gaps while retaining Nexa Flow branding, pricing and direct Meta
WhatsApp billing. This slice adds Social Grid/Table views, safe full post detail,
Clone Post, and reopening/editing/rescheduling unattempted drafts/schedules.
Reuse the existing upload, video, provider adapters, calendar and publishing CAS.

- No schema change or new provider formats. Clone creates an unscheduled draft
  with publishing receipts cleared and only tenant-owned targets; it never sends.
- Full detail is tenant/permission scoped and omits credentials. Edit uses the
  loaded revision plus existing CAS so stale editors and claimed publishes win
  safely. Attempted/uncertain posts remain immutable; clone is a separate draft.
- Reuse the composer and surface unavailable targets explicitly. Provide
  platform previews, row actions, loading/error/retry, search/filter consistency,
  and keyboard/mobile/light/dark coverage. Keep Calendar and Schedule views.
- Channel chatbot implementer owns Social API/service, Social web components,
  focused API/database/browser tests and the concrete button checklist. Root
  owns fresh reference verification and shared schema coordination. No live
  send/provider write/deployment is part of this local acceptance.

Acceptance: [Social button checklist](docs/SOCIAL_PUBLISHING_CONTROLS.md).
79 focused API checks, five real PostgreSQL race/ownership/edit cases and 18
browser cases cover the new controls and existing calendar/upload/video paths.
External providers are fixture boundaries; final combined build and live
account delivery remain separate. No schema or pricing change was needed.

## Signed WhatsApp account lifecycle updates — 2 December 2026

**Local implementation verified, P1; ADR-098.** Close the demonstrated Tech Provider readiness
gap: ingest Meta `account_update` before webhook acknowledgement. Validate the
official account/partner payload, exact saved WABA ownership and optional owner
and app identities. Persist only allowlisted facts in a tenant-scoped additive
event ledger with durable duplicate suppression and provider-time ordering.
Use existing account-health fields for adverse lifecycle warnings; retain
credentials, direct-Meta ownership stamps, wallet rules and operator ACTIVE flags.
Positive/unknown events never establish a connection or silently restore access.
The system-event ledger is the audit record; do not fabricate a human actor.

Ownership: channel chatbot reviewer owns schema, generated migrations, service,
webhook branch and focused unit/route/database regressions. Parent owns live
Meta dashboard setup. No live provider/config writes or production migration.
Acceptance includes strict signature rejection, nested partner WABA identity,
owner/app/tenant isolation, concurrency/replay, stale lifecycle delivery, safe
customer warnings, sanitized persistence and unchanged direct billing guards.

Acceptance: 87 focused checks passed, including eight real PostgreSQL lifecycle
cases on a dedicated disposable database. Fresh canonical migrations, a separate
existing-connection upgrade and zero fresh schema drift passed. API, shared
types and focused test typechecks passed; independent review confirmed the
owner/entry identity and concurrent health-CAS fixes. No production migration,
live provider delivery, Meta dashboard change or deployment was performed.

## Native visual chatbots and comment continuation — 2 December 2026

**Local backend implemented and acceptance verified, P1, scope L; ADR-097.** The owner requested the remaining native
chatbot backend after accepting the explicit AI-channel binding implementation.
Extend the existing graph/version/run engine for Instagram, Facebook Messenger
and Website chat, and connect a verified comment-private-reply continuation only
after the recipient sends a signed DM. Existing WhatsApp behavior and native AI
bindings stay intact. This work does not expand Ads, SMS or billing.

1. **Channel graph runtime:** explicit disabled-by-default account bindings,
   deterministic trigger precedence, publish-time channel capability validation,
   pinned versions, native text/image/reply-button transports, typed questions,
   wait/resume/delay/timeouts, supported pure/action nodes and human transfer.
   Reject WhatsApp templates/forms/catalog/payment/phone tools on native graphs.
2. **Durable execution:** share the existing per-inbound outbox claim across
   native flow, comment continuation and AI fallback. Serialize a native turn per
   conversation, checkpoint each graph step and claim each side effect before
   model/provider/mutation work. Unknown/crashed effects halt for human review;
   never blindly repeat an uncertain send, webhook or AI spend.
3. **Comment continuation and supported moderation:** persist provider-confirmed
   private-reply recipient/message identity; wait for a fresh signed inbound DM
   before continuing an active compatible flow or AI agent. No fabricated PSID,
   comment-created session or unsupported Instagram auto-like. Track supported
   moderation outcomes honestly, with default-off settings and durable claims.
4. **Operational acceptance:** tenant/account/feature/session/lifecycle gates,
   pauses/human takeover, cross-run replay protection, concurrent resume/delay
   claims, Redis recovery, migrations on isolated databases, and actual local
   API→DB→worker→poll checks using mocked external providers. Production delivery
   and deployment remain separate acceptance gates.

Ownership: channel-chatbot implementer owns shared schema/migration, outbox
routing, flow engine/native nodes, flow APIs and regression tests; comment
reviewer owns comment/rule/continuation services and tests; operations reviewer
owns native worker lifecycle/queue observability/RBAC tests; root owns existing
UI integration and independent local acceptance. Coordinate schema edits through
the runtime implementer; do not modify the same engine/worker file concurrently.

Acceptance: [native backend verification](docs/NATIVE_BACKEND_VERIFICATION.md).
Actual authenticated local HTTP→database→processor→Website polling passed with
duplicate suppression, quick replies, pinned-version resume and foreign-account
rejection. A separate real BullMQ recurring-scanner run dispatched both Website
jobs and passed the same story; its worker was stopped and queue state restored.
Twenty-four native-flow and nine comment real-PostgreSQL cases passed;
social/model calls remain fixture boundaries. Existing and fresh canonical
migration paths passed without losing sample records or fresh schema drift.
Production rollout and real provider acceptance remain separate release gates.

**Comment editor follow-through:** the confirmed reference controls now use the
capability and authorized-target APIs in the existing branded rule editor.
Native AI/visual targets, supported hide/Facebook-like actions, permission locks,
explicit unavailable-target removal and independent recorded outcomes are
covered by the [editor button checklist](docs/COMMENT_CHATBOT_CONTINUATION.md#comment-rule-editor-requirements-and-click-outcomes).
Existing rotation, once-per-person and WhatsApp-link settings remain supported.
Browser fixtures establish UI behavior; connected Meta delivery and other portal
parity are separate acceptance work.

## Requirement-led chatbot channels — 2 December 2026

**Local implementation verified, P1, scope L; design recorded in ADR-096.** The owner asked for
WhatsOmni comparison before changing any working feature. The reference bot
creation dialog exposes connection bindings for Instagram, Facebook Messenger
and Website live chat. Before this work, Nexa Flow persisted those messages in Inbox,
but its visual flows and default AI-agent reply path were WhatsApp-only. The
existing WhatsApp path, pricing and Nexa Flow components remain unchanged.

This is one reviewed workstream under the authorized portal/channel review,
split into complete slices rather than a new generic automation engine:

1. **Contacts source correction:** expose the sources already saved by social
   ingestion in Contacts filters and saved-segment validation; display channel
   identities without treating provider IDs as telephone numbers; open the
   existing permitted conversation on its own channel. Existing static groups,
   WhatsApp opt-in rules and explicit contact merging remain intact.
2. **Native AI text replies:** add explicit per-connected-account bot bindings
   and a durable inbound job/outbox. Instagram, Messenger and Website use the
   existing AI/knowledge runner and native transport; they do not run WhatsApp
   visual graphs or WhatsApp template tools. New bindings are disabled unless
   the workspace operator explicitly enables them. Keep webhook work small;
   the worker claims each inbound once and rechecks all availability, tenant,
   account, bot, human-handoff and AI-limit gates before model use and send.
3. **Customer controls and acceptance:** show connected channel options with
   loading, unavailable, conflict and save feedback; save/reload the bindings
   independently of the existing WhatsApp default switch. Test tenant/account
   ownership, session expiry, duplicates, worker recovery, human takeover,
   no-provider behavior, source navigation and both themes. Validate additive
   migrations on disposable databases before local preview acceptance.

Backend/schema ownership: channel chatbot reviewer. Frontend ownership: parent
implementer. Contacts ownership: contacts reviewer. This plan/ADR is the
architecture-review checkpoint required before the larger implementation.
Deployment, real provider delivery and social visual-flow continuation remain
separate acceptance gates; a visible selector is not proof of those outcomes.

**Independent backend acceptance, 2 December:** the native-channel implementation
and additive migration tracks were reviewed. Fourteen isolated PostgreSQL tests
pass in `apps/api/src/services/nativeAiReply.integration.test.ts`, exercising
the real binding constraints, concurrent inbound/job claims, source/session
separation, draft/foreign-account rejection, competing bot ownership, delayed
social timestamps, first reply at a one-reply cap, human takeover, suspended
parent, expired native pauses, uncertain-delivery handoff and crashed-send reconciliation. Model/provider/compliance boundaries
are mocked; no live message is sent. The integration suite is opt-in with
`NEXAFLOW_NATIVE_AI_DB_TEST=1` and rejects non-isolated database URLs. Production
web build, API/web typechecks and 77 browser cases passed. Normal customer
session save/reload was accepted locally and the sample binding was removed
after testing. Existing and fresh release migrations passed with zero fresh
schema drift. Actual provider delivery and deployment remain separate checks.

## Authorized portal and channel review — 27 November 2026

The owner authorized the WhatsOmni/Zoko capability comparison, updates to the
existing UI and all portal roles, shared channel availability, Android Inbox
alignment, and additive reconciliation with the existing live release.

- Local implementation and verification are tracked in
  [the reference review](docs/WHATSOMNI_SCREEN_REVIEW_2026-11-27.md),
  [channel/pricing comparison](docs/CHANNEL_PLAN_COMPARISON_2026-11-27.md), and
  [release verification](docs/PORTAL_RELEASE_VERIFICATION_2026-11-27.md).
- Preserve the current UI, tenant isolation, financial ledger and existing
  provider contracts. Restore missing known-live billing/domain/branded-app
  dependencies additively; do not replace the schema or API entry point.
- Source and local acceptance are separate from VPS deployment, real provider
  delivery and physical-device acceptance. Production activation remains
  gated by those checks and usable hosting access.

## Authorized release work — 20 November 2026

1. **Partner/Agent/mobile UI:** published and deployed; production Web build and
   274 browser checks passed (one credential-dependent skip).
2. **Partner account commerce and integrations:** source implemented with
   isolated database, role/tenant and browser checks; combined release build and
   deployment pending. Includes retail/wholesale isolation, owner merchant
   settings, immutable invoices, prepaid account bundles, opt-in unpaid-account
   lifecycle, exact Shiprocket bindings and Inbox payment actions. All new money
   and suspension rollout switches remain off until configured and accepted.
3. **Learn and calling:** Learn content/layout complete locally. Signed-in
   calling comparison complete for observed controls; actual WebRTC/native
   incoming calling is separate implementation and live-provider acceptance.
   AI Meta Ads is deferred, and Meta onboarding remains paused.

Current evidence and external gates: [remaining-work record](docs/PENDING_WORK_2026-11-20.md).

---

The single, ordered backlog. Edit this file as work moves.

- **Active** = currently being implemented or in PR. Limit: 3.
- **Next up** = top of the queue, planned and Codex-ready (full plan in `docs/`).
- **Backlog** = identified but not planned yet.
- **Done** = shipped; collapsed monthly.

Each task carries: priority (P0 critical / P1 default / P2 nice-to-have),
blueprint reference, scope (S/M/L), and acceptance criteria.

---

## Active

- **Chair Manage exact template API bridge (2026-12-13)** — isolated branch;
  additive number-scoped template evidence and conditional/idempotent send API.
  Preserve the existing public send API. Bind the exact saved template ID,
  language, local revision and current Meta approved content to the selected
  active number and API key; one durable attempt precedes external submission.
  Reuse contact opt-out, compliance, billing, throttle and message recording.
  No automatic retry/failover of uncertain sends. Schema migration is additive.
  Acceptance: tenant/number/key isolation, stale proof/revocation, concurrent
  identical requests, changed duplicate payload and timeout fixtures; isolated
  SQL claim proof and type/schema checks. No live sends or deployment from this
  task. Meta has no atomic content-hash precondition on its message POST; the
  service refreshes approval before sending and documents that remote limit.
  The same additive bridge now includes number/key/client-event correlation on
  the existing signed MESSAGE_STATUS/MESSAGE_RECEIVED subscriptions. A bounded
  early Meta receipt journal bridges status-before-response/Message races;
  WAMID linkage precedes bookkeeping, and replay never resubmits a message.
  Unquoted reply attribution uses validated signed Meta occurrence time, never
  the later ingestion time. Acceptance includes early receipt replay, concurrent
  monotonic SQL updates, missing/foreign quote and delayed inbound fixtures.
  DB-first deterministic signed log enqueue plus bounded existing-worker replay
  covers crash/queue gaps; exact inbound metadata commits atomically with the
  existing Message/STOP transaction. No duplicate raw reply or extra consumer.

- **T-160 — Android/iOS release upgrade and inbox-only mobile app** —
  **Priority P0, Scope L, blueprint Phase 11.** Upgrade the isolated Expo
  workspace from the release-blocked SDK 49/RN 0.72 graph to the current
  supported Expo toolchain using Continuous Native Generation, configure both
  Android and iOS application identities/EAS profiles, and preserve the
  existing JWT + tenant-scoped API contracts. Per the 2026-08-20 product scope
  decision, mobile is intentionally an inbox-only operator app: secure auth,
  chat search/filtering, WhatsApp-style timelines, emoji, gallery/camera,
  documents, replies, reactions, copy, AI suggestions, foreground notification
  UX, offline-safe text outbox, accessible loading/empty/error states and shared
  NexaFlow visual tokens. Business dashboards, leads, tasks, appointments,
  contacts, team and settings remain web-only.
  No schema change is planned. Existing API routes remain the service boundary;
  mobile must never accept a tenant id from local input. Acceptance: mobile
  TypeScript and Expo Doctor pass, production dependency audit has no
  high/critical advisories, Android/iOS EAS configuration resolves without
  secrets in source, and core navigation/API parsing has focused tests. Store
  signing, APNs/FCM credentials and physical-device delivery remain external
  release gates and must be reported honestly.
  **Code-complete 2026-08-20:** the inbox-only mobile surface and release config
  are implemented; mobile type-check, ESLint, seven chat/outbox tests, Expo
  Doctor 21/21, API build and Android/iOS/Web bundle export pass. Local API auth
  and tenant-scoped inbox retrieval were verified for business-admin and agent
  roles against an isolated seeded database. Reverified 2026-08-26 on current
  Expo 57 patches: all 21 Doctor checks, native/web exports and tests pass; the
  production audit has no high or critical finding. Store release remains
  externally gated by signing, APNs/FCM credentials, physical-device delivery,
  privacy/store metadata and Apple/Google review.
  **2026-11-09 scope update:** Android and iOS now include My tasks for agents
  and team leads. Existing assignments can be viewed and progressed in the app;
  task creation and assignment are managed on the web. The task flow passed
  browser checks against test responses and local API checks with a real
  PostgreSQL database. Native JavaScript exports passed. Device builds and
  push acceptance remain open.

- **T-156 — WhatsApp Ask for Reviews activation** — code-complete on 2026-08-12:
  centrally managed Meta sender, up to four approved templates, customer
  upload/paste + send/schedule UI, signed live delivery/read/failure reporting,
  exact-credit reversals, SuperAdmin oversight, and partner child-workspace
  reporting. Completed appointments can also queue one delayed approved
  template, but only when the public booking captured purpose-specific review
  consent; the appointment-to-campaign link is idempotent. Production activation is configuration-only: apply the additive
  migration, then enter the Meta WABA/phone/token/app-secret/webhook token and
  select approved templates in SuperAdmin Platform Settings.
- **T-157 — Server Security Center + paid WhatsApp operational alerts** —
  code-complete on 2026-08-12. SuperAdmin Platform Health now reports real
  host/container RAM, process memory, disk, uptime, runtime, Postgres/Redis,
  realtime clients, secret/config posture, failed-login clusters and aggregated
  rate-limit evidence. Customers can opt into paid login, inbound-reply and
  weekly/monthly report-ready WhatsApp alerts. Each event has a unique delivery
  key, separate approved UTILITY template, serializable wallet reservation and
  exact idempotent rejection/failure compensation. Production activation still
  requires the additive migration, wallet billing, the central Meta sender and
  three approved templates. Host-wide SSH/firewall/CVE visibility requires an
  external VPS agent and remains deliberately outside the web process.
  Release verification on 2026-08-13: API/Web builds and isolated Docker images
  pass, 1,994/1,994 tests pass, focused API/Web production audits have zero
  high/critical advisories, and notification/payment ledger replay tests pass.
  The legacy Expo mobile workspace still has high/critical transitive advisories
  and is blocked from mobile release until its dedicated major upgrade.

---

## Platform scope change — GMB removed, now WhatsApp-only (2026-08-11)

The Local SEO (GMB / Google Business Profile) product was fully removed to make
this a **pure WhatsApp platform**. Scope of the change:

- **Backend**: deleted all `gmb*` services/routes (~62 files) + 4 GMB workers;
  removed the GMB-only Google API Monitor and the GMB-derived public Store
  Locator; dropped `GMB_MANAGE` permission and the `local_seo` product SKU;
  decoupled `index.ts`, `admin-ai-prompts`, and `partnerOverview` (dropped the
  `gmbOrgs` metric).
- **Web**: deleted 13 `gmb-*` page dirs, 6 `Gmb*` components + `useGmbLocation`,
  the Google API Monitor and Store Locator pages, and all GMB nav/marketing/i18n
  entries. The final `gmb-admin/*` and `/google-config` compatibility routes
  were retired on 2026-08-30 and now resolve through the standard 404 surface.
- **Backend/database**: removed 19 `Gmb*` models + 14 enums + `GoogleApiLog` from the
  Prisma schema. Migration `20260811000000_remove_gmb`. Applied to a **working
  copy** `nexaflow_wa`; the original `nexaflow_dev` is untouched. The last
  `business.manage` OAuth config API/model was retired on 2026-08-30; its
  encrypted row is preserved under a rollback-only table name by migration
  `20260830100000_retire_google_business_profile_config`.
- **Stale GMB backlog items below are obsolete** (T-150 GBP Pub/Sub, T-154 GBP
  Mode B, remaining Adgrowly/GMB mockups, `GOOGLE_PLACES_API_KEY`).
- **UI replacement completed 2026-08-21:** the public landing/auth experience,
  SuperAdmin/Business shared shell, Team Lead reporting, Agent workspace/inbox,
  Partner/white-label shell, and Android/iOS inbox app now use one NexaFlow SaaS
  design system (ink/indigo product chrome, WhatsApp green for live/positive
  states). The six supplied Adgrowly HTML files were treated only as visual
  references; no GMB product surface or retired feature was reintroduced.

Current honest gaps are maintained in
`docs/PANEL_FEATURE_AUDIT_2026-08-13.md`: all 61/61 panel capability groups are
closed code-side, including Team/Agent 12/12. Production Meta/payment
credentials, DNS/SSL propagation, mobile signing, physical-device delivery and
app-store review remain external release gates rather than missing UI or
backend features.

---

## What's left — consolidated feature plan (2026-07-17)

The single honest list of remaining work, after the full audit + build-out of
July 2026. Everything not listed here is shipped.

### A. Blocked on a decision or external credentials (owner: you)

- **Live payments activation** — the Razorpay/Stripe integration is fully coded (real gateway HTTP clients in `apps/api/src/lib/{razorpay,stripe}.ts`, webhook wallet-credit, and `autoRecharge.service.ts` charging a saved token/method with idempotent credit). It runs in stub-mode only until you supply `RAZORPAY_KEY_ID`/`RAZORPAY_KEY_SECRET` (or `STRIPE_SECRET_KEY`) and card-on-file tokens per wallet. **Config, not code.**
- **T-022 Postpaid cycle invoicing (money path)** — read-only usage statement is live; the invoice-generation/payment-reset path needs 3 decisions: cycle anchor (calendar vs per-tenant rolling), whether invoice issuance or payment resets the balance, and non-payment handling (auto-suspend vs overdue-monitor only).
- **T-040 Real SSL provisioning** — needs a Cloudflare-for-SaaS account + API token; building another stub is prohibited by the review checklist.
- **Live-data config** — populate keys the platform already manages (config gaps, not code gaps). SuperAdmin-managed with envelope-encrypted-at-rest storage: Google login SSO (`/google-login-config`), Ads OAuth (`/ads`), SMTP (`/smtp-config`), object storage (`/storage-config`), AI provider keys (`/secret-vault` + `/ai-providers`), Meta app secret (`/platform-settings`), payment gateways (`/billing`). Google Business Profile OAuth is intentionally absent. Env-only bootstrap keys: `JWT_SECRET`, `TENANT_TOKEN_ENCRYPTION_KEY`, `SENTRY_DSN`.

### B. Buildable next (no blockers, in rough value order)

1. No unblocked WhatsApp-first core gap remains in this queue. The remaining
   buildable enterprise scope is provider recovery, automated settlement/tax
   reconciliation, governed backup/DR/deploy operations, granular SuperAdmin
   operator roles/seats and broader connector/omnichannel depth; see the panel
   audit for the ordered list.

_Shipped 2026-08-11 (this session):_ unified **`partner-portal`** (all 14 tabs wired to live partner APIs), business **Support workspace** (`/dashboard/support` + `/api/v1/support-tickets`, IDOR + note-isolation tested), the last two inbox tools — **follow-up composer** and **send WhatsApp Form** — now live in `WhatsAppInbox`, and **T-042** the white-label **sandboxed portal-preview iframe** on the theme builder. All prior GMB / GBP backlog (Adgrowly/GMB mockups, T-150/T-152/T-154, `GOOGLE_PLACES_API_KEY`, GBP write-gating, the "Google Business Profile — Phase 2" section, and the GMB entries in the Done log below) is **obsolete** — the product was removed (see the scope-change note above).

_Shipped 2026-08-13:_ team-first business member lifecycle (`/api/v1/teams/members*`) with secure invite activation, seat enforcement, role/status/primary-team controls, audits, DB-authoritative role changes, polished `/settings/teams` UI, responsive agent navigation, own-task/own-lead scoping, and an actionable agent lead board. See `docs/PANEL_FEATURE_AUDIT_2026-08-13.md`.

_Shipped 2026-08-13:_ **T-158/T-159** workforce and agent workday completion: audited availability/capacity/shift/time-off controls, optional Redis-TTL live presence, eligibility filtering before round-robin and AI routing, same-tenant appointment assignment, agent-only schedule mutation, self-only response/resolution/CSAT metrics, and responsive manager/agent UI. Migration: `20260813230000_team_workforce_and_agent_schedule`.

_Shipped 2026-08-21:_ full WhatsApp-only SaaS UI system pass across landing,
start/auth screens, SuperAdmin, Business Admin, Team Lead, Agent, Partner/
white-label, and the Expo Android/iOS inbox. Shared design tokens and shells
preserve the existing route/RBAC/feature-flag contracts; this visual completion
was capability-neutral at that point; the 2026-08-26 functional pass reduces
the honest portal gaps from 13 to 10.

### C. Deferred by design (do not start without a trigger)

- **T-110/T-111/T-112/T-114** — partitioning, cold archival, OpenSearch, wallet sharding: gated on the `prisma migrate` mode-swap and real 1M-scale load.
- **T-120 OpenTelemetry** — team-deferred; Sentry + Prometheus suffice.
- **T-155 Lodging / Business Calls APIs** — niche verticals, on customer demand.
- **Installable-agent marketplace** — greenfield; flow-template + product marketplaces are live.

---

## Next up

Follow the [MeAPI feature comparison and completion checklist](docs/MEAPI_FEATURE_PARITY.md)
for the current order: portal acceptance and remaining workflow triggers,
Android and iOS device acceptance, then the Shopify Admin app. Keep tests that
use local fixtures separate from live Meta, Shopify and payment evidence.

### MeAPI gap batch (planned 2026-11-12) — see [docs/MEAPI_GAP_PLAN_2026-11-12.md](docs/MEAPI_GAP_PLAN_2026-11-12.md)

Match capabilities, never MeAPI's copy, branding or design. Each task needs its
feature-plan section (schema, routes + RBAC, jobs/idempotency, edge cases,
tests) before Codex starts. Order: T-182, T-179, T-178 → T-167, T-168, T-169 →
T-170, T-177, T-180 → T-171–T-174 → T-175, T-176 → rest.

**Batch 1 (T-182, T-179, T-178) is Codex-ready:** full plan in
[docs/plans/MEAPI_BATCH1_PLAN.md](docs/plans/MEAPI_BATCH1_PLAN.md). One PR each, in that order.

- **T-167 — Appointment availability engine** — P1, L. Per-number weekly hours with split ranges, slot length, capacity, buffer, min notice, horizon, slot hold, time zone, block time/holidays, walk-in, Day/Week views. Acceptance: no double-booking under concurrent holds (test), tenant + number scoped.
- **T-168 — Flow step: Book appointment** — P1, M. Depends on T-167. Offer free slots, hold, confirm, reschedule/cancel branches.
- **T-169 — Auto reminders module** — P1, L. Rules, 10 recipes, quiet hours, per-contact daily cap, skip-if-late, test mode, log, reports, cost estimate; sends via `assertCanSend()`, respects opt-out; idempotent per (rule, contact, occurrence).
- **T-170 — Sales pipeline v2** — P1, L. Multiple pipelines, configurable stages (colour, win %), required lost reason, custom deal fields, filters, List/Reports, create deal from inbox. Migration from `LeadStatus` enum must be lossless.
- **T-171 — Flow nodes: audio, sticker, location, contact card, ask for location** — P1, M.
- **T-172 — Flow nodes: logic/data/team batch** — P1, L (two PRs). **Done 2026-11-13 (last pieces in ADR-085: save WhatsApp number, Google Sheets add row).** Validated question, set variable, tag remove, update contact, go to step, sticky A/B, weighted randomizer, hours check, note, notify, chat status, move deal stage, team assign, HTTP mapping + error path, Sheets row.
- **T-173 — Flow editor tools** — P2, M. Undo/redo, copy/paste, auto-layout, Check button, per-node stats.
- **T-174 — Flow triggers + loop caps** — P1, M. **Done 2026-11-13 (ADR-085: WooCommerce order triggers, per-chatbot loop limits).** Contact date field, no-reply, payment failed, Woo events; caps on steps/repeats/jumps per run.
- **T-175 — Per-number management page** — P1, L (split). **Local implementation 2026-11-13:** list, detail, quality history, profile, chat QR, bulk health, business verification, extra-number connect and refresh, webhook subscription retry and registration. Live Meta acceptance, Coexistence, provider migration, read receipts, typing policy, Flows key, CAPI dataset and PIN change remain open.
- **T-176 — Custom roles + privacy controls** — P1, L. **Slice 1 done 2026-11-13 (ADR-073): roles that trim Team lead/Agent, assigned-only chats, phone masking, export block. Slice 2 done 2026-11-13 (ADR-087): team chats, per-role number access, name on replies, session length; fixed assigned-scope leaks.** Remaining: Per-module permissions, visibility scope, phone masking + export block, agent signature, session rules, per-agent number access. Security review required.
- **T-177 — Campaign gaps** — P1, M. **Done 2026-11-13 (ADR-070, ADR-086): show-in-inbox toggle, Skipped list, repeat until stopped.** CSV column→variable mapping, rule audience, monthly/yearly/end-date recurrence, tier warning, show-in-inbox, Skipped tab, 3-day replies.
- **T-178 — Developer webhooks v2** — P0, M. **Done 2026-11-13 (ADR-068, ADR-088); `message.echo` waits for coexistence onboarding.** `timestamp.body` HMAC + delivery-id, ~21 h retries, status/echo/opt-in/opt-out/reminder events, key bound to number, WINDOW_CLOSED 409, 120/min default. Keep old signature header during a deprecation window.
- **T-179 — Opt-in capture** — P0, M. Contact opt-in source/date, widget consent, wa.me opt-in marker → opt-in flow, QR colour/size/PNG, per-number QR.
- **T-180 — Quick replies v2** — P1, M. Rich types, number scope, per-reply send mode, CSV import/export.
- **T-181 — AI governance** — P1, M. **Slice 1 done 2026-11-13 (ADR-077): monthly spending limit, per-chat AI reply limit with hand-off and alerts, usage by day and bot.** **Slice 2 done 2026-11-13 (ADR-078): Groq/Mistral/OpenRouter/Azure, key activity log, AI bot on own keys.** Remaining: other AI features (copy, summaries, flow AI nodes) on own keys, per-chat count for flow AI nodes, prices for more models, key log retention.
- **T-182 — Inbox polish** — P1, S. Pending status, 2 h bot pause, inbox auto-assign switch.
- **T-183 — Templates + commerce** — P2, M. **Slice 1 done 2026-11-13 (ADR-074): carts become orders, Packed/Delivered with customer updates, copy template to another language.** **Slice 2 done 2026-11-13 (ADR-075): limited-time offer templates sent from campaigns.** Remaining: offer sends from inbox/flows/API, status updates outside the 24-hour window (needs an approved utility template). Catalog/MPM templates already existed.
- **T-184 — WhatsApp Flows import + starters** — P2, S. **Local implementation 2026-11-13 (ADR-076):** import from the connected Meta account as a draft copy, page through Meta results, show omitted fields and offer 11 starters. Live Meta import remains open.
- **T-185 — Passkeys, trusted devices, referral** — P2, M. **Slice 1 done 2026-11-13 (ADR-079): trusted devices (30 days) and recent sign-ins.** **Slice 2 done 2026-11-13 (ADR-080): customer refer-and-earn with earnings ledger and Super Admin payouts.** **Slice 3 done 2026-11-13 (ADR-081): passkeys.** Remaining: auto-cancel referral earnings on refunds, passkeys on partner custom domains. Security review required.
- **T-186 — Integrations: Sheets per-row send, webhook → template, Razorpay link webhook** — P1, M. **Slice 1 done 2026-11-13 (ADR-082): incoming webhook → template with token, mapping, de-duplication and delivery log.** **Slice 2 done 2026-11-13 (ADR-083): Razorpay payment-link webhook updates orders and starts paid / failed (expired, cancelled) flows.** **Slice 3 done 2026-11-13 (ADR-084): Google Sheets send per new row.** Remaining: write results back to the sheet (optional).
- **T-187 — Public site: cost calculator, industries, compare, landing refresh** — P2, M. Original copy and design only. **Done 2026-11-13 (ADR-089); named-competitor pages not built.**

### T-080 — Automation-first Compliance Firewall ✅ shipped (2026-05-30)

- **Priority**: P0
- **Blueprint**: Automation-first PDF — Compliance Firewall
- **Scope**: M — Prisma `ComplianceCheck`, mode config, tenant-scoped review API, worker enforcement, direct-send enforcement, and `/compliance` dashboard.
- **Shipped**:
  - Heuristic + optional AI checks with 24h tenant/scope/content cache.
  - Modes: MANUAL logs only, ASSISTED requires override for REVIEW and hard-blocks BLOCK, AUTOPILOT allows PASS only.
  - Enforcement in campaign dispatch, drip steps, conversation/direct replies, and direct template sends.
  - RBAC + feature flag: `COMPLIANCE_REVIEW` and `complianceFirewall`.
- **Follow-ups**: route-level integration tests and a richer template approval workflow can land after the next API test harness pass.

### T-052 — AI Agent Builder ✅ shipped (runtime + UI)

- Slice 1 (schema + service + CRUD API + RBAC) shipped 2026-05-23 (ADR-025).
- Slice 2 (`aiAgentRunner.service.ts` + `POST /:id/test` endpoint) shipped 2026-05-23 (ADR-026).
- Slice 3 (`AI_AGENT` flow node + `aiAgentTool.service.ts` dispatch for all 7 tools) shipped 2026-05-23 (ADR-027).
- Slice 4 (`AiAgent.isDefault` + `Tenant.aiAgentAutoReply` + inbound-routing fallback + `/settings` + `/set-default` / `/clear-default` endpoints) shipped 2026-05-23 (ADR-028).
- Frontend shipped 2026-06-01:
  - `/ai-agents` and `/dashboard/ai-agents` builder with CRUD, lifecycle, set-default, auto-reply, tool allowlist, KB scope, provider/model presets, and test-drive panel.
  - Flow Builder `AI_AGENT` node config panel with active-agent picker and reply/reason/tool variable controls.
- Follow-up: add richer visual flow templates that chain `AI_AGENT` → `MESSAGE` automatically.

### T-051 — AI Knowledge Base ✅ shipped (slice 1 + embedding/retrieval)

- Slice 1 (CRUD + lifecycle) shipped 2026-05-22; embedding + retrieval landed in the same release (`knowledgeBaseEmbedding.service.ts`).
- Schema `KnowledgeBase` + CRUD API + RAG hook for AI agents

### T-060 — Event-driven flow triggers ✅ shipped (2026-05-20)

- **Priority**: P1
- **Blueprint**: Claude FINAL PDF — Workflow triggers
- **Scope**: M — `flowTrigger.service.ts`; triggers `lead_created`, `tag_added`, `appointment_booked`, `message_received`; wired from leads/contacts/appointments/WhatsApp inbound.
- **Follow-up**: T-060b — Flow create/edit UI trigger dropdown + tag filter helper text.

### T-061 — Workflow action nodes SEND_TEMPLATE + CREATE_LEAD ✅ shipped (2026-05-20)

- **Priority**: P1
- **Blueprint**: Claude FINAL PDF — Workflow action nodes
- **Scope**: S — runtime handlers + FlowEditor palette hints.
- **Follow-up**: T-062 logic nodes (WAIT_FOR_REPLY, SWITCH, FILTER); see `docs/WORKFLOW_BUILDER_PLAN.md`.

### T-004 — Meta Embedded Signup ✅ shipped

- **Priority**: P1
- **Blueprint**: §5.1
- **Scope**: L — shipped in two slices:
  1. ~~Backend code-exchange + token encryption + WABA subscribe~~ ✅ (T-004a, ADR-021)
  2. ~~Frontend Connect-with-Meta button + FB SDK lazy load + popup handler~~ ✅ (T-004b)
- **Follow-ups (queued, not blocking)**: token-expiry refresh job; re-subscribe button on settings page; business-profile sync during onboarding.

### T-005 — Provider Abstraction Layer ✅ fully shipped

- **Priority**: P1
- **Blueprint**: §5.3 + ADR-007 (superseded by ADR-017..ADR-020)
- **Scope**: L — shipped in five steps:
  1. ~~Interface + Meta adapter~~ ✅ shipped (T-005a, ADR-017)
  2. ~~`ProviderRoute` table + tenant-aware factory~~ ✅ shipped (T-005b, ADR-018)
  3. ~~Gupshup adapter (first BSP)~~ ✅ shipped (T-005c)
  4. ~~Per-tenant config from `ProviderRoute.config` (decrypted + ctx-bound)~~ ✅ shipped (T-005d, ADR-019)
  5. ~~SuperAdmin CRUD for `ProviderRoute` (encrypt on write, redact on read)~~ ✅ shipped (T-005e, ADR-020)

### T-090 — Currency foundation + ledger snapshots ✅ shipped (2026-06-04)

- **Priority**: P0
- **Blueprint**: Final Complete Currency/Language PDF §7
- **Scope**: M — Currency master list, customer/partner currency defaults, and immutable currency snapshots for wallet ledger + invoices.
- **Shipped**:
  - `Currency`, `CustomerCurrencySetting`, `PartnerCurrencySetting`, `WalletCurrencyLedger`, and `InvoiceCurrency` Prisma models + migration.
  - Launch currencies seeded: INR, USD, CAD, AED, GBP, EUR, AUD, SGD.
  - SuperAdmin `/api/v1/admin/currencies` APIs for currency master and customer/partner settings with audit logging.
  - Tenant-scoped `/api/v1/currency-settings` preference API and dashboard shell currency switcher shipped 2026-06-04.
  - Wallet credits/debits now write a `WalletCurrencyLedger` snapshot in the same serializable transaction as the balance update.
  - Invoice creation now writes an `InvoiceCurrency` snapshot in the same transaction as the invoice row.
- **Follow-ups**: exchange-rate sync worker, wallet/invoice display conversion, and language foundation (`Language`, `TranslationKey`, RTL).

### T-092 — Language foundation + translation job ledger ✅ shipped (2026-06-04)

- **Priority**: P0
- **Blueprint**: Final Complete Currency/Language PDF §9
- **Scope**: M — Language master list, customer/partner language defaults, portal translation keys, and durable translation job queue rows.
- **Shipped**:
  - `Language`, `TranslationKey`, `PortalTranslation`, `CustomerLanguageSetting`, `PartnerLanguageSetting`, and `TranslationJob` Prisma models + migration.
  - Launch languages seeded: English, Hindi, Urdu, Bengali, Arabic, French, Spanish, German, Punjabi, Tamil, Telugu, Marathi, Gujarati.
  - RTL metadata for Urdu and Arabic, with pure helper coverage for language code normalization and direction detection.
  - SuperAdmin `/api/v1/admin/languages` APIs for language master, customer/partner defaults, portal translations, and translation-job creation with audit logging.
- **Follow-ups**: customer language switcher UI, translation worker execution, per-template/campaign/chatbot translated artifact tables, and partner/customer portal localization.

---

## Backlog (planned but not Codex-ready)

### New product surfaces (per FINAL Architecture PDF, 2026-05-18)

The FINAL PDF locks in four surfaces we hadn't tracked as explicit slices. None are blocking the current scale plan; they queue behind T-004 / T-005.

- T-141 **Developer / API Portal** — SDK/docs and richer sandbox polish remain; usage chart + OpenAPI JSON are shipped (T-141A/B/C).
- T-143 **Mobile app** — superseded by T-160 and the 2026-08-20 inbox-only scope: `apps/mobile/` contains login, chat inbox and conversation UI only; CRM/workday surfaces are intentionally web-only. Remaining release gates are FCM/APNs/signing and the recorded dependency-audit decision.

### Compliance + safety

- T-010 Tenant suspension at request layer — ✅ already enforced in `requireAuth` auth-context cache
- T-011 SSRF protection on flow WEBHOOK node — ✅ shipped (`ssrfGuard.ts`)
- ~~T-012 Per-account login throttle~~ ✅ shipped as **T-091** (see Done, June 2026)
- ~~T-013 Encrypt `Tenant.wabaAccessToken` at rest~~ ✅ shipped as **T-094** (see Done, June 2026)
- T-014 Automated compliance suspension ladder (WARN→THROTTLE→BLOCK→SUSPEND) + template-rejection-rate / suspicious-bulk-send / provider-route-health monitors — ✅ shipped 2026-07-12: `ComplianceEscalation` model, `complianceEscalation.service.ts` (15-min BullMQ scan), `platformMonitor.service.ts` gatherers, `campaign.service.ts` dispatch gate. SUSPEND requires SuperAdmin confirmation (`compliance-escalations.routes.ts`) — never fully automatic.

### Wallet

- T-020b Low-balance email alerts (in-app banner shipped on dashboard)
- T-021 Auto-recharge config — ✅ shipped pre-existing (`autoRecharge.service.ts`, `customerWalletSettings.service.ts`)
- T-022 Postpaid credit line with billing cycle — **partial**:
  - ✅ Credit-line limit enforcement (`assertCanAffordMessage` POSTPAID path), `CreditLine` model + `creditLine.service.ts`, overdue-line monitor (`classifyCreditLineOverdue`).
  - ✅ Read-only cycle-usage statement shipped 2026-07-13: `postpaidStatement.service.ts` (`computeCycleBounds` + `getPostpaidCycleStatement`) + `GET /api/v1/wallets/postpaid-statement`, summing the current calendar-month metered debits per postpaid wallet from the existing ledger. Pure reporting, no money mutation. 8 tests; live-verified.
  - ⏳ **Still open — needs product decision before the money path is written** (billing correctness = a CLAUDE.md-protected area): auto-generate an Invoice for a cycle's accrued usage + reconcile payment→balance reset. Open questions: (1) calendar-month vs rolling anchor per tenant; (2) does issuing the invoice reset the wallet balance, or does _payment_ reset it; (3) auto-suspend on non-payment past dueDate, or leave to the overdue monitor (already built). The read-only statement above is the foundation this will build on.
- ~~T-023 Daily reconciliation worker — recompute balance from ledger sum, alert on drift~~ ✅ already shipped pre-existing (`walletReconciliation.service.ts`: ledger-sum + last-snapshot drift checks, `RECONCILIATION_DRIFT` audit rows, read-only by design, 6h BullMQ scan, last-run inspection) — was listed here stale
- ~~T-023b Auto-suspend wallets stuck at zero balance~~ ✅ shipped 2026-07-12: `walletAlerts.service.ts` `scanZeroBalanceSuspensions()` (72h grace via `WALLET_ZERO_BALANCE_SUSPEND_GRACE_HOURS`, auto-reactivate on top-up)
- ~~T-023c Compensating credit for accepted-then-hard-failed sends~~ ✅ shipped 2026-07-12: `billing.service.ts` `compensateFailedMessage()`, wired into the WhatsApp status-webhook FAILED transition

### Partner Portal (blueprint §1.2, §7)

- T-030b Partner role split (Owner / Admin / Staff enum) — optional; WHITE_LABEL_ADMIN + TEAM_LEAD used for now
- ~~T-031 Partner commissions schema + payout report~~ ✅ already shipped pre-existing (`PartnerCommission` model, `partnerCommission.service.ts` accrue→summary→list→mark-paid, `partner-commissions.routes.ts`, `/partner/commissions` + `/partner-commissions` pages) — was listed here stale
- T-033 Partner team management — partial: team list/invite shipped (T-030); richer role/seat management still open
- ~~T-034 Demo workspace template + expiry + conversion (§11)~~ ✅ already shipped pre-existing (`DemoTenant` model, `demo.service.ts` + `demoExpiry.service.ts` + `demoConversion.service.ts`, `demo.routes.ts`, `/partner/demos` page) — was listed here stale
- ~~T-043 Partner-facing module enable/disable matrix~~ ✅ already shipped pre-existing at `/partner/products` — was listed here stale

### White-label polish (blueprint §1.3, §4, §8)

- T-040 Real SSL provisioning (Cloudflare for SaaS)
- ~~T-041 Custom email sender domain UI~~ ✅ already shipped pre-existing (`apps/web/app/partner/whitelabel/page.tsx` email-sender section) — was listed here stale
- T-042 Branding preview mode (sandboxed iframe of the real customer portal) — partial: an inline color/logo mockup preview shipped 2026-07-12 on `/partner/whitelabel`; a real sandboxed iframe of the live portal is still open

### AI (blueprint §6)

- T-050b Remaining AI workflow nodes — ✅ shipped (RECOMMEND, CHURN_PREDICT, ROUTE_BEST_AGENT)
- T-053 SuperAdmin AI — largely shipped pre-existing: Platform Monitor (`platformMonitor.service.ts` + summary LLM), Revenue Intelligence (`revenueAutopilot.service.ts`), Support Copilot (`aiSupportResolver.service.ts` / `supportTicket.service.ts` / `callAssistant.service.ts`), Compliance Auditor (compliance escalation + `compliance.service.ts`). Any remaining is polish, not greenfield.
- T-054 Partner AI — largely shipped pre-existing: Sales Proposal Generator (`proposal.service.ts`), Demo Builder (`demo.service.ts` engine). Partner Assistant chat surface is the thinnest piece.
- ~~T-055 Template AI generator + approval predictor~~ ✅ already shipped pre-existing (`ai.service.ts` `generateWhatsAppTemplate` + `predictTemplateApproval`) — was listed here stale

### Enterprise / scale (blueprint §14 Phase 6)

Detailed plan lives in [`docs/SCALE_PLAN_1M.md`](docs/SCALE_PLAN_1M.md).
Tasks below are sequenced; do not jump ahead without finishing the prior phase.

**Phase A — Worker fleet + DB pool (50k concurrent / 200 MPS)** ✅ code complete; load test pending

Phase A is shipping code complete; a live k6 run against staging is the
remaining gate before Phase B opens. See `apps/load/README.md`.

**Phase B — Auth + Redis + send throttle hardening (100k concurrent / 400 MPS)** ✅ code complete; load test pending

A live k6 run at 100k concurrent / 400 MPS is the remaining gate before Phase C opens.

**Phase C — Real-time inbox + read replicas (100k concurrent WS)** ✅ code complete; load test pending

A live WS load run at 100k concurrent and an inbox-poll k6 scenario against a replica setup are the remaining gates before Phase D opens.

**Phase D — Storage partitioning + cold path (sustained 1M)** 🟡 planned + T-113 shipped

Detailed plan in [`docs/PHASE_D_STORAGE_PLAN.md`](docs/PHASE_D_STORAGE_PLAN.md). Migration-mode swap from `prisma db push` → `prisma migrate` is the prerequisite for T-110/T-111/T-112.

- T-110 Declarative monthly partitioning for `Message`, `AuditLog`, `AiUsage`, `WebhookLog` — needs migration-mode swap first
- T-111 Cold-storage archival for messages > 30 days (depends on T-110)
- T-112 OpenSearch index for contact + message full-text search; replace `contains` queries
- T-114 Wallet sharding strategy (plan-only — implement only if Phase C load shows real contention)

**Phase E — Observability + chaos (production-ready 1M)** 🟡 T-121/T-122/T-123/T-124 shipped; T-120 deferred

- T-120 OpenTelemetry traces (Next → API → DB → Redis → workers → Meta) — deferred until span data becomes load-bearing; Sentry traces + Prometheus give us enough for now

**Non-scale enterprise**

- T-062 Scheduled report exports — on-demand CSV + PDF shipped 2026-06-02 (`/dashboard/analytics` + `/api/v1/analytics/export.csv|pdf`); scheduled email delivery shipped 2026-06-03 (`/api/v1/analytics/report-schedule` + BullMQ worker)

### Google Business Profile — Phase 2 (see docs/GOOGLE_GBP_INTEGRATION.md)

- T-150 Notifications API + Pub/Sub consumer — event-driven review/location sync (topic → secure consumer → queue sync job); polling stays as fallback. Needs a real GCP Pub/Sub topic + service account.
- T-151 Verifications API — status display + strictly customer-initiated verification requests (never background; policy).
- T-152 Place Actions API — sync booking/appointment/order links from the existing landing-page booking to the GBP profile.
- T-153 Q&A API — questions inbox + AI-drafted answers, approval-first like reviews.
- T-154 Mode B: partner-owned Google Cloud project credentials (agency model) alongside the platform project (Mode A).
- T-155 Lodging + Business Calls APIs (niche verticals; only on customer demand).

### Tests

- ~~T-070 E2E test for auth flow~~ ✅ shipped 2026-07-12 (see Done)
- ~~T-071 E2E test for send-throttle + wallet debit~~ ✅ shipped 2026-07-12 (see Done) — `sendThrottle.service.ts` already had full coverage; the real gap was the wallet-debit ledger side
- ~~T-072 Integration test for flow runtime~~ ✅ already shipped pre-existing (`flow/engine.test.ts`) — was listed here stale

---

## Done (recent)

- ✅ **T-166 Core portal gap closure — defaults, campaign experiments, coupon
  checkout and partner capabilities** — persisted contact/conversation defaults
  now apply at the database boundary while explicit values win; campaign A/B
  experiments have deterministic allocation, results and audited winner
  selection; partner coupon quotes are reserved/redeemed/released inside the
  idempotent Razorpay/Stripe payment lifecycle and preserve paid/discount/credit
  snapshots through refunds; and Owner/Admin/Staff capabilities are enforced
  endpoint-by-endpoint and mirrored in partner navigation. The same pass adds
  cross-tenant SuperAdmin support and platform-staff invite/resend/suspend/
  reactivate operations. Additive migrations:
  `20260826100000_custom_attribute_defaults`,
  `20260826110000_campaign_ab_lifecycle`, and
  `20260826120000_coupon_checkout_redemptions`. Verification: 250 API files /
  2,115 tests, shared/API/web builds, 189 web routes, mobile lint/type/tests,
  Expo Doctor 21/21, and Android/iOS/Web exports pass.

- ✅ **T-165 Customer-approved support PIN and WhatsApp UI standardization** —
  Business Admins can issue/revoke a six-digit, 10-minute, HMAC-only Redis PIN;
  it locks after five failures and is atomically consumed on first success.
  SuperAdmin can open any active business, while White Label staff are limited
  server-side to direct child tenants. Both enter an audit reason and receive a
  short-lived protected impersonation session with persistent compact banner,
  destructive-action blocking, and role-correct return path. Customer settings,
  partner customer list, SuperAdmin tenant detail and inbox controls use the
  shared NexaFlow SaaS button/input/icon system. Eight focused PIN tests plus the
  existing 21 impersonation tests pass; both operator flows were live-verified,
  including consumed-PIN replay rejection. No schema migration.

- ✅ **T-164 Local five-role completion audit and seed entitlement repair** —
  reconciled all fetched GitHub branches and kept the current WhatsApp-only
  source line because the phase branches are older and already superseded;
  created `codex/saas-portal-completion`; ran the API, web, Expo web,
  PostgreSQL, Redis and Elasticsearch locally; authenticated and inspected
  SuperAdmin, White Label, Business, Team Lead and Agent navigation plus the
  mobile inbox/composer. Fixed the idempotent panel seed so a demo partner gets
  all globally enabled `PartnerProductAccess` rows, restoring the 20 hidden
  Business product menus. DB/Web/Mobile type checks, 31 focused API tests,
  seven mobile tests, smoke health and diff checks pass. No schema change.
  Remaining-scope and estimate report:
  `docs/SAAS_COMPLETION_AUDIT_2026-08-22.md`.

- ✅ **T-163 SuperAdmin / white-label onboarding boundary verified** — the
  authenticated reference `partner` host was audited route-by-route and is now
  explicitly classified as its platform SuperAdmin control plane, not a
  White Label Admin. NexaFlow already enforces the required boundary twice:
  `/platform-settings` authenticates only `SUPER_ADMIN`, and
  `/api/v1/admin/platform-settings` applies auth, tenant scope, and
  `requireRole(SUPER_ADMIN)`. Live RBAC verification: SuperAdmin `200`, White
  Label Admin `403`, Business Admin `403`, unauthenticated `401`. White-label
  operators retain customer/team/wallet/domain/brand/module operations and may
  monitor customer connection state, but platform Meta App/Config/Webhook
  credentials never enter their navigation or responses. No schema change.
- ✅ **T-162 Partner coupon management + safe quote engine** — added a
  tenant-scoped Partner Coupon workspace matching the useful reseller feature
  observed in the authenticated parity audit: percentage/fixed offers, minimum
  amount, optional percentage cap, activation window, usage type/limit,
  effective status, search, enable/disable, and delete. Writes require partner
  billing permission plus OWNER/ADMIN sub-role and are audited. Fixed amounts
  use integer minor units; the quote engine rejects inactive/expired/exhausted,
  currency-mismatched, and below-minimum uses and never returns a negative
  payable amount. Seven focused tests and a live create → quote → disable →
  delete API/DB round trip pass. T-166 completes redemption with pending-capacity
  reservation, verified-capture redemption, failure/stale release and
  refund-safe wallet accounting. Migration: `20260822100000_add_partner_coupons`.
- ✅ **T-161 Shiprocket tracking connector** — added Shiprocket to the tenant
  Integration Hub, encrypted its webhook security token through the existing
  Secret Vault, exposed a provider-specific setup URL in the Business UI, and
  added a public `x-api-key`-verified tracking receiver. Valid deliveries store
  a bounded latest-event snapshot plus `lastSyncedAt` on the tenant-scoped
  Integration row; invalid/inactive/cross-tenant deliveries cannot mutate it.
  The provider payload has no customer phone, so this slice deliberately does
  not guess a contact or auto-message a recipient. Order/contact correlation
  remains a separate outbound-order-sync follow-up. 21 focused integration
  tests, API/Web type checks, Prisma validation, and a live API→DB round trip
  pass. Migration: `20260822080000_add_shiprocket_integration`.
- ✅ **T-158/T-159 Team/agent completion** — workforce roster and controls, presence/shift/time-off/capacity-aware routing, manager appointment assignment, dedicated agent schedule, safe appointment progression, and self-only performance metrics. Additive migration; focused and full-suite coverage; desktop/mobile browser verification.

Collapsed at the end of each calendar month.

### July 2026

- ✅ **T-152 GBP Place Actions** (Adgrowly GMB Panel — "Place Actions API") — `GmbPlaceAction` model (Book / Appointment / Reserve / Order / Dining, one link per type via `@@unique([locationId, actionType])`) + `gmbPlaceAction.service.ts`. Pure `isValidActionUrl` (absolute **https only** — rejects http/ftp/javascript:) and `buildBookingUrl` (`<WEB_URL>/book/<tenantId>`), so Book/Appointment pre-fill from the tenant's **own booking page in one click**. `PUT /place-actions` upserts on the unique and re-flags `publishedToGoogle:false` when a URL changes; `/suggest`, list, toggle, delete alongside. Self-contained `GmbPlaceActionsPanel` (own location picker) on `/gmb-locations`. 16 tests; **live-verified**: suggest (dev http flagged invalid) → http rejected 400 → https saved → list → delete. Google write gated like reviews/Q&A.
- ✅ **In-send provider retry** (ADR-050 — the follow-up ADR-049 named) — a send that fails _right now_ is immediately re-attempted on the route's fallback provider, instead of waiting for the circuit breaker to reroute the _next_ one. The design question was which failures are safe to retry, and the answer is **not** "5xx": every adapter throws `502` for "no message id returned", which fires _after_ the provider accepted the message — a naive 5xx rule would double-send on exactly that path. Pure, total `isRetryableSendError()` admits only **429/503** plus transport codes where the connection was never established; 500, 502, 504, all read timeouts, and non-429 4xx are excluded as ambiguous or fallback-identical. The governing principle is asymmetry: a failed send is recoverable upstream, a duplicate WhatsApp message reaches the customer and cannot be undone — so every ambiguous case resolves to _don't retry_. `resolveWhatsAppRoute()` now returns `{provider, retryTarget}` from the **same single** `ProviderRoute` lookup (no extra query on the hot path), with `retryTarget` null when the circuit already failed over so a send is never retried back onto a known-unhealthy primary. All 10 send wrappers funnel through one `routedSend()` — they got _shorter_ — and both attempts record their own health sample, so a degrading primary still trips its circuit. When the fallback fails too, the **primary's** error surfaces. Inherits ADR-049's opt-in gating + `PROVIDER_FAILOVER_ENABLED` kill switch. No schema change, no new env vars. 46 tests, **mutation-checked**: introducing the naive "5xx = retry" bug fails 5 of them including the 502 double-send guard.
- ✅ **T-151 GBP Verifications** (Adgrowly GMB Panel — "Verifications API") — new `GmbVerificationRequest` model (method PHONE_CALL/SMS/EMAIL/POSTCARD, state PENDING/VERIFIED/FAILED/CANCELED) + `gmbVerification.service.ts`. **Strictly customer-initiated by design**: every request carries a non-null `requestedByUserId` and there is _no_ code path that creates one without a signed-in user (the route passes `req.userId`; the service throws 403 on a missing user — the single enforcement point of the policy, defended by a test that asserts the DB is never even touched). Pure `canRequestVerification` gate (blocks when already Google-verified or one request in-flight) and `isGoogleVerified` (exact-match, **not** substring — `"UNVERIFIED"` contains `"VERIFIED"`, a bug caught + fixed by its own test). Routes `/api/v1/gmb/verifications` (`/status`, POST, `:id/complete`, `:id/cancel` — tenant-scoped, audited). Self-contained `GmbVerificationPanel` on `/gmb-locations` ("You start it — we never trigger verification on your behalf"). 12 tests; **live-verified end-to-end**: status (unverified, 4 methods) → request (PENDING, `submittedToGoogle:false`) → second request blocked → complete (VERIFIED) → re-status (verified, correctly refuses re-request). Google `verify`/`completeVerification` calls gated on a live connection like reviews/Q&A/Place Actions. **This completes the GBP API suite from the spec** (only Pub/Sub T-150 + Mode B T-154 remain).
- ✅ **T-153 GBP Q&A** (Adgrowly GMB Panel — "Q&A API") — new `GmbQuestion` model + `gmbQuestion.service.ts`, mirroring the reviews pipeline: sync/log a public question → **AI-drafted answer** (pure `buildAnswerDraft` fallback; degrades to a template when `ANTHROPIC_API_KEY` is a placeholder) → **owner approval** → answer saved. Approval-first, never auto-posted (Google policy + the review-reply default); the Google Q&A _write_ is honestly gated (`publishedToGoogle:false`) pending a live connection. Routes `/api/v1/gmb/questions` (list/summary/create/draft-answer/answer/status/delete — tenant-scoped, audited, new `ANSWER` audit action). Self-contained `GmbQaPanel` on `/gmb-reputation` (purple via the `.gmb-suite` override). 13 tests; **live-verified end-to-end**: log → AI draft (template fallback naming the business) → approve (ANSWERED) → summary → delete.
- ✅ **CI unbroken — Docker images now actually publish** — CI had been red on _every_ commit (including pre-session `b846f41`), so no `ghcr.io` image had ever been built. Root-caused from the real CI logs and fixed 3 issues: (1) both Dockerfiles ran `npm ci` before copying the Prisma schema, but `packages/db`'s `postinstall: prisma generate` needs it → npm ci failed; now the schema is copied into the deps layer first (verified: both `docker build` exit 0 locally). (2) Quality Gate's `prisma validate` errored on an undefined `DATABASE_URL` in the env-less type-check job → placeholder added. (3) `--coverage` crashed the v8 profiler natively on the runner (SIGABRT); the gate now runs plain `vitest run` (tests pass), coverage demoted to a `continue-on-error` informational step. Post-fix CI: Docker (api+web), Quality Gate, Web E2E all **green**. Remaining red: the "Deploy to Vercel" job references a nonexistent `vercel/action` AND needs `VERCEL_*` secrets — left for the owner (broken action + outward-facing production deploy).
- ✅ **Inbox power tools ported into the WhatsApp layout** — the AI tools from the previous card-grid inbox now live in a **contact-details side panel** (`ⓘ` in the thread header): sentiment (also as a header chip), summarize, extract-lead, route-to-best-agent, and internal notes (add/delete). Same endpoints and payload shapes as before — no API change. Surfaced the way WhatsApp surfaces contact info and the Adgrowly Business Panel mockup surfaces its "AI summary / Convert to lead" card. Switching conversations clears every per-contact result (stale AI output attributed to the wrong customer would be worse than showing nothing); AI failures surface in the panel and never block the thread or the notes. Live-verified: note persisted server-side with the right author then deleted via the UI path; with a placeholder `ANTHROPIC_API_KEY` the tools degrade to a clear "not configured" message with the panel intact; full light/dark. Still to port: follow-up composer + send-form (tracked in the plan).
- ✅ **GMB competitor battle map** (Adgrowly GMB Panel design) — the last remaining feature from the GMB mockup. Reuses the _same_ per-point Places responses the rank check already consumes, so a per-rival heat-map costs **zero extra API calls** and can never disagree with the grid beside it. Pure `buildBattleMap()` keys rivals by Places `id` (falling back to a normalized name) so a renamed/reformatted listing isn't double-counted, ranks them by grid coverage then mean rank (the businesses actually contesting the area, not one-off blow-ins), excludes our own listing, and caps to the top 5 to bound row size. Stored in `GmbRankGridSnapshot.battleMap` (additive, nullable — legacy/manual snapshots read back as an empty map). UI on `/gmb-ranking`: a You/rival toggle that swaps the heat-map to the selected rival's ranks (index-aligned with the same lattice) and recomputes avg-rank/top-3/coverage for them. 8 new tests incl. index alignment across failed points, id-keying, duplicate-listing guard, and the coverage-over-rank ordering rule.
- ✅ **GMB local leaderboard** (Adgrowly GMB Panel design) — the grid scan's centre-point Places response now doubles as an ordered "Local leaderboard" (top 10 businesses, tenant's own flagged `isYou`) at **zero extra API cost**: same request, same field mask (Essentials tier — deliberately no rating field, which would bump the billing SKU per point). Stored as `GmbRankGridSnapshot.competitors` (additive JSON column, null on legacy/manual captures), returned from capture + latest-snapshot reads, rendered under the grid heat-map on `/gmb-ranking` with the "You" row highlighted. Pure `buildLocalLeaderboard()` + 4 tests. Remaining sibling feature: competitor battle map (per-competitor grid overlay) — needs per-point competitor capture, deferred.
- ✅ **GMB rank-drop alert rules** (Adgrowly GMB Panel design — "Create alert rule") — new `GmbRankAlertRule` model + `gmbRankAlert.service.ts`: pure `shouldTriggerRankAlert()` with crossing-only semantics (fires on OK→BAD, stays quiet while bad, re-arms on recovery), tenant-scoped CRUD, and `evaluateRankAlerts()` hooked fire-and-forget into both snapshot write paths (`gmbRanking.recordSnapshot` + the grid capture's centre-point snapshot) so alerting can never break a rank check. Optional best-effort email via the shared `sendEmail` (failure still records the trigger). Routes under `/api/v1/gmb/rank-alerts` (GMB_MANAGE, audited); "Rank alert rules" card on `/gmb-ranking` (create form + rule list with Active toggle, last-sent, delete). 17 tests; live-verified end-to-end: #4→#23 fired, #23→#30 did NOT re-fire, recover-to-#2-then-#15 re-fired.
- ✅ **Adgrowly design system applied** — Business Panel (warm cream + forest green + Newsreader serif, via the `--nx-*` token remap + AppShell reskin) and the purple/cool-gray "GMB Suite" sub-theme scoped to all `/gmb*` routes (`.gmb-suite` on the shell's main + emerald→purple CSS overrides). WhatsApp-style two-pane Inbox with light/dark toggle (`WhatsAppInbox.tsx`).
- ✅ **Provider smart-selection "Slice 2" — health-based failover** — the consumer the Slice-1 telemetry comment always promised. New `providerCircuit.service.ts` reads the `ProviderHealthSample` rows already recorded per send and computes a per-(tenant, provider) circuit verdict (pure `classifyCircuit()` + cached, fail-safe `isCircuitOpen()`). The whatsapp factory (`getWhatsAppProvider`) now routes to a route's configured `fallbackProviderKey` when the primary's circuit is open. Opt-in per route (nullable `ProviderRoute.fallbackProviderKey`/`fallbackConfig` → zero change for existing tenants), master kill-switch `PROVIDER_FAILOVER_ENABLED`, and fail-safe (any telemetry error keeps the primary — a monitoring problem can never _cause_ a failover). SuperAdmin CRUD (`provider-routes.routes.ts` + `providerRoute.service.ts`) accepts/encrypts/redacts the fallback config exactly like the primary and rejects a fallback equal to the primary before writing. 30 new tests (11 pure circuit, 8 factory-failover, 3 route-service, + updated mocks); live round-trip verified secrets redact and the self-ref guard returns 400. Env: `PROVIDER_CIRCUIT_{WINDOW_MINUTES,MIN_SAMPLES,FAILURE_THRESHOLD,CACHE_TTL_MS}`.
- ✅ **T-070 Auth flow E2E test** — `auth.routes.e2e.test.ts`: real Express app + real HTTP (native `fetch`, no supertest) + real JWT/bcrypt, mounting the actual router and error-handler middleware over an in-memory fake Prisma store. Walks signup → verify-email → login → refresh (rotation + old-token revocation) → logout, plus T-091 lockout, validation, and duplicate-signup edge cases. 5 tests.
- ✅ **T-071 Wallet-debit path test** — `billing.walletDebit.test.ts`: `assertCanAffordMessage`/`debitMessage` — PREPAID/POSTPAID limits, suspended-wallet refusal, idempotent MESSAGE_DEBIT ledger keying, never-throw-after-send contract. 13 tests. (`sendThrottle.service.ts` already had full coverage — this closed the actual gap on the debit side.)
- ✅ **Tier 5 — Partner/white-label polish** — `/partner/whitelabel` rewritten: real branding form (logo/favicon/colors/font) wired to `GET/PUT /api/v1/partner/whitelabel`, a live inline color/logo preview panel, and a real domain-status section (`GET /api/v1/domains?portalType=PARTNER`) replacing a fake `setTimeout` verify flow.
- ✅ **Tier 4 — Provider/BSP depth** — real adapters for 360dialog, Twilio, and Haptik (`services/whatsapp/providers/{dialog360,twilio,haptik}.ts`), registered in the provider factory; per-tenant provider-route health monitor (`gatherProviderRouteHealthSignals`/`classifyProviderRouteHealth` in `platformMonitor.service.ts`, distinct from the pre-existing platform-wide `PROVIDER_HEALTH_DEGRADED` gatherer).
- ✅ **Tier 3 — Wallet lifecycle automation** — `walletAlerts.service.ts` `scanZeroBalanceSuspensions()` (auto-suspend PREPAID wallets stuck at zero past a configurable grace period, auto-reactivate on top-up) and `billing.service.ts` `compensateFailedMessage()` (credits back the exact original debit when Meta hard-fails a message post-acceptance, wired into the WhatsApp status webhook).
- ✅ **Tier 2 — Compliance suspension workflow + monitors** — `ComplianceEscalation` model + `complianceEscalation.service.ts`: signal-weighted WARN→THROTTLE→BLOCK→SUSPEND ladder (15-min BullMQ scan), new `platformMonitor.service.ts` gatherers (template-rejection-rate, suspicious-bulk-send-velocity, provider-route-health), `campaign.service.ts` dispatch gate refusing sends at BLOCK/SUSPEND. SUSPEND always requires SuperAdmin confirmation via `compliance-escalations.routes.ts` — never fully automatic, matching the existing manual-suspend design.
- ✅ **Tier 1 — Integrations Hub UI + small fixes** — `apps/web/app/dashboard/integrations/page.tsx` rewritten from a placeholder into a full connector grid/connect-modal UI over the pre-existing 12-connector backend; `aiAgentTool.service.ts` `lookupOrder()` wired to the real `order.service.ts` (was hardcoded `found: false`); `reportsOverview.service.ts` `pendingCount()` computed via `$queryRaw` (was a hardcoded `0`); `/partner/dashboard` now shows an explicit "showing placeholder data" banner on API failure instead of silently rendering fabricated numbers.
- 🧹 **TASKS.md staleness cleanup** — corrected several IDs that were marked open despite being shipped (T-012/T-013 duplicated as T-091/T-094; T-051/T-052 double-listed in both Next Up and Backlog; T-032 a literal duplicate of T-031; T-041 and T-043 already built; T-072 already covered by pre-existing `flow/engine.test.ts`). Root cause: `docs/BLUEPRINT_PHASE_AUDIT.md` was found ~510 commits stale during this pass — treat it as unreliable until it's re-run.

### June 2026

- ✅ **WhatsApp Template Builder (reference parity)** — 2-step Create Template wizard for all 3 categories and every sub-type (Custom, Catalogue, Flows, Order Details, Carousel, OTP) with live phone preview, Meta authoring-policy enforcement, and sample/example values. Full Meta lifecycle: submit → status sync (webhook + 12h fallback worker) → delete. List page with Category/Type/Search filters + Sync Templates; SuperAdmin per-tenant oversight on `/tenants/:id`. Pure, tested shape logic in `whatsappTemplate.service.ts` (~27 cases). See ADR-041.
- ✅ **WhatsApp Create Broadcast** — 5-step wizard (Name → Recipients CSV/paste → Message Template → Advanced → Send/Schedule) on `Campaign(type=BROADCAST)`; `normalizeRecipientNumbers` cleans/dedupes raw numbers, the dispatcher sends to them, and `/broadcast` lists broadcasts with delivery stats. Full message preview (header/body/footer/buttons). See ADR-041.
- ✅ **Live pricing comparison** — `/pricing` now renders both pricing cards and the comparison table from the public `/api/v1/pricing/plans` catalog. SuperAdmin plan edits in `/billing` now flow through to displayed prices, limits, and feature availability instead of leaving a static comparison table behind.
- ✅ **Partner commercial controls** — SuperAdmin can now set a white-label partner's commercial model (`RESELLER`, `BRING_YOUR_OWN_META`, `HYBRID`) and margin flag during tenant creation or from the tenant detail page. The tenant PATCH route now only accepts partner economics fields for WHITE_LABEL tenants, keeping direct/business tenants clean.
- ✅ **SuperAdmin billing partner economics** — `/api/v1/admin/billing` now monthly-normalizes active MRR, splits direct vs partner MRR, and returns partner-by-partner plan distribution/profit. `/billing` renders the live partner economics table so platform billing and partner portal numbers can be checked from one admin screen.
- ✅ **Partner dashboard live plan economics** — `/api/v1/partner/dashboard` now rolls up active child subscriptions from the SuperAdmin-managed `Plan` table, normalizes annual plans into monthly MRR, applies partner margin, and returns live plan distribution. `/partner/dashboard` no longer displays mock license allocation or simulated 15% profit when no subscription data exists.
- ✅ **Customer wallet usage graph** — `GET /api/v1/customer/wallets/usage` returns a dense 7/30/90-day debit series grouped into messaging, AI, workflow, and other; `/wallets` now renders a business-admin usage card with stacked daily bars and category totals. Pure aggregation tests cover category mapping, date-window clamping, dense buckets, credit-row exclusion, and total consistency.

### May 2026

- ✅ **T-052 AI Agent Builder slice 4** — `AiAgent.isDefault` flag (one-per-tenant invariant via transactional demote-others-then-promote-self), `Tenant.aiAgentAutoReply` master switch, `aiAgentInbound.service.maybeRunDefaultAgentReply` reuses the MESSAGE-node send gauntlet (throttle + wallet + WABA + opt-out + token decrypt), 10-variant `reason` union for observability, last-resort routing (keyword flow → message_received flow → AI auto-reply), tool dispatch is fire-and-forget during inbound to keep reply latency low, new `/api/v1/ai-agents/settings`, `/:id/set-default`, `/:id/clear-default` endpoints. 22 new tests; 20/20 files, 156/156 tests green. See ADR-028.
- ✅ **T-052 AI Agent Builder slice 3** — `AI_AGENT` flow node (writes reply to var, dispatches tool calls, routes on `result.reason` with single `escalated` branch synonym `fallback`), `aiAgentTool.service.ts` dispatcher for 7 tools (CREATE_LEAD/ADD_TAG/BOOK_APPOINTMENT/TRANSFER_TO_HUMAN/SEND_TEMPLATE/LOOKUP_CONTACT/LOOKUP_ORDER) with defense-in-depth allowlist enforcement, schema-field name forgiveness (`description||notes`, `scheduledAt||startAt`), and controlled not-implemented for unmapped surfaces. 27 new tests; 19/19 files, 134/134 tests green. See ADR-027.
- ✅ **T-052 AI Agent Builder slice 2** — `aiAgentRunner.service.ts` (stateless `runAgent` → `{reply, toolCalls, citations, escalated, escalationBehavior, reason, modelUsed, providerUsed}`), KB grounding looped across multiple `knowledgeScope.categories`, cross-vendor provider fallback (configured-but-wrong key swaps to the other provider rather than 500-ing), wallet debit only on successful LLM response, permissive tool-JSON extraction (fenced + bare), `POST /api/v1/ai-agents/:id/test` endpoint for operator persona iteration. 15 new tests; 17/17 files, 107/107 tests green. See ADR-026.
- ✅ **T-052 AI Agent Builder slice 1** — `AiAgent` Prisma model (status DRAFT/ACTIVE/DISABLED/ARCHIVED, fallback ESCALATE/SEND_TEMPLATE/SILENT), `aiAgent.service.ts` with provider+model allowlist enforced at write-time, `/api/v1/ai-agents` CRUD + lifecycle endpoints (publish/disable/archive/delete) behind `aiAgents` feature flag + new `AI_AGENT_MANAGE` permission. KB-scope is a JSON column (no join table for 1–4 agents × ~30 entries). 15 new service tests; 16/16 files, 92/92 tests green. See ADR-025.
- ✅ **T-051 AI Knowledge Base** — schema (KnowledgeBaseEntry + category/status enums), CRUD + lifecycle service, `/api/v1/knowledge-base` routes, `KNOWLEDGE_BASE_MANAGE` permission, `knowledgeBase` feature flag, `/knowledge-base` dashboard page. Embedding service (`knowledgeBaseEmbedding.service.ts`) with OpenAI + local-hash fallback, BullMQ worker, retrieval helper wired into AI nodes for grounding. SSRF guard utility shared between webhook nodes + future KB ingest URLs.
- ✅ **T-011 SSRF guard** for flow WEBHOOK nodes — blocks private IPs, localhost, metadata hosts; DNS verify with timeout.
- ✅ **T-060b Flow trigger UI** — dropdown + keyword/tag editor on `/flows` detail panel.
- ✅ **T-050b AI workflow nodes** — `AI_RECOMMEND`, `AI_CHURN_PREDICT`, `AI_ROUTE_BEST_AGENT`.
- ✅ **Business profile manager** — `PATCH /whatsapp/config/profile` pushes about/vertical to Meta; edit form on `/whatsapp-settings`.
- ✅ **T-020 wallet low-balance alert** — `GET /wallets/alerts` + dashboard banner.
- ✅ **Developer API usage chart** — `GET /api-keys/usage-summary` + 7-day bar on `/developer`.
- ✅ **T-030 Partner portal** — `/api/v1/partner/*` (dashboard, customers CRUD, team list/invite) + `/partner/*` UI (dashboard, customers, team). WHITE_LABEL_ADMIN lands on `/partner/dashboard`.
- ✅ **T-140 Agent portal** — `/agent/inbox`, `/agent/leads`; API auto-scopes conversations/leads to assignee for `AGENT`; `AgentShell` nav.
- ✅ **T-050 / T-062 workflow nodes** — `AI_CLASSIFY_INTENT`, `AI_SUMMARIZE`, `AI_EXTRACT_DATA`, `AI_TRANSLATE`, `AI_COMPLIANCE_CHECK`, `WAIT_FOR_REPLY`, `SWITCH`, `FILTER` + inbound resume via `flowWait.service.ts`.
- ✅ **T-142 Marketplace templates** — `FlowTemplate` model, seed (6 industries), `GET/POST /api/v1/flow-templates`, install UI on `/flows`.
- ✅ **T-060 Event-driven flow triggers** + **T-061 SEND_TEMPLATE / CREATE_LEAD nodes**. `flowTrigger.service.ts` fires flows on `lead_created`, `tag_added`, `appointment_booked`, and `message_received` (after keyword pass). New workflow nodes registered in runtime + FlowEditor hints. See `docs/WORKFLOW_BUILDER_PLAN.md` and `docs/CLAUDE_FINAL_PDF_GAP_MATRIX.md`.
- ✅ **T-004 Meta Embedded Signup**. New `Tenant.metaBusinessId` column; `services/metaSignup.service.ts` exchanges the FB.login code at `oauth/access_token`, subscribes the WABA to our app, and persists the long-lived token via the T-094 envelope-encryption path. New `POST /api/v1/whatsapp/embedded-signup` route (gated by `WABA_CONFIGURE`) wires that into the request layer with audit logging that masks the token. Frontend `/whatsapp-settings` adds a "Connect with Meta" button above the manual form — lazy-loads the FB SDK, opens the Embedded Signup popup, joins the `WA_EMBEDDED_SIGNUP` `MessageEvent` payload with the FB code + business id, and POSTs to the backend. Gracefully degrades when `NEXT_PUBLIC_META_APP_ID` / `NEXT_PUBLIC_META_EMBEDDED_SIGNUP_CONFIG_ID` aren't set. 5 new service tests; 49/49 green. Live smoke verified: 400 "not configured" without `META_APP_*`, 400 validation on malformed body, 401 unauthenticated, 200 path is gated behind real Meta credentials. See ADR-021.
- ✅ **T-005e SuperAdmin CRUD for `ProviderRoute`**. New `/api/v1/admin/provider-routes` route group (SuperAdmin only) — list / create / patch / delete. `config` is JSON.stringified + envelope-encrypted on write via `tokenCrypto.encryptToken`; responses return only `configPreview` with masked values. New `PROVIDER_ROUTE_MANAGE` permission (auto-granted to SUPER_ADMIN). Audit log captures every mutation with `configKeys` but no values. Nav entry added under Platform → Provider Routes; admin page at `/provider-routes` with create form + toggle-active + delete. 7 new service tests; 44/44 total green. Live smoke verified: encrypt-in-DB, mask-on-list, 409 on duplicate, 403 on non-admin, audit trail intact. See ADR-020.
- ✅ **T-005d Per-tenant config from `ProviderRoute.config` via `SendContext`**. `WhatsAppProvider` methods now accept an optional `ctx: SendContext` carrying the decrypted, JSON-parsed route config. Factory does the decrypt (via `tokenCrypto.decryptTokenIfNeeded` — legacy plaintext passes through) + binds it onto a closure-wrapped adapter, so call sites don't change. Gupshup adapter prefers `ctx.config` over env; partial config falls through to env. 4 new unit tests + 2 new factory tests. See ADR-019. T-005e (SuperAdmin CRUD UI that encrypts on write) is the natural follow-up.
- ✅ **Login UX hardening**. The login page now maps `ApiClientError.code` to specific user-facing copy (`INVALID_CREDENTIALS`, `TOO_MANY_REQUESTS`, `EMAIL_NOT_VERIFIED`, `FORBIDDEN`), and surfaces a "Can't reach the server" message — not a credential error — when fetch itself fails. Adds a contextual hint below the main message for the throttled and unverified cases. Closes the bug where every failure looked like a wrong password.
- ✅ **T-005c Gupshup adapter (first non-Meta BSP)**. `services/whatsapp/providers/gupshup.ts` implements the `WhatsAppProvider` interface against Gupshup's form-encoded `/wa/api/v1/msg` + `/wa/api/v1/template/msg` endpoints; registered in the factory's `ADAPTERS` map. Credentials read from `GUPSHUP_API_KEY` / `GUPSHUP_APP_NAME` / `GUPSHUP_SOURCE` env (per-tenant config from `ProviderRoute.config` follows as T-005d). 4 unit tests with mocked fetch + a new factory test for Gupshup routing. 33/33 tests pass.
- ✅ **T-005b ProviderRoute table + tenant-aware factory**. New `ProviderRoute` model + `WhatsAppProviderKey` enum (META / GUPSHUP / DIALOG_360 / TWILIO / HAPTIK). `getWhatsAppProvider({tenantId, phoneNumberId?})` consults the table: phone-scoped row → tenant default → Meta fallback. All 7 send sites now pass `tenantId`; existing tenants see zero routing change (no rows = Meta). 5 new factory unit tests cover the lookup matrix. See ADR-018.
- ✅ **T-005a Provider abstraction (Meta-only baseline)**. New `services/whatsapp/` with `WhatsAppProvider` interface + `metaProvider` adapter + `getWhatsAppProvider()` factory. Old `services/whatsapp.service.ts` becomes a thin re-exporter — every existing send-path caller keeps working unchanged. ADR-017 documents the contract. 23/23 tests still pass; live API boots + shuts down clean. Unblocks T-005b (`ProviderRoute` table) and T-005c (Gupshup adapter).
- ✅ **T-124 Chaos drill runbook**. `docs/CHAOS_DRILL_RUNBOOK.md` — 5 scenarios (kill worker, kill replica, kill Redis shard, saturate Anthropic, cold-cache restart) with expected behavior + page-if thresholds. Staging-only; quarterly cadence.
- ✅ **T-123 Synthetic checks**. `apps/load/scenarios/synthetic-checks.js` — k6 script that probes `/live`, `/api/v1/health`, `/api/v1/ready` (verifies postgres+redis), public booking, and the login pipeline (deliberately bad password → canonical 401). Designed for cron from any external runner (Cloudflare Workers, Datadog, GH Actions). k6 exits non-zero on regression.
- ✅ **T-122 RED metrics via prom-client**. `nexaflow_http_requests_total`, `nexaflow_http_request_duration_seconds`, `nexaflow_http_request_errors_total` labeled by `{method, route, status_class}`; default Node.js + process metrics also exposed. Route labels use Express's matched-route path with a cardinality-strip fallback that requires BOTH letters and digits so words like "conversations" stay verbatim while CUIDs/UUIDs collapse to `/:id`. Exposed at `GET /api/v1/admin/metrics` (SuperAdmin only). Verified live with 8+ request samples.
- ✅ **T-121 Sentry integration**. `lib/observability.ts:initSentry()` wires `@sentry/node` v8 when `SENTRY_DSN` is a live URL; no-ops on placeholder / unset. Error handler forwards 500-class to `captureException`; `unhandledRejection` + `uncaughtException` also captured. `SENTRY_TRACES_SAMPLE_RATE` default 0.1. `sendDefaultPii: false` — request bodies never leave the box.
- ✅ **T-113 CDN cache headers**. `next.config.js` declares `Cache-Control` for `/_next/static` (immutable, 1y), `/_next/image` (1d + SWR 7d), the marketing root (s-maxage 5min + SWR 1d), and public image/text files (1h + SWR 1d). Dashboard pages stay uncached. The CDN itself (Cloudflare / Vercel) is operationally configured; this is the origin-side contract.
- ✅ **Phase D storage plan**. Consolidated `docs/PHASE_D_STORAGE_PLAN.md` covering T-110 monthly partitioning (rollout order, SQL skeleton, partition-maintenance worker design), T-111 cold-storage archival, T-112 OpenSearch search, and T-114 wallet sharding. Implementation gated on a migration-mode swap from `db push` to `prisma migrate` (separate small task).
- ✅ **Bug-fix pass on Phase A-C work**. realtime.ts cast-LHS → canonical assignment; conversations cursor pagination dropped a dead null branch and now treats a null cursor.lastMessageAt defensively as `now()`; apiKeyAuth.ts notes the missing per-key rate-limit enforcement so the next reader sees the gap.
- ✅ **T-141C Developer/API Portal OpenAPI spec**. Added authenticated `/api/v1/api-keys/openapi.json` for the tenant-facing public API and `/developer` buttons to download/view the spec using the logged-in JWT.
- ✅ **T-141B Developer/API Portal API usage logs + sandbox endpoint**. Added `ApiRequestLog`, API-key auth middleware using stored hashes, `/api/public/v1/status` key-authenticated sandbox endpoint, last-used updates, per-request logging, and recent-call viewer in `/developer`.
- ✅ **T-141A Developer/API Portal API key management**. Added tenant-scoped `/api/v1/api-keys` create/list/update/revoke routes behind `developerPortal` + `api_keys:manage`, a `/developer` Business Admin UI, one-time plaintext secret reveal, SHA-256 stored hashes only, audit logs for create/update/delete, and unit tests for key generation/hash/list/revoke behavior.
- ✅ **T-103 `useInbox` hook: WS subscribe + polling fallback**. New `apps/web/src/hooks/useInbox.ts` owns fetch + Socket.io subscription + 15s polling fallback when WS is offline. The inbox page exposes a "Live"/"Polling" pill so operators can see realtime state at a glance. Re-fetches on `message:received`, `message:sent`, `conversation:updated`, `conversation:assigned`.
- ✅ **T-102 Cursor pagination on /conversations**. Base64-url `{lastMessageAt, id}` composite cursor; `?cursor=...` skips the O(N) `skip/take` + `COUNT()` path. Legacy `?page=X` still works, response includes both forms during the transition. Bad cursors → 400. Verified live.
- ✅ **T-101 Read-replica routing via `prismaRead`**. New client in `@nexaflow/db` reads from `DATABASE_URL_READ` when set, aliases to the primary otherwise. `/conversations` list, `/analytics`, and `/admin/audit-logs` route through the replica.
- ✅ **T-100 Socket.io realtime layer**. `/realtime` endpoint, JWT-authenticated via `authService.verifyAccessToken` + the T-090 auth-context cache. Per-tenant rooms auto-joined; per-conversation rooms opt-in via `conversation:subscribe`. `@socket.io/redis-adapter` for cross-replica fan-out. Inbound webhook + agent reply both emit. Verified live: valid JWT connects in 13ms, missing/invalid rejected explicitly.
- ✅ **T-094 Envelope-encrypt `Tenant.wabaAccessToken` at rest**. AES-256-GCM with a per-record DEK encrypted under a KEK derived from `TENANT_TOKEN_ENCRYPTION_KEY` via HKDF. On-disk format `v1:<base64>`, version-prefixed for future KMS swap. Backwards compatible — legacy plaintext is passed through and re-encrypted on next write. 4 new unit tests; closes the WABA-token plaintext debt in SECURITY.md.
- ✅ **T-093 Send throttle per-WABA-phone-number**. Adds a second sliding-window check keyed by phone-number id; `SEND_PER_PHONE_PER_SECOND_LIMIT` default 80. Wired through all 6 send paths.
- ✅ **T-092 Redis Cluster behind `getRedis()`**. Cluster transport via `REDIS_CLUSTER_URLS`; tenant-scoped keys hash-tagged so multi-key ops stay on one slot. New `pingRedis()` replaces the cluster-incompatible `redis.ping()` in readiness checks.
- ✅ **T-091 Per-account login throttle (5 fails / 15 min)**. Email is sha256-hashed before being used as a Redis key. Pre-check happens before bcrypt so locked-out attackers can't burn CPU. Closes the per-account throttle debt in SECURITY.md.
- ✅ **T-090 Redis-cached auth context (sub-ms re-validation)**. requireAuth now consults a 60s Redis cache of `{userStatus, role, tenantId, tenantStatus, revokedAt}` and rejects suspended users/tenants without a DB hit on the hot path. Verified live: cache miss = 45ms, cache hits = 4–6ms.
- ✅ **T-087 k6 load harness in `apps/load/`** — 3 scenarios (`auth-burst`, `inbox-poll`, `webhook-storm`) with thresholds aligned to the Phase A target (50k concurrent / 200 MPS).
- ✅ **T-082..T-086 Remaining workers → BullMQ**. Appointment, flow, SLA, webhook retry, and lead follow-up workers all migrated off `setInterval` polling. Scan-style workers (appointment / flow / sla / lead-followup) use repeatable scan jobs every 30–60s; the webhook retry worker uses BullMQ-native `attempts` + a custom backoff strategy preserving the existing 1m/5m/30m/2h schedule. Flow worker uses `updateMany where status=WAITING` to atomically claim runs across replicas. `/admin/queues` reports depth for all 6 queues. See ADR-015.
- ✅ **T-081 PgBouncer + `DATABASE_URL_POOLED`**. `edoburu/pgbouncer:v1.24.1-p1` added to docker-compose on `:6432` in transaction mode. `packages/db/src/index.ts` reads `DATABASE_URL_POOLED || DATABASE_URL` at runtime; schema's `env("DATABASE_URL")` continues to drive `prisma migrate`. Backwards compatible — dev keeps working without the pool. See ADR-016.
- ✅ **T-080 Campaign worker migrated to BullMQ**. `dispatchCampaign(id)` is now a queue job; a repeatable `scan` job runs every 30s and enqueues due `SCHEDULED` campaigns with `jobId: dispatch:<id>` for natural dedup. Producer side covered by 2 unit tests; live boot verified the scheduler registers in Redis (`bull:campaign-dispatch:repeat:scan`) and shutdown drains cleanly in <1s. Added `GET /api/v1/admin/queues` for depth visibility. Bull v4 dep dropped (it was unused). See ADR-015.
- ✅ **T-003 Inbound WhatsApp webhook idempotency + signature verification**. `Message.metaMessageId` is unique, webhook raw body is preserved, `X-Hub-Signature-256` is verified with constant-time HMAC when `META_APP_SECRET` is configured, production fails closed without a real secret, duplicate provider message ids skip all downstream side-effects, and duplicate-key races return `null` instead of re-processing.
- ✅ **T-002 Wallet debits wired into AI calls** (shared `callLlmJson()` pre-checks via `assertCanAffordAi`, logs `AiUsage`, then debits idempotently via `debitAi(AiUsage.id)`). Supports global `AI_CALL_COST_CREDITS` and per-feature overrides like `AI_CALL_COST_CREDITS_CAMPAIGN_AUTOPILOT`. Tests cover success debit, provider failure no-debit, and feature override pricing.
- ✅ **T-001 Wallet debits wired into 7 WhatsApp send paths** (whatsapp routes ×2, conversation reply, campaign worker, appointment worker, lead follow-up, flow MESSAGE node). Feature-flagged via `WALLET_BILLING_ENABLED` (default off). Idempotent via unique index on `WalletTransaction(walletId, referenceType, referenceId)`. Pre-check returns 402; campaign worker treats 402 as PAUSED. See ADR-013.
- ✅ Domain Connection: schema, API, DNS verification, `/domains` page (blueprint §4)
- ✅ Wallet + Transaction schema + service skeleton (blueprint §3.5)
- ✅ Outbound webhooks: signed delivery + retry worker + 7 event types (blueprint §6.4)
- ✅ Visual flow editor (React Flow) with 9 node types + drag-add palette + JSON config drawer
- ✅ Flow runtime: engine, DELAY worker, audit trail, keyword trigger on WhatsApp inbound
- ✅ Conversation labels + SLA worker + first-response timer (blueprint §6.1 inbox)
- ✅ Canned replies + internal notes
- ✅ Send-rate throttle (per-second + monthly quota) (blueprint §13)
- ✅ Opt-out: STOP keyword handler + re-opt-in UI with consent warning
- ✅ Appointment booking: services, public booking page, reminders, confirmations
- ✅ AI Campaign Autopilot: end-to-end (audience filter, message variants, send time, follow-up sequence)
- ✅ AI Smart Segmentation, Lead Scoring, Reply Suggestions, Sentiment, Copy Generator
- ✅ Per-tenant feature flags (11 keys) + SuperAdmin toggle UI + nav-level hiding
- ✅ Tenant CRUD + branding (logo, colors, custom CSS) + Subscriptions view
- ✅ SuperAdmin: platform health, billing overview, audit logs page
- ✅ Auth foundation: signup, login, refresh, email verify, password reset, auto-resend on unverified signup
- ✅ Multi-tenant Prisma schema + Express API + Next.js scaffold
- ✅ Documentation infrastructure: CLAUDE.md, CODEX.md, docs/{ARCHITECTURE,DECISIONS,SECURITY,ROADMAP}.md, TASKS.md

---

## Rules for this file

1. **One task per line item.** No combined work.
2. **Active is capped at 3.** Anything more means context loss.
3. **Codex picks from "Next up" only.** If a task isn't there with a plan, ping Claude.
4. **Mark done with the date** in the May 2026 / June 2026 section.
5. **Move items between sections** in the same PR that ships the work.


### Inbound WhatsApp browser calling — isolated preview (20 Nov 2026)

- [x] Flag-off API/browser inbound audio slice, signed durable webhook ingestion, exact number/WABA binding, explicit answer permission and per-tab atomic ownership.
- [x] Encrypted expiring SDP, fresh member/tenant/custom-role guards, support-session exclusion, provider-confirmed acceptance, cleanup and truthful missed/declined/unconfirmed outcomes.
- [x] Local focused API/database and real browser WebRTC tests; see `docs/WHATSAPP_CALLING.md` for evidence and activation limits.
- [ ] Independent source integration/release review, live Meta eligibility/subscription/audio acceptance and native Android/iPhone physical-device acceptance.
- [x] Separate default-off number-policy follow-up: hours/timezone, local closed dates, scoped team/member routing, verified Meta settings save/recheck, personal ring preference and explicit tab ringtone.
- [ ] Live provider acceptance for remote holiday-closure semantics and full calling reports; native physical-device calling remains separate.
