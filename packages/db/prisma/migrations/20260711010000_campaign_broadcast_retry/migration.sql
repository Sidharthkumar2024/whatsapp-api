-- Broadcast auto-retry: failed recipients are re-sent once after nextRetryAt.
-- Additive columns + index; no existing data touched.
ALTER TABLE "Campaign" ADD COLUMN "failedCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Campaign" ADD COLUMN "retryCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Campaign" ADD COLUMN "nextRetryAt" TIMESTAMP(3);

CREATE INDEX "Campaign_nextRetryAt_idx" ON "Campaign"("nextRetryAt");
