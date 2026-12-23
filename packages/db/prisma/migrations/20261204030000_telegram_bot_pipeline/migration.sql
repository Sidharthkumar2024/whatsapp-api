-- CreateEnum
CREATE TYPE "TelegramConnectionStatus" AS ENUM ('SETUP_PENDING', 'ACTIVE', 'ERROR', 'DISCONNECTED');

-- CreateEnum
CREATE TYPE "TelegramReceiptStatus" AS ENUM ('PENDING', 'PROCESSING', 'PROCESSED', 'IGNORED', 'FAILED');

-- CreateEnum
CREATE TYPE "TelegramChatType" AS ENUM ('PRIVATE', 'GROUP', 'SUPERGROUP', 'CHANNEL');

-- CreateEnum
CREATE TYPE "TelegramDestinationStatus" AS ENUM ('OBSERVED', 'AUTHORIZED', 'BLOCKED', 'REVOKED');

-- CreateEnum
CREATE TYPE "TelegramOutboundSource" AS ENUM ('MANUAL', 'SCHEDULED', 'AI', 'FLOW');

-- CreateEnum
CREATE TYPE "TelegramOutboundStatus" AS ENUM ('DRAFT', 'SCHEDULED', 'SENDING', 'SENT', 'FAILED', 'UNKNOWN', 'CANCELLED');

-- AlterEnum
ALTER TYPE "ConversationChannel" ADD VALUE 'TELEGRAM';

-- CreateTable
CREATE TABLE "TelegramBotConnection" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "username" TEXT,
    "displayName" TEXT NOT NULL,
    "encryptedToken" TEXT NOT NULL,
    "credentialRevision" INTEGER NOT NULL DEFAULT 1,
    "routeKey" TEXT NOT NULL,
    "webhookSecretDigest" TEXT NOT NULL,
    "encryptedWebhookSecret" TEXT NOT NULL,
    "webhookEpoch" INTEGER NOT NULL DEFAULT 1,
    "status" "TelegramConnectionStatus" NOT NULL DEFAULT 'SETUP_PENDING',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "lastCheckedAt" TIMESTAMP(3),
    "lastInboundAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TelegramBotConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TelegramUpdateReceipt" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "connectionId" TEXT NOT NULL,
    "updateId" TEXT NOT NULL,
    "payloadHash" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "webhookEpoch" INTEGER NOT NULL,
    "status" "TelegramReceiptStatus" NOT NULL DEFAULT 'PENDING',
    "claimToken" TEXT,
    "claimedAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3),
    "failureReason" TEXT,
    "processedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TelegramUpdateReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TelegramChatDestination" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "connectionId" TEXT NOT NULL,
    "chatId" TEXT NOT NULL,
    "type" "TelegramChatType" NOT NULL,
    "title" TEXT,
    "username" TEXT,
    "status" "TelegramDestinationStatus" NOT NULL DEFAULT 'OBSERVED',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "lastObservedAt" TIMESTAMP(3) NOT NULL,
    "authorizedAt" TIMESTAMP(3),
    "postingRightsCheckedAt" TIMESTAMP(3),
    "conversationId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TelegramChatDestination_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TelegramOutbound" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "connectionId" TEXT NOT NULL,
    "destinationId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "source" "TelegramOutboundSource" NOT NULL,
    "actorUserId" TEXT,
    "sourceId" TEXT,
    "requestKey" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "scheduledAt" TIMESTAMP(3),
    "status" "TelegramOutboundStatus" NOT NULL DEFAULT 'DRAFT',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "credentialRevision" INTEGER NOT NULL,
    "destinationRevision" INTEGER NOT NULL,
    "claimToken" TEXT,
    "claimedAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3),
    "providerMessageId" TEXT,
    "inboxMessageId" TEXT,
    "failureReason" TEXT,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TelegramOutbound_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TelegramBotConnection_botId_key" ON "TelegramBotConnection"("botId");

-- CreateIndex
CREATE UNIQUE INDEX "TelegramBotConnection_routeKey_key" ON "TelegramBotConnection"("routeKey");

