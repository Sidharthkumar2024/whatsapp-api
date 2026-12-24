-- CreateTable
CREATE TABLE "PublicExactInboundEvidence" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "numberId" TEXT NOT NULL,
    "apiKeyId" TEXT NOT NULL,
    "clientEventId" TEXT NOT NULL,
    "providerMessageId" TEXT NOT NULL,
    "relatedProviderMessageId" TEXT NOT NULL,
    "sourceMessageId" TEXT NOT NULL,
    "recipientHash" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "enqueuedAt" TIMESTAMP(3),
    "nextReplayAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PublicExactInboundEvidence_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PublicExactInboundEvidence_nextReplayAt_idx" ON "PublicExactInboundEvidence"("nextReplayAt");

-- CreateIndex
CREATE INDEX "PublicExactInboundEvidence_tenantId_numberId_createdAt_idx" ON "PublicExactInboundEvidence"("tenantId", "numberId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PublicExactInboundEvidence_tenantId_numberId_providerMessag_key" ON "PublicExactInboundEvidence"("tenantId", "numberId", "providerMessageId");
