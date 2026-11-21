-- Keep the paid coverage interval and the upgrade quote on the verified order.
ALTER TABLE "CustomerPlanCheckout"
  ADD COLUMN "creditInPaisa" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "planPriceInPaisa" INTEGER,
  ADD COLUMN "paidPeriodStart" TIMESTAMP(3),
  ADD COLUMN "paidPeriodEnd" TIMESTAMP(3),
  ADD COLUMN "upgradeFrom" JSONB,
  ADD CONSTRAINT "CustomerPlanCheckout_credit_check" CHECK (
    "creditInPaisa" >= 0 AND (
      ("planPriceInPaisa" IS NULL AND "creditInPaisa" = 0) OR
      ("planPriceInPaisa" IS NOT NULL AND "planPriceInPaisa"::BIGINT = "subtotalInPaisa"::BIGINT + "creditInPaisa")
    )
  ),
  ADD CONSTRAINT "CustomerPlanCheckout_paid_period_check" CHECK (
    ("paidPeriodStart" IS NULL AND "paidPeriodEnd" IS NULL) OR
    ("paidPeriodStart" IS NOT NULL AND "paidPeriodEnd" IS NOT NULL AND "paidPeriodEnd" > "paidPeriodStart")
  );

CREATE INDEX "CustomerPlanCheckout_tenantId_subscriptionId_status_idx" ON "CustomerPlanCheckout"("tenantId", "subscriptionId", "status");

CREATE TABLE "CustomerPlanDowngrade" (
  "tenantId" TEXT NOT NULL,
  "subscriptionId" TEXT NOT NULL,
  "sourcePlanId" TEXT NOT NULL,
  "targetPlanId" TEXT NOT NULL,
  "effectiveAt" TIMESTAMP(3) NOT NULL,
  "createdByUserId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "CustomerPlanDowngrade_pkey" PRIMARY KEY ("tenantId"),
  CONSTRAINT "CustomerPlanDowngrade_tenantId_fkey" FOREIGN KEY ("tenantId")
    REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "CustomerPlanDowngrade_effectiveAt_idx" ON "CustomerPlanDowngrade"("effectiveAt");
