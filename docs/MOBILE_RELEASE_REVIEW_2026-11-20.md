# Android and iPhone release review — 20 November 2026

This review checked the current source and local configuration. No signing credentials, Apple account, native paid build or store submission was changed. Native device installation and live push delivery were not exercised.

## Current product and release evidence

| Item | Confirmed evidence |
| --- | --- |
| Application | React Native 0.86.3 / Expo 57; native Inbox, conversation and assigned-task screens. The web marketing demonstration is a separate sample. |
| Version | `app.json` and resolved Expo config: **0.2.0**; `package.json`: **0.1.0**. Align this metadata before the next release. |
| Production identity | Android package and iOS bundle ID: **com.nexaflow.ai**; Android versionCode **1**, iOS buildNumber **1**. Production EAS builds enable automatic increment. |
| Published Android preview | [APK](https://whatsapp.nexadly.com/downloads/Nexa-Flow-Preview-0.2.0.apk) returned HTTPS 200 on this review, APK content type and attachment filename, **69,396,905 bytes**, Last-Modified **14 November 2026**. These HTTP checks do not establish that recent source changes are in that binary or verify its signing certificate. |
| Standalone preview variant | `NEXAFLOW_MOBILE_PREVIEW=1` with `APP_ENV=preview` produces `com.nexaflow.ai.preview`. Source deliberately removes Firebase/push provisioning. README describes signing that disposable local preview with the Gradle debug key. Keep the published artifact labelled Preview; verify actual APK identity/certificate before replacing it. |
| iPhone profiles | `preview` is a simulator build; `preview-device` is a physical-device internal profile; `production` supports the store build. Simulator output is not an iPhone installation package. |
| Unverified external setup | This resolved local config has no Apple Team ID, EAS project ID or Android/iOS Firebase config paths. `submit.production` is empty. Credentials may exist externally, but this review did not inspect those accounts. |

The native app already has SecureStore tokens and refresh rotation, password/TOTP login, realtime Inbox, media sharing, replies/reactions, AI suggestions, tenant-scoped offline text queue, task updates, light/dark palettes and notification deep-link handlers. These are source capabilities, not physical-device release acceptance.

## Checks run

- Mobile TypeScript: passed.
- Mobile ESLint: passed.
- Mobile Jest: **39 tests in 7 suites passed**; Jest also printed its open-handle warning. Investigate that warning before mobile CI is treated as cleanly terminating under every runner.
- Resolved public Expo configuration: passed schema resolution; only the non-sensitive identity/config-presence fields above were reported.
- Expo Doctor: **20/21 checks passed**. SDK patch compatibility failed for **15 packages**. Installed Expo **57.0.18** versus expected **~57.0.33**, Router **57.0.17** versus **~57.0.31**, plus build-properties, clipboard, constants, dev-client, device, document-picker, font, haptics, image-picker, linking, secure-store, splash-screen and jest-expo. Upgrade these as a separate mobile lockfile change, then rerun Doctor, audit and exports; no dependencies were changed during this review.
- `/mobile`: native Android Preview primary download, truthful iPhone availability, optional browser-guide buttons and interactive sample passed **2 browser checks**, including a 375px viewport. Web TypeScript passed.

## Android improvements in implementation order

1. **Reliable offline sending.** `src/lib/outbox.ts` scopes entries to tenant and conversation, deduplicates same-tenant flushes and retains failed sends. It also writes a whole shared AsyncStorage array and silently keeps only the newest 100 rows. Queueing during an in-flight flush can be overwritten by the final snapshot write; network ambiguity can retry a message because the queued ID is not sent as a server idempotency key. Serialize queue/flush mutations, add server-confirmed idempotency, show queue capacity/failure reason and allow explicit cancel/retry. Define retention and account-switch handling for message bodies on shared devices. Add tests for queue-during-flush, response-lost-after-acceptance and account switching.
2. **Complete navigation through history.** Inbox requests a single `limit=100` page and performs search/unread filtering on that loaded page. Thread loading requests the conversation detail and has no older-message pagination. Add number-aware server search/filter pagination and an explicit older-history action while preserving scroll. Acceptance: a chat beyond row 100 and an older message outside the initial server window remain accessible.
3. **Device usability.** Verify keyboard/composer behavior on small Android phones, camera/gallery/document permission denial, large attachments, offline transitions, font scaling, TalkBack, dark mode and long contact names. Existing accessibility labels and loading/error/empty states are a useful base; source inspection is not a substitute for these device checks.
4. **Native account and notification experience.** Password/TOTP is present; native Google/passkey sign-in is not established by this review. Add any requested method through the existing account-binding and second-factor rules. For production push, supply the Android Firebase file and API FCM service account, test denied permission, token rotation, sign-out and foreground/background/cold-start taps. The standalone preview intentionally has no native push.
5. **Release control.** Reconcile version metadata, verify the Android signing owner and preserve the upgrade key, rebuild from a recorded commit after Expo checks pass, record APK SHA-256/certificate/package/version, and test installation plus upgrade on a real phone. Use a signed production AAB for Play distribution; keep direct APK preview distribution visibly separate.

## Native iPhone path

Read-only checks on this Mac found no usable full Xcode installation and zero
valid code-signing identities. This describes the local build host; it does not
prove that no external Apple Developer team or Expo account exists. No licence,
certificate, membership or store submission was accepted or created.

1. Confirm access to the intended paid Apple Developer team and Expo organization; link the EAS project and retain `com.nexaflow.ai` unless an actual ownership conflict requires a deliberate change. Resolve the current Expo patch gate first.
2. For a small device pilot, configure a distribution certificate and ad hoc provisioning profile containing each tester's registered device. The existing `preview-device` profile can then produce an installable signed IPA. Apple requires the App ID, distribution certificate and registered devices for this route. [Apple ad hoc provisioning](https://developer.apple.com/help/account/provisioning-profiles/create-an-ad-hoc-provisioning-profile/), [Expo internal distribution](https://docs.expo.dev/build/internal-distribution/).
3. For TestFlight, configure the App Store Connect app record/submission identity and authorized submission credential; use a production/store-signed build, not the simulator or internal ad hoc profile. Uploading a build is separate from App Store publication. [Expo iOS submission](https://docs.expo.dev/submit/ios/), [Expo TestFlight](https://docs.expo.dev/submit/testflight/).
4. For native notifications, supply the iOS Firebase file, APNs configuration and API FCM credentials; verify the app's configured push entitlement against the signed provisioning profile. Test the same signed build on physical iPhones and iPad because `supportsTablet` is enabled.
5. Complete privacy/support URLs, screenshots, app privacy/export-compliance answers and reviewer access. TestFlight external distribution can require Beta App Review; builds expire after 90 days. Publish a TestFlight/App Store button only after the actual distribution link exists. [Apple TestFlight overview](https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview/).

No Apple membership, certificate, app record, TestFlight approval or native push delivery is claimed as complete. Browser Home Screen shortcuts remain an optional web convenience and are not the requested native iPhone release.

## Source references

`apps/mobile/{package.json,app.json,app.config.js,eas.json,README.md}`; `apps/mobile/src/lib/{api,outbox,push}.ts`; `apps/mobile/app/_layout.tsx`; `apps/mobile/app/(tabs)/inbox.tsx`; `apps/mobile/app/conversations/[id].tsx`; `apps/web/app/mobile/page.tsx`; `apps/web/e2e/mobile-page.spec.ts`; `deploy/vps/Caddyfile`.
