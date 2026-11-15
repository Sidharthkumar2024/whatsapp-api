-- Additive: history of quality rating / messaging limit changes per number.
CREATE TABLE IF NOT EXISTS "WabaNumberHealthEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "wabaNumberId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "previous" TEXT,
    "current" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WabaNumberHealthEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "WabaNumberHealthEvent_tenantId_wabaNumberId_createdAt_idx" ON "WabaNumberHealthEvent"("tenantId", "wabaNumberId", "createdAt");
DO $$ BEGIN
  ALTER TABLE "WabaNumberHealthEvent" ADD CONSTRAINT "WabaNumberHealthEvent_wabaNumberId_fkey" FOREIGN KEY ("wabaNumberId") REFERENCES "WabaNumber"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
