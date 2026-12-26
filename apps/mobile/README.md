# NexaFlow Mobile (Android + iOS)

Expo 57 / React Native 0.86.3 inbox and assigned-tasks application for business
admins, team leads and agents. It uses the web portals' tenant-scoped API and
JWT/RBAC boundary.

## Available flows

- Secure email/password + TOTP sign-in, refresh-token rotation, iOS Keychain /
  Android Keystore storage and device-only sign-out.
- Channel-aware Inbox with debounced server search and unread filtering before
  server pagination. Load more retrieves the next opaque cursor page and retains
  loaded chats on failure. Counts describe loaded chats, not workspace totals.
  Conversation timelines can load older history without replacing the unsent
  draft; overlapping messages are deduplicated and visible position is retained.
  The picker reads tenant channel availability and keeps Agent assignment scope.
  WhatsApp, Instagram, Messenger and website chat are separate filters; unknown
  or disabled channels do not expose reply tools. Telegram is not implemented;
  its server availability no longer disables the supported native channels.
- Agents and team leads can open the **Tasks** tab to see their own assigned
  work, refresh the list, and update task status. Managers create and assign tasks
  in the web workspace.
- A bottom tab bar opens Chats, Tasks (agents and team leads), Vani, Calls and More.
  **Vani** answers questions about the member's own chats, follow-ups, bookings and
  broadcasts. It only reads; it never sends or changes anything.
- Text replies, delivery ticks, emoji composer, long-press reply/reaction/copy
  actions and AI reply suggestions.
- Gallery, camera, image preview, video and document sharing through the
  tenant-scoped media API.
- User- and tenant-scoped offline text outbox with reply context. Unattempted
  drafts can send after reconnection; interrupted or unconfirmed attempts stay
  held for explicit conversation review, retry or local cancellation.
- Foreground message banners plus background/cold-start notification deep links.
- Shared light/dark NexaFlow visual system with loading, empty and error states.
- **Account menu → Privacy & account deletion** opens the privacy policy and
  account/data deletion request instructions in the browser. The links carry no
  account, workspace or session values. Requests follow the published verification
  and retention process; opening the page, signing out and uninstalling do not
  delete server-side data. Production fulfillment still requires operational
  verification before a Play Data safety declaration is submitted.
- **Account menu → Web workspace & help** opens role-appropriate SMS marketing,
  Email marketing, Instagram chatbot, YouTube, Learn Hub and developer-document
  links in the browser. These are web tools, not native editors. Sign in
  separately and check the workspace shown in the browser; no app credential,
  tenant or session is appended to these links. Feature/permission/provider
  readiness is verified by the web workspace.

## WhatsApp-first public rollout

Set `EXPO_PUBLIC_META_SOCIAL_PUBLIC_ENABLED=false` when bundling the public app
to hide new Instagram/Messenger channel choices and the Instagram chatbot web
shortcut. Only explicit `false` changes visibility; unset/empty keeps legacy
behavior. The EAS preview and production profiles set it to `false` (the device
preview inherits it). Local Gradle builds must export the same flag explicitly.

This is a navigation projection, separate from server channel availability and
permissions. All-chats history and an already selected social channel remain
accessible, with existing account and reply checks. WhatsApp Inbox, templates,
automation, tasks and notifications are unchanged. SMS, email, YouTube and
website chat are independent of the deferred Meta social permission review.
The native app has no Facebook/Instagram post publisher, Meta Ads editor or
Embedded Signup popup to remove; those browser workflows follow web rollout
settings.

The installed standalone preview bundles its JavaScript and has no configured
OTA update path. Apply this change through a separately reviewed signed APK
with a higher version code, retaining the existing package, signer, Firebase
client and Android preview-push opt-in. Do not run Expo clean or reset signing
inputs. Source tests do not establish physical notification delivery.

## Run locally

Install from the monorepo root so npm can resolve the shared workspace graph:

```sh
npm install
EXPO_PUBLIC_API_URL="http://10.0.2.2:3001" npm run android --workspace=@nexaflow/mobile
EXPO_PUBLIC_API_URL="http://localhost:3001" npm run ios --workspace=@nexaflow/mobile
EXPO_PUBLIC_API_URL="http://127.0.0.1:3201" npx expo start --web --port 8091
```

