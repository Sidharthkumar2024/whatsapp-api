# Independent auth refresh review

2026-12-10. **Approved for integration at the exact runtime hash below. Root retains release/deployment approval.**

## Reviewed scope

Read-only review of API refresh rotation, split-origin platform sessions, cookie settings, access/refresh expiry, user/tenant/session-version guards and the narrow browser refresh delta. The reviewer added only one isolated browser regression spec plus this artifact; no runtime edits, production requests, real account changes, provider messages, credentials or deployment.

Runtime reviewed: `apps/web/src/lib/api.ts`, SHA256 `0f9062c4acab94bf6c67033084edea62f753c1216e5891435f30c16473d16012`.

Before snapshot SHA256: `8ed76d422faedea93147c76a1edc6b388415af5fbcf6a385dd47360404f08849`.

Browser regression spec: `apps/web/e2e/auth-refresh-tabs.spec.ts`, SHA256 `f07a72cb166ab0ad513f8feda3a349b8fb97d3a9891e703fc037f6ff82743766`.

## Established defect and verification

The legacy local-token path deduplicated refresh requests only within one JavaScript context. A second same-origin tab could submit the old refresh token after the first request revoked it but before the winner installed its replacement. The loser401 could clear shared browser storage; the winner then correctly rejected its response as belonging to an invalidated session, leaving both tabs signed out.

The browser fixture holds the first successful refresh response after modeled server revocation, starts and hydrates a second tab, permits its current HTTP responses to settle, then releases the winner. All API/provider responses use synthetic fixtures. It also exercises explicit logout and account replacement while renewal is pending.

- Before runtime correction: **1 failed,2 passed**, with the shared-rotation case visibly on Log in instead of Services. Log: `browser-tabs-before.log`.
- After runtime correction: **3 passed**,9.4s. The shared-rotation case performs only one refresh request, both tabs retain the rotated pair, and pending renewal does not overwrite logout or account replacement. Log: `browser-tabs-after.log`.
- Existing server-side auth/split-session subset: **23 passed,7 skipped**. Real Express/JWT/bcrypt, mocked storage/email. Command: `npx vitest run apps/api/src/routes/platform-session.routes.test.ts apps/api/src/routes/auth.routes.e2e.test.ts --testNamePattern 'split platform session|auth E2E'`. This was not a new server regression or a production test.

Browser command: `PLAYWRIGHT_BASE_URL=http://127.0.0.1:4317 PLAYWRIGHT_SKIP_WEB_SERVER=1 npm exec --workspace=@nexaflow/web -- playwright test e2e/auth-refresh-tabs.spec.ts --project=chromium --workers=1`. One shared local server/cache was reused; no dependency installation.

## Expiry and split-origin trace

- Access JWTs expire after **15 minutes** (`auth.service.ts`). This is access-token renewal, not an idle-session timeout.
- Legacy refresh tokens expire after **7 days** and rotate through `/auth/refresh`. Custom Agent/Team Lead role sessionHours may intentionally end this path earlier; its sign-in start is carried across refreshes.
- Canonical split-origin browser sessions have a hard **24-hour** maximum, bounded by the remaining underlying refresh expiry. Cookie maxAge and Redis EX receive the same computed duration. `/platform-session/access` mints an access JWT without rotating the bound refresh or sliding/shortening that deadline.
- The canonical cookie is host-only at the configured API host: `__Host-nexadly-session`, Secure, HttpOnly, SameSite=Strict, path=/, no Domain. Allowed sibling login/workspace/Inbox/partner origins use credentialed API calls. Signup is public-only and not a platform-session origin.
- API reads still validate active user/tenant state, auth-session version and the stored refresh binding. Logout/re-login or revocation of that exact binding intentionally invalidates the old session.

## Delta review

The default-exclusive Web Lock is scoped to the browser origin and configured API base. It remains held until the winning rotated pair is saved. A waiter rechecks the captured session and exact token pair after lock acquisition, reusing a same-account replacement instead of sending a revoked refresh. The same15-second AbortSignal bounds queue wait and network access.

Existing in-tab sharing, temporary-failure handling, identity/generation checks and account-replacement/logout guards remain in place. The canonical cookie branch, API revocation logic, session lifetimes, authorization, tenant boundaries and provider behavior are unchanged. No new auth/permission cache or weaker lifetime was introduced. No actionable blocker found in the reviewed delta.

## Limits

Browsers without the Web Locks API retain the previous fallback path and are not covered by the new cross-tab serialization guarantee. Chromium behavior is verified; Safari and production browser acceptance remain release checks. The canonical split-cookie path does not rotate refresh tokens, so this local-token defect is **not established as the cause of the reported production canonical-domain logout**. No claim of production resolution or full security audit is made.

The existing auth-recovery browser suite and final type checks are being run by the implementation owner; they are not represented here as independently rerun results. Any runtime hash drift requires review of that delta.

## PR REVIEW SUMMARY
**What changed:** Origin-wide coordination around legacy browser refresh rotation.
**Why:** A losing concurrent refresh could sign both tabs out before the winner saved its replacement.
**Risk level:** MEDIUM
**Security notes:** Revocation, actor/session replacement checks and expiry remain authoritative.
**Performance notes:** One refresh per origin/API base while shared lock is held; bounded15-second queue/network wait.
**Tests added:** Three isolated two-tab browser cases; baseline failure and corrected pass recorded.
**Migration required:** no
**Rollback plan:** Restore the exact pre-edit api.ts snapshot; this reintroduces the established race.
**Docs to update:** Owner validation/handoff with Web Locks and production-attribution limits.
**Version bump:** patch
