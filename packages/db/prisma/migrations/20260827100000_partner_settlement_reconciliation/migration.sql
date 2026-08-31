CREATE TYPE "PartnerSettlementStatus" AS ENUM (
  'DRAFT',
  'APPROVED',
  'PROCESSING',
  'PAID',
  'RECONCILED',
  'FAILED',
  'CANCELLED'
);

CREATE TABLE "PartnerTaxProfile" (
  "id" TEXT NOT NULL,
  "partnerTenantId" TEXT NOT NULL,
  "legalName" TEXT NOT NULL,
  "country" TEXT NOT NULL DEFAULT 'IN',
  "taxId" TEXT,
  "gstin" TEXT,
  "pan" TEXT,
  "billingAddress" JSONB,
  "withholdingRate" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "verifiedAt" TIMESTAMP(3),
  "verifiedById" TEXT,
  "rejectionReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "PartnerTaxProfile_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PartnerSettlement" (
  "id" TEXT NOT NULL,
  "partnerTenantId" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "periodStart" TIMESTAMP(3) NOT NULL,
  "periodEnd" TIMESTAMP(3) NOT NULL,
  "currency" TEXT NOT NULL,
  "grossAmount" INTEGER NOT NULL,
  "withholdingRate" DOUBLE PRECISION NOT NULL,
  "taxWithheldAmount" INTEGER NOT NULL,
  "netAmount" INTEGER NOT NULL,
  "commissionCount" INTEGER NOT NULL,
  "status" "PartnerSettlementStatus" NOT NULL DEFAULT 'DRAFT',
  "payoutProvider" TEXT NOT NULL DEFAULT 'MANUAL',
  "payoutRef" TEXT,
  "paidAmount" INTEGER,
  "discrepancyAmount" INTEGER,
  "failureReason" TEXT,
  "reconciliationNote" TEXT,
  "taxDocumentNumber" TEXT NOT NULL,
  "taxDocument" JSONB NOT NULL,
  "createdById" TEXT,
  "approvedById" TEXT,
  "approvedAt" TIMESTAMP(3),
  "processingAt" TIMESTAMP(3),
  "paidAt" TIMESTAMP(3),
  "reconciledById" TEXT,
  "reconciledAt" TIMESTAMP(3),
  "cancelledAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "PartnerSettlement_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "PartnerCommission"
  ADD COLUMN "settlementId" TEXT;

CREATE UNIQUE INDEX "PartnerTaxProfile_partnerTenantId_key"
  ON "PartnerTaxProfile"("partnerTenantId");
CREATE UNIQUE INDEX "PartnerSettlement_idempotencyKey_key"
  ON "PartnerSettlement"("idempotencyKey");
CREATE UNIQUE INDEX "PartnerSettlement_taxDocumentNumber_key"
  ON "PartnerSettlement"("taxDocumentNumber");
CREATE INDEX "PartnerSettlement_partnerTenantId_status_periodEnd_idx"
  ON "PartnerSettlement"("partnerTenantId", "status", "periodEnd");
CREATE INDEX "PartnerSettlement_status_periodEnd_idx"
  ON "PartnerSettlement"("status", "periodEnd");
CREATE INDEX "PartnerCommission_settlementId_idx"
  ON "PartnerCommission"("settlementId");

ALTER TABLE "PartnerTaxProfile"
  ADD CONSTRAINT "PartnerTaxProfile_partnerTenantId_fkey"
  FOREIGN KEY ("partnerTenantId") REFERENCES "Tenant"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PartnerSettlement"
  ADD CONSTRAINT "PartnerSettlement_partnerTenantId_fkey"
  FOREIGN KEY ("partnerTenantId") REFERENCES "Tenant"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PartnerCommission"
  ADD CONSTRAINT "PartnerCommission_settlementId_fkey"
  FOREIGN KEY ("settlementId") REFERENCES "PartnerSettlement"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

