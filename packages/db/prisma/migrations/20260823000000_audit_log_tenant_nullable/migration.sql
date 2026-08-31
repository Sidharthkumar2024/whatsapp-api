-- Platform-level auditing: allow AuditLog rows with no tenant (actor tenantId = null,
-- e.g. SuperAdmin managing platform staff). Backward compatible — existing rows keep
-- their tenantId; the FK stays but becomes nullable.
ALTER TABLE "AuditLog" ALTER COLUMN "tenantId" DROP NOT NULL;
