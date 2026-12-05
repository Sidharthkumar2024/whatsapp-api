ALTER TABLE "SocialAccount" ADD COLUMN "oauthRefreshToken" TEXT,
ADD COLUMN "oauthAccessExpiresAt" TIMESTAMP(3);
ALTER TABLE "SocialPost" ADD COLUMN "youtubeOptions" JSONB;
