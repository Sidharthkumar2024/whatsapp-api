CREATE TABLE "PartnerCoupon" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "usageType" TEXT NOT NULL DEFAULT 'MULTI_USE',
    "discountType" TEXT NOT NULL,
    "discountValue" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "minimumAmount" INTEGER NOT NULL DEFAULT 0,
    "maxDiscountAmount" INTEGER,
    "maxRedemptions" INTEGER,
    "redeemedCount" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "startsAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PartnerCoupon_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PartnerCoupon_tenantId_code_key"
    ON "PartnerCoupon"("tenantId", "code");

CREATE INDEX "PartnerCoupon_tenantId_status_createdAt_idx"
    ON "PartnerCoupon"("tenantId", "status", "createdAt");

ALTER TABLE "PartnerCoupon"
    ADD CONSTRAINT "PartnerCoupon_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
