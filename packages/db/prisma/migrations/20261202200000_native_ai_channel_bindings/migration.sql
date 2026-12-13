-- CreateTable
CREATE TABLE "AiAgentChannelBinding" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "channel" "ConversationChannel" NOT NULL,
    "accountId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiAgentChannelBinding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NativeAiReplyJob" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "bindingId" TEXT,
    "bindingUpdatedAt" TIMESTAMP(3) NOT NULL,
    "agentId" TEXT NOT NULL,
    "inboundMessageId" TEXT NOT NULL,
    "channel" "ConversationChannel" NOT NULL,
    "accountId" TEXT NOT NULL,
    "accountFingerprint" TEXT NOT NULL,
    "inboundAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "reason" TEXT,
    "outboundMessageId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NativeAiReplyJob_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AiAgentChannelBinding_tenantId_agentId_idx" ON "AiAgentChannelBinding"("tenantId", "agentId");

-- CreateIndex
CREATE UNIQUE INDEX "AiAgentChannelBinding_tenantId_channel_accountId_key" ON "AiAgentChannelBinding"("tenantId", "channel", "accountId");

-- CreateIndex
CREATE INDEX "NativeAiReplyJob_status_createdAt_idx" ON "NativeAiReplyJob"("status", "createdAt");

-- CreateIndex
CREATE INDEX "NativeAiReplyJob_tenantId_bindingId_idx" ON "NativeAiReplyJob"("tenantId", "bindingId");

-- CreateIndex
CREATE UNIQUE INDEX "NativeAiReplyJob_tenantId_inboundMessageId_key" ON "NativeAiReplyJob"("tenantId", "inboundMessageId");

-- CreateIndex
CREATE UNIQUE INDEX "AiAgent_tenantId_id_key" ON "AiAgent"("tenantId", "id");

-- AddForeignKey
ALTER TABLE "AiAgentChannelBinding" ADD CONSTRAINT "AiAgentChannelBinding_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiAgentChannelBinding" ADD CONSTRAINT "AiAgentChannelBinding_tenantId_agentId_fkey" FOREIGN KEY ("tenantId", "agentId") REFERENCES "AiAgent"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NativeAiReplyJob" ADD CONSTRAINT "NativeAiReplyJob_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NativeAiReplyJob" ADD CONSTRAINT "NativeAiReplyJob_bindingId_fkey" FOREIGN KEY ("bindingId") REFERENCES "AiAgentChannelBinding"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NativeAiReplyJob" ADD CONSTRAINT "NativeAiReplyJob_inboundMessageId_fkey" FOREIGN KEY ("inboundMessageId") REFERENCES "Message"("id") ON DELETE CASCADE ON UPDATE CASCADE;

