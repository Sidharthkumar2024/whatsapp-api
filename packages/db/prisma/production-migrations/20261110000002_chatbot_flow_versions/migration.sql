BEGIN;

ALTER TABLE "ChatbotFlow"
  ADD COLUMN "draft" JSONB,
  ADD COLUMN "editRevision" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "runtimeVersion" INTEGER;

ALTER TABLE "FlowRun" ADD COLUMN "flowVersion" INTEGER;

CREATE UNIQUE INDEX "ChatbotFlow_tenantId_id_key" ON "ChatbotFlow"("tenantId", "id");

CREATE TABLE "ChatbotFlowVersion" (
  "tenantId" TEXT NOT NULL,
  "flowId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "nodes" TEXT NOT NULL,
  "edges" TEXT,
  "trigger" TEXT NOT NULL,
  "triggerKeywords" TEXT[],
  "timeoutMinutes" INTEGER NOT NULL,
  "fallbackMessage" TEXT,
  "aiIntentEnabled" BOOLEAN NOT NULL,
  "aiIntentModels" TEXT,
  "kind" TEXT NOT NULL,
  "note" TEXT,
  "authorName" TEXT,
  "sourceVersion" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ChatbotFlowVersion_pkey" PRIMARY KEY ("tenantId", "flowId", "version"),
  CONSTRAINT "ChatbotFlowVersion_tenantId_flowId_fkey"
    FOREIGN KEY ("tenantId", "flowId") REFERENCES "ChatbotFlow"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- Preserve the configuration used by live bots and conversations already in flight.
-- Future, unstarted jobs still pick the live version when their worker claims them.
INSERT INTO "ChatbotFlowVersion" (
  "tenantId", "flowId", "version", "nodes", "edges", "trigger", "triggerKeywords",
  "timeoutMinutes", "fallbackMessage", "aiIntentEnabled", "aiIntentModels", "kind"
)
SELECT f."tenantId", f."id", 1, f."nodes", f."edges", f."trigger", f."triggerKeywords",
  f."timeoutMinutes", f."fallbackMessage", f."aiIntentEnabled", f."aiIntentModels", 'BASELINE'
FROM "ChatbotFlow" f
WHERE f."isPublished" OR f."isActive" OR EXISTS (
  SELECT 1 FROM "FlowRun" r
  WHERE r."tenantId" = f."tenantId" AND r."flowId" = f."id"
    AND (r."status" = 'RUNNING' OR (r."status" = 'WAITING' AND r."trail" <> '[]'))
);

UPDATE "ChatbotFlow" f
SET "runtimeVersion" = v."version"
FROM "ChatbotFlowVersion" v
WHERE v."tenantId" = f."tenantId" AND v."flowId" = f."id";

UPDATE "FlowRun" r
SET "flowVersion" = v."version"
FROM "ChatbotFlowVersion" v
WHERE v."tenantId" = r."tenantId" AND v."flowId" = r."flowId"
  AND (r."status" = 'RUNNING' OR (r."status" = 'WAITING' AND r."trail" <> '[]'));

COMMIT;
