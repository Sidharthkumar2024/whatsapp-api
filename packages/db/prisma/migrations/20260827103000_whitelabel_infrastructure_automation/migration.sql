CREATE TYPE "WhiteLabelRemediationStatus" AS ENUM (
  'RUNNING',
  'SUCCEEDED',
  'FAILED'
);

CREATE TABLE "WhiteLabelInfrastructureConfig" (
  "id" TEXT NOT NULL,
  "partnerTenantId" TEXT NOT NULL,
  "dnsProvider" TEXT NOT NULL DEFAULT 'CLOUDFLARE',
  "apiTokenEncrypted" TEXT,
  "zoneId" TEXT,
  "autoRemediation" BOOLEAN NOT NULL DEFAULT false,
  "emailSpfInclude" TEXT,
  "emailDkimSelector" TEXT,
  "emailDkimValue" TEXT,
  "emailDmarcPolicy" TEXT NOT NULL DEFAULT 'none',
  "lastTestedAt" TIMESTAMP(3),
  "lastError" TEXT,
  "updatedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "WhiteLabelInfrastructureConfig_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "WhiteLabelRemediationRun" (
  "id" TEXT NOT NULL,
  "configId" TEXT NOT NULL,
  "partnerTenantId" TEXT NOT NULL,
  "domainId" TEXT,
  "status" "WhiteLabelRemediationStatus" NOT NULL DEFAULT 'RUNNING',
  "action" TEXT NOT NULL,
  "steps" JSONB NOT NULL DEFAULT '[]',
  "error" TEXT,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),

  CONSTRAINT "WhiteLabelRemediationRun_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WhiteLabelInfrastructureConfig_partnerTenantId_key"
  ON "WhiteLabelInfrastructureConfig"("partnerTenantId");
CREATE INDEX "WhiteLabelRemediationRun_partnerTenantId_startedAt_idx"
  ON "WhiteLabelRemediationRun"("partnerTenantId", "startedAt");
CREATE INDEX "WhiteLabelRemediationRun_domainId_startedAt_idx"
  ON "WhiteLabelRemediationRun"("domainId", "startedAt");

ALTER TABLE "WhiteLabelInfrastructureConfig"
  ADD CONSTRAINT "WhiteLabelInfrastructureConfig_partnerTenantId_fkey"
  FOREIGN KEY ("partnerTenantId") REFERENCES "Tenant"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WhiteLabelRemediationRun"
  ADD CONSTRAINT "WhiteLabelRemediationRun_configId_fkey"
  FOREIGN KEY ("configId") REFERENCES "WhiteLabelInfrastructureConfig"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WhiteLabelRemediationRun"
  ADD CONSTRAINT "WhiteLabelRemediationRun_partnerTenantId_fkey"
  FOREIGN KEY ("partnerTenantId") REFERENCES "Tenant"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WhiteLabelRemediationRun"
  ADD CONSTRAINT "WhiteLabelRemediationRun_domainId_fkey"
  FOREIGN KEY ("domainId") REFERENCES "Domain"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

