ALTER TABLE "PartnerCommission"
  DROP CONSTRAINT IF EXISTS "PartnerCommission_settlementId_fkey";
DROP INDEX IF EXISTS "PartnerCommission_settlementId_idx";
ALTER TABLE "PartnerCommission"
  DROP COLUMN IF EXISTS "settlementId";

DROP TABLE IF EXISTS "PartnerSettlement";
DROP TABLE IF EXISTS "PartnerTaxProfile";
DROP TYPE IF EXISTS "PartnerSettlementStatus";
