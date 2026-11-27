CREATE TYPE "PartnerAndroidBuildStatus" AS ENUM ('QUEUED', 'BUILDING', 'PUBLISHED', 'FAILED');

CREATE TABLE "PartnerAndroidOrder" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "createdByUserId" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "gatewayCredentialId" TEXT NOT NULL,
  "gatewayOrderId" TEXT,
  "paymentUrl" TEXT,
  "status" "CustomerPlanCheckoutStatus" NOT NULL DEFAULT 'CREATED',
  "amountPaise" INTEGER NOT NULL,
  "subtotalPaise" INTEGER NOT NULL,
  "taxPaise" INTEGER NOT NULL,
  "brandDomainId" TEXT NOT NULL,
  "brandDomain" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "nextCheckAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "paidAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "PartnerAndroidOrder_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PartnerAndroidOrder_amount_check" CHECK (
    "amountPaise" = 3500000 AND "subtotalPaise" > 0 AND "taxPaise" >= 0
    AND "amountPaise"::BIGINT = "subtotalPaise"::BIGINT + "taxPaise"
  ),
  CONSTRAINT "PartnerAndroidOrder_tenantId_fkey" FOREIGN KEY ("tenantId")
    REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "PartnerAndroidOrder_gatewayOrderId_key" ON "PartnerAndroidOrder"("gatewayOrderId");
CREATE UNIQUE INDEX "PartnerAndroidOrder_tenantId_idempotencyKey_key" ON "PartnerAndroidOrder"("tenantId", "idempotencyKey");
CREATE UNIQUE INDEX "PartnerAndroidOrder_id_tenantId_key" ON "PartnerAndroidOrder"("id", "tenantId");
CREATE UNIQUE INDEX "PartnerAndroidOrder_one_paid_entitlement" ON "PartnerAndroidOrder"("tenantId") WHERE "status" = 'PAID';
CREATE INDEX "PartnerAndroidOrder_tenantId_status_idx" ON "PartnerAndroidOrder"("tenantId", "status");
CREATE INDEX "PartnerAndroidOrder_status_nextCheckAt_idx" ON "PartnerAndroidOrder"("status", "nextCheckAt");

CREATE TABLE "PartnerAndroidBuild" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "brandDomainId" TEXT NOT NULL,
  "brandDomain" TEXT NOT NULL,
  "status" "PartnerAndroidBuildStatus" NOT NULL DEFAULT 'QUEUED',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "leaseUntil" TIMESTAMP(3),
  "leaseToken" TEXT,
  "failureMessage" TEXT,
  "artifactFile" TEXT,
  "artifactSha256" TEXT,
  "artifactBytes" INTEGER,
  "androidPackage" TEXT,
  "versionCode" INTEGER NOT NULL DEFAULT 1,
  "publishedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "PartnerAndroidBuild_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PartnerAndroidBuild_orderId_tenantId_fkey" FOREIGN KEY ("orderId", "tenantId")
    REFERENCES "PartnerAndroidOrder"("id", "tenantId") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "PartnerAndroidBuild_orderId_key" ON "PartnerAndroidBuild"("orderId");
CREATE UNIQUE INDEX "PartnerAndroidBuild_orderId_tenantId_key" ON "PartnerAndroidBuild"("orderId", "tenantId");
CREATE INDEX "PartnerAndroidBuild_tenantId_status_idx" ON "PartnerAndroidBuild"("tenantId", "status");
CREATE INDEX "PartnerAndroidBuild_status_nextAttemptAt_idx" ON "PartnerAndroidBuild"("status", "nextAttemptAt");
CREATE INDEX "PartnerAndroidBuild_leaseUntil_idx" ON "PartnerAndroidBuild"("leaseUntil");

ALTER TABLE "Invoice" ADD COLUMN "partnerAndroidOrderId" TEXT;
CREATE UNIQUE INDEX "Invoice_partnerAndroidOrderId_key" ON "Invoice"("partnerAndroidOrderId");
