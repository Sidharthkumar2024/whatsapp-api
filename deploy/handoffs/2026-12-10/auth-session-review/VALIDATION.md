# Auth session review

## Repeated logout defect reproduced and fixed

The legacy/white-label/local-origin refresh path shared a pending refresh only within one tab. Two same-origin tabs could submit the same rotating refresh. If the losing401 arrived before the winner200 installed its replacement pair, the losing auth gate cleared shared storage; the winner then correctly refused to resurrect the cleared session.

The isolated browser reproduction failed before the patch:1 failed/2 passed, with the winner unexpectedly on Login. After the patch all3 pass, including deliberate logout and account-replacement safeguards.69 focused auth unit/recovery tests and web TypeScript pass.

Only apps/web/src/lib/api.ts changes at runtime. A browser-owned exclusive Web Lock coordinates local refresh across tabs for the same origin/API. The callback checks the originating session again after acquiring the lock and uses a newer same-account pair when another tab already renewed it. The rotated pair is saved before releasing the lock. Existing per-tab dedupe, identity/revocation checks, temporary-error recovery and15s request bound remain; the same15s signal covers waiting plus network. Browsers without Web Locks retain the existing fallback behavior; this is not universal cross-tab protection there.

## Canonical split-domain session trace

- Login on login.nexadly.com establishes a host-only API cookie through POST /api/v1/auth/platform-session/establish. It is __Host-nexadly-session, Secure, HttpOnly, SameSite=Strict, path=/ and has no Domain attribute. Sibling HTTPS nexadly.com origins are the configured same-site family.
- Canonical WhatsApp/Inbox/Partner origins call the exact api.nexadly.com session endpoint with credentials included. Backend checks configured API hostname and allowlisted Origin. Signup uses its separate sign-in handoff, not the authenticated workspace-cookie endpoint.
- Access JWT lifetime is15min. Canonical cookie and Redis browser-session lifetime is the same hard maximum24h, capped by remaining refresh lifetime. POST /platform-session/access issues a new access JWT without rotating the bound refresh or extending cookie/Redis expiry. Legacy refresh lifetime is7d; custom-role session limits remain enforced in the existing legacy refresh flow.
- Logout, replacement login, disabled user/tenant, password/session-version revocation and a truly expired cookie still reject. Temporary network/429/5xx errors preserve credentials and require the existing explicit recovery step. The code has no new idle-extension policy.

The canonical path does not perform the legacy rotation which caused this reproduced bug. No unintended earlier cookie/Redis expiry was established by code review. This patch is NOT proof of why the reported canonical production account logs out or locks. Root must correlate a real failure with renewal/me HTTP status+error code, configured split-origin metadata and browser-cookie presence/expiry, without exposing identity or secret values. Keep expired/revoked sessions rejected.

## Checks and evidence

- unit-before.log:3 new lock expectations fail against original runtime;42 pre-existing refresh cases pass.
- unit-after.log:69/69 across api.test.ts, apiRefresh.test.ts and apiAuthRecovery.test.ts.
- browser-tabs-before.log and browser-tabs-after.log: real two-tab synthetic fixture,1 failed/2 passed before;3/3 after. All provider/API traffic mocked.
- web-types.log: passed.
- Existing auth-recovery browser suite: all12 cases pass on the production build, including both canonical denial/navigation cases. The earlier dev run had10 pass and2 unhydrated canonical proxy fixtures; production-mode rerun resolves that harness limit. With the3 two-tab cases, browser-production.log records15/15 passing cases.
- Full web production build: passed with the existing default.next cache, after stopping the one shared dev server. Build ID: 35HG1k5SX87S1qcYbKubx. Production-mode Next server was used locally for the15-case browser run; no production deployment occurred.
- independent-review.md: independent source review and browser regression approval for exact runtime hash.

## Artifacts and release boundary

Exact before snapshots, before/after SHA256 in selected-files.json, source.patch including tests and runtime.patch containing one runtime file are adjacent. api.ts before SHA8ed76d422faedea93147c76a1edc6b388415af5fbcf6a385dd47360404f08849 matches production snapshot76891c3cf2359679c8bb612d543284f7507f9c25. Approved after SHA0f9062c4acab94bf6c67033084edea62f753c1216e5891435f30c16473d16012.

The8 frozen combined-release runtime files were not edited. No server/runtime API change, cookie-scope/lifetime weakening, real login/provider action, push or deployment. Independent code review additionally noted that custom-role sessionHours enforcement differs between legacy refresh and canonical session/access; this does not explain early logout and remains a separate policy-parity follow-up. Root controls rollout and production acceptance.
