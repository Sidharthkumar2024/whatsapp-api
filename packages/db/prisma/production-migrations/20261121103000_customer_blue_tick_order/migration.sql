CREATE TABLE "CustomerBlueTickOrder" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "createdByUserId" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "status" "CustomerPlanCheckoutStatus" NOT NULL DEFAULT 'CREATED',
  "gatewayCredentialId" TEXT NOT NULL,
  "amountInPaisa" INTEGER NOT NULL,
  "subtotalInPaisa" INTEGER NOT NULL,
  "taxInPaisa" INTEGER NOT NULL,
  "gatewayOrderId" TEXT,
  "paymentUrl" TEXT,
  "supportTicketId" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "paidAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "CustomerBlueTickOrder_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CustomerBlueTickOrder_amount_check" CHECK ("subtotalInPaisa" > 0 AND "taxInPaisa" >= 0 AND "amountInPaisa"::BIGINT = "subtotalInPaisa"::BIGINT + "taxInPaisa"),
  CONSTRAINT "CustomerBlueTickOrder_tenantId_fkey" FOREIGN KEY ("tenantId")
    REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "CustomerBlueTickOrder_tenantId_idempotencyKey_key" ON "CustomerBlueTickOrder"("tenantId", "idempotencyKey");
CREATE UNIQUE INDEX "CustomerBlueTickOrder_gatewayOrderId_key" ON "CustomerBlueTickOrder"("gatewayOrderId");
CREATE UNIQUE INDEX "CustomerBlueTickOrder_supportTicketId_key" ON "CustomerBlueTickOrder"("supportTicketId");
CREATE INDEX "CustomerBlueTickOrder_tenantId_status_idx" ON "CustomerBlueTickOrder"("tenantId", "status");

ALTER TABLE "Invoice" ADD COLUMN "blueTickOrderId" TEXT;
CREATE UNIQUE INDEX "Invoice_blueTickOrderId_key" ON "Invoice"("blueTickOrderId");
