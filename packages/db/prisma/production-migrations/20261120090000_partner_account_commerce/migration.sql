-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "partnerActivationDueAt" TIMESTAMP(3),
ADD COLUMN     "partnerActivationSuspendedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "PartnerTier" ADD COLUMN     "accountBundlesEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "activationGraceDays" INTEGER NOT NULL DEFAULT 7,
ADD COLUMN     "includedFullAccounts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "unpaidActivationEnabled" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "PartnerAccountCharge" ADD COLUMN     "bundlePurchaseId" TEXT;

-- CreateTable
CREATE TABLE "PartnerRetailPrice" (
    "id" TEXT NOT NULL,
    "partnerTenantId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "priceInPaisa" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PartnerRetailPrice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartnerRetailCheckout" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "partnerTenantId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "retailPriceId" TEXT NOT NULL,
    "gateway" TEXT NOT NULL,
    "credentialId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "gatewayOrderId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'CREATED',
    "subtotalInPaisa" INTEGER NOT NULL,
    "taxInPaisa" INTEGER NOT NULL,
    "amountInPaisa" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "periodMonths" INTEGER NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "paymentUrl" TEXT,
    "paidAt" TIMESTAMP(3),
    "subscriptionId" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PartnerRetailCheckout_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartnerAccountBundle" (
    "id" TEXT NOT NULL,
    "tierId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "level" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "pricePaise" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PartnerAccountBundle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartnerAccountBundlePurchase" (
    "id" TEXT NOT NULL,
    "partnerTenantId" TEXT NOT NULL,
    "bundleId" TEXT NOT NULL,
    "bundleName" TEXT NOT NULL,
    "level" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "usedQuantity" INTEGER NOT NULL DEFAULT 0,
    "pricePaise" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "idempotencyKey" TEXT NOT NULL,
    "walletTransactionId" TEXT,
    "actorUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartnerAccountBundlePurchase_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PartnerRetailPrice_planId_idx" ON "PartnerRetailPrice"("planId");

-- CreateIndex
CREATE UNIQUE INDEX "PartnerRetailPrice_partnerTenantId_planId_key" ON "PartnerRetailPrice"("partnerTenantId", "planId");

-- CreateIndex
CREATE INDEX "PartnerRetailCheckout_tenantId_status_idx" ON "PartnerRetailCheckout"("tenantId", "status");

-- CreateIndex
CREATE INDEX "PartnerRetailCheckout_partnerTenantId_status_idx" ON "PartnerRetailCheckout"("partnerTenantId", "status");

-- CreateIndex
CREATE INDEX "PartnerRetailCheckout_planId_idx" ON "PartnerRetailCheckout"("planId");

-- CreateIndex
CREATE INDEX "PartnerRetailCheckout_status_expiresAt_idx" ON "PartnerRetailCheckout"("status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "PartnerRetailCheckout_tenantId_idempotencyKey_key" ON "PartnerRetailCheckout"("tenantId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "PartnerRetailCheckout_credentialId_gatewayOrderId_key" ON "PartnerRetailCheckout"("credentialId", "gatewayOrderId");

-- CreateIndex
CREATE INDEX "PartnerAccountBundle_tierId_isActive_idx" ON "PartnerAccountBundle"("tierId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "PartnerAccountBundlePurchase_walletTransactionId_key" ON "PartnerAccountBundlePurchase"("walletTransactionId");

-- CreateIndex
CREATE INDEX "PartnerAccountBundlePurchase_partnerTenantId_level_createdA_idx" ON "PartnerAccountBundlePurchase"("partnerTenantId", "level", "createdAt");

-- CreateIndex
CREATE INDEX "PartnerAccountBundlePurchase_bundleId_idx" ON "PartnerAccountBundlePurchase"("bundleId");

-- CreateIndex
CREATE UNIQUE INDEX "PartnerAccountBundlePurchase_partnerTenantId_idempotencyKey_key" ON "PartnerAccountBundlePurchase"("partnerTenantId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "Tenant_type_status_partnerActivationDueAt_idx" ON "Tenant"("type", "status", "partnerActivationDueAt");

-- CreateIndex
CREATE INDEX "PartnerAccountCharge_bundlePurchaseId_idx" ON "PartnerAccountCharge"("bundlePurchaseId");

-- AddForeignKey
ALTER TABLE "PartnerRetailPrice" ADD CONSTRAINT "PartnerRetailPrice_partnerTenantId_fkey" FOREIGN KEY ("partnerTenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerRetailPrice" ADD CONSTRAINT "PartnerRetailPrice_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerRetailCheckout" ADD CONSTRAINT "PartnerRetailCheckout_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerRetailCheckout" ADD CONSTRAINT "PartnerRetailCheckout_partnerTenantId_fkey" FOREIGN KEY ("partnerTenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerRetailCheckout" ADD CONSTRAINT "PartnerRetailCheckout_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerAccountBundle" ADD CONSTRAINT "PartnerAccountBundle_tierId_fkey" FOREIGN KEY ("tierId") REFERENCES "PartnerTier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerAccountBundlePurchase" ADD CONSTRAINT "PartnerAccountBundlePurchase_partnerTenantId_fkey" FOREIGN KEY ("partnerTenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerAccountBundlePurchase" ADD CONSTRAINT "PartnerAccountBundlePurchase_bundleId_fkey" FOREIGN KEY ("bundleId") REFERENCES "PartnerAccountBundle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerAccountCharge" ADD CONSTRAINT "PartnerAccountCharge_bundlePurchaseId_fkey" FOREIGN KEY ("bundlePurchaseId") REFERENCES "PartnerAccountBundlePurchase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

