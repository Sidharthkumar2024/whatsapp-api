-- Custom attribute definitions (Settings → Custom Attributes).
CREATE TABLE "CustomAttribute" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "appliesTo" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'TEXT',
    "description" TEXT,
    "options" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CustomAttribute_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CustomAttribute_tenantId_appliesTo_key_key" ON "CustomAttribute"("tenantId", "appliesTo", "key");
CREATE INDEX "CustomAttribute_tenantId_appliesTo_idx" ON "CustomAttribute"("tenantId", "appliesTo");
