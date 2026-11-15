-- Additive: partner referral links and tier fee paid-until date.
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "partnerTierPaidUntil" TIMESTAMP(3);
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "referralCode" TEXT;
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "referredByPartnerId" TEXT;
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "referredAt" TIMESTAMP(3);
CREATE UNIQUE INDEX IF NOT EXISTS "Tenant_referralCode_key" ON "Tenant"("referralCode");
DO $$ BEGIN
  ALTER TABLE "Tenant" ADD CONSTRAINT "Tenant_referredByPartnerId_fkey" FOREIGN KEY ("referredByPartnerId") REFERENCES "Tenant"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE INDEX IF NOT EXISTS "Tenant_referredByPartnerId_idx" ON "Tenant"("referredByPartnerId");
ALTER TYPE "WalletTransactionType" ADD VALUE IF NOT EXISTS 'PARTNER_TIER_FEE';
