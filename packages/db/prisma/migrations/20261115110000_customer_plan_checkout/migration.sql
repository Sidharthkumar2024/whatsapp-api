CREATE TYPE "CustomerPlanCheckoutStatus" AS ENUM ('CREATED', 'PENDING', 'PAID', 'REVIEW', 'EXPIRED');

CREATE TABLE "CustomerPlanCheckout" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "planName" TEXT NOT NULL,
    "createdByUserId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "status" "CustomerPlanCheckoutStatus" NOT NULL DEFAULT 'CREATED',
    "subtotalInPaisa" INTEGER NOT NULL,
    "taxInPaisa" INTEGER NOT NULL,
    "amountInPaisa" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "periodMonths" INTEGER NOT NULL,
    "gatewayLinkId" TEXT,
    "paymentUrl" TEXT,
    "subscriptionId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "nextCheckAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CustomerPlanCheckout_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CustomerPlanCheckout_gatewayLinkId_key" ON "CustomerPlanCheckout"("gatewayLinkId");
CREATE UNIQUE INDEX "CustomerPlanCheckout_tenantId_idempotencyKey_key" ON "CustomerPlanCheckout"("tenantId", "idempotencyKey");
CREATE INDEX "CustomerPlanCheckout_tenantId_status_idx" ON "CustomerPlanCheckout"("tenantId", "status");
CREATE INDEX "CustomerPlanCheckout_planId_idx" ON "CustomerPlanCheckout"("planId");
CREATE INDEX "CustomerPlanCheckout_status_nextCheckAt_idx" ON "CustomerPlanCheckout"("status", "nextCheckAt");

ALTER TABLE "CustomerPlanCheckout" ADD CONSTRAINT "CustomerPlanCheckout_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CustomerPlanCheckout" ADD CONSTRAINT "CustomerPlanCheckout_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Invoice" ADD COLUMN "planCheckoutId" TEXT;
CREATE UNIQUE INDEX "Invoice_planCheckoutId_key" ON "Invoice"("planCheckoutId");
