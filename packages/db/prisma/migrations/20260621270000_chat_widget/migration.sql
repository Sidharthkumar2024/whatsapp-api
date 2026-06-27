-- Embeddable WhatsApp chat widget.
CREATE TABLE "ChatWidget" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phoneNumber" TEXT NOT NULL,
    "prefilledMessage" TEXT,
    "welcomeMessage" TEXT,
    "buttonLabel" TEXT NOT NULL DEFAULT 'Chat with us',
    "color" TEXT NOT NULL DEFAULT '#25D366',
    "position" TEXT NOT NULL DEFAULT 'right',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ChatWidget_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ChatWidget_tenantId_idx" ON "ChatWidget"("tenantId");
