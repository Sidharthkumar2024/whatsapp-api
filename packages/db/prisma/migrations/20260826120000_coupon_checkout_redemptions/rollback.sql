ALTER TABLE "PaymentOrder"
  DROP CONSTRAINT IF EXISTS "PaymentOrder_walletCreditAmount_check",
  DROP CONSTRAINT IF EXISTS "PaymentOrder_discountAmount_check";

DROP TABLE IF EXISTS "PartnerCouponRedemption";
DROP INDEX IF EXISTS "PaymentOrder_couponId_idx";

ALTER TABLE "PaymentOrder"
  DROP COLUMN IF EXISTS "couponCode",
  DROP COLUMN IF EXISTS "couponId",
  DROP COLUMN IF EXISTS "discountAmount",
  DROP COLUMN IF EXISTS "walletCreditAmount";
