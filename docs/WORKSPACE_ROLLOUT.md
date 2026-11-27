# Customer workspace rollout

## 20 November fresh VPS candidate

The requested target is `129.121.171.118`. The current public domains still resolve to `129.121.170.217`. Preserve the existing PostgreSQL accounts, private environment, tenant encryption key, media, Redis state and Caddy data during migration. Caddy data includes the published Android APK. Keep one active worker fleet after cutover.

The release candidate passed 3,737 API checks across 390 files, API and Web type checks, Prisma validation, and a clean Next.js 16.4.6 production build with 242 routes. The production-artifact browser suite passed all 265 runnable cases. One credential-dependent browser case and one WebAuthn API case skipped. Test fixtures now initialize their JWT configuration and expect the requested 48-pixel chatbot Industry control. Compose also forwards existing optional Stripe settings to the API and worker, and Firebase service credentials to the worker.

Fresh authenticated MeAPI comparison, live Meta delivery and live merchant acceptance remain unverified. New plan checkout needs the merchant's live Razorpay credentials, signed webhook and approved tax basis. Production deployment, migration restore and DNS cutover require verified SSH access to both servers. Record the final deployed release and live verification below after that work succeeds.

Baseline checked 10 November 2026 against local commit `949c5d9`. This plan records the conditions for promoting a future candidate through staging and a controlled pilot. The baseline commit is the audit reference.

## Verification before the UI update

| Area | Evidence | Remaining acceptance |
| --- | --- | --- |
| Auth, onboarding and number settings | 42 Chromium checks passed with fixture APIs. The optional credential case skipped. A separate Chromium run used the real API, PostgreSQL, Redis and a test mailbox for signup, verification, login and password recovery. One reset token initially succeeded twice under concurrent use. The fix passed with one success and one rejection. | Verify actual production email delivery, then connect or reconnect an authorized test number through Meta. |
| Inbox, Campaigns, Templates, Chatbot and Forms | 38 Chromium checks passed with fixture APIs. Database checks covered draft save, tenant isolation, recurring schedule races, stop behavior, and signed delivery state using a simulated Meta response. The browser exposed duplicate POSTs when Send test was clicked twice before the first response. The single-submit guard and deliberate retry both passed after the fix. | Pilot one actual form send and signed reply. Test a template's approval and delivery, plus one controlled recurring campaign. |
| Contacts, teams, reports, webhooks and commerce | Real local API checks covered opt-out and renewed consent, CSV quoting, reassignment, report counts and date bounds, webhook CRUD, and order totals and status. A second isolated run confirmed both contacts filter values, create-only webhook secret disclosure, the Delete response, Agent report denial and manager report access. | Verify report export, two simultaneous agent browser sessions, partner role mutations, a controlled outbound webhook receiver, and payment/Shopify callbacks separately. |
| Production health | Public HTTPS for landing, pricing, login, signup, Inbox and API readiness passed. Readiness reported PostgreSQL and Redis healthy. Public Google sign-in status reported disabled. | Check the exact deployed commit, mail and Meta configuration, worker state and logs from the approved staging or production host. |

