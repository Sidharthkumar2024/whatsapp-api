-- CreateTable
CREATE TABLE "TemplateDeliveryFee" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "wabaId" TEXT NOT NULL,
    "phoneNumberId" TEXT NOT NULL,
    "templateCategory" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "amountInPaisa" INTEGER NOT NULL,
    "metaMessageId" TEXT,
    "deliveredAt" TIMESTAMP(3),
    "settledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TemplateDeliveryFee_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TemplateDeliveryFee_metaMessageId_key" ON "TemplateDeliveryFee"("metaMessageId");

-- CreateIndex
CREATE INDEX "TemplateDeliveryFee_tenantId_deliveredAt_idx" ON "TemplateDeliveryFee"("tenantId", "deliveredAt");

-- AddForeignKey
ALTER TABLE "TemplateDeliveryFee" ADD CONSTRAINT "TemplateDeliveryFee_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
