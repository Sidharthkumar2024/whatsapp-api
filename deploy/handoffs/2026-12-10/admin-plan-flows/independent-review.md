# Independent Super Admin plan flow review

2026-12-10. **Approved for integration at the exact hashes below. No unresolved actionable blocker found in the final three-file patch.** Root retains final release/deployment approval.

## Reviewed scope

Reviewed runtime.patch, source.patch, selected-files.json, exact before snapshots, VALIDATION.md and the current source. Reviewed request/customer/plan/parent binding, same-ID source changes, activation consumption/retries, Owner access, inline feedback and selected-customer navigation. No runtime edits, real plan activation, email/provider actions, push or deployment were performed by this reviewer. Only this review artifact and isolated test results were written.

## Findings resolved before approval

1. An unconsumed request originally validated only its source subscription ID, allowing a later same-ID Owner plan/period edit to be overwritten. Final source validates resource ID, original oldValues.planId and subscription.updatedAt <= request.createdAt before mutation. GET reports Superseded under the same guard. Actual PATCH regressions cover A->C, period extension and A->C->A; all reject the old request without extra cancellation/create/email.
2. Billing could retain an earlier customer after same-page query navigation or hold an outside-first100 request customer ID absent from its visible dropdown. Final UI uses Suspense-wrapped useSearchParams, keys the workspace by actor and query, and fetches/preserves the exact selected ID during reload/activation. The two new browser regressions pass.

## Independent verification

- `npx vitest run apps/api/src/routes/admin-plan-requests.routes.test.ts`: **14/14 passed**.
- Headless Chromium against the shared local server4317, focused subscription Owner policy plus customer assignment shortcut cases: **20/20 passed**, one worker,28.2s. APIs/providers are mocked isolated fixtures. Result metadata: `independent-browser-results/.last-run.json`.
- All six selected after hashes equal worktree; all existing before snapshots equal recorded preimage hashes.
- `git apply --reverse --check` passed for both runtime.patch and source.patch after the independent browser run.
- Owner's API/web TypeScript checks and before-failure demonstrations were reviewed as package evidence; these were not independently rerun because the focused checks passed and no further source changed.

## Correctness and access conclusions

- Request audit ID is bound to the tenant, Subscription resource, latest request, exact requested plan and current parent. Malformed/changed history rejects rather than granting a fallback.
- Existing per-tenant PostgreSQL advisory lock serializes activation. Marker, subscription creation, tenant limits and lifecycle-email outbox are inside the same transaction. Matching consumed retries return before entitlement/email/audit mutations; a consumed request cannot recreate an expired/replaced subscription.
- Same matching active requested plan consumes/returns without creating a subscription or reapplying limits. New manual assignment without a request ID retains its existing intentional create behavior; request idempotency does not redefine that endpoint's generic assignment semantics.
- Lifecycle email is a transaction-scoped outbox upsert. No real notification was sent by these tests.
- `/api/v1/admin/subscriptions` remains Owner-only under the existing central policy. Finance/Operations do not receive plan writes. UI supports the repository's legacy null-role Owner behavior and invalidates stale actor/account callbacks.
- Current plan/status comes from live subscription state; request results show inline. Missing explicit customer blocks writes instead of substituting a different customer. Customer detail shortcut reaches the exact account's assignment form.

## Approved hashes

| Runtime file | SHA256 |
|---|---|
| `apps/api/src/routes/admin.routes.ts` | `3bfd4834a62cc6b27900e30fa9675a5581bd250715204fabce980a37d2f226b0` |
| `apps/web/app/billing/page.tsx` | `14cb45e1d5859fcf4f2d9b7182a68386e82fc0bc4d9bbfd1235cc26e1a8c1b65` |
| `apps/web/app/tenants/[id]/page.tsx` | `97331ba623f9184acda160d7652fe4f3508069a092b2d821e4a86b76dd91c3d5` |

`runtime.patch` SHA256: `e76f905046c4305710ba92007176413d4d076ef1ec2d2090b30ccfdba85cafe3`.

Approval applies only to these final diffs against the recorded before snapshots. It is not a review of every pre-existing line in the dirty worktree. Any runtime hash drift invalidates this approval and requires checking the changed delta.

## Verification limits

Mocked transaction tests serialize controlled fixtures; they do not exercise production PostgreSQL contention or authenticated live billing. The PostgreSQL advisory-lock implementation was inspected. Deployment, live customer-plan assignment and actual notification receipt remain root's release checks. No payment, price, tax, schema or provider state is changed by this patch. Full WhatsApp data reset remains unimplemented and outside this approval.
