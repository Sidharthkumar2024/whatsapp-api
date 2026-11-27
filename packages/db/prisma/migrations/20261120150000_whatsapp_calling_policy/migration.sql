-- CreateTable
CREATE TABLE "WhatsAppCallingPolicy" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "wabaNumberId" TEXT NOT NULL,
    "phoneNumberId" TEXT NOT NULL,
    "wabaId" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "activeConfig" JSONB,
    "pendingConfig" JSONB,
    "pendingMetaBaseline" JSONB,
    "syncState" TEXT NOT NULL DEFAULT 'DRAFT',
    "operationId" TEXT,
    "operationStartedAt" TIMESTAMP(3),
    "metaSnapshot" JSONB,
    "metaCheckedAt" TIMESTAMP(3),
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsAppCallingPolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppCallRingPreference" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "wabaNumberId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "ringEnabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsAppCallRingPreference_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppCallingPolicy_wabaNumberId_key" ON "WhatsAppCallingPolicy"("wabaNumberId");

-- CreateIndex
CREATE INDEX "WhatsAppCallingPolicy_tenantId_idx" ON "WhatsAppCallingPolicy"("tenantId");

-- CreateIndex
CREATE INDEX "WhatsAppCallRingPreference_tenantId_userId_idx" ON "WhatsAppCallRingPreference"("tenantId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppCallRingPreference_wabaNumberId_userId_key" ON "WhatsAppCallRingPreference"("wabaNumberId", "userId");

-- AddForeignKey
ALTER TABLE "WhatsAppCallingPolicy" ADD CONSTRAINT "WhatsAppCallingPolicy_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppCallingPolicy" ADD CONSTRAINT "WhatsAppCallingPolicy_wabaNumberId_fkey" FOREIGN KEY ("wabaNumberId") REFERENCES "WabaNumber"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppCallRingPreference" ADD CONSTRAINT "WhatsAppCallRingPreference_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppCallRingPreference" ADD CONSTRAINT "WhatsAppCallRingPreference_wabaNumberId_fkey" FOREIGN KEY ("wabaNumberId") REFERENCES "WabaNumber"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppCallRingPreference" ADD CONSTRAINT "WhatsAppCallRingPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
