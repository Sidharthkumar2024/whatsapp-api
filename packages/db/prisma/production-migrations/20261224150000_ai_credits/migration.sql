-- AI credits (ADR-133): charge AI use to the AI credit wallet. Off until Super Admin turns it on.
ALTER TABLE "PlatformSetting" ADD COLUMN IF NOT EXISTS "aiCreditsEnabled" BOOLEAN NOT NULL DEFAULT false;