When using the Expo web preview, include `http://localhost:8091` in the API's
comma-separated `WEB_ORIGINS`. `EXPO_PUBLIC_API_URL` is the API origin only;
the client appends `/api/v1` to route paths.

Use existing Nexa Flow credentials to sign in. The **Create account** and
**Forgot password?** links open the Nexadly signup and login sites by default. In a
development build with a loopback API or Android emulator API on port 3001 or
3201, they open the same host on web port 3000. These links carry no auth data.
`@react-native-firebase/messaging` requires a development build or store build;
push does not run in Expo Go.

For a local database, use the repository's canonical migration history and
release rehearsal. Do not use `prisma db push` as a release or upgrade workflow.
See the migration instructions in `docs/DEPLOY_VPS.md` from the repository root.

For an Android emulator preview on web port 3032, set
`EXPO_PUBLIC_WEB_URL=http://10.0.2.2:3032` alongside the emulator API URL.
An explicit local web origin is development-only; release HTTP overrides are
rejected. Verified partner portal branding takes precedence over an override.

## Quality and bundle checks

```sh
npm run type-check --workspace=@nexaflow/mobile
npm run lint --workspace=@nexaflow/mobile
npm test --workspace=@nexaflow/mobile -- --runInBand
cd apps/mobile && npx expo-doctor --verbose
cd apps/mobile && npx expo export --platform all --output-dir /tmp/nexaflow-mobile-export --clear
```

## EAS builds

Run EAS from `apps/mobile`. Link the organization’s Expo project with `eas init`
and configure Android and iOS Firebase apps for `com.nexaflow.ai`. In each EAS
environment you build (`development`, `preview`, or `production`), upload the
matching Firebase configuration as a file variable with secret visibility.

| File variable | Firebase file |
| --- | --- |
| `GOOGLE_SERVICES_JSON` | Android `google-services.json` |
| `GOOGLE_SERVICE_INFO_PLIST` | iOS `GoogleService-Info.plist` |

For local native generation, set those same variables to paths to your local
files. Each platform needs its own file. Store the APNs key in Firebase for
iPhone push and set `FIREBASE_SERVICE_ACCOUNT_JSON` on the API for FCM delivery.

| Target | Build command | Signing or device requirement |
| --- | --- | --- |
| Android internal APK | `eas build --profile preview --platform android` | Android signing keystore |
| iOS simulator | `eas build --profile preview --platform ios` | iOS simulator |
| iPhone internal build | `eas build --profile preview-device --platform ios` | Apple distribution certificate and ad hoc profile for registered devices |
| Play Store AAB and App Store IPA | `eas build --profile production --platform all` | Android upload keystore, Apple distribution certificate and store provisioning |

Android internal, iPhone internal, and store builds use `https://api.nexadly.com`.
Development and the iOS simulator use their configured API environment or the
hosted default for bundled builds. Before store submission, verify sign-in, push
delivery and notification-tap deep links on physical devices. Store accounts,
privacy metadata and platform review are separate release requirements.

## Local standalone preview

Generate the Android project in a disposable checkout. The preview uses
`com.nexaflow.ai.preview`, bundles the JavaScript, and signs the APK with
Gradle's local debug key. Native push is disabled by default in this variant. It can
run alongside the customer app without a Firebase configuration file.

```sh
cd apps/mobile
export APP_ENV=preview NEXAFLOW_MOBILE_PREVIEW=1
export EXPO_PUBLIC_API_URL=https://api.nexadly.com
npx expo prebuild --platform android --no-install --no-clean
cd android
./gradlew :app:assembleRelease
```

The Android package is `android/app/build/outputs/apk/release/app-release.apk`
relative to `apps/mobile`. Verify it with Android SDK `apksigner verify`.

For the existing Android Firebase client, `NEXAFLOW_ANDROID_PREVIEW_PUSH=1`
opts the preview into native Android push. `GOOGLE_SERVICES_JSON` must contain
exactly one Android client for `com.nexaflow.ai.preview`; a production-package
client or server service-account file is rejected. This option keeps iOS
Firebase disabled. The usual preview remains push-disabled without this opt-in.
An installed receiver or generated bundle does not prove physical-device delivery.

