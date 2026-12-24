-- More payment gateways for links in chat (ADR-136). Additive only.
ALTER TYPE "SecretProvider" ADD VALUE IF NOT EXISTS 'CASHFREE';
ALTER TYPE "SecretProvider" ADD VALUE IF NOT EXISTS 'PHONEPE';
CREATE INDEX IF NOT EXISTS "Order_status_createdAt_idx" ON "Order"("status", "createdAt");
