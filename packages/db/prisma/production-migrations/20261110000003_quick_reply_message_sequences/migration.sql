-- AlterTable
ALTER TABLE "CannedReply" ADD COLUMN     "additionalMessages" TEXT[] DEFAULT ARRAY[]::TEXT[];
