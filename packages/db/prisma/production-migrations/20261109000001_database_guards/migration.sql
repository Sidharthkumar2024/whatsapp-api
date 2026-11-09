-- Preserve database guards from the historical SQL that Prisma cannot model.
BEGIN;

CREATE UNIQUE INDEX "CreditLine_tenantId_active_unique"
  ON "CreditLine"("tenantId") WHERE "status" = 'ACTIVE';

ALTER TABLE "Campaign"
  ADD CONSTRAINT "Campaign_abAllocationPercent_check"
  CHECK ("abAllocationPercent" IS NULL OR "abAllocationPercent" BETWEEN 1 AND 99);

ALTER TABLE "PartnerCouponRedemption"
  ADD CONSTRAINT "PartnerCouponRedemption_status_check"
    CHECK ("status" IN ('PENDING', 'REDEEMED', 'RELEASED')),
  ADD CONSTRAINT "PartnerCouponRedemption_amounts_check"
    CHECK ("originalAmount" > 0 AND "discountAmount" >= 0 AND "finalAmount" > 0
      AND "finalAmount" = "originalAmount" - "discountAmount");

ALTER TABLE "PaymentOrder"
  ADD CONSTRAINT "PaymentOrder_discountAmount_check"
    CHECK ("discountAmount" >= 0 AND "discountAmount" <= "amount" + "discountAmount"),
  ADD CONSTRAINT "PaymentOrder_walletCreditAmount_check"
    CHECK ("walletCreditAmount" IS NULL OR
      ("walletCreditAmount" > 0 AND "walletCreditAmount" = "amount" + "discountAmount"));

CREATE FUNCTION "applyCustomAttributeDefaults"()
RETURNS TRIGGER AS $$
DECLARE
  defaults JSONB;
  explicit_values JSONB;
  merged_values JSONB;
BEGIN
  SELECT COALESCE(jsonb_object_agg("key", "defaultValue"), '{}'::jsonb)
    INTO defaults
    FROM "CustomAttribute"
   WHERE "tenantId" = NEW."tenantId"
     AND "appliesTo" = TG_ARGV[0]
     AND "defaultValue" IS NOT NULL;

  explicit_values := COALESCE(NULLIF(NEW."customFields", '')::jsonb, '{}'::jsonb);
  merged_values := defaults || explicit_values;
  IF merged_values <> '{}'::jsonb THEN
    NEW."customFields" := merged_values::text;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "Contact_apply_custom_attribute_defaults"
BEFORE INSERT ON "Contact" FOR EACH ROW
EXECUTE FUNCTION "applyCustomAttributeDefaults"('CONTACT');

CREATE TRIGGER "Conversation_apply_custom_attribute_defaults"
BEFORE INSERT ON "Conversation" FOR EACH ROW
EXECUTE FUNCTION "applyCustomAttributeDefaults"('CONVERSATION');

COMMIT;
