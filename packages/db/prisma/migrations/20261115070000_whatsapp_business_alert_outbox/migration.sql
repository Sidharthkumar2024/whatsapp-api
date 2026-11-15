CREATE TABLE "WhatsAppBusinessAlertOutbox" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "payload" JSONB,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "enqueuedAt" TIMESTAMP(3),

    CONSTRAINT "WhatsAppBusinessAlertOutbox_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "WhatsAppBusinessAlertOutbox_enqueuedAt_nextAttemptAt_id_idx" ON "WhatsAppBusinessAlertOutbox"("enqueuedAt", "nextAttemptAt", "id");
CREATE INDEX "WhatsAppBusinessAlertOutbox_tenantId_idx" ON "WhatsAppBusinessAlertOutbox"("tenantId");

ALTER TABLE "WhatsAppBusinessAlertOutbox" ADD CONSTRAINT "WhatsAppBusinessAlertOutbox_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
