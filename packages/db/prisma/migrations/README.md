# Historical migrations

This folder records the older `db push` workflow. For a fresh VPS or an
existing VPS already using the production baseline, follow
[the current migration guide](../../../../MIGRATIONS.md). That workflow uses
the separate `production-migrations` history with `prisma migrate deploy`.

## Why `migrate deploy` does NOT work here

There is **no base / init migration**. The earliest migration in this folder
(`1779274127_add_branding_demo`) already `ALTER`s tables like `Tenant` that no
prior migration creates. So replaying the folder against an **empty** database
fails immediately:

```
$ prisma migrate deploy   # against a fresh DB
Applying migration `1779274127_add_branding_demo`
ERROR: relation "Tenant" does not exist   (P3018 / 42P01)
```

The `*.sql` files here are therefore **incremental references** layered on top of
a `db push`-created schema — not a self-contained, replayable history. Running
`migrate deploy` (or the `migrate:prod` script, or the API container's
entrypoint) is a best-effort no-op-or-warn, never a clean apply.

## How the historical development workflow applied the schema

```bash
# Disposable development databases only
pnpm --filter @nexaflow/db exec prisma db push --schema prisma/schema.prisma
```

`db push` is idempotent for additive changes (new tables/columns — the common
case) and **refuses destructive changes unless you pass `--accept-data-loss`**,
so it is safe to run repeatedly.

## How the original baseline proposal worked

1. Squash to a single baseline that creates everything from empty:
   ```bash
   prisma migrate diff --from-empty \
     --to-schema-datamodel prisma/schema.prisma \
     --script > migrations/0_init/migration.sql
   ```
2. Remove the partial historical migrations in this folder (they double-apply on
   top of `0_init`).
3. On databases that already have the schema (db-push'd prod), mark the baseline
   as applied without running it:
   ```bash
   prisma migrate resolve --applied 0_init
   ```

`migration_lock.toml` (provider = postgresql) is committed so Prisma tooling can
determine the connector for `migrate diff` / `migrate deploy`.
