# Current verified results

| Check | Result |
|---|---|
| Dashboard repeated number-health cards | Fixed and deployed. Fresh Safari reload and primary-number selection each showed one health card. |
| WhatsApp token input versus Clear stored token | Fixed and deployed. Live unsaved-form checks passed; saved credentials were not changed. |
| Inbox receiving, app reply, location | Earlier live roundtrip verified in the isolated Nexadly test workspace. |
| Android message alerts | Not complete. User confirmed Preview 0.2.6; its APK explicitly disables native push. Live Firebase sender exists and matches the Android client project. Sender OAuth and FCM validate-only each returned 200; no notification was delivered by that check. |
| Android successor | Preview 0.2.7/code 8 is built and independently verified: same signer/package, Android push enabled and native Firebase modules present. 187 mobile tests, types and lint pass. The new download is published and its entire public response checksum matches the verified APK. Old0.2.6 download and all container identities are preserved. The publication basename validation error was audited and finalized through a separate recovery receipt; the original failed receipt is retained. Physical phone update/alert acceptance remains pending. The native-folder recovery succeeded; original signer and existing Firebase public identity are retained, and build instructions now require explicit --no-clean. |
| Campaign permission guard | Source reviewed; 104 focused tests and 32 corrected installer guard checks passed. Live read-only preflight passed against the exact current release and one worker. Not deployed. |
| Meta real demo videos | No new recording or upload verified. Manual native Record step remains pending. |
| Meta App Review / Tech Provider | Draft remains unsubmitted. Approval is not complete. |
| External-account Chrome / Edge login | Unresolved. App-role versus external-account permissions differ; approval is a confirmed prerequisite, not a proven sole cause. |
| Full chatbot, campaigns, auto-assign, Instagram and Android acceptance | Pending; no overall pass claimed. |

API and worker were preserved during the web release. Existing source rollback and image provenance guards passed. No database, credential, or provider-account changes were part of this web update.

Firebase documents `validate_only` as testing without delivery: [FCM REST reference](https://firebase.google.com/docs/reference/fcm/rest/v1/projects.messages/send). The live check used this flag with the existing own-account Android registration and did not mutate it.

Test APK: [Android Preview 0.2.7](https://whatsapp.nexadly.com/downloads/Nexa-Flow-Preview-0.2.7.apk). The portal default download stays at0.2.6 until physical acceptance; the new candidate link is available now.
