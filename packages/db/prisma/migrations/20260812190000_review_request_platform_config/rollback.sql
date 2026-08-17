-- Application rollback for 20260812190000_review_request_platform_config.
-- Run only after rolling back the application version that reads these fields.
-- PostgreSQL enum values cannot be removed safely while dependent rows or
-- defaults may exist, so REVIEW_REQUEST intentionally remains as an unused
-- additive enum value after rollback.
DROP INDEX IF EXISTS "Campaign_type_createdAt_idx";
DROP INDEX IF EXISTS "Campaign_tenantId_type_createdAt_idx";
DROP INDEX IF EXISTS "Contact_tenantId_whatsappReachable_idx";

ALTER TABLE "PlatformSetting"
  DROP COLUMN IF EXISTS "reviewTemplateIds",
  DROP COLUMN IF EXISTS "reviewWabaAccessTokenCiphertext",
  DROP COLUMN IF EXISTS "reviewWabaPhoneNumberId",
  DROP COLUMN IF EXISTS "reviewWabaId",
  DROP COLUMN IF EXISTS "reviewRequestEnabled",
  DROP COLUMN IF EXISTS "metaWebhookVerifyTokenCiphertext";

ALTER TABLE "Contact"
  DROP COLUMN IF EXISTS "whatsappUnreachableReason",
  DROP COLUMN IF EXISTS "whatsappUnreachableAt",
  DROP COLUMN IF EXISTS "whatsappReachable";

ALTER TABLE "Appointment"
  DROP CONSTRAINT IF EXISTS "Appointment_reviewRequestCampaignId_fkey";
DROP INDEX IF EXISTS "Appointment_reviewRequestCampaignId_key";
DROP INDEX IF EXISTS "Appointment_reviewRequestOptInAt_idx";
ALTER TABLE "Appointment"
  DROP COLUMN IF EXISTS "reviewRequestCampaignId",
  DROP COLUMN IF EXISTS "reviewRequestOptInSource",
  DROP COLUMN IF EXISTS "reviewRequestOptInAt";
