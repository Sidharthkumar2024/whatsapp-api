-- Chat-Bot Builder settings (reference parity): publish state (DRAFT/PUBLISHED),
-- per-bot session timeout in minutes, and a fallback message. All columns have
-- safe defaults so existing rows backfill without manual intervention.

-- AlterTable
ALTER TABLE "ChatbotFlow" ADD COLUMN     "isPublished" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "timeoutMinutes" INTEGER NOT NULL DEFAULT 5,
ADD COLUMN     "fallbackMessage" TEXT;
