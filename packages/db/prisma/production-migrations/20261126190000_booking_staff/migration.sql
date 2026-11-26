-- ADR-091: per-staff calendars. Additive only.
CREATE TABLE IF NOT EXISTS "BookingStaff" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "displayName" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "weekly" JSONB,
  "serviceIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "capacity" INTEGER NOT NULL DEFAULT 1,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "BookingStaff_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "BookingStaff_tenantId_userId_key" ON "BookingStaff"("tenantId", "userId");
CREATE INDEX IF NOT EXISTS "BookingStaff_tenantId_active_idx" ON "BookingStaff"("tenantId", "active");
ALTER TABLE "BookingBlock" ADD COLUMN IF NOT EXISTS "staffUserId" TEXT;
ALTER TABLE "BookingHold" ADD COLUMN IF NOT EXISTS "staffUserId" TEXT;
