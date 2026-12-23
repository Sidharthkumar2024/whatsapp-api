# Live Meta acceptance — 10 December 2026

This is the current acceptance snapshot, superseding earlier chronological pending-build notes.

| Area | Verified result | Remaining acceptance |
| --- | --- | --- |
| Home, Learn and developer Docs | Eleven-file web rollout deployed; public Docs/new guide return HTTP 200 | Full portal/button audit is not implied |
| Connect now | Separate Facebook window opens after fresh Home navigation in Chrome and Safari | Complete onboarding and verify saved connection |
| Safari Meta session | Actual WhatsApp Business onboarding reached | Continue accepts Meta terms and marketing event-data sharing; action-time confirmation pending |
| Chrome Meta session | Provider window opens | Meta reports generic Feature unavailable; exact profile/app access diagnosis pending |
| WhatsApp app webhook | Meta challenge saved; Graph confirms active canonical callback and messages/template-status/account-update subscriptions | WABA-specific connection and actual inbound/outbound test |
| Retention/Drip | Three-file correction deployed to API and exactly one worker; source proofs and health pass | Connected number, approved template, active sequence and real recipient test |
| Meta app | Published; business verification approved; no current Required Actions displayed | Review draft unsubmitted; external customer Advanced Access not approved |
| Instagram chatbot | Existing implementation and permissions setup | Separate connection, messaging webhooks and actual reply test |
| YouTube | Separate client/API/server configuration and OAuth security fixes deployed | Owner-channel consent, upload/comments/live tests and external verification |
| SMS/email and Android | Existing local checks; email UI reports transport configured; APK unchanged | Real delivery and physical Android tests remain unverified |

The SDK bootstrap bug retained a queued stub in prepared setup. The correction waits for the real SDK: 15 unit tests, 17 owner browser cases and independent 10-case browser review passed. Its installer passed 20 independent mocked deployment/rollback cases.

Retention now covers direct and child businesses, rechecks active workspace/parent and existing flows/WhatsApp access before sending, and preserves newer cancelled/completed/advanced enrollment states. Fifty focused source tests and 20 independent mocked deployment cases passed. Manual Drip does not require Retention. Historical enrollments have no Retention-origin field; this slice does not add durable exactly-once provider dispatch.

## Production evidence

- Server `129.121.186.160`; release `76891c3cf2359679c8bb612d543284f7507f9c25`.
- SDK receipt `/root/nexaflow-migration/meta-sdk-readiness-20261210/result.json`: deployed payload `05ab31a1e153dc149fc348ad29d3a211bfe73d3e9313d277afc660db2d269a1d`.
- Web image `sha256:85ba6479f92193bd6368b841fee0ad17b4b053d57f00384e2f53c05e0ebfdcbb`.
- Retention receipt `/root/nexaflow-migration/retention-drip-20261210/result.json`: deployed payload `fe24ff0e93cba74d45a560d5f741f0d85d88c9d0aa5107b8dce6ba6b139e642f`.
- API and single worker image `sha256:0084d399f24d9005a8820effe280cfeb5880d3027575a4a539baac27c54c3be6`.
- Retention preserved environment, web and APK; its eight runtime proofs preserve earlier API scope/logging/OAuth patches.
- Six public policy/docs/guide URLs returned 200; unauthenticated Meta/YouTube OAuth readiness returned 401 after rollout.
- Bounded installers/source patches pushed to private handoff branch. Main unchanged. Artifact branch is not a replacement application checkout.

The user subsequently explicitly confirmed continuing after the Meta terms/data-sharing question. The same Safari onboarding terms were accepted and the next Phone number selection step appeared. Several existing business choices are available; the preselected business has not been assumed to be the requested migration target. Exact target number and current WhatsApp Business app/provider are awaiting clarification. No phone registered or migrated, payment method added, account grant completed or real provider message sent. Existing verification credentials were reused without rotation and excluded from reports/Git.
