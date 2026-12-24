-- Calls a team member starts on WhatsApp (ADR-138). Additive only.
ALTER TABLE "WhatsAppCallSession" ADD COLUMN IF NOT EXISTS "direction" TEXT NOT NULL DEFAULT 'INBOUND';