The API baseline passed 2,594 tests in 295 files. Local test data and simulated provider responses establish application behavior. Provider acceptance below requires the named external test accounts. See [the control inventory](./MEAPI_FEATURE_PARITY.md) and the [MeAPI panel tour](https://meapi.in/learn/getting-started/panel-tour/).

## Release sequence

1. **Close the local gates.** Verify each fix and the final UI against the same browser and API flows. Check mobile and desktop layouts, focus and keyboard access, role-specific controls, error recovery, and that changing an editor layout leaves saved content and permission boundaries intact. Run the repository's web and API checks on the release commit. Record the commit and outcomes with the release archive checksum.
2. **Stage the release.** Use a separate database, Redis, media volume and webhook destination. Validate the Compose and proxy config, build the candidate, review migrations, verify a database backup and restore it in isolation. Run HTTPS, real sign-in, draft persistence and worker smoke checks. Use the existing [VPS procedure](./DEPLOY_VPS.md).
3. **Run the provider pilot.** With an approved Meta test number and consenting recipient, verify Embedded Signup, a signed callback, delivery status, direct Meta billing, template approval/sync, form publish/send/reply, and a scheduled campaign that can be stopped before future runs. Test signup and password recovery with a real authorized mailbox. For Shopify and payment capabilities in scope, use a test store or test-mode merchant and verify signed callbacks and replay. Keep recurring campaigns and the template platform fee disabled for customers until their separate acceptance checks pass.
4. **Promote to production after sign-off.** Verify the candidate commit, archive checksum, previous release, and current feature flag state. Confirm PostgreSQL and media backups, deploy matching API, web and worker images, and verify public entry points, an authorized customer workspace, number status and the worker queue. Observe the pilot before expanding access. Check for unexpected sends, billing assessments, cross-workspace visibility, authentication errors and failed webhooks.
5. **Roll back if a release gate fails.** Pause further traffic to the affected feature and restore the previous compatible images with the same persistent volumes and private configuration. If rolling back past recurrence support, disable new series, stop pending series and wait for claimed jobs to finish first. Verify readiness, authorized workspace access and queue state after rollback. Use the verified backup and restore procedure for a confirmed data incident.

## Scope for UI sign-off

- Compare the workspace shell, navigation and responsive layout, and verify Inbox, Campaigns, Templates, Chatbot and Forms against the observed reference controls. Preserve Nexa Flow branding, existing access rules and functionality. [MeAPI panel tour](https://meapi.in/learn/getting-started/panel-tour/)
- Track behavior separately where the reference has more coverage. Reply-button branches, chatbot published version rollback, multi-screen Forms, advanced recurrence, and self-serve number migration or Coexistence require their own implementation and acceptance. Adding a matching control requires a working action behind it. [Feature comparison](./MEAPI_FEATURE_PARITY.md)
- The direct Forms Send test guard covers repeated clicks in one dialog. Lost provider responses and API replays need a separately verified send contract before automatic retries are offered.

## Initial UI candidate verification

- Local results were 2,605 API tests, 85 distinct Chrome checks, API type checking, and the production web build. The generic credential-dependent Chrome case skipped. Signup, login and password recovery passed against the separate real local API and test mailbox. No database migration is required for these changes.
- The owner login tab reads **Account owner**, and the Agent tab and signup plan routing passed Chrome checks.
- The customer shell and the five audited workflow surfaces use the measured reference control sizes and palette. Desktop panel widths were chosen for the Nexa Flow layout. The available controls reflect the feature comparison above.
- Inbox applies Assigned, Open and Done before the list limit and cancels older queries when switching filters. Agent access remains assignment scoped.
- Draft chatbots require Save draft before publishing edits. Saved changes to a published chatbot update that flow directly, so the button is labeled Save changes. The editor stays open when a status action fails.

## Subsequent parity pass

The earlier signed-in MeAPI pass opened all 23 sidebar destinations and exercised selected reversible controls. Candidate `b4caa01` cross-checked the published guides and verified the Nexa Flow actions below. A page opening confirms navigation. Functional acceptance also needs the action, resulting state and role boundary to pass. [Control inventory](./MEAPI_FEATURE_PARITY.md) · [MeAPI panel tour](https://meapi.in/learn/getting-started/panel-tour/)

| Surface | Local acceptance | Still open |
| --- | --- | --- |
| Inbox | Chrome exercised bulk read confirmation, cancellation and the selected number. The API checks Agent assignment and number ownership before updating unread inbound messages. | Mark as unread, per-agent number access, and delivery and read-state verification on two connected Meta numbers. |
| Campaigns | Chrome opened a campaign report, paginated attempts, searched contacts, filtered by status and downloaded the filtered CSV. PostgreSQL confirmed search, cursor pagination, tenant isolation and safe spreadsheet values. | Live delivery metrics, a campaign time series and additional repeat schedules. |
| Forms | The editor adds and reorders screens, previews navigation and submits all answers. Local database checks exercised persistence, legacy drafts, tenant isolation and publication state. | Meta import, contact mapping, dynamic endpoints, and a live publish, send and reply. |
| Chatbots | Drafts, version history and rollback are separate from the live graph. A running conversation keeps the version it started with. | Reply-button branches, interactive simulation and live trigger delivery. |
| Contacts, Reports, Team, Webhooks and Orders | Chrome exercised consent, CSV download, date filters, role redirects, team invites, webhook creation and delivery-log controls, order creation and status changes. Commerce and Webhooks require the Business Admin permissions enforced by their APIs. | Inbox report export, multi-session reassignment, partner operations and external provider delivery. |

The candidate passed 2,615 Vitest checks across 296 files, web and API type checks, and a production web build. Chrome passed 96 checks against the standalone build. The credential-dependent sign-in case skipped. Disposable PostgreSQL checks covered campaign report isolation, legacy form updates and chatbot version backfill and rollback.

Stage the additive chatbot version migration before starting the candidate API and worker. Keep a compatible rollback image. A binary from before this pass cannot interpret the multi-screen form records or honor chatbot version pins. Pause form editing and worker dispatch before an incompatible rollback. Rehearse recovery using an isolated database and media backup before the pilot.

Public production pages and API readiness passed HTTPS checks. Anonymous protected routes redirected to login. Production still displayed the earlier Workspace tab. Staging deployment, SMTP delivery, a signed Meta callback with customer billing and authorized test delivery require trusted VPS access and approved pilot assets. [Production sign-in](https://login.nexadly.com/login) · [API readiness](https://api.nexadly.com/api/v1/ready)

## MeAPI review and production rollout

The MeAPI review initially held VPS releases while the public landing page, Customer portal and Partner portal were checked. Use the acceptance table and the [signed-in control inventory](./MEAPI_SIGNED_IN_PORTAL_AUDIT.md) to track the remaining behavior and provider checks.

### 13 November local verification

| Surface | Checked locally | Release work still open |
| --- | --- | --- |
| Landing and pricing | Desktop and mobile navigation, keyboard focus, product walkthrough, FAQs, calculator, pricing fallback, and partner plan selection through the enquiry form. | Finish the feature-by-feature comparison and verify the live signup, email and checkout paths. |
| Customer Home, Inbox and Campaigns | Number selection carries into Analytics. Older messages load without crossing workspace boundaries. Inbox reaction, timed chatbot pause, quick reply review and recurring campaign intervals were exercised in Chrome. | Validate two Meta numbers, a separate MeAPI Agent session, live delivery and Form import, provider reconnect, Coexistence and number migration. |
| Super Admin operations | Summary retry, role-specific navigation, partner health filters, and individual and bulk queue actions. Isolated Redis confirmed the bulk retry honors the requested limit. | Rehearse queue, backup, restore and operations workflows on the release candidate before live use. |
| Partner, reseller and white-label | Branded setup shows DNS and TLS status, keeps the login link hidden while pending, and separates email sender verification from SMTP tests. Partner plan and domain controls have role and mobile checks. | Signed-in reference Partner comparison, real Cloudflare DNS and TLS, branded customer login, and payment activation and renewal. |

The production web build and 190 Chrome cases passed with fixture APIs. A separate Inbox rerun passed all 32 cases, including the newly added reaction and pause test. The credential-dependent Chrome login was skipped. The API suite passed 3,397 cases; its one skipped WebAuthn case then passed in a separate run using Chrome. The passkey migration passed both fresh install and upgrade on disposable PostgreSQL and retained the existing credential. The candidate has not been transferred to or deployed on the VPS.

The follow-up candidate passed 3,418 API tests, including the Chrome WebAuthn case, and 194 Chrome cases against the production web build. The suite's optional credential test was skipped. A separate browser run signed in to a disposable PostgreSQL and Redis stack as Customer, Partner, Super Admin and Agent. Database rehearsals preserved existing reminder claims and left legacy first-response records unclassified.

The same runtime source was packaged as `bcac431816a88cd04056e2136affb02bbfc26b9d`. The Linux image archive checksum passed. In an isolated Docker network, the API and worker passed readiness and job execution, and the web app passed sign-in and static-worker checks. A backup restored synthetic PostgreSQL and media to separate targets. Fresh, repeated and upgrade migrations showed no schema drift. The previous API and web also passed against the restored backup. This rehearsal used test data. Live Meta and white-label acceptance remain open.

On 13 November, the owner approved deploying `bcac431816a88cd04056e2136affb02bbfc26b9d` to the Bluehost VPS. PostgreSQL, media and configuration backup checksums passed, and all 41 production migrations matched with zero schema drift. The first cutover rolled back when the worker verification query rejected its Redis score bound. The corrected check confirmed a campaign scan after the worker started, and the second cutover passed. The public landing, pricing, Compare, login, signup, Inbox, Inbox manifest and WhatsApp rates API returned HTTP 200. Google sign-in remained enabled; Google signup and passkeys remained disabled. Live WhatsApp delivery, Meta Forms import and Agent workspace acceptance remain open.

- Inbox now supports Mark as unread on the open chat. Chrome checked that the action closes the thread, restores the unread badge, and clears it on reopening. A real local PostgreSQL and HTTP test confirmed Agent scope, tenant isolation and that the newest 200 of 204 messages load in display order.
- Inbox Reports uses the same date and WhatsApp number filters for the table and CSV. Chrome checked the selected-number download, failed export and retry. Local PostgreSQL confirmed number and tenant isolation, disabled-number history and full date-range CSAT totals. The reports API denies Agent exports.
- Chatbot reply buttons have independent tap outputs and a typed-reply output. Chrome checked wiring, save and reload, and the interactive test. Live provider delivery and branch mode for secondary numbers still need acceptance.
- Forms settings can map answers to existing contact custom fields. Chrome checked configuration and reload. Isolated PostgreSQL verified concurrent submissions, replay protection and rejection of foreign-tenant mappings. Meta import, dynamic endpoints and live delivery remain open.

The integrated local check passed the production web build, API and web type checks, 2,638 Vitest checks and 101 Chrome checks. The previously skipped sign-in case passed with a real local API and an isolated PostgreSQL account. Local test credentials and provider responses do not establish production access or delivery.

The number review found standard primary onboarding, reconnect, and local extra-number management. Coexistence, provider migration, secondary reconnect, business verification and number-level sender permissions need further work. The current provider pilot requires an approved app and signup configuration, an authorized test number and recipient, a signed callback and verified customer billing. Production email needs an authorized sender and mailbox. [MeAPI number management](https://meapi.in/learn/connect/manage-numbers/) · [Coexistence](https://meapi.in/learn/connect/coexistence/) · [Provider moves](https://meapi.in/learn/connect/disconnect-or-move/)

### Ordered Quick replies

The additive migration keeps the existing body as the first message and adds an ordered list for up to four more text messages, empty for existing records. Legacy callers can keep reading and updating the first body. The editor previews and reorders the full sequence. Inbox operators confirm each send separately, and the server still enforces the selected conversation's access and reply window. A one-action batch send requires recorded per-message progress and provider-safe retry.

The migration passed on empty and upgraded disposable PostgreSQL databases. Run it before starting the new application images in staging. For application rollback, the previous version can still read the first body. Retain the added column so later messages survive. If a provider send outcome is unknown, the operator must verify it before retrying. [CTO migration workflow](../CTO_PIPELINE.md#tier-3--breaking-change--migration--payment--auth)
