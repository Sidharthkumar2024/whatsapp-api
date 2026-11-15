-- Additive: quick replies v2 (rich steps, send mode, number scope).
ALTER TABLE "CannedReply" ADD COLUMN IF NOT EXISTS "steps" JSONB;
ALTER TABLE "CannedReply" ADD COLUMN IF NOT EXISTS "mode" TEXT NOT NULL DEFAULT 'EDIT';
ALTER TABLE "CannedReply" ADD COLUMN IF NOT EXISTS "wabaNumberIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
