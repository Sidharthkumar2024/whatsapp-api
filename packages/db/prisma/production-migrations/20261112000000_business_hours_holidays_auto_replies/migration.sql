-- Business hours: closed dates (split shifts live inside the existing schedule JSON).
ALTER TABLE "BusinessHours" ADD COLUMN "holidays" JSONB NOT NULL DEFAULT '[]';

-- Throttle for the built-in away message.
ALTER TABLE "Conversation" ADD COLUMN "lastAwayReplyAt" TIMESTAMP(3);

-- Built-in welcome and away messages, one row per tenant.
CREATE TABLE "InboxAutoReply" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "welcomeEnabled" BOOLEAN NOT NULL DEFAULT false,
    "welcomeText" TEXT,
    "welcomeFlowId" TEXT,
    "awayEnabled" BOOLEAN NOT NULL DEFAULT false,
    "awayText" TEXT,
    "awayEveryHours" INTEGER NOT NULL DEFAULT 4,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "InboxAutoReply_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "InboxAutoReply_tenantId_key" ON "InboxAutoReply"("tenantId");
ALTER TABLE "InboxAutoReply" ADD CONSTRAINT "InboxAutoReply_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
