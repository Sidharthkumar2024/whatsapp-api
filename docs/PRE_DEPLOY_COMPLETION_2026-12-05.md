# Pre-deployment completion and acceptance — 5 December 2026

**Local implementation accepted; live launch acceptance is not complete.**
The user's instruction is to finish remaining work before beginning deployment.
No commit, push, CI release, production migration, provider activation or
production deployment was performed in this stage. The candidate includes
existing uncommitted work on `codex/reference-portals-20261127`; its source
manifest, rather than the branch HEAD alone, identifies the accepted files.

Final shared web build: **`i525bEoExkYPu9elVf4Hd`**, exercised on **Node 24.11.1**.
[Machine-readable receipt and per-case/source manifests](../outputs/pre-deploy-completion-2026-12-05/accepted-verification.json).
The earlier build `9h3D05dtTFTGcSc66aeFX` passed the same 266-case suite;
the final build also removes the stale Android 0.2.1 label from the Calling
Learn guide. That wording does not announce a public Android distribution.

## Completed implementation

| Area | Result |
|---|---|
| SMS marketing | Explicit native Twilio setup and fixed official transport, encrypted credentials, exact acceptance receipts and uncertain-send handling. Legacy Generic/Twilio/MSG91 proxy configurations retain their semantics. GSM-7 extensions use the shared correct segment estimate. Native schedules validate international numbers before persistence and report skipped segment recipients. |
| Email marketing | Effective sender/unsubscribe readiness uses metadata only and returns no credentials. Missing transport blocks new Send/Schedule/Start before audience writes while preserving drafts. Saved-request replay, fresh actor checks and send-state handling remain. |
| Instagram chatbots | Dedicated visual and AI DM workflow remains connected to the existing account-bound native flow/AI engine, separate from Comment to DM. Existing tenant/number/assignment and service-window boundaries remain. |
| YouTube | Videos/Shorts publishing, public keyword comment automation and live-stream keyword chat are implemented as three separate workflows. Comments/live require explicit flags, channel OAuth, entitlement and saved enablement. Live replies use approved text; they are not a generative AI assistant, a DM system or a stream creator. |
| Meta Ads | Real account-level daily metrics with bounded paging, explicit loading, chart gaps and exact-value table. Missing days/metrics are not fabricated as zero. Account/date/session/credential changes invalidate old results. Ads/OAuth default follows platform Graph v25 with explicit override retained. No unrecorded CRM funnel is invented. |
| Runtime and deployment wiring | API and worker share server-only YouTube/LinkedIn OAuth and opt-in flags. The worker mounts the same persistent private media volume as the API so scheduled uploads/flow media can use saved files. Old PM2 mutation entry points fail closed; supported Compose release checks validate explicit configuration. |
| Learn Hub and developer docs | Seven channel walkthroughs, searchable categories and actual workspace links. Public workspace-key `/api/public/v1` endpoints remain distinct from authenticated dashboard `/api/v1` routes. Calling documentation explains foreground Android limits without an obsolete release label. |
| Android | Preview **0.2.6 / code 7** preserves package/signing identity. Server-side Inbox search/unread filtering, cursor Load more and older-thread paging, channel readiness parsing and role-aware browser/help handoffs are complete. |

Details: [SMS](SMS_PROVIDER_COMPLETION_2026-12-05.md),
[Meta daily report](AD_DAILY_TREND_2026-12-05.md),
[Learn/developer update](LEARN_DEVELOPER_REFRESH_2026-12-05.md),
[Android verification](MOBILE_COMPLETION_2026-12-05.md),
[deployment procedure](DEPLOY_VPS.md).

## Verification and evidence

These groups overlap and must not be added into a single test total.

