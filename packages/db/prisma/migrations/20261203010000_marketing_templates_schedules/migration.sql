-- AlterTable
ALTER TABLE "Contact" ADD COLUMN     "emailOptedOut" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "emailUnsubscribedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "EmailCampaignTemplate" ADD COLUMN     "design" JSONB;

-- AlterTable
ALTER TABLE "SmsMessage" ADD COLUMN     "claimedAt" TIMESTAMP(3),
ADD COLUMN     "contactId" TEXT,
ADD COLUMN     "requestKey" TEXT,
ADD COLUMN     "requestedByUserId" TEXT,
ADD COLUMN     "scheduledAt" TIMESTAMP(3),
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateTable
CREATE TABLE "SmsTemplate" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SmsTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SmsTemplate_tenantId_updatedAt_idx" ON "SmsTemplate"("tenantId", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "SmsTemplate_tenantId_name_key" ON "SmsTemplate"("tenantId", "name");

-- CreateIndex
CREATE INDEX "SmsMessage_status_scheduledAt_idx" ON "SmsMessage"("status", "scheduledAt");

-- CreateIndex
CREATE UNIQUE INDEX "SmsMessage_tenantId_requestKey_key" ON "SmsMessage"("tenantId", "requestKey");

-- AddForeignKey
ALTER TABLE "SmsTemplate" ADD CONSTRAINT "SmsTemplate_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

