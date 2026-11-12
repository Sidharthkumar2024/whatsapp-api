-- Additive: limited-time offer templates and the per-campaign offer values (ADR-075).
ALTER TABLE "WhatsAppTemplate" ADD COLUMN IF NOT EXISTS "offer" JSONB;
ALTER TABLE "Campaign" ADD COLUMN IF NOT EXISTS "templateOffer" JSONB;
