# NexaFlow Mobile (Android + iOS)

Expo 57 / React Native 0.86.3 inbox and assigned-tasks application for business
admins, team leads and agents. It uses the web portals' tenant-scoped API and
JWT/RBAC boundary.

## Available flows

- Secure email/password + TOTP sign-in, refresh-token rotation, iOS Keychain /
  Android Keystore storage and device-only sign-out.
- Realtime WhatsApp Inbox with search, unread filtering and conversation timelines.
- Agents and team leads can open **Tasks** from the Inbox to see their own assigned
  work, refresh the list, and update task status. Managers create and assign tasks
  in the web workspace.
- Text replies, delivery ticks, emoji composer, long-press reply/reaction/copy
  actions and AI reply suggestions.
- Gallery, camera, image preview, video and document sharing through the
  tenant-scoped media API.
- Automatically retried tenant-isolated offline text outbox, including reply
  context.
- Foreground message banners plus background/cold-start notification deep links.
- Shared light/dark NexaFlow visual system with loading, empty and error states.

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

Fresh local database note: the repository's historical migration chain cannot
currently bootstrap an empty schema because its first migration assumes
`Tenant` already exists. For an isolated disposable development database, use
`prisma db push`; do not substitute that for production migrations. The
migration-mode repair remains tracked in `TASKS.md`.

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
Gradle's local debug key. Native push is disabled in this variant. It can
run alongside the customer app without a Firebase configuration file.

```sh
cd apps/mobile
export APP_ENV=preview NEXAFLOW_MOBILE_PREVIEW=1
export EXPO_PUBLIC_API_URL=https://api.nexadly.com
npx expo prebuild --platform android --no-install
cd android
./gradlew :app:assembleRelease
```

The Android package is `android/app/build/outputs/apk/release/app-release.apk`
relative to `apps/mobile`. Verify it with Android SDK `apksigner verify`.
A signed iPhone device build uses the `preview-device` EAS profile and Apple
provisioning. The public [Nexa Flow mobile guide](https://whatsapp.nexadly.com/mobile)
also covers access through the iPhone Home Screen.

## Current release boundary

TypeScript, ESLint, Jest, Expo Doctor and Metro export check the source and
bundles. Run the focused production dependency audit before the store build
and record any approved release exception for upstream advisories.
