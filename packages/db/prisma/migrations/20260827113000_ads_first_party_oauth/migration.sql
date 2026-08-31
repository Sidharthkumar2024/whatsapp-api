CREATE TYPE "AdsOAuthProvider" AS ENUM ('META_ADS', 'GOOGLE_ADS');

ALTER TABLE "MetaAdsConnection"
  ADD COLUMN "authMethod" TEXT NOT NULL DEFAULT 'MANUAL',
  ADD COLUMN "tokenExpiresAt" TIMESTAMP(3),
  ADD COLUMN "lastAuthenticatedAt" TIMESTAMP(3);

ALTER TABLE "GoogleAdsConnection"
  ADD COLUMN "authMethod" TEXT NOT NULL DEFAULT 'MANUAL',
  ADD COLUMN "lastAuthenticatedAt" TIMESTAMP(3);

CREATE TABLE "AdsOAuthState" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "provider" "AdsOAuthProvider" NOT NULL,
  "stateHash" TEXT NOT NULL,
  "codeVerifierEncrypted" TEXT,
  "metadata" JSONB NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "consumedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AdsOAuthState_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AdsOAuthState_stateHash_key" ON "AdsOAuthState"("stateHash");
CREATE INDEX "AdsOAuthState_tenantId_provider_createdAt_idx"
  ON "AdsOAuthState"("tenantId", "provider", "createdAt");
CREATE INDEX "AdsOAuthState_expiresAt_consumedAt_idx"
  ON "AdsOAuthState"("expiresAt", "consumedAt");

ALTER TABLE "AdsOAuthState"
  ADD CONSTRAINT "AdsOAuthState_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
