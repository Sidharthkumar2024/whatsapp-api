-- The WhatsApp-only product no longer exposes Google Business Profile OAuth.
-- Preserve the encrypted legacy row under an explicitly retired table name so
-- this rollout is reversible without retaining a Prisma model or live API.
ALTER TABLE IF EXISTS "GoogleOAuthConfig"
  RENAME TO "_RetiredGoogleBusinessProfileConfig";
