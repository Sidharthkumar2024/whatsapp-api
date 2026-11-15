CREATE TYPE "PlatformRole" AS ENUM (
  'OWNER',
  'OPERATIONS',
  'FINANCE',
  'SUPPORT',
  'AUDITOR'
);

ALTER TABLE "User"
  ADD COLUMN "platformRole" "PlatformRole";

CREATE TABLE "PlatformStaffPolicy" (
  "tenantId" TEXT NOT NULL,
  "maxSeats" INTEGER NOT NULL DEFAULT 10,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "PlatformStaffPolicy_pkey" PRIMARY KEY ("tenantId")
);

ALTER TABLE "PlatformStaffPolicy"
  ADD CONSTRAINT "PlatformStaffPolicy_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- Existing platform administrators are the original owners. This explicit
-- backfill makes the invariant visible in SQL while the API still treats null
-- as OWNER for deployments rolling through mixed application versions.
UPDATE "User"
SET "platformRole" = 'OWNER'
WHERE "role" = 'SUPER_ADMIN';

