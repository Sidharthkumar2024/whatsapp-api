-- Additive: per-chatbot loop limits (ADR-085).
ALTER TABLE "ChatbotFlow" ADD COLUMN IF NOT EXISTS "runLimits" JSONB;
