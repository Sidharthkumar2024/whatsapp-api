-- Additive Team/Agent workforce slice. No existing data is rewritten: a null
-- workforce config keeps the legacy routing behaviour until live presence is
-- explicitly enabled for that member.
ALTER TABLE "User"
ADD COLUMN "agentWorkforceConfig" JSONB;

ALTER TABLE "Appointment"
ADD COLUMN "assignedAgentId" TEXT;

CREATE INDEX "Appointment_tenantId_assignedAgentId_scheduledAt_idx"
ON "Appointment"("tenantId", "assignedAgentId", "scheduledAt");

ALTER TABLE "CsatResponse"
ADD COLUMN "agentId" TEXT;

CREATE INDEX "CsatResponse_tenantId_agentId_createdAt_idx"
ON "CsatResponse"("tenantId", "agentId", "createdAt");
