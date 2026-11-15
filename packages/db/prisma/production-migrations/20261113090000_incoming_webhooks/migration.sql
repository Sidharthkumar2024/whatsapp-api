-- Additive: incoming webhook → WhatsApp template (ADR-082).
ALTER TYPE "IntegrationProvider" ADD VALUE IF NOT EXISTS 'INCOMING_WEBHOOK';

CREATE TABLE IF NOT EXISTS "IncomingWebhookEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "integrationId" TEXT NOT NULL,
    "ok" BOOLEAN NOT NULL,
    "outcome" TEXT NOT NULL,
    "phone" TEXT,
    "messageId" TEXT,
    "detail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "IncomingWebhookEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "IncomingWebhookEvent_integrationId_createdAt_idx" ON "IncomingWebhookEvent"("integrationId", "createdAt");
CREATE INDEX IF NOT EXISTS "IncomingWebhookEvent_tenantId_createdAt_idx" ON "IncomingWebhookEvent"("tenantId", "createdAt");