For a push-enabled Android release, export both `NEXAFLOW_ANDROID_PREVIEW_PUSH=1`
and `GOOGLE_SERVICES_JSON` before prebuild **and** Gradle. Keep the client input
outside the generated `android` directory. The installed Expo CLI cleans native
projects unless `--no-clean` is supplied; retain the exact preview signing key
before regeneration and verify the successor certificate against the previous
APK. Check the final APK's Android push flag, Firebase native packages and
`POST_NOTIFICATIONS`, then test foreground, background and notification-tap
behavior on the physical phone.

The first Android 13+ notification permission attempt waits until the app is
active and records its install-level attempt. A later retry remains available in
Notification settings. The three-screen Welcome tour retains swipe, Next, Skip,
RTL and reduced-motion behavior, including when updating an existing sign-in.

Conversation reads, realtime listeners, AI suggestions and asynchronous media
pickers are scoped to the current account and focus visit. Returning to a chat
rechecks channel availability before enabling replies. Instagram and Messenger
offer text and images only; WhatsApp voice, locations, templates, quotes and
reactions stay on WhatsApp. Website chat retains its existing rich attachments.
A signed iPhone device build uses the `preview-device` EAS profile and Apple
provisioning. The public [Nexa Flow mobile guide](https://whatsapp.nexadly.com/mobile)
also covers access through the iPhone Home Screen.

## Current release boundary

The current internal Android candidate and verified source/build boundaries are
recorded in [the 5 December mobile review](../../docs/MOBILE_COMPLETION_2026-12-05.md).

TypeScript, ESLint, Jest, Expo Doctor and Metro export check the source and
bundles. Run the focused production dependency audit before the store build
and record any approved release exception for upstream advisories.

## Offline draft safety

Text is saved before its HTTP submission. The outbox holds up to 100 drafts per
signed-in user and workspace; a full queue rejects new text and leaves it in the
composer instead of deleting an older draft. Queue edits are serialized while
network calls run outside the storage lock.

A response can be lost after the server accepted a message. The text endpoint
does not support a client idempotency key, so the app does **not** promise exactly
once delivery. Interrupted and failed submissions stay **Needs review** and do
not automatically resend. Later queued texts in that conversation also wait.
Open the conversation's outbox, refresh and compare the latest messages, then
explicitly retry only when appropriate. A retry may duplicate an earlier send.
Removing a local draft cannot recall a server-accepted message.

Draft bodies remain in this device's AsyncStorage after sign-out so the owner
can recover them; they are not shown or sent by another signed-in user or
workspace. This is local persistence, not encrypted message storage. Remove
local drafts before handing a shared device to another person. Old drafts with
no recorded user owner are preserved but hidden and never adopted by a new
sign-in; automated recovery cannot safely establish their owner. Device backups
need the same privacy treatment as other local app data.

`postOnce` pins the authorization for one text command, rechecks the account
after asynchronous token access and prevents automatic interceptor refresh or
request replay. The server still checks the JWT, conversation assignment,
number access, consent and WhatsApp reply window. Sign out immediately clears the
active in-memory account before network cleanup and never deletes another
account's drafts.

### Account lifecycle and native calling safety

Token storage operations are serialized separately from network calls. Login/logout intent increments a session generation; refresh joins only the same generation and refresh token, then compares that token again before saving. Late refresh/login/hydrate results and earlier HTTP responses cannot overwrite a later account. Every started native storage write/delete settles before the queue advances, including partial failures; a partial pair is cleared within the same boundary and unsafe reads stay blocked if native cleanup also fails. A complete later sign-in can recover.

Logout clears local credentials first and immediately attempts to revoke only its captured refresh token. That request never reads a replacement account or replays with its bearer. Shared device cleanup remains guarded and uses the captured old-account bearer. Pending socket reads/reconnects and media uploads also check the generation before dispatch and after asynchronous results. Calling refreshes an expiring bearer before a command; signalling never uses automatic401 replay. These controls do not make an unconfirmed provider operation exactly once.

A pre-dispatch account change is known not to have sent a queued text. A post-dispatch account/response change has a different error code and remains held for conversation review; it cannot silently requeue and resend when the original account returns. Queued logout snapshots follow storage order so they still revoke the captured old refresh session while later-account writes remain behind their clear.
