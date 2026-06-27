-- WhatsApp Forms (Google-Form-style builder → Meta WhatsApp Flows).
CREATE TABLE "WhatsAppForm" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "questions" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "WhatsAppForm_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "WhatsAppForm_tenantId_idx" ON "WhatsAppForm"("tenantId");
