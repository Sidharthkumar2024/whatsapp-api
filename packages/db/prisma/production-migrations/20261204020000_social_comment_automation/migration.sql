-- CreateEnum
CREATE TYPE "SocialCommentStatus" AS ENUM ('READY', 'SENDING', 'SENT', 'FAILED', 'SKIPPED', 'HANDOFF', 'UNKNOWN');

-- AlterTable
ALTER TABLE "SocialAccount" ADD COLUMN     "oauthAuthorizedUserId" TEXT,
ADD COLUMN     "oauthGrantedAt" TIMESTAMP(3),
ADD COLUMN     "oauthGrantedScopes" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "SocialCommentSettings" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "enabledAt" TIMESTAMP(3),
    "consentAt" TIMESTAMP(3),
    "enabledByUserId" TEXT,
    "accountFingerprint" TEXT,
    "policyRevision" INTEGER NOT NULL DEFAULT 1,
    "allOwnVideos" BOOLEAN NOT NULL DEFAULT false,
    "videoIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "dailyCap" INTEGER NOT NULL DEFAULT 10,
    "nextPollAt" TIMESTAMP(3),
    "pollLeaseUntil" TIMESTAMP(3),
    "pollLeaseToken" TEXT,
    "pollPageToken" TEXT,
    "scanBoundaryAt" TIMESTAMP(3),
    "scanHeadAt" TIMESTAMP(3),
    "lastPollAt" TIMESTAMP(3),
    "lastSuccessAt" TIMESTAMP(3),
    "backlog" BOOLEAN NOT NULL DEFAULT false,
    "errorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SocialCommentSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SocialCommentRule" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "settingsId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "matchType" TEXT NOT NULL DEFAULT 'CONTAINS',
    "keywords" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "replyText" TEXT NOT NULL,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SocialCommentRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SocialCommentReceipt" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "settingsId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "videoId" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "commentId" TEXT NOT NULL,
    "publishedAt" TIMESTAMP(3) NOT NULL,
    "commentText" TEXT,
    "commentHash" TEXT NOT NULL,
    "authorChannelId" TEXT,
    "ruleId" TEXT,
    "ruleRevision" INTEGER,
    "settingsRevision" INTEGER NOT NULL,
    "replyText" TEXT,
    "status" "SocialCommentStatus" NOT NULL DEFAULT 'SKIPPED',
    "reason" TEXT,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "claimToken" TEXT,
    "claimedAt" TIMESTAMP(3),
    "providerReplyId" TEXT,
    "sentAt" TIMESTAMP(3),
    "lastVerifiedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SocialCommentReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SocialCommentSettings_enabled_nextPollAt_idx" ON "SocialCommentSettings"("enabled", "nextPollAt");

-- CreateIndex
CREATE UNIQUE INDEX "SocialCommentSettings_tenantId_accountId_key" ON "SocialCommentSettings"("tenantId", "accountId");

-- CreateIndex
CREATE UNIQUE INDEX "SocialCommentSettings_tenantId_id_key" ON "SocialCommentSettings"("tenantId", "id");

-- CreateIndex
CREATE INDEX "SocialCommentRule_tenantId_settingsId_enabled_priority_idx" ON "SocialCommentRule"("tenantId", "settingsId", "enabled", "priority");

-- CreateIndex
CREATE UNIQUE INDEX "SocialCommentRule_tenantId_id_key" ON "SocialCommentRule"("tenantId", "id");

-- CreateIndex
CREATE INDEX "SocialCommentReceipt_tenantId_accountId_createdAt_idx" ON "SocialCommentReceipt"("tenantId", "accountId", "createdAt");

-- CreateIndex
CREATE INDEX "SocialCommentReceipt_status_nextAttemptAt_idx" ON "SocialCommentReceipt"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "SocialCommentReceipt_expiresAt_idx" ON "SocialCommentReceipt"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "SocialCommentReceipt_tenantId_accountId_commentId_key" ON "SocialCommentReceipt"("tenantId", "accountId", "commentId");

-- AddForeignKey
ALTER TABLE "SocialCommentRule" ADD CONSTRAINT "SocialCommentRule_tenantId_settingsId_fkey" FOREIGN KEY ("tenantId", "settingsId") REFERENCES "SocialCommentSettings"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialCommentReceipt" ADD CONSTRAINT "SocialCommentReceipt_tenantId_settingsId_fkey" FOREIGN KEY ("tenantId", "settingsId") REFERENCES "SocialCommentSettings"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialCommentReceipt" ADD CONSTRAINT "SocialCommentReceipt_tenantId_ruleId_fkey" FOREIGN KEY ("tenantId", "ruleId") REFERENCES "SocialCommentRule"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

