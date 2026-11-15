-- ADR-090: "Already paid" claims and reminder events (abandoned cart).
CREATE TABLE IF NOT EXISTS "ReminderPaymentClaim" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "contactId" TEXT NOT NULL,
  "ruleId" TEXT,
  "conversationId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'AWAITING_REFERENCE',
  "reference" TEXT,
  "claimTag" TEXT NOT NULL,
  "paidTag" TEXT NOT NULL,
  "claimedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "referenceAt" TIMESTAMP(3),
  "resolvedAt" TIMESTAMP(3),
  "resolvedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ReminderPaymentClaim_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ReminderPaymentClaim_tenantId_status_claimedAt_idx" ON "ReminderPaymentClaim"("tenantId", "status", "claimedAt");
CREATE INDEX IF NOT EXISTS "ReminderPaymentClaim_tenantId_contactId_status_idx" ON "ReminderPaymentClaim"("tenantId", "contactId", "status");

CREATE TABLE IF NOT EXISTS "ReminderEvent" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "contactId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "occurredAt" TIMESTAMP(3) NOT NULL,
  "externalId" TEXT,
  "data" JSONB NOT NULL DEFAULT '{}',
  "source" TEXT NOT NULL DEFAULT 'API',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReminderEvent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ReminderEvent_tenantId_name_externalId_key" ON "ReminderEvent"("tenantId", "name", "externalId");
CREATE INDEX IF NOT EXISTS "ReminderEvent_tenantId_name_occurredAt_idx" ON "ReminderEvent"("tenantId", "name", "occurredAt");
CREATE INDEX IF NOT EXISTS "ReminderEvent_tenantId_contactId_occurredAt_idx" ON "ReminderEvent"("tenantId", "contactId", "occurredAt");
CREATE INDEX IF NOT EXISTS "ReminderEvent_occurredAt_idx" ON "ReminderEvent"("occurredAt");
