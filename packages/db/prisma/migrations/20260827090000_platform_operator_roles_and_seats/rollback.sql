DROP TABLE IF EXISTS "PlatformStaffPolicy";

ALTER TABLE "User"
  DROP COLUMN IF EXISTS "platformRole";

DROP TYPE IF EXISTS "PlatformRole";
