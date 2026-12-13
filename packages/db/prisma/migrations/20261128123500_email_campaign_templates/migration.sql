CREATE TABLE "EmailCampaignTemplate" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "EmailCampaignTemplate_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "EmailCampaignTemplate_tenantId_name_key" ON "EmailCampaignTemplate"("tenantId", "name");
CREATE INDEX "EmailCampaignTemplate_tenantId_updatedAt_idx" ON "EmailCampaignTemplate"("tenantId", "updatedAt");
ALTER TABLE "EmailCampaignTemplate" ADD CONSTRAINT "EmailCampaignTemplate_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
