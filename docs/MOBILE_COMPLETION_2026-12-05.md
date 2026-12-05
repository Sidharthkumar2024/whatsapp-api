# Mobile completion and Android candidate — 5 December 2026

The current source is an Android/iOS Inbox and assigned-tasks application, not a
native copy of every customer portal. This continuation preserves its session,
channel, offline-outbox and foreground-calling boundaries. Deployment, store
submission and real provider effects are not authorized in this task.

## Completed native alignment

- Search is debounced and sends the existing API's `q` and `unreadOnly` filters
  before each server cursor page. Channel and Agent assignment restrictions remain.
  A late older query cannot replace the current query/account/focus snapshot.
- The Unread badge counts loaded chats rather than adding message counts; the
  UI identifies loaded counts rather than workspace totals. Load more uses the
  API's opaque next cursor, preserves filters, deduplicates overlap and retains
  loaded rows on failure. Unsupported-only pages can advance instead of falsely
  declaring the Inbox clear. Metadata errors and nonadvancing cursors stop with
  a retry/refresh message; no cursor is manufactured from device timestamps.
- Conversation history starts with the server's latest snapshot and can load
  older pages using the existing exact-thread permission boundary. Prepending
  deduplicates overlaps, preserves the unsent composer and maintains the visible
  message position. A newer read, account change or focus change fences late
  history responses. The oldest loaded cursor survives latest-message refreshes.
- An enabled Telegram flag from the newer backend no longer invalidates all
  supported native channels. Malformed supported-channel readiness still fails
  closed. Telegram remains absent from the native picker/composer; unsupported,
  unknown and disabled threads do not gain reply tools.
- Account menu → Web workspace & help opens role-appropriate SMS marketing,
  Email marketing, Instagram chatbot, YouTube, Learn Hub and developer docs in
  the browser. These are explicitly web tools with a separate browser sign-in.
  There is no session/token/tenant ID in the links. Verified partner branding
  wins over configured overrides. HTTP local origins are development-only.
- The mobile README no longer recommends `db push` to bootstrap or upgrade a
  release. It points to canonical migrations and describes the native/web split.

The browser workspace still enforces current role, custom permissions, product
provisioning and provider readiness. A link is not evidence of an enabled native
marketing editor or connected provider. Native Google/passkey sign-in,
Telegram messaging and full native marketing/automation management are not
implemented by this bounded slice.

## Version, toolchain and signing

Root approved the release candidate as version **0.2.6**, Android versionCode
**7**, because prior generated output metadata already described 0.2.5/code 6.
Package/app/generated Android version values match. The preview identity remains
`com.nexaflow.ai.preview`; the production identifier remains `com.nexaflow.ai`.
No package name, signing key, SDK licence or provider flag was replaced.

The existing preview/debug certificate SHA-256 matches the earlier release:
`fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c`.
It is an internal preview certificate, not Play Store signing acceptance.

No usable retained Java runtime was found in the requested toolchain locations.
One official Temurin **17.0.21.1+2**, macOS ARM64 archive was downloaded and its
published SHA-256 verified. It was extracted to
`/Users/sidharthkumar/.codex/tools/nexa-temurin17/jdk-17.0.21.1+2/Contents/Home`.
The download was 186,220,273 bytes; extracted footprint is about 310 MiB. The
archive was removed and the single retained runtime can be reused. No global
Java installation or extra JDK cache was created.
[Toolchain provenance](../outputs/android-launch-2026-12-05/jdk-provenance.json).

Existing Android tooling had platform 36, build tools 35.0.0 and adb. Only the
required build tools 36.0.0 and NDK 27.1.12297006 were added to that same SDK.
The next native configuration step required CMake 3.22.1, also installed under
explicit authorization (about 94 MiB installed). All three exact official Google
archives were streamed and their SHA-1 and byte
sizes independently matched to repository metadata without retaining duplicate
archives. Existing licence-file hashes are unchanged; no new agreement or CLI
upgrade was accepted. Added disk footprint is approximately 188 MiB + 2.42 GiB + 94 MiB.
[SDK provenance](../outputs/android-launch-2026-12-05/sdk-provenance.json).
Native Gradle uses the project's 9.3.1 wrapper and AGP 8.12.0. This project's stale
ignored local SDK pointer was changed to the existing user SDK. No other
project's SDK was changed. The build uses one Gradle worker, a 2 GiB Java heap,
SDK auto-download disabled and only `arm64-v8a,x86_64`.

