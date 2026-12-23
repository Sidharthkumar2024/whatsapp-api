-- AI apps connector (ADR-112): registered apps, approved connections, prepared sends.
CREATE TABLE "AiAppClient" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "redirectUris" TEXT[],
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AiAppClient_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AiAppClient_createdAt_idx" ON "AiAppClient"("createdAt");

CREATE TABLE "AiAppConnection" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "clientId" TEXT NOT NULL,
  "appName" TEXT NOT NULL,
  "scopes" TEXT[],
  "codeHash" TEXT,
  "codeChallenge" TEXT,
  "codeRedirectUri" TEXT,
  "codeExpiresAt" TIMESTAMP(3),
  "accessHash" TEXT,
  "accessExpiresAt" TIMESTAMP(3),
  "refreshHash" TEXT,
  "refreshExpiresAt" TIMESTAMP(3),
  "previousRefresh" TEXT,
  "refreshedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastUsedAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  CONSTRAINT "AiAppConnection_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AiAppConnection_codeHash_key" ON "AiAppConnection"("codeHash");
CREATE UNIQUE INDEX "AiAppConnection_accessHash_key" ON "AiAppConnection"("accessHash");
CREATE UNIQUE INDEX "AiAppConnection_refreshHash_key" ON "AiAppConnection"("refreshHash");
CREATE UNIQUE INDEX "AiAppConnection_previousRefresh_key" ON "AiAppConnection"("previousRefresh");
CREATE INDEX "AiAppConnection_tenantId_revokedAt_idx" ON "AiAppConnection"("tenantId", "revokedAt");
CREATE INDEX "AiAppConnection_clientId_idx" ON "AiAppConnection"("clientId");
ALTER TABLE "AiAppConnection" ADD CONSTRAINT "AiAppConnection_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AiAppConnection" ADD CONSTRAINT "AiAppConnection_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "AiAppClient"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "AiAppSend" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "connectionId" TEXT NOT NULL,
  "contactId" TEXT NOT NULL,
  "templateId" TEXT NOT NULL,
  "bodyParams" TEXT[],
  "status" TEXT NOT NULL DEFAULT 'PREPARED',
  "messageId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "claimedAt" TIMESTAMP(3),
  CONSTRAINT "AiAppSend_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AiAppSend_tenantId_claimedAt_idx" ON "AiAppSend"("tenantId", "claimedAt");
CREATE INDEX "AiAppSend_connectionId_idx" ON "AiAppSend"("connectionId");
ALTER TABLE "AiAppSend" ADD CONSTRAINT "AiAppSend_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "AiAppConnection"("id") ON DELETE CASCADE ON UPDATE CASCADE;
