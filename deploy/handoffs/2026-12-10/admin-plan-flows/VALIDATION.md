# Super Admin plan flow validation

## Manual request activation

Confirmed source defect: Billing showed each request's immutable old-plan audit snapshot after successful activation and kept Activate enabled. Replaying that action cancelled/recreated subscriptions and queued another lifecycle notification. Error/success feedback could remain offscreen.

The request now carries its audit ID. Under the existing tenant plan advisory lock the API validates the actual request, tenant, exact plan, latest request, original subscription ID/plan/revision time and current parent. An activation marker is saved atomically in the existing AuditLog table. Matching retries return the existing subscription; a consumed or superseded request cannot undo a later plan change. Billing derives current plan/status from live subscriptions and shows inline action feedback.

## Plan assignment discovery

The Owner-only assignment form already existed. Customer detail now links directly to it and Billing has a prominent Assign plan anchor. Same-page customer query navigation resets the assignment workspace. A customer outside the first100 rows is loaded by exact ID, including after activating its request; an unavailable explicitly selected customer disables writes instead of substituting another. Existing generic assignment endpoint and role restrictions remain in place.

## Checks

- Focused API regression: initial seven-case version failed6/passed1 against pre-edit runtime source; current14 cases pass. Three same-ID Owner PATCH cases (plan A→C, term extension, A→C→A) each failed before the final guard and now pass; GET marks each Superseded. Covers duplicate serialization, stale/consumed request, parent/customer/plan mismatch, malformed history and Owner-only generic compatibility.
- Chromium browser:20 checks pass on shared local server http://127.0.0.1:4317 using mocked provider/API fixtures. Covers role permissions, persisted request status, action feedback, selected-customer binding, same-page customer navigation, outside-directory request activation and account-change invalidation. Both added selection cases reproduced before the final UI correction.
- API TypeScript: passed. Web TypeScript: passed.
- Exact source patch reverse-check and git diff whitespace check passed.

The final browser run passed after restarting the previously stopped shared4317 server using the same default.next cache; the intervening connection-refused run was an environment failure.

## Boundaries

No live customer plan was activated and no money, invoice, provider setting, schema, price, paid status or tax rule was changed. No push or deploy. Transaction serialization is exercised with a controlled fixture; production PostgreSQL locking and authenticated live billing still require root's release verification. This does not prove that a reported production click failed for the same reason.

## Files

- Runtime: apps/api/src/routes/admin.routes.ts; apps/web/app/billing/page.tsx; apps/web/app/tenants/[id]/page.tsx.
- Tests: apps/api/src/routes/admin-plan-requests.routes.test.ts; apps/web/e2e/platform-subscription-owner-policy.spec.ts; apps/web/e2e/platform-shared-actions.spec.ts.
- before/ contains exact pre-edit snapshots, selected-files.json records before/after SHA256, runtime.patch contains only the3 runtime-file changes, source.patch includes tests.
