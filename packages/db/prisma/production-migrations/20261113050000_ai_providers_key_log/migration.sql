-- Additive: more AI providers, key activity log, own-key usage flag (ADR-078).
ALTER TYPE "AiProviderKey" ADD VALUE IF NOT EXISTS 'GROQ';
ALTER TYPE "AiProviderKey" ADD VALUE IF NOT EXISTS 'MISTRAL';
ALTER TYPE "AiProviderKey" ADD VALUE IF NOT EXISTS 'OPENROUTER';
ALTER TYPE "AiProviderKey" ADD VALUE IF NOT EXISTS 'AZURE_OPENAI';

ALTER TABLE "AiUsage" ADD COLUMN IF NOT EXISTS "ownKey" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "AiProviderKeyEvent" (
    "id" TEXT NOT NULL,
    "scope" "SecretScope" NOT NULL,
    "tenantId" TEXT,
    "configId" TEXT NOT NULL,
    "provider" "AiProviderKey" NOT NULL,
    "label" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "ok" BOOLEAN NOT NULL DEFAULT true,
    "model" TEXT,
    "feature" TEXT,
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "detail" TEXT,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AiProviderKeyEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "AiProviderKeyEvent_scope_tenantId_createdAt_idx" ON "AiProviderKeyEvent"("scope", "tenantId", "createdAt");
CREATE INDEX IF NOT EXISTS "AiProviderKeyEvent_configId_createdAt_idx" ON "AiProviderKeyEvent"("configId", "createdAt");
