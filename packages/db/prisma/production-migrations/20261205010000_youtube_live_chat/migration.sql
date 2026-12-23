-- CreateTable
CREATE TABLE "YouTubeLiveChatSettings" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "videoId" TEXT NOT NULL,
    "liveChatId" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "enabledAt" TIMESTAMP(3),
    "consentAt" TIMESTAMP(3),
    "enabledByUserId" TEXT,
    "accountFingerprint" TEXT,
    "policyRevision" INTEGER NOT NULL DEFAULT 0,
    "rules" JSONB NOT NULL DEFAULT '[]',
    "dailyCap" INTEGER NOT NULL DEFAULT 20,
    "nextPollAt" TIMESTAMP(3),
    "pollPageToken" TEXT,
    "pollLeaseUntil" TIMESTAMP(3),
    "pollLeaseToken" TEXT,
    "lastPollAt" TIMESTAMP(3),
    "lastSuccessAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "errorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "YouTubeLiveChatSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "YouTubeLiveChatReceipt" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "settingsId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "videoId" TEXT NOT NULL,
    "liveChatId" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "authorChannelId" TEXT,
    "publishedAt" TIMESTAMP(3) NOT NULL,
    "messageText" TEXT,
    "messageHash" TEXT NOT NULL,
    "ruleKey" TEXT,
    "settingsRevision" INTEGER NOT NULL,
    "replyText" TEXT,
    "status" "SocialCommentStatus" NOT NULL DEFAULT 'SKIPPED',
    "reason" TEXT,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "claimToken" TEXT,
    "claimedAt" TIMESTAMP(3),
    "providerReplyId" TEXT,
    "sentAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "YouTubeLiveChatReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "YouTubeLiveChatSettings_enabled_nextPollAt_idx" ON "YouTubeLiveChatSettings"("enabled", "nextPollAt");

-- CreateIndex
CREATE UNIQUE INDEX "YouTubeLiveChatSettings_tenantId_accountId_videoId_key" ON "YouTubeLiveChatSettings"("tenantId", "accountId", "videoId");

-- CreateIndex
CREATE UNIQUE INDEX "YouTubeLiveChatSettings_tenantId_id_key" ON "YouTubeLiveChatSettings"("tenantId", "id");

-- CreateIndex
CREATE INDEX "YouTubeLiveChatReceipt_tenantId_accountId_createdAt_idx" ON "YouTubeLiveChatReceipt"("tenantId", "accountId", "createdAt");

-- CreateIndex
CREATE INDEX "YouTubeLiveChatReceipt_tenantId_accountId_status_claimedAt_idx" ON "YouTubeLiveChatReceipt"("tenantId", "accountId", "status", "claimedAt");

-- CreateIndex
CREATE INDEX "YouTubeLiveChatReceipt_status_nextAttemptAt_idx" ON "YouTubeLiveChatReceipt"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "YouTubeLiveChatReceipt_expiresAt_idx" ON "YouTubeLiveChatReceipt"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "YouTubeLiveChatReceipt_tenantId_accountId_messageId_key" ON "YouTubeLiveChatReceipt"("tenantId", "accountId", "messageId");

-- AddForeignKey
ALTER TABLE "YouTubeLiveChatReceipt" ADD CONSTRAINT "YouTubeLiveChatReceipt_tenantId_settingsId_fkey" FOREIGN KEY ("tenantId", "settingsId") REFERENCES "YouTubeLiveChatSettings"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

