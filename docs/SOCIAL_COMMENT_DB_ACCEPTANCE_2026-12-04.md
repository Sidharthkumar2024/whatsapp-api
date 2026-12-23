# Social Comment Automation database acceptance — 4 December 2026

Final source acceptance: **5/5 real disposable PostgreSQL cases** and
**140/140 focused API/provider-fixture cases** passed after the platform-role
correction described below. The temporary database was removed, the sample
database was unchanged and no live YouTube comment was sent. The initial
four-case run is retained below as historical evidence, not an extra count.

## Initial concurrency and transaction acceptance

The root agent executed `socialCommentAutomation.integration.test.ts` against a fresh disposable local PostgreSQL database. All four cases passed after the first run exposed a real concurrent first-insert uniqueness race. The service now takes a tenant/account advisory lock before the initial settings upsert, then compares revisions under the existing settings-row lock. This is local transaction evidence, not a live YouTube comment or production release.

The four cases establish:

1. Two concurrent first settings saves using revision zero produce exactly one committed row at revision one, one successful request, one 409 conflict and one audit entry.
2. A sequential stale settings save cannot change the committed policy or create another audit entry.
3. A real PostgreSQL audit foreign-key failure rolls back initial rule/settings creation, later policy/receipt changes and rule edits. The actual actor and Prisma path remain real; only this failure fixture substitutes a nonexistent audit actor.
4. Real rule create/edit and revision conflict, pending-reply handoff, explicit handoff and local deletion preserve their transactional boundaries and create no native message or provider call.

The test requires `NEXAFLOW_SOCIAL_COMMENT_DB_TEST=1`, an explicit-port `127.0.0.1` PostgreSQL URL whose database name matches `nexaflow_social_comment_[a-z0-9_]+`, matching read/pooled overrides and empty domain tables before creating its synthetic fixtures. Provider and product-resolver boundaries are mocked; database and actor checks are real. The root agent removed the disposable database after the run.

Root-run result: **4/4 database cases passed**, **117/117 related unit/provider regressions passed**, final API typecheck and scoped lint passed. No deployment was performed. The test author did not independently rerun this database job.

Evidence:

- `outputs/dec4-current-ui-backend/social-comment-functional-check.json`
- `/private/tmp/nexa-dec4-social-comment-functional-vitest.json`
- `/private/tmp/nexa-dec4-social-comment-functional-check.log`
- `/private/tmp/nexa-dec4-social-comments-unit-final.json` and `.log`

## Final platform-role authorization correction

The new YouTube comment router now uses the existing platform request policy without adding classifier grants. Its fresh actor check enforces platform effect authority for settings, rules, authorization, handoff/delete and queued replies. Overview reads remain permitted and return truthful `canManage` and per-account authorization capability from the final current actor. The shared upload-only OAuth flow explicitly omits this new comment-specific effect guard, preserving its previous behavior.

Focused comment/YouTube/OAuth regressions passed **140/140 across 10 files**, with scoped lint clean. These include nonowner HTTP denial before service/provider work, readable overview, Owner/legacy behavior, denied comment OAuth while upload-only OAuth remains available, callback downgrade before token exchange, and final-read capability downgrade. Root ran the final strict disposable database suite: **5/5 passed**, zero failures or pending cases, including an Owner-to-Finance queued reply handing off with no provider call. The temporary database was removed and the sample database was unchanged. The final Vitest JSON and functional-check artifact above were independently read to confirm these results. Earlier four-case results remain historical evidence for their exact source and are not added to this final count.
