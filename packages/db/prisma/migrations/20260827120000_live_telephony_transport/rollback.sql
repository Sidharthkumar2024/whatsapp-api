DROP INDEX IF EXISTS "CallLog_tenantId_status_createdAt_idx";
DROP INDEX IF EXISTS "CallLog_tenantId_idempotencyKey_key";
DROP INDEX IF EXISTS "CallLog_providerCallId_key";

ALTER TABLE "CallLog"
  DROP COLUMN IF EXISTS "endedAt",
  DROP COLUMN IF EXISTS "lastProviderEventAt",
  DROP COLUMN IF EXISTS "providerError",
  DROP COLUMN IF EXISTS "idempotencyKey",
  DROP COLUMN IF EXISTS "providerCallId",
  DROP COLUMN IF EXISTS "provider";

UPDATE "CallLog" SET "status" = 'FAILED' WHERE "status" IN ('QUEUED', 'RINGING', 'IN_PROGRESS', 'CANCELLED');
ALTER TYPE "CallStatus" RENAME TO "CallStatus_with_live_transport";
CREATE TYPE "CallStatus" AS ENUM ('COMPLETED', 'MISSED', 'FAILED', 'BUSY', 'NO_ANSWER', 'VOICEMAIL');
ALTER TABLE "CallLog"
  ALTER COLUMN "status" DROP DEFAULT,
  ALTER COLUMN "status" TYPE "CallStatus" USING ("status"::text::"CallStatus"),
  ALTER COLUMN "status" SET DEFAULT 'COMPLETED';
DROP TYPE "CallStatus_with_live_transport";
