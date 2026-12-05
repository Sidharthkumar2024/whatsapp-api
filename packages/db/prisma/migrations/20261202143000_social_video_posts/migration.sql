ALTER TYPE "SocialPostStatus" ADD VALUE 'PROCESSING';
CREATE TYPE "SocialPostFormat" AS ENUM ('FEED', 'VIDEO');
ALTER TABLE "SocialPost" ADD COLUMN "title" TEXT,
ADD COLUMN "format" "SocialPostFormat" NOT NULL DEFAULT 'FEED';
