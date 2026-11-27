# Mobile channel review — 27 November 2026

The source candidate is **0.2.5**, Android version code **6**. Preview identity
remains `com.nexaflow.ai.preview`; production identity remains `com.nexaflow.ai`.
The currently served 0.2.4 APK manifest was inspected through bounded byte ranges:
version code 5, the same preview package, minimum SDK 24 and target/compile SDK 36.
Its signing-certificate SHA-256 matches the retained preview key:
`fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c`.
This certificate inspection does not substitute for verifying a newly built APK.

## Source reconciliation

The review checkout had older 0.2.1 metadata and had lost some already released
mobile behavior. Welcome v3 swipe/RTL/reduced-motion, first-open Android
notification permission, validated Android preview Firebase opt-in and partner
branding were restored from known release `792716a6`. Auth, outbox, native calling
and session protections were retained; API branding is additive. No new npm
dependencies were installed. The root lockfile changes only the mobile version.

## Channel and screen behavior

- Inbox reads `/api/v1/channel-availability` before fetching conversations, keeps
  Agent assignment filtering and rejects malformed availability. Missing,
  unsupported and disabled channels are not treated as WhatsApp.
- Account changes reset the Inbox screen. Read results and realtime callbacks
  must still belong to the current account and focus visit. Latest reads win.
- A conversation rechecks availability on focus and relevant realtime updates.
  Disabled or unsupported channels retain history with a disabled composer.
  Failed availability checks do not leave reply tools enabled.
- Instagram and Messenger support text/image replies. WhatsApp-only recording,
  location, templates, reactions and quoted reply remain restricted. Website
  chat retains rich attachments. Pending camera/gallery/document and AI results
  cannot return into another account or a later screen visit.
- Successfully persisted outbox text is removed from the editable draft even
  when focus changes, preventing a second visible copy of the queued message.
  Existing held-message review and account ownership rules remain in place.

## Verification and distribution boundary

Mobile TypeScript, scoped ESLint, all **155 Jest tests in 23 suites** and a
production Android Hermes export passed. Nine tests render the real Inbox and
conversation screens with controlled account/focus/network races; welcome,
push-config and existing auth/outbox/calling suites also pass.

The native release build completed successfully in 11 minutes 24 seconds using
the retained preview keystore, JDK and Gradle cache. Official Android compile
packages were added to one existing SDK using its already accepted license
marker; no Android Studio or emulator was installed or launched.

Exactly one new APK is retained at the stable local path:

`/Users/sidharthkumar/Library/Application Support/NexaFlow Local/releases/mobile-preview-0.2.5/Nexa-Flow-Inbox-Preview-0.2.5.apk`

- Package `com.nexaflow.ai.preview`, version **0.2.5**, version code **6**.
- Size **104,377,056 bytes**; SHA-256
  `46dec447725097fd20b3821d97d3824526f92d8d3f346343ef0cb269f64b17b4`.
- Full APK v2 signature verification passed with the same certificate as the
  currently served 0.2.4 preview. Package, increasing version code and signer
  therefore satisfy the update-identity checks; installation on a phone has
  not been exercised.
- The same `arm64-v8a` and `x86_64` architectures are present. ZIP 16-KiB
  alignment and all **46 native libraries'** ELF load alignment passed.
- POST_NOTIFICATIONS and the native Firebase Messaging service are packaged.
  The Firebase Android app, sender and project match the live 0.2.4 client.
  Standalone Hermes contains the new availability controls, Welcome v3,
  preview-push configuration and `https://api.nexadly.com`; no development
  `http://localhost:3001` API is embedded. Metro is not required to open it.
- Runtime source stayed unchanged during compilation and matches checkpoint
  `593cdf06`. Later changes are documentation and isolated runner preflight.

Machine-readable artifact verification is beside the APK at
`/Users/sidharthkumar/Library/Application Support/NexaFlow Local/releases/mobile-preview-0.2.5/verification.json`.
Build and independent tool logs are `/private/tmp/nexa-mobile-native-build.log`,
`/private/tmp/nexa-mobile-apk-signature.log`,
`/private/tmp/nexa-mobile-apk-badging.log` and
`/private/tmp/nexa-mobile-apk-manifest.log`. The generated build-output APK was
moved to the stable artifact path, preserving one copy. No APK was committed,
installed on a device or published by this review.

## Branded runner and download boundary

The restored runner stages the current mobile `app` and `src`, including the
channel guards and brand inputs. It keeps the stable partner package and
signer, validates Firebase client configuration and replaces default assets.
The Docker SDK list and `--check` now require Build Tools 35 and 36 plus CMake
3.22.1, matching the dependencies observed during the real native build. Three
CLI tests cover incomplete SDKs and successful readiness without creating keys.

The branded public download route resolves the verified customer hostname,
requires that tenant's published build and paid order, rechecks the original
live DNS/SSL domain, validates the fixed artifact filename and recorded size,
and serves through the guarded private Caddy route. This source review found
no host/order/domain/filename bypass. It did not perform a real paid partner
purchase or deploy the Linux runner.

Physical-device installation/upgrade, microphone/camera/GPS behavior, OS prompts,
TalkBack, offline recovery and actual Firebase foreground/background delivery
remain manual acceptance. Backend channel guards must be deployed before this
candidate replaces the public download.