-- CreateIndex
CREATE INDEX "TelegramBotConnection_tenantId_status_idx" ON "TelegramBotConnection"("tenantId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "TelegramBotConnection_tenantId_id_key" ON "TelegramBotConnection"("tenantId", "id");

-- CreateIndex
CREATE INDEX "TelegramUpdateReceipt_status_nextAttemptAt_createdAt_idx" ON "TelegramUpdateReceipt"("status", "nextAttemptAt", "createdAt");

-- CreateIndex
CREATE INDEX "TelegramUpdateReceipt_tenantId_connectionId_createdAt_idx" ON "TelegramUpdateReceipt"("tenantId", "connectionId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "TelegramUpdateReceipt_connectionId_updateId_key" ON "TelegramUpdateReceipt"("connectionId", "updateId");

-- CreateIndex
CREATE UNIQUE INDEX "TelegramUpdateReceipt_tenantId_id_key" ON "TelegramUpdateReceipt"("tenantId", "id");

-- CreateIndex
CREATE INDEX "TelegramChatDestination_tenantId_status_lastObservedAt_idx" ON "TelegramChatDestination"("tenantId", "status", "lastObservedAt");

-- CreateIndex
CREATE UNIQUE INDEX "TelegramChatDestination_connectionId_chatId_key" ON "TelegramChatDestination"("connectionId", "chatId");

-- CreateIndex
CREATE UNIQUE INDEX "TelegramChatDestination_tenantId_connectionId_id_key" ON "TelegramChatDestination"("tenantId", "connectionId", "id");

-- CreateIndex
CREATE INDEX "TelegramOutbound_status_scheduledAt_nextAttemptAt_idx" ON "TelegramOutbound"("status", "scheduledAt", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "TelegramOutbound_tenantId_connectionId_createdAt_idx" ON "TelegramOutbound"("tenantId", "connectionId", "createdAt");

-- CreateIndex
CREATE INDEX "TelegramOutbound_tenantId_conversationId_createdAt_idx" ON "TelegramOutbound"("tenantId", "conversationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "TelegramOutbound_tenantId_requestKey_key" ON "TelegramOutbound"("tenantId", "requestKey");

-- CreateIndex
CREATE UNIQUE INDEX "Conversation_tenantId_id_key" ON "Conversation"("tenantId", "id");

-- AddForeignKey
ALTER TABLE "TelegramBotConnection" ADD CONSTRAINT "TelegramBotConnection_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelegramBotConnection" ADD CONSTRAINT "TelegramBotConnection_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelegramUpdateReceipt" ADD CONSTRAINT "TelegramUpdateReceipt_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelegramUpdateReceipt" ADD CONSTRAINT "TelegramUpdateReceipt_tenantId_connectionId_fkey" FOREIGN KEY ("tenantId", "connectionId") REFERENCES "TelegramBotConnection"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelegramChatDestination" ADD CONSTRAINT "TelegramChatDestination_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelegramChatDestination" ADD CONSTRAINT "TelegramChatDestination_tenantId_connectionId_fkey" FOREIGN KEY ("tenantId", "connectionId") REFERENCES "TelegramBotConnection"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelegramChatDestination" ADD CONSTRAINT "TelegramChatDestination_tenantId_conversationId_fkey" FOREIGN KEY ("tenantId", "conversationId") REFERENCES "Conversation"("tenantId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelegramOutbound" ADD CONSTRAINT "TelegramOutbound_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelegramOutbound" ADD CONSTRAINT "TelegramOutbound_tenantId_connectionId_fkey" FOREIGN KEY ("tenantId", "connectionId") REFERENCES "TelegramBotConnection"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelegramOutbound" ADD CONSTRAINT "TelegramOutbound_tenantId_connectionId_destinationId_fkey" FOREIGN KEY ("tenantId", "connectionId", "destinationId") REFERENCES "TelegramChatDestination"("tenantId", "connectionId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelegramOutbound" ADD CONSTRAINT "TelegramOutbound_tenantId_conversationId_fkey" FOREIGN KEY ("tenantId", "conversationId") REFERENCES "Conversation"("tenantId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelegramOutbound" ADD CONSTRAINT "TelegramOutbound_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

