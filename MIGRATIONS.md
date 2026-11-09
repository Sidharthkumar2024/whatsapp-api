# Migrations

Prisma schema lives at `packages/db/prisma/schema.prisma`. The VPS release
runner uses `packages/db/prisma/production-migrations` as its migration history.
It starts with a generated empty-database baseline, followed by the existing
triggers, check constraints and partial index that Prisma cannot model.
`packages/db/prisma/migrations` is the historical incremental reference.

For VPS releases, add a new reviewed migration after the production baseline
when the schema changes. Keep previously applied SQL intact. The release
runner uses `prisma migrate deploy` and then compares the deployed schema
with the checked-in datamodel. Rehearse both a fresh deploy and an upgrade on
a disposable database for each schema release.

An existing database from the historical `db push` workflow needs a separate
adoption step. Back it up, compare its schema and database guards to the
production history, and record only the migrations it already satisfies.
Review and apply any remaining changes before serving production traffic.
[Prisma baselining guide](https://www.prisma.io/docs/orm/prisma-migrate/workflows/baselining)

Migration rules:

- Development may use schema validation and generated clients, but production deploys must use Prisma migrations.
- Do not edit generated SQL by hand unless a migration explicitly requires a reviewed manual step.
- Any schema change that affects tenant-owned data must preserve tenant isolation indexes and cascade behavior.
- Any change touching wallet, compliance, provider credentials, auth, or audit data must include a migration note in the implementation handoff.
