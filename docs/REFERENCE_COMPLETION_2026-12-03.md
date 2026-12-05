# WhatsOmni reference implementation and acceptance — 3 December 2026

This is the current local-candidate record for the screen/control comparison.
It supersedes missing-feature statements in the 28 November report only where
the dated evidence below establishes the replacement. It is **not a statement
that every WhatsOmni feature or every possible button path is complete**.
Nexa Flow branding, configured prices and customer-to-Meta WhatsApp billing
remain the product contract. Partner workspaces retain their own branding.

## Completed local implementation

| Screen / workflow | Working controls and backend | Detailed acceptance |
| --- | --- | --- |
| Social Publishing | Grid/Table, full preview, Clone to unscheduled Draft, reopen/edit/reschedule unattempted posts, clear schedule, explicit Immediately/Schedule/Draft, uploaded media and supported provider formats. Revision and publish-claim checks prevent stale editing; attempted/unknown posts are not silently republished. | [Social controls](SOCIAL_PUBLISHING_CONTROLS.md) |
| Visual chatbot channels | Explicit independent WhatsApp, Instagram, Messenger and Website assignments; publish/active gating, current owned account options, priority, Save/Refresh/Discard, list summaries, capabilities and revision conflicts. Native assignment stays off until explicitly saved. | [Channel controls](NATIVE_FLOW_CHANNEL_CONTROLS.md) |
| Inbox commerce | Catalog/full/single/collection selection from the receiving number's verified catalog; product search, stock filter, body/footer and composer insertion. Shopify percentage/fixed offers, durations, recent offers, Share/Insert and uncertain-create recovery use exact owned integration and credential generation. | [Commerce controls](INBOX_COMMERCE_ACCEPTANCE_2026-12-03.md) |
| Email templates | Typed heading/text/image/button/divider blocks, order/delete, image upload, supported merge tags, sandbox preview and save/edit/reuse. Arbitrary caller HTML is not accepted. | [Marketing controls](MARKETING_REFERENCE_ACCEPTANCE_2026-12-03.md) |
| Email campaigns | Durable audience/content snapshot; Draft/Send/Schedule, saved history/details, explicit start, cancellation and per-recipient accepted/failed/skipped/unknown outcomes. Email-only unsubscribe does not change WhatsApp consent. | [Marketing controls](MARKETING_REFERENCE_ACCEPTANCE_2026-12-03.md) |
| SMS | Reusable templates, single/segment schedules, durable due claims, cancellation, truthful gateway rejection and unknown-state handling. Encrypted saved credentials; unknown sends are not automatically repeated. | [Marketing controls](MARKETING_REFERENCE_ACCEPTANCE_2026-12-03.md) |
| Super Admin plans | Separate owner policy editor: supported channel access/connection caps, connector allowlist/count, explicit save, conflict reload and legacy defaults. API/OAuth/worker enforcement precedes the controls. Price editing remains separate. Saved Inbox history is retained when plan sending access is removed. | [Plan policy](PLAN_CONNECTION_POLICY_ACCEPTANCE.md) |
| Super Admin / Partner support | Partner thread identity and per-ticket drafts; priority/search/clear; Platform Staff roster filters; bounded ticket-workspace lookup. Existing role restrictions apply. No unverified assignee model was invented. | [Support controls](ADMIN_SUPPORT_CONTROL_ACCEPTANCE.md) |
| Navigation, theme and public pages | Contacts remains the audience entry; removed the duplicate Segments search/navigation item without deleting saved segments. API code Copy and language controls have 44px touch targets. Current neutral theme and classic/current landing interactions have distinct tests. | Full browser suite and named component tests |

Earlier native comment moderation/continuation, reply rotation, once-per-sender,
Contacts source filters, human handoff, Website polling, dashboard refresh,
safe Inbox AI drafts, account-update processing and shared Admin light controls
remain in the candidate. Their implementation is not newly inferred from the
historical voice transcript. Native capabilities remain provider-specific;
an Instagram Like action is not fabricated where the provider lacks one.

## Verification record

The combined candidate has been rebuilt. An ordinary fixture suite, isolated database/HTTP
tests, a real queue proof and normal local logins establish different things;
their counts must not be added as independent coverage totals.

[Machine-readable final evidence](../outputs/reference-final-acceptance.json)

- Full API/pure-helper regression: **4,783 passed; 193 opt-in cases skipped**
  across 501 passing files. Full production-build Chromium regression:
  **603 passed; 1 credential-gated login skipped** across 98 spec files. Normal
  form login is independently verified below, and the credentialed named login
  case passed separately with the isolated sample account. API typecheck and
  production web build pass. Scoped lint has no new errors; pre-existing
  warnings are documented in each owning slice.
- Production preview: `http://127.0.0.1:3032`; API: `http://127.0.0.1:3001`.
- Normal password login and authenticated role checks pass for Customer,
  Super Admin, Partner and Agent. Anonymous protected API requests return 401.
  The three checked preview-login paths return 404. This is not a production
  penetration-test claim. [Login evidence](../outputs/final-login-acceptance.json)
