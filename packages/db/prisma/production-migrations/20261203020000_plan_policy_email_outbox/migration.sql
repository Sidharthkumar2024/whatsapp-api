-- AlterTable
ALTER TABLE "Plan" ADD COLUMN     "entitlements" JSONB;

-- CreateTable
CREATE TABLE "EmailMarketingCampaign" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "requestedByUserId" TEXT NOT NULL,
    "segmentId" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "design" JSONB,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "scheduledAt" TIMESTAMP(3),
    "clientRequestId" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmailMarketingCampaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmailMarketingDelivery" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "recipientKey" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "claimedAt" TIMESTAMP(3),
    "acceptedAt" TIMESTAMP(3),
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmailMarketingDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EmailMarketingCampaign_tenantId_createdAt_idx" ON "EmailMarketingCampaign"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "EmailMarketingCampaign_status_scheduledAt_idx" ON "EmailMarketingCampaign"("status", "scheduledAt");

-- CreateIndex
CREATE UNIQUE INDEX "EmailMarketingCampaign_tenantId_id_key" ON "EmailMarketingCampaign"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "EmailMarketingCampaign_tenantId_clientRequestId_key" ON "EmailMarketingCampaign"("tenantId", "clientRequestId");

-- CreateIndex
CREATE INDEX "EmailMarketingDelivery_tenantId_campaignId_idx" ON "EmailMarketingDelivery"("tenantId", "campaignId");

-- CreateIndex
CREATE INDEX "EmailMarketingDelivery_status_createdAt_idx" ON "EmailMarketingDelivery"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "EmailMarketingDelivery_tenantId_campaignId_recipientKey_key" ON "EmailMarketingDelivery"("tenantId", "campaignId", "recipientKey");

-- AddForeignKey
ALTER TABLE "EmailMarketingCampaign" ADD CONSTRAINT "EmailMarketingCampaign_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailMarketingDelivery" ADD CONSTRAINT "EmailMarketingDelivery_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailMarketingDelivery" ADD CONSTRAINT "EmailMarketingDelivery_tenantId_campaignId_fkey" FOREIGN KEY ("tenantId", "campaignId") REFERENCES "EmailMarketingCampaign"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

