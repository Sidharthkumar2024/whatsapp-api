-- New webhook event fired when a WhatsApp Form is submitted.
ALTER TYPE "WebhookEvent" ADD VALUE IF NOT EXISTS 'FORM_SUBMITTED';

-- WhatsApp Form responses: one row per form send, correlated to the inbound
-- nfm_reply webhook via the opaque flowToken. Additive; no existing data touched.
CREATE TABLE "WhatsAppFormResponse" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "formId" TEXT NOT NULL,
    "contactId" TEXT,
    "conversationId" TEXT,
    "flowRunId" TEXT,
    "flowToken" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SENT',
    "answers" JSONB NOT NULL DEFAULT '{}',
    "raw" JSONB,
    "metaMessageId" TEXT,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submittedAt" TIMESTAMP(3),

    CONSTRAINT "WhatsAppFormResponse_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WhatsAppFormResponse_flowToken_key" ON "WhatsAppFormResponse"("flowToken");
CREATE INDEX "WhatsAppFormResponse_tenantId_formId_submittedAt_idx" ON "WhatsAppFormResponse"("tenantId", "formId", "submittedAt");
CREATE INDEX "WhatsAppFormResponse_tenantId_contactId_idx" ON "WhatsAppFormResponse"("tenantId", "contactId");
CREATE INDEX "WhatsAppFormResponse_tenantId_conversationId_idx" ON "WhatsAppFormResponse"("tenantId", "conversationId");
