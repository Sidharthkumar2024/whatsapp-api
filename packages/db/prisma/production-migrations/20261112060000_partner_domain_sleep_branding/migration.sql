-- Additive: partner domain sleep rule and extra partner branding fields.
ALTER TABLE "PartnerTier" ADD COLUMN IF NOT EXISTS "requiresLivePaidCustomer" BOOLEAN NOT NULL DEFAULT false;
UPDATE "PartnerTier" SET "requiresLivePaidCustomer" = true WHERE "code" IN ('FREE_WHITE_LABEL', 'WHITE_LABEL_2_YEAR');

ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "noLivePaidSince" TIMESTAMP(3);
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "domainSleepWarnedAt" TIMESTAMP(3);
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "domainAsleepSince" TIMESTAMP(3);

ALTER TABLE "Branding" ADD COLUMN IF NOT EXISTS "logoDarkUrl" TEXT;
ALTER TABLE "Branding" ADD COLUMN IF NOT EXISTS "brandName" TEXT;
ALTER TABLE "Branding" ADD COLUMN IF NOT EXISTS "loginTitle" TEXT;
ALTER TABLE "Branding" ADD COLUMN IF NOT EXISTS "loginSubtitle" TEXT;
ALTER TABLE "Branding" ADD COLUMN IF NOT EXISTS "supportEmail" TEXT;
ALTER TABLE "Branding" ADD COLUMN IF NOT EXISTS "supportPhone" TEXT;
ALTER TABLE "Branding" ADD COLUMN IF NOT EXISTS "supportWhatsapp" TEXT;
ALTER TABLE "Branding" ADD COLUMN IF NOT EXISTS "termsUrl" TEXT;
ALTER TABLE "Branding" ADD COLUMN IF NOT EXISTS "privacyUrl" TEXT;
