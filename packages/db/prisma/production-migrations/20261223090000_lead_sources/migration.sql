-- Lead sources (ADR-107): private lead URLs and the leads they receive.
CREATE TABLE "LeadSource" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "wabaNumberId" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "tokenHash" TEXT NOT NULL,
    "tokenEnc" TEXT NOT NULL,
    "fieldPaths" JSONB NOT NULL DEFAULT '{}',
    "actions" JSONB NOT NULL DEFAULT '{}',
    "dedupeDays" INTEGER NOT NULL DEFAULT 7,
    "consent" BOOLEAN NOT NULL DEFAULT false,
    "lastLeadAt" TIMESTAMP(3),
    "pullKeyEnc" TEXT,
    "pullKeyHint" TEXT,
    "pullStatus" TEXT,
    "pullCursorAt" TIMESTAMP(3),
    "pullNextAt" TIMESTAMP(3),
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "LeadSource_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "LeadSourceEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RECEIVED',
    "isTest" BOOLEAN NOT NULL DEFAULT false,
    "externalId" TEXT,
    "phone" TEXT,
    "name" TEXT,
    "email" TEXT,
    "fields" JSONB NOT NULL DEFAULT '{}',
    "raw" JSONB,
    "results" JSONB NOT NULL DEFAULT '[]',
    "detail" TEXT,
    "contactId" TEXT,
    "conversationId" TEXT,
    "agentId" TEXT,
    "templateSentAt" TIMESTAMP(3),
    "remindAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LeadSourceEvent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LeadSource_tokenHash_key" ON "LeadSource"("tokenHash");
CREATE INDEX "LeadSource_tenantId_idx" ON "LeadSource"("tenantId");
CREATE INDEX "LeadSource_pullNextAt_idx" ON "LeadSource"("pullNextAt");
CREATE UNIQUE INDEX "LeadSourceEvent_sourceId_externalId_key" ON "LeadSourceEvent"("sourceId", "externalId");
CREATE INDEX "LeadSourceEvent_tenantId_createdAt_idx" ON "LeadSourceEvent"("tenantId", "createdAt");
CREATE INDEX "LeadSourceEvent_sourceId_phone_createdAt_idx" ON "LeadSourceEvent"("sourceId", "phone", "createdAt");
CREATE INDEX "LeadSourceEvent_status_createdAt_idx" ON "LeadSourceEvent"("status", "createdAt");
CREATE INDEX "LeadSourceEvent_remindAt_idx" ON "LeadSourceEvent"("remindAt");
ALTER TABLE "LeadSourceEvent" ADD CONSTRAINT "LeadSourceEvent_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "LeadSource"("id") ON DELETE CASCADE ON UPDATE CASCADE;
