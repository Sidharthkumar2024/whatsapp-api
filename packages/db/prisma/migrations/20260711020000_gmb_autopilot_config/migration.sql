-- Opt-in GMB autopilot config (per tenant). Additive; no existing data touched.
CREATE TABLE "GmbAutopilotConfig" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "businessName" TEXT NOT NULL,
    "niche" TEXT NOT NULL DEFAULT 'general',
    "tone" TEXT NOT NULL DEFAULT 'friendly',
    "postsPerRun" INTEGER NOT NULL DEFAULT 3,
    "cadenceHours" INTEGER NOT NULL DEFAULT 168,
    "autoDraftReplies" BOOLEAN NOT NULL DEFAULT true,
    "replyTone" TEXT NOT NULL DEFAULT 'warm',
    "lastRunAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GmbAutopilotConfig_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "GmbAutopilotConfig_tenantId_key" ON "GmbAutopilotConfig"("tenantId");
CREATE INDEX "GmbAutopilotConfig_enabled_idx" ON "GmbAutopilotConfig"("enabled");
