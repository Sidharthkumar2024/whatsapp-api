CREATE TABLE "KnowledgeBase" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "name" TEXT NOT NULL,
  "description" TEXT
);
CREATE UNIQUE INDEX "KnowledgeBase_tenantId_id_key" ON "KnowledgeBase"("tenantId", "id");
CREATE UNIQUE INDEX "KnowledgeBase_tenantId_name_key" ON "KnowledgeBase"("tenantId", "name");
ALTER TABLE "KnowledgeBaseEntry" ADD COLUMN "knowledgeBaseId" TEXT;
ALTER TABLE "KnowledgeBaseEntry" ADD CONSTRAINT "KnowledgeBaseEntry_tenantId_knowledgeBaseId_fkey"
  FOREIGN KEY ("tenantId", "knowledgeBaseId") REFERENCES "KnowledgeBase"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "KnowledgeBaseEntry_tenantId_knowledgeBaseId_idx" ON "KnowledgeBaseEntry"("tenantId", "knowledgeBaseId");
