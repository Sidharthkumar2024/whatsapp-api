-- AlterTable
ALTER TABLE "Contact" ADD COLUMN "whatsappUserId" TEXT, ADD COLUMN "whatsappUsername" TEXT, ADD COLUMN "whatsappBlockedAt" TIMESTAMP(3);
ALTER TABLE "Tenant" ADD COLUMN "marketingWeeklyLimit" INTEGER;

-- CreateIndex
CREATE INDEX "Contact_tenantId_whatsappUserId_idx" ON "Contact"("tenantId", "whatsappUserId");
