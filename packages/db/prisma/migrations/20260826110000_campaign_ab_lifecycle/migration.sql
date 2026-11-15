ALTER TABLE "Campaign"
  ADD COLUMN "abTestGroupId" TEXT,
  ADD COLUMN "abAllocationPercent" INTEGER,
  ADD COLUMN "abWinner" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "abWinnerMetric" TEXT,
  ADD COLUMN "abWinnerSelectedAt" TIMESTAMP(3);

CREATE INDEX "Campaign_tenantId_abTestGroupId_idx"
  ON "Campaign"("tenantId", "abTestGroupId");

ALTER TABLE "Campaign"
  ADD CONSTRAINT "Campaign_abAllocationPercent_check"
  CHECK (
    "abAllocationPercent" IS NULL OR
    ("abAllocationPercent" >= 1 AND "abAllocationPercent" <= 99)
  );
