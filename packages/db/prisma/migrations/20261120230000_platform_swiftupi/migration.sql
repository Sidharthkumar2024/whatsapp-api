CREATE TYPE "CustomerPlanCheckoutGateway" AS ENUM ('RAZORPAY', 'SWIFTUPI');

ALTER TABLE "CustomerPlanCheckout"
  ADD COLUMN "gateway" "CustomerPlanCheckoutGateway" NOT NULL DEFAULT 'RAZORPAY',
  ADD COLUMN "gatewayCredentialId" TEXT;
