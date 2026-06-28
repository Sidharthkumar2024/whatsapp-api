-- Idempotent Meta Lead Ad sync: one Lead per Meta lead id (nullable; many
-- existing leads keep NULL, which Postgres treats as distinct).
ALTER TABLE "Lead" ADD COLUMN "metaLeadId" TEXT;
CREATE UNIQUE INDEX "Lead_tenantId_metaLeadId_key" ON "Lead"("tenantId", "metaLeadId");
