-- Additive: Google Sheets "send a template for each new row" log (ADR-084).
CREATE TABLE IF NOT EXISTS "SheetRowSend" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "integrationId" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "rowNumber" INTEGER NOT NULL,
    "phone" TEXT,
    "outcome" TEXT NOT NULL,
    "messageId" TEXT,
    "detail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SheetRowSend_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "SheetRowSend_integrationId_fingerprint_key" ON "SheetRowSend"("integrationId", "fingerprint");
CREATE INDEX IF NOT EXISTS "SheetRowSend_integrationId_createdAt_idx" ON "SheetRowSend"("integrationId", "createdAt");
