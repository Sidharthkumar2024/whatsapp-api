ALTER TABLE "Label" ADD COLUMN "parentId" TEXT;
CREATE UNIQUE INDEX "Label_tenantId_id_key" ON "Label"("tenantId", "id");
CREATE INDEX "Label_tenantId_parentId_idx" ON "Label"("tenantId", "parentId");
ALTER TABLE "Label" ADD CONSTRAINT "Label_tenantId_parentId_fkey" FOREIGN KEY ("tenantId", "parentId")
    REFERENCES "Label"("tenantId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;
