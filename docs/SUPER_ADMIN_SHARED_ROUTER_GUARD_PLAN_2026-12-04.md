# Super Admin shared-router guard plan — 4 December 2026

**Implementation frozen after UI acceptance.** The owning agent implemented this plan in the existing policy/helper and three routers; its reported validation is **293/293 focused cases across nine files**, including 176 new canonical-prefix router cases and 22 policy checks. Independent read-only review found no new blocker. Root owns fresh types/runtime acceptance; no actual secret/provider/DNS action was used. The design below records the agreed scope. Tenant response serialization is a separate slice recorded in [its acceptance note](TENANT_PUBLIC_RESPONSE_ACCEPTANCE_2026-12-04.md).

## Existing boundary and proposed change

The three routers authenticate and check base/custom permissions. They do not call the platform method/path policy. Their service contexts derive PLATFORM scope from `SUPER_ADMIN`, without receiving the operator subrole. Consequently a platform AUDITOR, FINANCE or SUPPORT actor retaining the base permission can reach handlers that the existing platform capability matrix reserves for operations.

Add a small exported middleware, `requirePlatformRequestPolicy`, to [rbac.ts](../apps/api/src/middleware/rbac.ts). It will require the authenticated actor fields, apply the **existing** `platformRoleCanAccessRequest(platformRole, method, baseUrl + path)` only to SUPER_ADMIN, and pass non-platform actors to the unchanged downstream guards. A denied platform actor receives the existing platform-action 403 message before parsing the handler body or invoking its services. There is no new permission engine, permission cache, role list or tenant-scope override. Existing `requireRole` behavior need not be refactored for this change.

Mount it immediately after `requireAuth`, before `requirePermission`, in these exact shared routers:

- `apps/api/src/routes/ai-providers.routes.ts` — `/api/v1/ai-providers`.
- `apps/api/src/routes/secret-vault.routes.ts` — `/api/v1/secret-vault`.
- `apps/api/src/routes/domains.routes.ts` — `/api/v1/domains`; retain the subsequent partner branding and first-term guards.

Add one explicit sensitive-action exception in the **existing classifier**, before the broad operations-path rule: POST `/api/v1/secret-vault/:id/reveal`, with optional trailing slash, returns the existing owner-only `null` classification. This prevents OPERATIONS from obtaining platform plaintext while permitting that role to manage the existing encrypted configuration workflows. The exception governs platform callers only; existing CUSTOMER/PARTNER secret ownership and permissions remain intact. The legacy null/undefined platform subrole remains OWNER, as it does throughout the current policy.

## Method and role contract

| Request | OWNER / legacy null | OPERATIONS | FINANCE / SUPPORT / AUDITOR | Existing non-platform behavior |
| --- | --- | --- | --- | --- |
| Authenticated GET/HEAD/OPTIONS on redacted provider, vault or domain records/options/activity | READ allowed, subject to base/custom permission | Same | Same | Preserve base/custom permission, partner capability, paid-term and service ownership checks. |
| Provider POST root, `/chat`, `/models`, `/:id/test`, `/:id/set-default`; PATCH/DELETE `/:id` | Allowed by platform policy | Allowed by existing OPS policy | 403 before service/provider/usage/audit work | Customer/partner provider contexts and support-session module-write restrictions remain unchanged. |
| Vault POST root, `/:id/rotate`, `/:id/test`; PATCH/DELETE `/:id` | Allowed by platform policy | Allowed by existing OPS policy | 403 before lookup/decryption/write/test/audit | Existing customer/partner own-secret contexts and reserved-secret restrictions remain unchanged. |
| Vault POST `/:id/reveal` | Allowed by platform policy; handler still checks ownership and audits | **403** | **403** | Customer/partner reveal continues to require its existing permission, own scope and audit. No platform exception leaks into tenant roles. |
| Domain create/check/infrastructure save/test/remediation and PATCH/DELETE actions | Allowed by platform policy | Allowed by existing OPS policy | 403 before database/DNS/infrastructure action | Partner branding capability, first-term requirement, parent/customer ownership and managed-hostname restrictions remain unchanged. Business/Agent callers receive their existing base-permission denial. |

READ permission here means only the current redacted response contract; it does not grant reveal. An unknown non-null platform subrole fails the existing matrix even for GET. An actor whose custom role removes the router permission still receives 403 on reads and writes after the additive platform check. Anonymous requests keep the existing 401. No platform capability is inferred from a tenant ID or a requested body role.

## Exact planned files

Product changes: `apps/api/src/middleware/rbac.ts` and the three route files above. No index wiring, Prisma changes, frontend edits, live settings changes or service-context rewrites are required.

Focused verification additions:

- Extend `apps/api/src/middleware/platformCapabilities.test.ts` for the owner-only reveal exception, shared-router OPS/read matrix, unknown subrole, trailing slash and new middleware's non-platform pass-through/missing actor behavior.
- Add `apps/api/src/routes/platform-shared-router-guards.routes.test.ts`, mounting the **real three routers at their canonical `/api/v1` prefixes** with a test-only authenticated actor fixture and fully stubbed provider/vault/domain/database side effects. Do not mock `requirePermission`, the platform policy or partner capability guard. The first-term dependency may use an owned paid/unpaid partner fixture; its production guard remains real.
- Retain and run existing `ai-providers.routes.test.ts`, `secretVault.service.test.ts`, `aiProviderHub.service.test.ts`, `partnerFirstTerm.test.ts` and relevant existing domain/white-label boundary tests as regressions. Service tests prove only their named scope/redaction behavior; they do not substitute for the new route-level denial checks.

## Meaningful assertions

1. For FINANCE, SUPPORT and AUDITOR, representative and parameterized POST/PATCH/DELETE requests in all three routers return 403; **no protected service, Prisma mutation, provider/DNS test, usage ledger or audit success call occurs**. Invalid payloads must also deny before body validation.
2. OPERATIONS can read and reach the stubbed ordinary OPS actions, but cannot reveal platform plaintext. OWNER and legacy-null OWNER reach the corresponding valid stubbed actions. Owner reveal returns only a dummy fixture value and records the normal audit; never request or decrypt an actual credential.
3. Every known platform subrole can load the existing redacted GET results when it retains the base permission. Fixture responses contain no actual encrypted/plain credential values. AGENT/TEAM_LEAD or an explicitly trimmed custom permission remains denied by the existing base/custom guard; invalid platform subroles fail closed.
4. Customer and partner AI/vault actions keep their CUSTOMER/PARTNER service contexts, cannot select PLATFORM through body/query fields, and retain cross-owner 404 behavior in the existing service tests. Customer provider module writes remain blocked during support/impersonation as before.
5. Partner domain branding and paid-term restrictions remain effective; allowed owners operate only on their own/owned child tenant. Lower partner capability, unpaid term and foreign customer/domain fixtures remain denied before side effects. The new platform wrapper does not bypass those guards.
6. Tests make no provider/network calls beyond their local fixture HTTP server, consume no live secret, change no preview data and alter no rate limit. Existing auth refresh/session/role resolution stays outside this patch.

After authorization: implement, run the bounded focused tests and scoped lint/type validation agreed with root, freeze source and report exact counts. Root owns any combined build, runtime restart and later normal-login UI verification. A passed guard suite will establish these authorization paths, not completion of the 43-screen Super Admin audit or live-provider acceptance.
