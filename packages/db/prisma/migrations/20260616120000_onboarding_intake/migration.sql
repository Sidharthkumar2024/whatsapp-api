-- Onboarding intake wizard (reference parity): business profile captured on
-- first login (business name lives in Tenant.name; these are the extras).
ALTER TABLE "Tenant" ADD COLUMN "website" TEXT;
ALTER TABLE "Tenant" ADD COLUMN "industry" TEXT;
ALTER TABLE "Tenant" ADD COLUMN "referralSource" TEXT;
ALTER TABLE "Tenant" ADD COLUMN "businessCountry" TEXT;
ALTER TABLE "Tenant" ADD COLUMN "onboardingProfileAt" TIMESTAMP(3);
