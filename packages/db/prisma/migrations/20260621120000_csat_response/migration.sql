-- Customer-satisfaction survey responses (Reports → CSAT). One per conversation.
CREATE TABLE "CsatResponse" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "contactName" TEXT,
    "agentName" TEXT,
    "rating" INTEGER NOT NULL,
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CsatResponse_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CsatResponse_conversationId_key" ON "CsatResponse"("conversationId");
CREATE INDEX "CsatResponse_tenantId_createdAt_idx" ON "CsatResponse"("tenantId", "createdAt");