| Check | Final result and boundary |
|---|---|
| Broad API/helper suite, Node 24 | **5,695 passed, 0 failed, 238 guarded/opt-in skipped** out of 5,933. Skipped provider/database suites are not certified by this run. The final guide wording then passed its focused **5/5** content cases again. |
| Real PostgreSQL marketing | **30/30 passed**, with fresh complete production migrations and **no schema drift** against the current Prisma schema. The disposable database was dropped after verification. Provider transports in these cases are intercepted. |
| Browser regressions | **266/266 passed**, one worker and no retries, skips, flakes, unexpected failures or runner errors on the final shared build. Controlled API fixtures cover success/error/permission/transition paths; they are not live provider outcomes. |
| Actual normal-login screens | **64 states** across light/dark and 1440/390-pixel views. No mocked API, client exception, document overflow or non-auth mutation attempt. Real setup denials stay visible. Native Safari is not re-certified. |
| Actual Website automation | Normal authenticated publish/binding, real inbound storage, BullMQ recurring scanner, two confirmed replies, Wait/quick-reply continuation, version pinning and final poll passed. Two scheduled jobs completed. Foreign-account access was rejected. Owned fixtures were removed and the queue/scheduler state restored. No external provider called. |
| Deployment configuration | **10/10 local guard/Compose checks passed**. API/worker OAuth/flags/media parity, disabled defaults, no web secrets, malformed flags/incomplete pairs and retired scripts were verified. No production operation was invoked. |
| Android | **25 suites / 179 tests**, TypeScript and lint passed. Native release build, package/version, existing certificate, non-debuggable APK, arm64/x86_64 and ZIP alignment verified. No physical-device installation, audio, notification or store acceptance. |
| Data preservation | Protected local snapshot is unchanged: 3 tenants, 5 contacts, 5 conversations, 9 messages, 2 saved flows, 1 AI agent, 2 wallet transactions, 0 invoices. No saved customer draft was overwritten or published. |
| Build/tooling | Production-mode web build/types, API types, shared build, scoped lint, shell syntax and whitespace checks passed. Earlier failed attempts and corrected runner/toolchain choices remain recorded in the receipt; they are not hidden or counted as passing runs. |

Screenshots in `outputs/pre-deploy-completion-2026-12-05/actual-*` use the local
sample account. `controlled-captures/` and fixture captures use synthetic data;
they are not the customer's live numbers, Ads metrics or channel connections.

## Android artifact

[Download the internal Android Preview 0.2.6 APK](../outputs/android-launch-2026-12-05/Nexa-Flow-Preview-0.2.6.apk)

- Package: `com.nexaflow.ai.preview`; version code: **7**.
- Size: **103,398,449 bytes**; ABIs: **arm64-v8a and x86_64**.
- SHA-256: `d62c4aba0df4f742ef7dc838812a610fb95c9d13c3de339a94a401f6b85fb024`.
- Production API is embedded. The artifact is outside public downloads and has
  not been installed, distributed, uploaded to a store or deployed here.
- [Build/signature/source provenance](../outputs/android-launch-2026-12-05/verification.json).

## Remaining launch acceptance

[Read-only current local provider readiness](../outputs/pre-deploy-completion-2026-12-05/provider-readiness.json)
was checked through ordinary authentication. It is evidence about the isolated
sample, not an inspection of production configuration:

- SMS is saved as Generic, disabled, with no API key/secret.
- Email reports `TRANSPORT_NOT_CONFIGURED` and `deliveryVerified:false`.
- Instagram has no eligible connected account in channel options.
- YouTube returns the real missing Social Publishing product denial. Product
  provisioning, workspace access and exact-channel OAuth are required before
  uploads or automatic public replies. Flags remain off.

The user supplied a private test mobile number and test mailbox. Neither has
been copied into public fixtures/receipts or sent a message. A test recipient
does not supply sender credentials. No Instagram test account or owned YouTube
channel/active live room has been supplied. Live verification needs those
connections, explicit enabled rules and the existing provider approvals;
carrier/API acceptance must be distinguished from actual handset/mailbox
receipt. Meta verification and OTP remain untouched.

Android install/upgrade, notification taps, microphone/gallery denial and real
call audio require a connected device. Foreground-only calling and disabled
native push retain their documented limits. Native iOS distribution is not
certified by this Android build.

No SSH credential/agent identity was available in this local session, and no
production host was contacted. The release path is prepared and locally checked;
production environment/schema/backup/worker acceptance is still a separate
step. Do not run historical deployment scripts or enable new provider flags
solely to populate the interface.

## Explicit remaining product scope

The broad historical blueprint is not declared complete by this focused
acceptance. Existing design-only Ads follow-up sequences, recurring modular
quotes, complete commerce inventory/shipping adapters, AI commerce/business-hour
tools not backed by current APIs, every native equivalent of web editors and
large-scale partitioning retain their documented backlog status. Likewise,
YouTube comments/live currently provide approved keyword responses, not general
AI-generated conversation. These limitations must be resolved or explicitly
removed from launch scope before an unrestricted full-blueprint launch claim.
