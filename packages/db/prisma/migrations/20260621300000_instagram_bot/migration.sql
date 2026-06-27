-- Instagram connection + keyword auto-reply rules (DM bot, comment→DM).
CREATE TABLE "InstagramAccount" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "igUserId" TEXT,
    "username" TEXT,
    "pageId" TEXT,
    "accessToken" TEXT,
    "connected" BOOLEAN NOT NULL DEFAULT false,
    "connectedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "InstagramAccount_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "InstagramAccount_tenantId_key" ON "InstagramAccount"("tenantId");

CREATE TABLE "InstagramAutoReply" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "trigger" TEXT NOT NULL DEFAULT 'DM',
    "replyVia" TEXT NOT NULL DEFAULT 'DM',
    "matchType" TEXT NOT NULL DEFAULT 'CONTAINS',
    "keywords" TEXT[],
    "responseText" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "InstagramAutoReply_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "InstagramAutoReply_tenantId_idx" ON "InstagramAutoReply"("tenantId");
