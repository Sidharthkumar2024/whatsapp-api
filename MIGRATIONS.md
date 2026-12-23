# Migrations

## 5 December 2026 YouTube live-chat addition

`20261205010000_youtube_live_chat` creates separate per-workspace live-room
settings and durable reply receipts. Both tracks contain identical generated
SQL: two tables, composite tenant/settings foreign key, unique account/message
receipts and scheduling/claim indexes. It changes no existing table or grant.
Settings start disabled and no message/connection is provisioned by migration.
Full production-history fresh and previous-release upgrade rehearsals passed
with zero Prisma drift, preserved seeded legacy records and empty new tables;
both disposable databases were removed. See
[rehearsal receipt](outputs/marketing-chatbot-refresh-2026-12-05/release-history-check.json).
Production application remains separate. Rollback disables the live-chat flag
and settings/stops the worker while retaining additive tables and history.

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

## 4 December 2026 channel automation additions

`20261204020000_social_comment_automation` adds explicit Social account OAuth
grant metadata and tenant-bound YouTube settings, rules and durable receipts.
Existing accounts start with empty comment grants and no enabled automation.
`20261204030000_telegram_bot_pipeline` adds the Telegram conversation enum and
separate encrypted bot connections, update receipts, observed destinations and
outbound work. It creates no connection, credential, grant or queued message.
Both generated SQL files are identical in the historical and production
migration directories. Previously applied SQL is unchanged.

The complete production history passed a fresh local disposable deployment and
an upgrade from its preceding release with seeded legacy records. Both ended
with no Prisma schema drift; the upgrade preserved its contact, WhatsApp thread
and message, and new automation tables remained empty. Both databases were
removed. See [the rehearsal receipt](outputs/dec4-current-ui-backend/release-history-check.json).
The local preview's additive upgrade also preserved its existing records.
These are local migration checks, with no production deployment or provider
effects. A production rollback disables the new entrypoints/flags and retains
the additive tables and history rather than dropping customer data.
