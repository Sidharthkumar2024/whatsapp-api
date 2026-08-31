DROP TABLE IF EXISTS "IntegrationObjectLink";
DROP TABLE IF EXISTS "IntegrationSyncRun";
DROP TABLE IF EXISTS "IntegrationOAuthState";
DROP TYPE IF EXISTS "IntegrationSyncRunStatus";
ALTER TABLE "Integration"
  DROP COLUMN IF EXISTS "consecutiveFailures",
  DROP COLUMN IF EXISTS "nextSyncAt",
  DROP COLUMN IF EXISTS "lastAuthenticatedAt",
  DROP COLUMN IF EXISTS "tokenExpiresAt",
  DROP COLUMN IF EXISTS "syncMode",
  DROP COLUMN IF EXISTS "authMethod";
