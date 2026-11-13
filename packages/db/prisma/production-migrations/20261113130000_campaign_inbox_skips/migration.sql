-- Additive: campaign "show in inbox", hidden campaign messages, skipped recipients (ADR-086).
ALTER TABLE "Campaign" ADD COLUMN IF NOT EXISTS "showInInbox" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Message" ADD COLUMN IF NOT EXISTS "hiddenInInbox" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "CampaignSkip" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "contactId" TEXT,
    "phone" TEXT NOT NULL,
    "name" TEXT,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CampaignSkip_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "CampaignSkip_campaignId_phone_key" ON "CampaignSkip"("campaignId", "phone");
CREATE INDEX IF NOT EXISTS "CampaignSkip_tenantId_campaignId_idx" ON "CampaignSkip"("tenantId", "campaignId");
