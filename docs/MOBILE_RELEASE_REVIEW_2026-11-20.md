# Android and iPhone release review — 20 November 2026

## Android 0.2.1 preview

A new standalone Android preview was built from immutable source `a86698e4f37b926de4817f8423083bdbc025fbcb`. Its exact artifact is `Nexa-Flow-Preview-0.2.1.apk`, **99,037,166 bytes**, SHA-256 `913bbdfc2c8ad467c73007fb3950bdf4796327bccf8db09369c0aa336bc23735`.

| Check | Verified result |
| --- | --- |
| Preview identity | `com.nexaflow.ai.preview`, version **0.2.1**, Android versionCode **2**. Production identity remains `com.nexaflow.ai`. |
| Upgrade compatibility | Certificate SHA-256 `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c` matches the earlier 0.2.0 preview. Both `arm64-v8a` and `x86_64` ABIs are retained. A physical installation/upgrade remains to be accepted. |
| Standalone operation | Bundled Hermes JavaScript contains `https://api.nexadly.com` and no development localhost endpoint. A Metro development server is not needed. |
| Native calling module | WebRTC native libraries exist for both ABIs. Audio permissions are explicit; overlay, Bluetooth and foreground-service permissions are excluded. |
| Source and toolchain | React Native 0.86.3 / Expo 57 with its 15 SDK patch mismatches resolved; Expo Doctor **21/21**. WebRTC Java compilation, full debug and standalone release compilation passed. Only the requested Android SDK licence was accepted. |
| Verification | **113 Jest tests in 17 suites**, mobile TypeScript and ESLint passed. Android/iOS Hermes and Web JavaScript exports passed. Final dual-ABI release packaging passed with one worker and a 2 GiB Java heap after clearing only the private generated incremental packaging cache. |

The new file is published under a versioned [0.2.1 download URL](https://whatsapp.nexadly.com/downloads/Nexa-Flow-Preview-0.2.1.apk) by the matching server release. The [0.2.0 URL](https://whatsapp.nexadly.com/downloads/Nexa-Flow-Preview-0.2.0.apk) is retained for rollback; its SHA-256 is `f14ed751b6140e0bc6505c6bea0dcfb1a33e32ee964065b856dec25df4c9be87`. A source link alone does not prove HTTP publication: verify the public bytes against the recorded checksum after deployment.

This remains a directly installed **Preview**, signed with the existing preview/debug certificate. It is not a Play Store release or production signing-owner acceptance. Native push is intentionally disabled in the preview.

## Implemented behavior and limits

- Offline drafts bind their user, tenant and conversation. Queue storage serializes independently of network requests. Capacity rejects new text rather than deleting saved drafts. Interrupted or uncertain sends stay held for explicit conversation review, and later drafts in that chat wait. A late response after an account switch cannot turn an accepted send into an automatic retry. Ownerless legacy drafts remain saved, hidden and unsent. Draft bodies remain unencrypted device storage after sign-out. The server has no text-command idempotency contract, so a deliberate retry may still duplicate an earlier accepted send.
- Authentication renewal, sign-in/hydration, logout, media uploads, socket connections and push cleanup bind to their session. A delayed old-account operation cannot adopt the next account's credentials or replay an old command with them. Logout revokes its captured session independently of a later sign-in. Pending socket handshakes reuse one connection. Partial SecureStore failures remain serialized and fail closed.
- Incoming WhatsApp audio has Answer, Decline, Mute/Unmute, Hang up, Open chat and recent-call controls. Audio starts only after user permission and verified acceptance. Leaving the foreground, losing access, switching accounts or losing connectivity stops local audio. Foreground panel presence and answer/ring flags follow the server's hours, routing and member availability. Presence cleanup is best effort, with a 90-second expiry if the network cannot confirm it.
- Calling remains **off in production** until eligible Meta credentials, the calls subscription, transport configuration and real provider/device audio acceptance are available. No actual Meta call, locked/killed-app ringing, call recording or background push delivery was proven. See [Calling](WHATSAPP_CALLING.md) and [the native implementation](ANDROID_FOREGROUND_CALLING.md).
- The native inbox still loads one page of up to 100 conversations; server-side search/filter pagination and older-thread loading remain separate work. Native Google/passkey parity is also not established by this release.

## Dependency coverage

The mobile production dependency graph still reports **9 high / 0 critical** advisories; this is not a clean monorepo audit. Source-mapped Android bundle inspection excludes `grpc-js`, Firestore, Web Firebase and the vulnerable `decode-uri-component` module. Metro uses a bounded CommonJS decoder adapter with malformed/oversized-input controls. Native Firebase wrapper packages remain dependencies. These reachability checks do not substitute for physical-device review or close unrelated dependency findings. No incompatible SDK/ESM major override was forced.

The separately retained development RSC package is 19.2.9. Expo's pinned React is 19.2.3; no Expo RSC/SSR mode is enabled, and enabling it requires separate SDK validation. The Next.js server runtime has its independently verified framework fix.

## Physical Android acceptance

Verify installation and upgrade from 0.2.0; keyboard/composer behavior; denied microphone/camera/gallery/document permissions; large attachments; offline recovery; long names; font scaling; TalkBack and dark mode. Accept two-way call audio and network transitions against an eligible Meta number before activating production Calling. Configure the production FCM project/service account and test foreground/background/cold-start taps before making push claims. Use a store-signed production AAB for Google Play.

## Native iPhone path

Android/iOS/Web JavaScript exports passed, but no signed IPA or TestFlight link was produced. Read-only host checks found no usable full Xcode installation or valid signing identity. This does not establish whether an external Apple/Expo team exists.

1. Confirm the intended Apple Developer team and Expo organization, EAS project, and ownership of `com.nexaflow.ai`.
2. Use the existing physical-device internal profile with an authorized distribution certificate and registered device provisioning for an ad hoc pilot. A simulator export is not an installable iPhone package.
3. For TestFlight, prepare the App Store Connect app record, store-signed build and submission credentials. Uploading a build and public distribution are separate steps.
4. Configure iOS Firebase/APNs and API FCM credentials, then exercise the signed app on physical iPhone/iPad devices. Android's native calling adapter does not establish iOS audio support.
5. Complete privacy/support URLs, screenshots, app privacy/export-compliance answers and reviewer access. Add an iPhone download button only when a real distribution URL exists.

No Apple membership, certificate, store submission or extra legal agreement was accepted here. Optional Chrome/Safari shortcut guides on `/mobile` are accessible buttons and remain separate from native distribution.
