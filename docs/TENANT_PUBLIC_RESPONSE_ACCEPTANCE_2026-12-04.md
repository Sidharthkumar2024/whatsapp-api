# Super Admin tenant response minimization — 4 December 2026

Tenant list, detail, create and update previously returned complete Prisma Tenant records; create also returned the created User including its password hash. Detail nested complete subscription/plan records. This patch replaces those response boundaries with static Prisma projections and separate explicit DTO constructors in `apps/api/src/lib/tenantPublic.ts`. New database columns cannot automatically become response properties, even if an adapter returns additional fields.

The list retains directory identity/status/domain/partner summary, timestamps, explicit user/contact/campaign counts and existing scope/pagination. Detail retains the branding and editable limits required by TenantDetail, explicit counts including conversations, scope classification and subscription status/dates. Nested plan presentation is limited to id/name/displayName/description/priceInPaisa/billingCycle; payment-provider subscription IDs and internal policy are omitted. Create preserves `{ tenant, admin }`; the admin contains only identity/name/email/role/status/tenant/verification/timestamps. Update returns the same public management projection. Responses use private, no-store caching.

Duplicate-email/domain and existing update/delete lookups select only the identifiers/status/type needed by the existing logic. Mutation data, hashing, audit calls, customer-scope predicates, soft-delete behavior, authentication, platform subroles and the nested WhatsApp-connection router remain unchanged. Dedicated WhatsApp configuration continues through its existing separately guarded route.

Verification:

```sh
./node_modules/.bin/vitest run apps/api/src/routes/tenants.public-response.routes.test.ts apps/api/src/routes/customer-whatsapp-connection.routes.test.ts --maxWorkers=1 --minWorkers=1
cd apps/api
ESLINT_USE_FLAT_CONFIG=false ../../node_modules/.bin/eslint src/routes/tenants.routes.ts src/routes/tenants.public-response.routes.test.ts src/lib/tenantPublic.ts
```

**26/26 passed**: 20 new HTTP-fixture cases and six unchanged connection-route regressions. List/detail/create/update receive deliberately overbroad synthetic records with provider-token, SMTP, password/TOTP/OTP, nested subscription/plan and future-column canaries; all are excluded. Tests preserve directory filters/pagination, branding/limits/plan rendering, white-label classification, creation hashing/audits and update handling. Anonymous, wrong base roles and non-mutating platform roles are rejected before database/hash/audit work. All five platform roles retain redacted reads. Scoped lint exits zero; only the existing legacy-config deprecation notice remains. Whitespace checks pass.

The guarded PostgreSQL customer-scope integration suite was reviewed but not executed: it requires its isolated commerce database on port 55432. This task used no database, real credentials, live API/provider writes, schema change, compiler, server restart or deployment. Root owns fresh API type validation, compiled runtime and normal Admin UI acceptance; test counts do not establish the complete 43-screen audit.
