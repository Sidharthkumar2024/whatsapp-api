-- ADR-087: custom role extras (number access, reply signature, session length).
ALTER TABLE "CustomRole" ADD COLUMN IF NOT EXISTS "numberIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "CustomRole" ADD COLUMN IF NOT EXISTS "signReplies" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "CustomRole" ADD COLUMN IF NOT EXISTS "sessionHours" INTEGER;
