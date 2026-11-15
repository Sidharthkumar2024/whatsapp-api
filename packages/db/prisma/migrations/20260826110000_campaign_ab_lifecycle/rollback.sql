ALTER TABLE "Campaign"
  DROP CONSTRAINT IF EXISTS "Campaign_abAllocationPercent_check";

DROP INDEX IF EXISTS "Campaign_tenantId_abTestGroupId_idx";

ALTER TABLE "Campaign"
  DROP COLUMN IF EXISTS "abWinnerSelectedAt",
  DROP COLUMN IF EXISTS "abWinnerMetric",
  DROP COLUMN IF EXISTS "abWinner",
  DROP COLUMN IF EXISTS "abAllocationPercent",
  DROP COLUMN IF EXISTS "abTestGroupId";
