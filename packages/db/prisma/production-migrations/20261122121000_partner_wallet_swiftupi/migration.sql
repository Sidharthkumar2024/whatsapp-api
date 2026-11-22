ALTER TYPE "PaymentGateway" ADD VALUE 'SWIFTUPI';

ALTER TABLE "PaymentOrder"
  ADD COLUMN "swiftUpiCredentialId" TEXT,
  ADD COLUMN "swiftUpiCheckoutUrl" TEXT,
  ADD COLUMN "swiftUpiExpiresAt" TIMESTAMP(3),
  ADD COLUMN "swiftUpiNextCheckAt" TIMESTAMP(3);

CREATE INDEX "PaymentOrder_gateway_status_swiftUpiNextCheckAt_idx"
  ON "PaymentOrder"("gateway", "status", "swiftUpiNextCheckAt");
