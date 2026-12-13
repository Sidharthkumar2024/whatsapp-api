-- CreateTable
CREATE TABLE "ApiTemplateSendAttempt" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "clientEventId" TEXT NOT NULL,
    "apiKeyId" TEXT NOT NULL,
    "numberId" TEXT NOT NULL,
    "phoneNumberId" TEXT NOT NULL,
    "wabaId" TEXT NOT NULL,
    "recipientHash" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "requestSha256" TEXT NOT NULL,
    "contentSha256" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "metaMessageId" TEXT,
    "messageId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ApiTemplateSendAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ApiTemplateSendAttempt_metaMessageId_key" ON "ApiTemplateSendAttempt"("metaMessageId");

-- CreateIndex
CREATE INDEX "ApiTemplateSendAttempt_tenantId_numberId_createdAt_idx" ON "ApiTemplateSendAttempt"("tenantId", "numberId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ApiTemplateSendAttempt_tenantId_clientEventId_key" ON "ApiTemplateSendAttempt"("tenantId", "clientEventId");

-- AddForeignKey
ALTER TABLE "ApiTemplateSendAttempt" ADD CONSTRAINT "ApiTemplateSendAttempt_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

