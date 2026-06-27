-- AI Call Assistant — configured voice agents that answer calls.
CREATE TABLE "CallAssistant" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT,
    "greeting" TEXT,
    "systemPrompt" TEXT,
    "model" TEXT NOT NULL DEFAULT 'gemini-1.5-flash',
    "voiceProvider" TEXT NOT NULL DEFAULT 'ELEVENLABS',
    "voiceId" TEXT,
    "tools" TEXT[],
    "recordCalls" BOOLEAN NOT NULL DEFAULT true,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CallAssistant_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CallAssistant_tenantId_status_idx" ON "CallAssistant"("tenantId", "status");
