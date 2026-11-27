ALTER TABLE "KnowledgeBaseEntry" ADD COLUMN "resyncInterval" TEXT, ADD COLUMN "nextResyncAt" TIMESTAMP(3);
CREATE INDEX "KnowledgeBaseEntry_nextResyncAt_idx" ON "KnowledgeBaseEntry"("nextResyncAt");