- A real Chromium run uses normal form login and the actual local API, with
  no mocked authentication or business responses.
  [Portal evidence](../outputs/normal-browser-portals.json)
- Actual BullMQ Email/SMS scanners claim due fixture rows, persist a definite
  missing-provider failure and do not resend on another queue scan. This proof
  used a separate migrated database and reserved Redis namespace; no provider
  request was made. [Worker proof](../outputs/marketing-worker-acceptance.json)
- The final local preview also has one registered consumer and recurring scan
  for Email, SMS, native replies, Comment automation, saved flow resumptions
  and Social Publishing. Global platform workers remain separate; this is not
  a claim that every platform job has been started.
  [Local worker runtime](../outputs/local-worker-runtime.json)
- Fresh canonical migrations have zero schema drift. Upgrade preserved the
  sample baseline of 3 tenants, 5 contacts and 9 messages. All native bindings were
  returned to disabled; no plan price, checkout tax or payment setting was
  changed by final acceptance. [Baseline](../outputs/final-database-baseline.json)
- Real database tests separately cover concurrent connection caps, competing
  channel editors, durable Email/SMS claims/cancellation, owned image upload,
  exact integration permissions and tenant boundaries. Opt-in database/provider
  cases skipped in the ordinary test run are not described as passing there.

The first broad browser run exposed 16 failures: fourteen stale expectations
about replaced pages/palette/config ownership, a duplicate Segments navigation
entry, and an undersized API Copy touch target. The implementation defects were
fixed. Revised tests retain the original behavior checks on the actual current
or retained classic surface; they do not claim the old layout is still Home.

Repeatable regression commands from this worktree:

```sh
JWT_SECRET=nexaflow-local-unit-test-signing-key-not-for-deployment node node_modules/vitest/vitest.mjs run --maxWorkers=4
node node_modules/typescript/bin/tsc -p apps/api/tsconfig.json --noEmit
cd apps/web
node ../../node_modules/next/dist/bin/next build --webpack
PLAYWRIGHT_BASE_URL=http://127.0.0.1:3032 PLAYWRIGHT_SKIP_WEB_SERVER=1 node ../../node_modules/@playwright/test/cli.js test --workers=4 --reporter=line
```

The JWT value in the unit-test command is an explicit synthetic test-only
value, not the local API's key. Do not rebuild `.next` while a preview serving
that directory or browser acceptance is running. Integration fixtures require
their own guarded database flags, credentials and independent isolation.

## Remaining implementation, distinct from live acceptance

| Area | Current boundary / remaining implementation |
| --- | --- |
| Paid Ads | Planner review drafts and Meta paused CTWA campaign/ad-set skeleton exist. Full creative/ad publication, review and paid lifecycle controls remain incomplete; Google exposes account/reporting paths. See `metaAds.service.ts` CTWA draft boundary and `google-ads.routes.ts`. |
| Voice campaigns and supervision | Recorded statuses, logs and click-to-call exist. Automated campaigns, answering-machine detection, live supervisor audio and live AI phone runtime remain incomplete. These are not the separate inbound WhatsApp browser-call implementation. |
| Broader Admin quotas | The new policy enforces actual supported connections/access. Monthly flow executions, commerce/order/storage/session usage, voice minutes and monthly API allowances require their own durable resource enforcement. Decorative quota fields were not added. |
| Additional social media | LinkedIn publishing is text-only; LinkedIn media needs implementation. Facebook Reel/carousel support is incomplete. Reference preview/advertising does not establish a working reference adapter. |
| Inbound transports | Email, SMS and Telegram are not two-way Inbox transports. Their advertised channel names are not proof of incoming message handling. |
| Marketing receipts | Email ACCEPTED and SMS SENT mean transport/gateway acceptance. Signed downstream delivery/bounce/open receipt handling is additional backend work, not merely a live test still to run. |

Separately, live Meta permissions, direct billing/payment status, actual DM and
message delivery, Shopify writes, SMTP/SMS delivery, public HTTPS media, real
partner DNS/TLS/branded login, mobile-device acceptance and deployment require
their own connected-account/environment acceptance. No production deployment,
paid Ad launch, live message, company verification submission or purchase is
established by this report.

## Change review and rollback

**What changed:** the completed controls above now use persisted, scoped APIs,
explicit save/send intent, conflict detection and honest delivery outcomes.
**Why:** close confirmed reference gaps and prevent stale UI or failed provider
writes from appearing successful. **Risk:** medium overall; migrations,
permissions, dispatch and billing-adjacent integration writes received focused
race/tenant checks. **Security:** encrypted credentials, safe typed Email HTML,
current actor/tenant/number/integration checks and fail-closed uncertainty.
**Performance:** bounded page/recipient/connection queries and existing queues;
no new duplicate cache or framework. This is not a production load benchmark.
**Migrations:** two additive marketing/policy migrations plus the previously
prepared WhatsApp account-update migration; canonical fresh/upgrade rehearsal.
**Rollback:** stop the new schedulers, restore the preceding app/client and
retain the additive tables/columns and diagnostic claims. Do not delete unknown
claims or replay them automatically. No destructive schema rollback is needed.
**Release:** uncommitted local candidate; no push/deploy/version bump performed.
