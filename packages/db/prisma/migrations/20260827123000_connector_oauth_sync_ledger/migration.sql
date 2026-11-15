ALTER TABLE "Integration"
  ADD COLUMN "authMethod" TEXT NOT NULL DEFAULT 'MANUAL',
  ADD COLUMN "syncMode" TEXT NOT NULL DEFAULT 'IMPORT',
  ADD COLUMN "tokenExpiresAt" TIMESTAMP(3),
  ADD COLUMN "lastAuthenticatedAt" TIMESTAMP(3),
  ADD COLUMN "nextSyncAt" TIMESTAMP(3),
  ADD COLUMN "consecutiveFailures" INTEGER NOT NULL DEFAULT 0;

CREATE TYPE "IntegrationSyncRunStatus" AS ENUM ('RUNNING', 'SUCCEEDED', 'PARTIAL', 'FAILED');

CREATE TABLE "IntegrationOAuthState" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "provider" "IntegrationProvider" NOT NULL,
  "stateHash" TEXT NOT NULL,
  "codeVerifierEncrypted" TEXT,
  "metadata" JSONB NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "consumedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "IntegrationOAuthState_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "IntegrationSyncRun" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "integrationId" TEXT NOT NULL,
  "direction" TEXT NOT NULL,
  "status" "IntegrationSyncRunStatus" NOT NULL DEFAULT 'RUNNING',
  "summary" JSONB,
  "error" TEXT,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),
  CONSTRAINT "IntegrationSyncRun_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "IntegrationObjectLink" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "integrationId" TEXT NOT NULL,
  "objectType" TEXT NOT NULL,
  "localId" TEXT NOT NULL,
  "remoteId" TEXT NOT NULL,
  "remoteUpdatedAt" TIMESTAMP(3),
  "contentHash" TEXT,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "IntegrationObjectLink_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "IntegrationOAuthState_stateHash_key" ON "IntegrationOAuthState"("stateHash");
CREATE INDEX "IntegrationOAuthState_tenantId_provider_createdAt_idx" ON "IntegrationOAuthState"("tenantId", "provider", "createdAt");
CREATE INDEX "IntegrationOAuthState_expiresAt_consumedAt_idx" ON "IntegrationOAuthState"("expiresAt", "consumedAt");
CREATE INDEX "IntegrationSyncRun_tenantId_startedAt_idx" ON "IntegrationSyncRun"("tenantId", "startedAt");
CREATE INDEX "IntegrationSyncRun_integrationId_startedAt_idx" ON "IntegrationSyncRun"("integrationId", "startedAt");
CREATE INDEX "IntegrationSyncRun_status_startedAt_idx" ON "IntegrationSyncRun"("status", "startedAt");
CREATE UNIQUE INDEX "IntegrationObjectLink_integrationId_objectType_localId_key" ON "IntegrationObjectLink"("integrationId", "objectType", "localId");
CREATE UNIQUE INDEX "IntegrationObjectLink_integrationId_objectType_remoteId_key" ON "IntegrationObjectLink"("integrationId", "objectType", "remoteId");
CREATE INDEX "IntegrationObjectLink_tenantId_objectType_updatedAt_idx" ON "IntegrationObjectLink"("tenantId", "objectType", "updatedAt");

ALTER TABLE "IntegrationOAuthState" ADD CONSTRAINT "IntegrationOAuthState_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "IntegrationSyncRun" ADD CONSTRAINT "IntegrationSyncRun_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "IntegrationSyncRun" ADD CONSTRAINT "IntegrationSyncRun_integrationId_fkey" FOREIGN KEY ("integrationId") REFERENCES "Integration"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "IntegrationObjectLink" ADD CONSTRAINT "IntegrationObjectLink_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "IntegrationObjectLink" ADD CONSTRAINT "IntegrationObjectLink_integrationId_fkey" FOREIGN KEY ("integrationId") REFERENCES "Integration"("id") ON DELETE CASCADE ON UPDATE CASCADE;
