CREATE TYPE "PlatformOperationType" AS ENUM ('BACKUP', 'RESTORE', 'DR_DRILL', 'DEPLOY');
CREATE TYPE "PlatformOperationMode" AS ENUM ('DRY_RUN', 'LIVE');
CREATE TYPE "PlatformOperationStatus" AS ENUM (
  'PENDING_APPROVAL',
  'APPROVED',
  'DISPATCHING',
  'DISPATCHED',
  'RUNNING',
  'SUCCEEDED',
  'FAILED',
  'CANCELLED'
);

CREATE TABLE "PlatformOperationRun" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "type" "PlatformOperationType" NOT NULL,
  "mode" "PlatformOperationMode" NOT NULL DEFAULT 'DRY_RUN',
  "environment" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "targetVersion" TEXT,
  "backupRef" TEXT,
  "plan" JSONB NOT NULL,
  "result" JSONB,
  "status" "PlatformOperationStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
  "requestedByUserId" TEXT NOT NULL,
  "approvedByUserId" TEXT,
  "approvedAt" TIMESTAMP(3),
  "dispatchedAt" TIMESTAMP(3),
  "externalRunId" TEXT,
  "completedAt" TIMESTAMP(3),
  "error" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "PlatformOperationRun_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PlatformOperationRun_tenantId_idempotencyKey_key"
  ON "PlatformOperationRun"("tenantId", "idempotencyKey");
CREATE INDEX "PlatformOperationRun_tenantId_status_createdAt_idx"
  ON "PlatformOperationRun"("tenantId", "status", "createdAt");
CREATE INDEX "PlatformOperationRun_type_environment_createdAt_idx"
  ON "PlatformOperationRun"("type", "environment", "createdAt");
CREATE INDEX "PlatformOperationRun_externalRunId_idx"
  ON "PlatformOperationRun"("externalRunId");

ALTER TABLE "PlatformOperationRun"
  ADD CONSTRAINT "PlatformOperationRun_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
