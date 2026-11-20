-- CreateTable
CREATE TABLE "WhatsAppCallSession" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "wabaNumberId" TEXT,
    "phoneNumberId" TEXT NOT NULL,
    "wabaId" TEXT NOT NULL,
    "providerCallId" TEXT NOT NULL,
    "conversationId" TEXT,
    "callerPhone" TEXT,
    "callerIdentity" TEXT,
    "callerName" TEXT,
    "status" TEXT NOT NULL DEFAULT 'RINGING',
    "connectedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "endReason" TEXT,
    "durationSeconds" INTEGER,
    "providerEventAt" TIMESTAMP(3) NOT NULL,
    "offerEncrypted" TEXT,
    "answerEncrypted" TEXT,
    "sdpExpiresAt" TIMESTAMP(3) NOT NULL,
    "claimedById" TEXT,
    "claimTokenHash" TEXT,
    "heartbeatAt" TIMESTAMP(3),
    "operationAt" TIMESTAMP(3),
    "endRequestedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsAppCallSession_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppCallSession_providerCallId_key" ON "WhatsAppCallSession"("providerCallId");

-- CreateIndex
CREATE INDEX "WhatsAppCallSession_tenantId_createdAt_idx" ON "WhatsAppCallSession"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "WhatsAppCallSession_tenantId_status_idx" ON "WhatsAppCallSession"("tenantId", "status");

-- CreateIndex
CREATE INDEX "WhatsAppCallSession_status_heartbeatAt_idx" ON "WhatsAppCallSession"("status", "heartbeatAt");

-- CreateIndex
CREATE INDEX "WhatsAppCallSession_sdpExpiresAt_idx" ON "WhatsAppCallSession"("sdpExpiresAt");

-- AddForeignKey
ALTER TABLE "WhatsAppCallSession" ADD CONSTRAINT "WhatsAppCallSession_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppCallSession" ADD CONSTRAINT "WhatsAppCallSession_wabaNumberId_fkey" FOREIGN KEY ("wabaNumberId") REFERENCES "WabaNumber"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppCallSession" ADD CONSTRAINT "WhatsAppCallSession_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppCallSession" ADD CONSTRAINT "WhatsAppCallSession_claimedById_fkey" FOREIGN KEY ("claimedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
