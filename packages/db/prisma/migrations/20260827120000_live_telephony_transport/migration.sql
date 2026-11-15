ALTER TYPE "CallStatus" ADD VALUE IF NOT EXISTS 'QUEUED' BEFORE 'COMPLETED';
ALTER TYPE "CallStatus" ADD VALUE IF NOT EXISTS 'RINGING' BEFORE 'COMPLETED';
ALTER TYPE "CallStatus" ADD VALUE IF NOT EXISTS 'IN_PROGRESS' BEFORE 'COMPLETED';
ALTER TYPE "CallStatus" ADD VALUE IF NOT EXISTS 'CANCELLED' AFTER 'VOICEMAIL';

ALTER TABLE "CallLog"
  ADD COLUMN "provider" TEXT,
  ADD COLUMN "providerCallId" TEXT,
  ADD COLUMN "idempotencyKey" TEXT,
  ADD COLUMN "providerError" TEXT,
  ADD COLUMN "lastProviderEventAt" TIMESTAMP(3),
  ADD COLUMN "endedAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "CallLog_providerCallId_key" ON "CallLog"("providerCallId");
CREATE UNIQUE INDEX "CallLog_tenantId_idempotencyKey_key"
  ON "CallLog"("tenantId", "idempotencyKey");
CREATE INDEX "CallLog_tenantId_status_createdAt_idx"
  ON "CallLog"("tenantId", "status", "createdAt");
