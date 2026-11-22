# Android foreground WhatsApp calling

## Scope

The [mobile guide](https://whatsapp.nexadly.com/mobile) links to the current standalone Inbox preview with foreground Calling support. Starting with 0.2.3, Android users can set up WhatsApp message alerts after signing in and allowing notifications. Message alerts follow workspace access. Calling audio requires the app to stay open.

The 0.2.4 preview adds swipes between Welcome screens and requests notification permission after the first app open where Android 13 or later can show the prompt. Signed-in users can also use **Notification settings → Set up alerts** from the Inbox account menu.

Version 0.2.1 (version code 2) introduced the foreground-only Android audio adapter and controls using the existing gated Calling API. The preview uses `com.nexaflow.ai.preview`, and the production app uses `com.nexaflow.ai`. Version 0.2.1 shipped with native push disabled. The backend `WHATSAPP_CALLING_ENABLED` flag defaults off, so deployment or installing the APK does not activate calling. Eligible Meta setup, the browser/API Calling migration, current chat/number permission and explicit feature activation are still required.

The native Calling surface appears only on supported Android builds when discovery authorizes the signed-in workspace member. It offers Answer, Decline, Not now, Mute/Unmute, Hang up, linked chat and the latest50visible calls. This is separate from the settings/demo screen. The iOS/web platform adapter stays unavailable and does not claim native calling.

## Audio and identity boundaries

- Request microphone permission only on Answer; never capture video. A denied prompt does not claim the call.
- Local and remote tracks stay disabled through SDP/pre-accept setup. Enable audio only after the API confirms Meta accepted the call and the peer is connected.
- Stop local tracks synchronously when the app leaves the foreground, loses the connection/visibility, changes account, or ends a call. A microphone stream arriving after cancellation is also released. App navigation retains a foreground call. If bounded history omits the selected call, a same-account direct read retains it only while it remains owned and ongoing; revoked, missing, terminal or unverified access stops local audio.
- Personal panel-ring preferences control automatic popup notifications. An eligible incoming call remains manually answerable in the open panel when ringing is off; routing, hours and access restrictions still apply.
- End uncertainty remains pending/unconfirmed; durable backend cleanup handles an unavailable client. Signalling is not automatically retried after401. Refresh an expiring same-account bearer before a command, including heartbeat.
- Async requests, UI, sockets and media bind to the current user, tenant, role and session. A first-answer database claim remains authoritative. SDP, TURN configuration and the per-call claim secret remain in memory; no audio recording is added.

Foreground readiness is announced every15seconds through the authenticated panel-presence endpoint. Hours/routing readiness and per-number ring preference flags suppress unavailable Answer prompts and automatic popups. The panel remains ready while notifications are muted; the server applies its own preference policy. Background/offline/disabled/unmounted panels send one ready:false cleanup using only their captured member bearer and panel UUID. Same-panel writes are ordered so a delayed acknowledged ready:true precedes cleanup; network ambiguity or process termination still falls back to the90second presence TTL. Unknown Redis is not asserted to mean offline. Older core APIs without presence fields remain compatible.

The native dependency's default audio route is used. Earpiece/speaker/Bluetooth audio-focus and interruption behavior still require device acceptance; there is no nonfunctional routing selector. Background/locked/killed-app ringing, FCM VoIP wake-up, CallKeep/ConnectionService, outbound calls, transfers and recording are outside this foreground slice.

## Native compatibility and build verification

Expo57.0.33 and Router57.0.31 plus SDK-compatible patches are aligned across root development tooling and mobile. React Native stays0.86.3, React19.2.3 and direct RSC19.2.9. A clean baseline-manifest lock regeneration discarded an exploratory broad dedupe result. Native dependencies are react-native-webrtc155.0.1 and @config-plugins/react-native-webrtc15.0.2. Their peer range alone was not treated as SDK57 proof: actual Java and full-app native builds passed.

Verified private JDK17.0.21.1, Gradle9.3.1, Android36/Build-tools36, NDK27.1.12297006 and CMake3.22.1 were used. Gradle used at most2workers/2GiB. No global shell settings changed. Only android-sdk-license was accepted after the user answered its concrete terms prompt; unrelated licenses remain unaccepted.

Expo Prebuild exposed image-picker microphone:false writing RECORD_AUDIO tools:remove globally. The call usage description fixes that conflict. The actual release manifest permits RECORD_AUDIO/MODIFY_AUDIO_SETTINGS and excludes overlay/Bluetooth/foreground-service permissions. The debug development variant independently adds Expo overlay permission. Generated native folders remain untracked; config plugins are the source of truth.

Local checks:

- Clean mobile npm ci, Expo Doctor21/21, TypeScript, ESLint and113Jest tests pass. Jest uses `--runInBand --detectOpenHandles`, without forceExit.
- `:react-native-webrtc:compileDebugJavaWithJavac` passed on this RN/Expo graph.
- Full `:app:assembleDebug` passed (513tasks). This development client needs Metro and is not the distributable preview.
- Standalone `:app:assembleRelease` passed with bundled public-API JavaScript. The final build preserves the older preview's arm64-v8a andx86_64 ABIs. `apksigner verify` confirms the same preview certificate as the published0.2.0 APK. No store/upload key or production identity was replaced.
- Android/iOS/web JavaScript exports pass. The Android map contains the native Calling implementation; iOS/web maps do not contain WebRTC. These exports do not constitute iPhone/native audio acceptance.

## Dependency advisory disposition

The npm mobile production graph still reports9high/0critical. No finding is attributed to the new WebRTC packages. Do not call the whole installed graph audit-clean.

Actual Android standalone release source maps exclude @grpc/grpc-js, @firebase/firestore and the Firebase Web SDK; the native Firebase wrappers remain. The server-side gRPC authentication/error-disclosure paths are not in this native bundle. Reassess if native imports change.

Expo Router's query-string path does reach a URI decoder. Its installed decode-uri-component version is affected by [GHSA-qr28-fpjm-wq7f](https://github.com/advisories/GHSA-qr28-fpjm-wq7f); patched0.5.1 is ESM and is not a compatible blanket replacement for query-string's CommonJS callable require. A Metro-only adapter uses native decodeURIComponent for components up to16KiB, preserves malformed/oversized input without recursive recovery, and retains the callable API. Tests cover Unicode, plus handling through the real query-string parser, malformed bytes and long hostile input. Actual release bundle maps contain this adapter and no vulnerable decoder source. npm findings remain open because the installed package graph is unchanged; this is a bundle mitigation, not a claimed upstream package fix. Next.js/API builds do not use this mobile Metro configuration.

## Remaining acceptance

No physical device or real eligible Meta call was used. Still verify two-way microphone/playback, runtime permission denial, headset/audio focus, interruption, concurrent answers, network loss, token rotation, caller/operator hangup and server-confirmed end on actual Android devices. iOS signing/TestFlight and native iPhone calling remain separate. Old0.2.0 public artifacts remain available; publish0.2.1 under a new filename only after review.

Primary references: [Expo custom native code](https://docs.expo.dev/workflow/customizing/), [development builds](https://docs.expo.dev/develop/development-builds/introduction/), [mandatory New Architecture](https://docs.expo.dev/guides/new-architecture/), [WebRTC module](https://github.com/react-native-webrtc/react-native-webrtc), [Expo config plugin](https://github.com/expo/config-plugins/tree/main/packages/react-native-webrtc), [Android installation](https://github.com/react-native-webrtc/react-native-webrtc/blob/master/Documentation/AndroidInstallation.md), [gRPC advisory](https://github.com/advisories/GHSA-m9gg-hp2v-232j).
