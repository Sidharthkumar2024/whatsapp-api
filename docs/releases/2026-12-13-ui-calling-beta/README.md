# Portal polish, safe feature discovery and Android Calling Beta

This publication combines the reviewed portal and public UI with truthful feature previews and the public source/art for the signed Android preview 0.2.9 (version code 10). It preserves the already-live website chat launcher source when starting from the navigation branch.

The bounded source union contains 23 web paths, 84 mobile paths, and one already-live API widget service. All 129 public APK-manifest inputs match the proposed source tree. Six additional standard native build inputs are included from the current native project: two preview-package Kotlin entrypoints, the Gradle launchers and wrapper JAR, and ProGuard rules. Those six are current-source supplements, not retrospectively captured build-time evidence.

## User-facing behavior

- Portal chrome and the Inbox use more compact, readable layouts while preserving role and white-label branding rules.
- The public catalog and signed-in discovery pages identify planned features as Coming soon. Their informational previews do not enable disabled OAuth, provider routes, or Social/Ads flags.
- WhatsApp Calling is an incoming human-audio Beta on eligible Meta-connected numbers, while the web or Android app is open. Outgoing business-initiated calling remains Coming soon. The Android phone dialer remains a separate action.
- The website chat launcher uses the previously reviewed compact SVG button. This source publication does not redeploy the API.

## Validation and boundaries

The source evidence records the existing 215 mobile unit checks, 50 isolated API Calling integration checks, 12 synthetic Calling browser cases, eight safe-feature source guards and 28 actual-component feature browser cases. It also verifies the exact Git source union and all public APK inputs. These runs are local evidence and were not repeated simply for publication.

This commit does not establish a VPS release, Meta approval, successful real-provider Calling, physical Android acceptance, background calling, or a production Play Store release. Production release and provider acceptance are checked separately. The 0.2.9 website download pointer is intentionally excluded until the matching public APK has been published and its server checksum verified.

APK/AAB binaries, Firebase service configuration, keystores, signing secrets, local environment files and demo credentials are excluded. Existing paths outside the reviewed union are preserved from the pinned navigation base. See [source evidence](source-evidence.json) for the exact paths, hashes and limits.
