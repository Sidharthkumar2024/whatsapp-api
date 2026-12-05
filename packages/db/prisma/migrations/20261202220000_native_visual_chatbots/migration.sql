-- AlterTable
ALTER TABLE "Message" ADD COLUMN     "nativePayload" JSONB;

-- AlterTable
ALTER TABLE "ChatbotFlow" ADD COLUMN     "whatsappEnabled" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "NativeAiReplyJob" ADD COLUMN     "continuationId" TEXT,
ADD COLUMN     "flowBindingSnapshot" JSONB,
ADD COLUMN     "flowRunId" TEXT,
ADD COLUMN     "inboundReplyId" TEXT,
ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'AI',
ADD COLUMN     "providerMessageId" TEXT,
ADD COLUMN     "replyToProviderMessageId" TEXT,
ALTER COLUMN "agentId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "FlowRun" ADD COLUMN     "channel" "ConversationChannel" NOT NULL DEFAULT 'WHATSAPP',
ADD COLUMN     "nativeAccountFingerprint" TEXT,
ADD COLUMN     "nativeBindingId" TEXT,
ADD COLUMN     "nativeBindingUpdatedAt" TIMESTAMP(3),
ADD COLUMN     "nativeExecutionToken" TEXT,
ADD COLUMN     "nativeInboundAt" TIMESTAMP(3),
ADD COLUMN     "nativeRevision" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "nativeSourceMessageId" TEXT,
ADD COLUMN     "nativeTurnId" TEXT,
ADD COLUMN     "receivingAccountId" TEXT;

-- AlterTable
ALTER TABLE "InstagramAutoReply" ADD COLUMN     "autoHide" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "autoLike" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "continuationTargetId" TEXT,
ADD COLUMN     "continuationType" TEXT NOT NULL DEFAULT 'NONE';

-- AlterTable
ALTER TABLE "CommentReplyLog" ADD COLUMN     "accountId" TEXT,
ADD COLUMN     "actionResults" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "eventPayload" JSONB,
ADD COLUMN     "processingStatus" TEXT;

-- CreateTable
CREATE TABLE "NativeFlowBinding" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "flowId" TEXT NOT NULL,
    "channel" "ConversationChannel" NOT NULL,
    "accountId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "priority" INTEGER NOT NULL DEFAULT 100,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NativeFlowBinding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FlowNodeExecution" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "nodeId" TEXT NOT NULL,
    "visit" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "result" JSONB,
    "outboundMessageId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FlowNodeExecution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommentContinuation" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "replyLogId" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "recipientId" TEXT NOT NULL,
    "privateReplyMessageId" TEXT NOT NULL,
    "privateReplyText" TEXT NOT NULL DEFAULT '',
    "accountFingerprint" TEXT NOT NULL,
    "confirmedAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'WAITING_REPLY',
    "claimedInboundMessageId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CommentContinuation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "NativeFlowBinding_tenantId_channel_accountId_enabled_priori_idx" ON "NativeFlowBinding"("tenantId", "channel", "accountId", "enabled", "priority");

-- CreateIndex
CREATE UNIQUE INDEX "NativeFlowBinding_tenantId_flowId_channel_accountId_key" ON "NativeFlowBinding"("tenantId", "flowId", "channel", "accountId");

-- CreateIndex
CREATE INDEX "FlowNodeExecution_status_updatedAt_idx" ON "FlowNodeExecution"("status", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "FlowNodeExecution_tenantId_runId_nodeId_visit_key" ON "FlowNodeExecution"("tenantId", "runId", "nodeId", "visit");

-- CreateIndex
CREATE UNIQUE INDEX "CommentContinuation_replyLogId_key" ON "CommentContinuation"("replyLogId");

-- CreateIndex
CREATE UNIQUE INDEX "CommentContinuation_claimedInboundMessageId_key" ON "CommentContinuation"("claimedInboundMessageId");

-- CreateIndex
CREATE INDEX "CommentContinuation_tenantId_platform_accountId_recipientId_idx" ON "CommentContinuation"("tenantId", "platform", "accountId", "recipientId", "status");

-- CreateIndex
CREATE INDEX "CommentContinuation_status_expiresAt_idx" ON "CommentContinuation"("status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "CommentContinuation_tenantId_platform_accountId_privateRepl_key" ON "CommentContinuation"("tenantId", "platform", "accountId", "privateReplyMessageId");

-- CreateIndex
CREATE UNIQUE INDEX "CommentContinuation_tenantId_replyLogId_key" ON "CommentContinuation"("tenantId", "replyLogId");

-- CreateIndex
CREATE INDEX "FlowRun_tenantId_conversationId_channel_status_idx" ON "FlowRun"("tenantId", "conversationId", "channel", "status");

-- CreateIndex
CREATE UNIQUE INDEX "FlowRun_tenantId_id_key" ON "FlowRun"("tenantId", "id");

-- CreateIndex
CREATE INDEX "CommentReplyLog_processingStatus_createdAt_idx" ON "CommentReplyLog"("processingStatus", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CommentReplyLog_tenantId_id_key" ON "CommentReplyLog"("tenantId", "id");

-- AddForeignKey
ALTER TABLE "FlowRun" ADD CONSTRAINT "FlowRun_nativeBindingId_fkey" FOREIGN KEY ("nativeBindingId") REFERENCES "NativeFlowBinding"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NativeFlowBinding" ADD CONSTRAINT "NativeFlowBinding_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NativeFlowBinding" ADD CONSTRAINT "NativeFlowBinding_tenantId_flowId_fkey" FOREIGN KEY ("tenantId", "flowId") REFERENCES "ChatbotFlow"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FlowNodeExecution" ADD CONSTRAINT "FlowNodeExecution_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FlowNodeExecution" ADD CONSTRAINT "FlowNodeExecution_tenantId_runId_fkey" FOREIGN KEY ("tenantId", "runId") REFERENCES "FlowRun"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommentContinuation" ADD CONSTRAINT "CommentContinuation_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommentContinuation" ADD CONSTRAINT "CommentContinuation_tenantId_replyLogId_fkey" FOREIGN KEY ("tenantId", "replyLogId") REFERENCES "CommentReplyLog"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

