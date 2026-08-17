-- Additive platform configuration for the centrally managed WhatsApp
-- "Ask for Reviews" sender. No customer or message rows are rewritten.
ALTER TABLE "PlatformSetting"
  ADD COLUMN "metaWebhookVerifyTokenCiphertext" TEXT,
  ADD COLUMN "reviewRequestEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "reviewWabaId" TEXT,
  ADD COLUMN "reviewWabaPhoneNumberId" TEXT,
  ADD COLUMN "reviewWabaAccessTokenCiphertext" TEXT,
  ADD COLUMN "reviewTemplateIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

ALTER TYPE "CampaignType" ADD VALUE IF NOT EXISTS 'REVIEW_REQUEST';

-- Existing plaintext webhook tokens are migrated in application code on the
-- next admin save. They remain readable as a backward-compatible fallback;
-- all new writes are encrypted and clear the legacy column.

CREATE INDEX "Campaign_tenantId_type_createdAt_idx"
  ON "Campaign"("tenantId", "type", "createdAt");
CREATE INDEX "Campaign_type_createdAt_idx"
  ON "Campaign"("type", "createdAt");

-- Meta-confirmed non-WhatsApp/unreachable recipients are retained for audit
-- and opt-out history, but suppressed from future WhatsApp audiences.
ALTER TABLE "Contact"
  ADD COLUMN "whatsappReachable" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "whatsappUnreachableAt" TIMESTAMP(3),
  ADD COLUMN "whatsappUnreachableReason" TEXT;

CREATE INDEX "Contact_tenantId_whatsappReachable_idx"
  ON "Contact"("tenantId", "whatsappReachable");

-- Purpose-specific consent + idempotent link from a completed appointment to
-- its automatically queued review-request campaign.
ALTER TABLE "Appointment"
  ADD COLUMN "reviewRequestOptInAt" TIMESTAMP(3),
  ADD COLUMN "reviewRequestOptInSource" TEXT,
  ADD COLUMN "reviewRequestCampaignId" TEXT;

CREATE UNIQUE INDEX "Appointment_reviewRequestCampaignId_key"
  ON "Appointment"("reviewRequestCampaignId");
CREATE INDEX "Appointment_reviewRequestOptInAt_idx"
  ON "Appointment"("reviewRequestOptInAt");
ALTER TABLE "Appointment"
  ADD CONSTRAINT "Appointment_reviewRequestCampaignId_fkey"
  FOREIGN KEY ("reviewRequestCampaignId") REFERENCES "Campaign"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
