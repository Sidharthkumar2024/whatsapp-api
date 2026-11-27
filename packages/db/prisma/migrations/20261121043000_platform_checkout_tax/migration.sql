ALTER TABLE "PlatformSetting"
  ADD COLUMN "customerPlanCheckoutTaxBps" INTEGER,
  ADD CONSTRAINT "PlatformSetting_customerPlanCheckoutTaxBps_check"
    CHECK ("customerPlanCheckoutTaxBps" BETWEEN 0 AND 10000);
