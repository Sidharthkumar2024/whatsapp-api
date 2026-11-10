# Customer workspace rollout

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

## Candidate verification

- Local results were 2,605 API tests, 85 distinct Chrome checks, API type checking, and the production web build. The generic credential-dependent Chrome case skipped. Signup, login and password recovery passed against the separate real local API and test mailbox. No database migration is required for these changes.
- The owner login tab reads **Account owner**, and the Agent tab and signup plan routing passed Chrome checks.
- The customer shell and the five audited workflow surfaces use the measured reference control sizes and palette. Desktop panel widths were chosen for the Nexa Flow layout. The available controls reflect the feature comparison above.
- Inbox applies Assigned, Open and Done before the list limit and cancels older queries when switching filters. Agent access remains assignment scoped.
- Draft chatbots require Save draft before publishing edits. Saved changes to a published chatbot update that flow directly, so the button is labeled Save changes. The editor stays open when a status action fails.
