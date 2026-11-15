-- ADR-088: API keys can be tied to one WhatsApp number; new keys default to 120 requests/minute.
-- Existing keys keep their stored rate limit and stay usable with every number.
ALTER TABLE "ApiKey" ADD COLUMN IF NOT EXISTS "wabaNumberId" TEXT;
ALTER TABLE "ApiKey" ALTER COLUMN "rateLimit" SET DEFAULT 120;
