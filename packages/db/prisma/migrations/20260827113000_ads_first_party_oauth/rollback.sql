DROP TABLE IF EXISTS "AdsOAuthState";
ALTER TABLE "GoogleAdsConnection"
  DROP COLUMN IF EXISTS "lastAuthenticatedAt",
  DROP COLUMN IF EXISTS "authMethod";
ALTER TABLE "MetaAdsConnection"
  DROP COLUMN IF EXISTS "lastAuthenticatedAt",
  DROP COLUMN IF EXISTS "tokenExpiresAt",
  DROP COLUMN IF EXISTS "authMethod";
DROP TYPE IF EXISTS "AdsOAuthProvider";
