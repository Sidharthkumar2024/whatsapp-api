-- CreateTable
CREATE TABLE "WhatsAppAdSetup" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "phoneNumberId" TEXT NOT NULL,
    "adName" TEXT NOT NULL DEFAULT '',
    "businessName" TEXT NOT NULL DEFAULT '',
    "prefill" TEXT NOT NULL,
    "flowId" TEXT,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "clientRequestKey" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsAppAdSetup_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WhatsAppAdSetup_tenantId_updatedAt_idx" ON "WhatsAppAdSetup"("tenantId", "updatedAt");

-- CreateIndex
CREATE INDEX "WhatsAppAdSetup_tenantId_phoneNumberId_idx" ON "WhatsAppAdSetup"("tenantId", "phoneNumberId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppAdSetup_tenantId_clientRequestKey_key" ON "WhatsAppAdSetup"("tenantId", "clientRequestKey");

-- CreateIndex
CREATE INDEX "Conversation_tenantId_channel_createdAt_idx" ON "Conversation"("tenantId", "channel", "createdAt");

-- AddForeignKey
ALTER TABLE "WhatsAppAdSetup" ADD CONSTRAINT "WhatsAppAdSetup_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppAdSetup" ADD CONSTRAINT "WhatsAppAdSetup_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

