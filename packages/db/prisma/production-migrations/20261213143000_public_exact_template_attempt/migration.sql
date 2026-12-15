-- CreateTable
CREATE TABLE "PublicExactTemplateAttempt" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "numberId" TEXT NOT NULL,
    "clientEventId" TEXT NOT NULL,
    "apiKeyId" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "evidenceHash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SENDING',
    "providerMessageId" TEXT,
    "messageId" TEXT,
    "failureCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PublicExactTemplateAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PublicExactTemplateAttempt_tenantId_createdAt_idx" ON "PublicExactTemplateAttempt"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "PublicExactTemplateAttempt_status_updatedAt_idx" ON "PublicExactTemplateAttempt"("status", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "PublicExactTemplateAttempt_tenantId_numberId_clientEventId_key" ON "PublicExactTemplateAttempt"("tenantId", "numberId", "clientEventId");
