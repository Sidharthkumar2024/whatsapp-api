-- CreateTable
CREATE TABLE "PublicExactDeliveryEvidence" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "numberId" TEXT NOT NULL,
    "providerMessageId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "enqueuedStatus" TEXT,
    "nextReplayAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PublicExactDeliveryEvidence_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PublicExactDeliveryEvidence_tenantId_numberId_updatedAt_idx" ON "PublicExactDeliveryEvidence"("tenantId", "numberId", "updatedAt");

-- CreateIndex
CREATE INDEX "PublicExactDeliveryEvidence_nextReplayAt_idx" ON "PublicExactDeliveryEvidence"("nextReplayAt");

-- CreateIndex
CREATE UNIQUE INDEX "PublicExactDeliveryEvidence_tenantId_numberId_providerMessa_key" ON "PublicExactDeliveryEvidence"("tenantId", "numberId", "providerMessageId");
