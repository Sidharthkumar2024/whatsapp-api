-- Additive: customer refer-and-earn (ADR-080).
ALTER TYPE "WalletTransactionType" ADD VALUE IF NOT EXISTS 'REFERRAL_PAYOUT';

ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "referredByCustomerId" TEXT;
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "referredByCustomerAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "CustomerReferralCommission" (
    "id" TEXT NOT NULL,
    "referrerTenantId" TEXT NOT NULL,
    "referredTenantId" TEXT NOT NULL,
    "sourceType" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "commissionPercent" DOUBLE PRECISION NOT NULL,
    "commissionAmount" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACCRUED',
    "payoutMethod" TEXT,
    "payoutRef" TEXT,
    "walletTransactionId" TEXT,
    "paidAt" TIMESTAMP(3),
    "voidReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CustomerReferralCommission_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "CustomerReferralCommission_sourceType_sourceId_key" ON "CustomerReferralCommission"("sourceType", "sourceId");
CREATE INDEX IF NOT EXISTS "CustomerReferralCommission_referrerTenantId_status_idx" ON "CustomerReferralCommission"("referrerTenantId", "status");
CREATE INDEX IF NOT EXISTS "CustomerReferralCommission_referredTenantId_idx" ON "CustomerReferralCommission"("referredTenantId");
CREATE INDEX IF NOT EXISTS "Tenant_referredByCustomerId_idx" ON "Tenant"("referredByCustomerId");
