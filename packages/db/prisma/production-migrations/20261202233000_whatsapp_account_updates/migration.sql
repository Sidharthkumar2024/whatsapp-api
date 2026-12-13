-- CreateTable
CREATE TABLE "WhatsAppAccountEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "wabaId" TEXT NOT NULL,
    "phoneNumber" TEXT,
    "eventKey" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "providerEventAt" TIMESTAMP(3) NOT NULL,
    "facts" JSONB NOT NULL,
    "healthStatus" TEXT,
    "applied" BOOLEAN NOT NULL DEFAULT false,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatsAppAccountEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppAccountEvent_eventKey_key" ON "WhatsAppAccountEvent"("eventKey");

-- CreateIndex
CREATE INDEX "WhatsAppAccountEvent_tenantId_wabaId_providerEventAt_idx" ON "WhatsAppAccountEvent"("tenantId", "wabaId", "providerEventAt");

-- CreateIndex
CREATE INDEX "WhatsAppAccountEvent_tenantId_receivedAt_idx" ON "WhatsAppAccountEvent"("tenantId", "receivedAt");

-- CreateIndex
CREATE INDEX "Tenant_wabaId_idx" ON "Tenant"("wabaId");

-- CreateIndex
CREATE INDEX "WabaNumber_wabaId_idx" ON "WabaNumber"("wabaId");

-- AddForeignKey
ALTER TABLE "WhatsAppAccountEvent" ADD CONSTRAINT "WhatsAppAccountEvent_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

