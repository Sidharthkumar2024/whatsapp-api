-- Macros (Settings → Macros) — saved multi-action snippets.
CREATE TABLE "Macro" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "actions" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Macro_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Macro_tenantId_name_key" ON "Macro"("tenantId", "name");
CREATE INDEX "Macro_tenantId_idx" ON "Macro"("tenantId");
