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

Use existing NexaFlow credentials to sign in. The **Create account** and
**Forgot password?** links open the Nextedly signup and login sites. In a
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

`eas.json` provides development, internal preview and production profiles for
both platforms. Before a native build:

1. Set `EXPO_PUBLIC_API_URL` in the matching EAS environment.
2. Add the Firebase Android and iOS app configurations to the EAS build without
   committing credentials. Android needs `google-services.json`; iOS needs
   `GoogleService-Info.plist` plus an APNs key uploaded to EAS/Firebase.
3. Set backend `FIREBASE_SERVICE_ACCOUNT_JSON` for server-side FCM delivery.
4. Run `eas build --profile development --platform android|ios`, then verify
   sign-in, receipt and notification-tap deep links on physical devices.
5. Use `eas build --profile production --platform all` only after the focused
   production audit is clean or the recorded upstream Expo/Metro advisory has
   an approved release exception.

App identities are `com.nexaflow.ai` on both Android and iOS. Signing material,
APNs/FCM credentials and store accounts are external release gates and are not
stored in this repository.

## Current release boundary

TypeScript, ESLint, seven focused tests, Expo Doctor and Android/iOS/Web bundle
export pass. The old high/critical advisories are gone; the focused production
audit currently reports 1 low and 13 moderate upstream toolchain advisories,
with 0 high and 0 critical. Native store publication still requires signing,
APNs/FCM configuration, physical-device delivery checks, privacy/store metadata
and Apple/Google review.
