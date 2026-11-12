-- Partner programme tiers, wholesale account charges and partner-sold trials. Additive only.
-- AlterEnum
ALTER TYPE "WalletTransactionType" ADD VALUE 'PARTNER_ACCOUNT_FEE';

-- AlterTable
ALTER TABLE "Plan" ADD COLUMN     "partnerLevel" TEXT;

-- AlterTable
ALTER TABLE "Subscription" ADD COLUMN     "isTrial" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "trialEndsAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "partnerTierId" TEXT,
ADD COLUMN     "partnerTierSince" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "PartnerTier" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "feePaise" INTEGER NOT NULL DEFAULT 0,
    "termMonths" INTEGER NOT NULL DEFAULT 12,
    "whiteLabel" BOOLEAN NOT NULL DEFAULT false,
    "basicPricePaise" INTEGER NOT NULL DEFAULT 0,
    "fullPricePaise" INTEGER NOT NULL DEFAULT 0,
    "freeAccounts" INTEGER NOT NULL DEFAULT 0,
    "maxTrials" INTEGER NOT NULL DEFAULT 10,
    "trialDays" INTEGER NOT NULL DEFAULT 3,
    "referralPercent" INTEGER NOT NULL DEFAULT 0,
    "referralMonths" INTEGER NOT NULL DEFAULT 12,
    "volumeDiscounts" JSONB NOT NULL DEFAULT '[]',
    "conditions" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PartnerTier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartnerAccountCharge" (
    "id" TEXT NOT NULL,
    "partnerTenantId" TEXT NOT NULL,
    "customerTenantId" TEXT NOT NULL,
    "subscriptionId" TEXT,
    "kind" TEXT NOT NULL,
    "level" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "listPricePaise" INTEGER NOT NULL,
    "discountPercent" INTEGER NOT NULL DEFAULT 0,
    "chargedPaise" INTEGER NOT NULL,
    "free" BOOLEAN NOT NULL DEFAULT false,
    "walletTransactionId" TEXT,
    "actorUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartnerAccountCharge_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PartnerTier_code_key" ON "PartnerTier"("code");

-- CreateIndex
CREATE INDEX "PartnerAccountCharge_partnerTenantId_createdAt_idx" ON "PartnerAccountCharge"("partnerTenantId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PartnerAccountCharge_customerTenantId_kind_periodStart_key" ON "PartnerAccountCharge"("customerTenantId", "kind", "periodStart");

-- AddForeignKey
ALTER TABLE "Tenant" ADD CONSTRAINT "Tenant_partnerTierId_fkey" FOREIGN KEY ("partnerTierId") REFERENCES "PartnerTier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerAccountCharge" ADD CONSTRAINT "PartnerAccountCharge_partnerTenantId_fkey" FOREIGN KEY ("partnerTenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Default tiers (editable in Super Admin → Partner tiers). Prices in paise, before GST.
INSERT INTO "PartnerTier" ("id","code","name","description","feePaise","termMonths","whiteLabel","basicPricePaise","fullPricePaise","freeAccounts","maxTrials","trialDays","referralPercent","referralMonths","volumeDiscounts","conditions","sortOrder","updatedAt") VALUES
  ('tier_referral','REFERRAL','Referral','Refer businesses and earn a share of what they pay.',0,12,false,0,0,0,0,3,20,12,'[]','Payout above ₹1,000.',1,CURRENT_TIMESTAMP),
  ('tier_reseller','RESELLER','Reseller','Sell NexaFlow under the NexaFlow brand and manage your customers.',0,12,false,180000,280000,0,10,3,0,12,'[{"minPaidCustomers":50,"percent":10},{"minPaidCustomers":100,"percent":20}]',NULL,2,CURRENT_TIMESTAMP),
  ('tier_free_wl','FREE_WHITE_LABEL','Free white-label','Your brand and domain with no platform fee.',0,12,true,200000,300000,0,10,3,0,12,'[{"minPaidCustomers":50,"percent":10},{"minPaidCustomers":100,"percent":20}]','3 paid customers in the first 3 months, then at least 1 live paid customer.',3,CURRENT_TIMESTAMP),
  ('tier_paid_wl','PAID_WHITE_LABEL','Paid white-label','Your brand and domain, lower account prices and 10 free basic accounts.',1999900,12,true,150000,250000,10,10,3,0,12,'[{"minPaidCustomers":50,"percent":10},{"minPaidCustomers":100,"percent":20}]',NULL,4,CURRENT_TIMESTAMP),
  ('tier_wl_2y','WHITE_LABEL_2_YEAR','2-year white-label','Two years of white-label with 25 free basic accounts.',3499900,24,true,150000,250000,25,10,3,0,12,'[{"minPaidCustomers":50,"percent":10},{"minPaidCustomers":100,"percent":20}]','At least 1 live paid customer.',5,CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;
