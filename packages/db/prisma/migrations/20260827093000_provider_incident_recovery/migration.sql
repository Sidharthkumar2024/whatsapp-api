CREATE TYPE "ProviderIncidentStatus" AS ENUM (
  'OPEN',
  'ACKNOWLEDGED',
  'RECOVERING',
  'RESOLVED'
);

CREATE TYPE "ProviderIncidentSeverity" AS ENUM ('WARNING', 'CRITICAL');

CREATE TYPE "ProviderRecoveryAction" AS ENUM (
  'RECHECK',
  'PROMOTE_FALLBACK',
  'DISABLE_ROUTE',
  'MANUAL_RESOLVE',
  'AUTO_RECOVERY'
);

CREATE TABLE "ProviderIncident" (
  "id" TEXT NOT NULL,
  "openKey" TEXT,
  "tenantId" TEXT NOT NULL,
  "routeId" TEXT,
  "providerKey" "WhatsAppProviderKey" NOT NULL,
  "status" "ProviderIncidentStatus" NOT NULL DEFAULT 'OPEN',
  "severity" "ProviderIncidentSeverity" NOT NULL DEFAULT 'WARNING',
  "summary" TEXT NOT NULL,
  "snapshot" JSONB,
  "acknowledgedAt" TIMESTAMP(3),
  "acknowledgedById" TEXT,
  "acknowledgment" TEXT,
  "recoveryAction" "ProviderRecoveryAction",
  "recoveryNote" TEXT,
  "lastObservedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "ProviderIncident_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ProviderIncident_status_severity_createdAt_idx"
  ON "ProviderIncident"("status", "severity", "createdAt");
CREATE INDEX "ProviderIncident_tenantId_providerKey_status_idx"
  ON "ProviderIncident"("tenantId", "providerKey", "status");
CREATE INDEX "ProviderIncident_routeId_status_idx"
  ON "ProviderIncident"("routeId", "status");
CREATE UNIQUE INDEX "ProviderIncident_openKey_key"
  ON "ProviderIncident"("openKey");

ALTER TABLE "ProviderIncident"
  ADD CONSTRAINT "ProviderIncident_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ProviderIncident"
  ADD CONSTRAINT "ProviderIncident_routeId_fkey"
  FOREIGN KEY ("routeId") REFERENCES "ProviderRoute"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
