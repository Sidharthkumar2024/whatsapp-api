ALTER TABLE "PaymentOrder"
  ADD COLUMN "walletCreditAmount" INTEGER,
  ADD COLUMN "discountAmount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "couponId" TEXT,
  ADD COLUMN "couponCode" TEXT;

CREATE INDEX "PaymentOrder_couponId_idx" ON "PaymentOrder"("couponId");

CREATE TABLE "PartnerCouponRedemption" (
  "id" TEXT NOT NULL,
  "couponId" TEXT NOT NULL,
  "partnerTenantId" TEXT NOT NULL,
  "customerTenantId" TEXT NOT NULL,
  "paymentOrderId" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "usageType" TEXT NOT NULL,
  "originalAmount" INTEGER NOT NULL,
  "discountAmount" INTEGER NOT NULL,
  "finalAmount" INTEGER NOT NULL,
  "currency" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "redeemedAt" TIMESTAMP(3),
  "releasedAt" TIMESTAMP(3),
  "releaseReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "PartnerCouponRedemption_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PartnerCouponRedemption_paymentOrderId_fkey"
    FOREIGN KEY ("paymentOrderId") REFERENCES "PaymentOrder"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "PartnerCouponRedemption_status_check"
    CHECK ("status" IN ('PENDING', 'REDEEMED', 'RELEASED')),
  CONSTRAINT "PartnerCouponRedemption_amounts_check"
    CHECK (
      "originalAmount" > 0 AND
      "discountAmount" >= 0 AND
      "finalAmount" > 0 AND
      "finalAmount" = "originalAmount" - "discountAmount"
    )
);

CREATE UNIQUE INDEX "PartnerCouponRedemption_paymentOrderId_key"
  ON "PartnerCouponRedemption"("paymentOrderId");
CREATE INDEX "PartnerCouponRedemption_couponId_status_idx"
  ON "PartnerCouponRedemption"("couponId", "status");
CREATE INDEX "PartnerCouponRedemption_customerTenantId_couponId_status_idx"
  ON "PartnerCouponRedemption"("customerTenantId", "couponId", "status");
CREATE INDEX "PartnerCouponRedemption_partnerTenantId_createdAt_idx"
  ON "PartnerCouponRedemption"("partnerTenantId", "createdAt");

ALTER TABLE "PaymentOrder"
  ADD CONSTRAINT "PaymentOrder_discountAmount_check"
    CHECK ("discountAmount" >= 0 AND "discountAmount" <= "amount" + "discountAmount"),
  ADD CONSTRAINT "PaymentOrder_walletCreditAmount_check"
    CHECK (
      "walletCreditAmount" IS NULL OR
      ("walletCreditAmount" > 0 AND "walletCreditAmount" = "amount" + "discountAmount")
    );
