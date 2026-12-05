# Super Admin catalog UI policy — 4 December 2026

This slice aligns three existing screens with their current server policy. It
changes no API capability, product price, credit cost, tier or fee record.

| Screen/control | Current API rule | UI behavior |
|---|---|---|
| Products: create, global enable, partner/customer access, add-on create/toggle | `TENANT_MUTATE`: OWNER / OPERATIONS | Disabled creation fields/actions and guarded handlers for other roles. Product/target selectors and Refresh remain readable. |
| Credit Engine: create, cost, enable, delete | `TENANT_MUTATE`: OWNER / OPERATIONS | Disabled form and row actions for other roles. Existing costs/statuses and Refresh rules remain readable. |
| Partner tiers: tier fields, bundles, assignment, plan level | Unclassified mutation defaults OWNER-only; additional finance middleware does not broaden this | Disabled tier/bundle fieldsets and assignment/level controls for other roles. |
| Partner tiers: fee-paid date | Exact route classified `FINANCE_MUTATE`: OWNER / FINANCE | Independently enabled fee date; editing other tier controls is not implied. |
| All three: GET | Platform READ | Every platform operator role can open the existing read contract. Legacy null operator role retains existing Owner behavior. |

The authoritative policy is `platformCapabilityForRequest` and `requireRole`
in `apps/api/src/middleware/rbac.ts`, together with
`admin-products.routes.ts`, `admin-credit-rules.routes.ts` and
`admin-partner-tiers.routes.ts`. Those files are unchanged by this slice.
The UI reuses the matching role helpers in `platformNavigation.ts`.

The three pages now have a verified actor/role keyed workspace and
`useScopedUiSession` guards. A late request from an old browser account cannot
publish feedback, trigger another load or restore an old editor after an
account/role change. Mutation controls remain disabled until the current
catalog read succeeds; read failure preserves a retry action. Read selectors
are not mistaken for mutation permission. Disabled controls are a UI aid;
the API remains the authorization boundary.

Scoped React/Next lint passes. Eleven controlled browser cases are authored in
`apps/web/e2e/platform-catalog-actions.spec.ts`: six role variants including
legacy Owner across all three pages, three read-failure/retry cases, the
independent Finance fee action, and a delayed Owner save across downgrade.
All 11 pass on shared build `9hnrAhBO5qhz3cjPsCMZQ`, within the combined
16-case fixture run (10.5 seconds, zero skipped/flaky/errors). See
[durable evidence and synthetic screenshots](../outputs/social-comment-catalog-2026-12-04/verification.json).
This controlled browser QA did not perform a live provider, database, compiler,
build or server operation.

Risk is limited to form availability and account-transition rendering. Parent
combined build/browser acceptance and independent source review remain. Revert
these page changes for rollback; no migration or data rollback is required.


## Telegram plan and Contacts follow-up

The plan policy panel now matches the backend's real five-channel payload.
Telegram has a named row, a connected-bot cap and an explicit not-included
legacy/default state. Selecting Included uses the existing entitlements PUT
with the saved expectedRevision; it does not connect a bot, enable global or
workspace switches, change prices or activate automatic replies. Restoring
legacy defaults excludes Telegram. Existing four-channel behavior and actor
checks remain unchanged.

Contacts adds the Telegram source label/filter. The existing identity helper
shows Telegram chat rather than its namespaced sender ID and opens the exact
permitted Telegram conversation with an explicit channel query. No identity or
API authorization rule was broadened. The plan/Contacts specs now exercise
five-channel rendering, explicit include/cap/reload, legacy restore and stale
revision recovery, plus Telegram source/identity/same-channel navigation.
Scoped React/Next lint passes. All seven plan-policy and nine Contacts cases
pass on `RpdpZFssJTCxFwnkUsLTf`, within the separate 22-case targeted run
(17.7 seconds, zero skips/flakes/errors). This is not part of the earlier
16-case result. See [durable targeted evidence and screenshots](../outputs/telegram-plan-contacts-readiness-2026-12-04/verification.json).


Final targeted verification: all seven plan-policy and nine Contacts cases pass again on `7ImTnrCkxkZs7ua1s6hEP`, within the separate 40-case plan/Contacts/comment/review run (27.2 seconds, zero skipped/flaky/unexpected/errors). Updated synthetic screenshots show the named Telegram row and explicit default exclusion. [Final durable evidence](../outputs/final-plan-contact-review-2026-12-04/verification.json). Earlier 11-case catalog and 22-case results above remain separate historical runs.
