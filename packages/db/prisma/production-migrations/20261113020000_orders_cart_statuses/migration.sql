-- Additive: Packed / Delivered order statuses, WhatsApp cart orders, and
-- customer notification bookkeeping (ADR-074).
ALTER TYPE "OrderStatus" ADD VALUE IF NOT EXISTS 'PACKED' AFTER 'PAID';
ALTER TYPE "OrderStatus" ADD VALUE IF NOT EXISTS 'DELIVERED' AFTER 'SHIPPED';

ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "source" TEXT NOT NULL DEFAULT 'MANUAL';
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "sourceMessageId" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "metaCatalogId" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "notifiedStatus" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "notifiedAt" TIMESTAMP(3);
CREATE UNIQUE INDEX IF NOT EXISTS "Order_sourceMessageId_key" ON "Order"("sourceMessageId");

ALTER TABLE "OrderItem" ADD COLUMN IF NOT EXISTS "retailerId" TEXT;
