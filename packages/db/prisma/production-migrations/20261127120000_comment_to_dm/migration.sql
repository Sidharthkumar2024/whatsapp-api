-- AlterTable
ALTER TABLE "InstagramAutoReply" ADD COLUMN "platform" TEXT NOT NULL DEFAULT 'INSTAGRAM',
ADD COLUMN "postIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "publicReply" TEXT,
ADD COLUMN "hitCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "lastHitAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "CommentReplyLog" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "commentId" TEXT NOT NULL,
    "postId" TEXT,
    "ruleId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CommentReplyLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CommentReplyLog_platform_commentId_key" ON "CommentReplyLog"("platform", "commentId");

-- CreateIndex
CREATE INDEX "CommentReplyLog_tenantId_createdAt_idx" ON "CommentReplyLog"("tenantId", "createdAt");
