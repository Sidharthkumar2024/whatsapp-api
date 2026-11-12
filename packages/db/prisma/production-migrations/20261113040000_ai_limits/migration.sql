-- Additive: monthly AI spending limit and per-chat AI reply limit (ADR-077).
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "aiMonthlyCapCents" INTEGER;
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "aiChatReplyCap" INTEGER;
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "aiCapAlertedMonth" TEXT;
CREATE INDEX IF NOT EXISTS "AiUsage_tenantId_createdAt_idx" ON "AiUsage"("tenantId", "createdAt");