## Verification

- **25 Jest suites / 179 tests pass**, with zero failed suites/cases. The tests
  cover existing auth, outbox, calling, media, screen guards and new channel,
  server search, cursor metadata, page retry/races, older-thread prepend/draft
  preservation and safe-browser-link scenarios.
- Mobile TypeScript, full mobile ESLint and scoped diff checks pass.
- Standalone preview config resolves version 0.2.6/code 7, the preview package and
  native push disabled. The build explicitly sets the API origin to
  `https://api.nexadly.com` with dotenv loading disabled. This preserves the
  existing production endpoint; it does not deploy the new local API/web work or
  establish compatibility of those undeployed routes on the live domain.
- adb reports **zero connected devices**; no emulator is installed. No physical
  installation, upgrade, keyboard/TalkBack, gallery/microphone, background push,
  call audio or real Meta delivery acceptance was performed.

[Machine-readable Jest evidence](../outputs/android-launch-2026-12-05/mobile-tests.json).
[Consolidated verification](../outputs/android-launch-2026-12-05/verification.json).

## Packaged Android artifact

[Download the internal preview APK](../outputs/android-launch-2026-12-05/Nexa-Flow-Preview-0.2.6.apk).
The final native build passed: **11 minutes 40 seconds, 880 tasks**, exit 0.
The earlier missing-NDK and CMake attempts were not accepted artifacts. Their
exact authorized dependencies are now installed with unchanged licence files.

- Native version **0.2.6 / code 7**, package `com.nexaflow.ai.preview`.
- **103,398,449 bytes** (98.61 MiB), ABIs `arm64-v8a,x86_64`.
- SHA-256: `d62c4aba0df4f742ef7dc838812a610fb95c9d13c3de339a94a401f6b85fb024`.
- Native signature matches the retained preview certificate; release is not
  debuggable. Native manifest confirms Android API 24 minimum and API 36 target.
- ZIP alignment at 16 KiB boundaries passes. This check does not establish ELF
  or real-device compatibility.
- Embedded `assets/app.config` confirms the preview version/package and both
  native-push flags off, with no partner override. The standalone Hermes bundle
  contains the configured production API origin and both new cursor/history controls. The frozen mobile source manifest still
  matches the source checked by the 179-test/types/lint pass.

[Artifact receipt and exact build command](../outputs/android-launch-2026-12-05/README.md),
[native build log](../outputs/android-launch-2026-12-05/native-build.log).
The APK remains outside public downloads; no upload or deployment was performed.

## Remaining acceptance boundaries

A signed-in physical Android pilot must exercise installation/upgrade, both
native themes, large text, TalkBack, media/permission denial, offline recovery,
account switches and real notification taps. Native calling remains gated by
eligible Meta/provider configuration and real device audio verification.

The default preview has native push disabled. Production FCM/APNs, store signing,
Play/App Store metadata and iOS device provisioning remain separate. No iOS IPA
or TestFlight release is produced here. See the historical
[20 November review](MOBILE_RELEASE_REVIEW_2026-11-20.md); its version and test
numbers are historical and are not added to this run.

No SMS/email/post/comment/live-chat reply, number connection, billing change,
commit/push, deployment or publication was performed. Rollback reverts the owned
mobile source and keeps previously distributed artifacts/history. No migration
or customer-data rollback is required for these UI changes.

## Review and rollback

The changes add read pagination and honest web-workspace handoffs while retaining
existing native replies, offline outbox and account isolation. Search runs on the
server before bounded pages; 300 ms debounce avoids a request for every keypress.
No API policy, database migration, native library version or customer data changes
are part of this mobile slice. Existing secure storage and refresh/session guards
also apply to paginated reads; browser links carry no app credential.

Native packaging and JavaScript tests remain distinct from real-device acceptance.
For a later distributed binary rollback, preserve the package/certificate and ship
a higher Android version code with the reviewed earlier behavior. Do not uninstall
the app or delete its local outbox merely to reverse a UI change.
