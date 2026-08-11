-- Remove the GMB (Google Business Profile / Local SEO) product from the
-- platform: drop all Gmb* tables + enums and the GMB-only GoogleApiLog
-- monitor. Platform is now WhatsApp-only. Data was preserved in the
-- original 'nexaflow_dev'; this migration runs against the working copy.

-- DropForeignKey
ALTER TABLE "GmbAdvisorReport" DROP CONSTRAINT "GmbAdvisorReport_tenantId_fkey";

-- DropForeignKey
ALTER TABLE "GmbCitation" DROP CONSTRAINT "GmbCitation_locationId_fkey";

-- DropForeignKey
ALTER TABLE "GmbCitation" DROP CONSTRAINT "GmbCitation_tenantId_fkey";

-- DropForeignKey
ALTER TABLE "GmbDescription" DROP CONSTRAINT "GmbDescription_tenantId_fkey";

-- DropForeignKey
ALTER TABLE "GmbImageRequest" DROP CONSTRAINT "GmbImageRequest_tenantId_fkey";

-- DropForeignKey
ALTER TABLE "GmbInsightSnapshot" DROP CONSTRAINT "GmbInsightSnapshot_locationId_fkey";

-- DropForeignKey
ALTER TABLE "GmbInsightSnapshot" DROP CONSTRAINT "GmbInsightSnapshot_tenantId_fkey";

-- DropForeignKey
ALTER TABLE "GmbKeywordIdeaSet" DROP CONSTRAINT "GmbKeywordIdeaSet_tenantId_fkey";

-- DropForeignKey
ALTER TABLE "GmbLocation" DROP CONSTRAINT "GmbLocation_tenantId_fkey";

-- DropForeignKey
ALTER TABLE "GmbPlaceAction" DROP CONSTRAINT "GmbPlaceAction_locationId_fkey";

-- DropForeignKey
ALTER TABLE "GmbPlaceAction" DROP CONSTRAINT "GmbPlaceAction_tenantId_fkey";

-- DropForeignKey
ALTER TABLE "GmbPost" DROP CONSTRAINT "GmbPost_tenantId_fkey";

-- DropForeignKey
ALTER TABLE "GmbQuestion" DROP CONSTRAINT "GmbQuestion_locationId_fkey";

-- DropForeignKey
ALTER TABLE "GmbQuestion" DROP CONSTRAINT "GmbQuestion_tenantId_fkey";

-- DropForeignKey
ALTER TABLE "GmbRankAlertRule" DROP CONSTRAINT "GmbRankAlertRule_keywordId_fkey";

-- DropForeignKey
ALTER TABLE "GmbRankAlertRule" DROP CONSTRAINT "GmbRankAlertRule_tenantId_fkey";

-- DropForeignKey
ALTER TABLE "GmbRankGridSnapshot" DROP CONSTRAINT "GmbRankGridSnapshot_keywordId_fkey";

-- DropForeignKey
ALTER TABLE "GmbRankGridSnapshot" DROP CONSTRAINT "GmbRankGridSnapshot_tenantId_fkey";

-- DropForeignKey
ALTER TABLE "GmbRankSnapshot" DROP CONSTRAINT "GmbRankSnapshot_keywordId_fkey";

-- DropForeignKey
ALTER TABLE "GmbRankSnapshot" DROP CONSTRAINT "GmbRankSnapshot_tenantId_fkey";

-- DropForeignKey
ALTER TABLE "GmbReport" DROP CONSTRAINT "GmbReport_locationId_fkey";

-- DropForeignKey
ALTER TABLE "GmbReport" DROP CONSTRAINT "GmbReport_tenantId_fkey";

-- DropForeignKey
ALTER TABLE "GmbReview" DROP CONSTRAINT "GmbReview_locationId_fkey";

-- DropForeignKey
ALTER TABLE "GmbReview" DROP CONSTRAINT "GmbReview_tenantId_fkey";

-- DropForeignKey
ALTER TABLE "GmbTrackedKeyword" DROP CONSTRAINT "GmbTrackedKeyword_locationId_fkey";

-- DropForeignKey
ALTER TABLE "GmbTrackedKeyword" DROP CONSTRAINT "GmbTrackedKeyword_tenantId_fkey";

-- DropForeignKey
ALTER TABLE "GmbVerificationRequest" DROP CONSTRAINT "GmbVerificationRequest_locationId_fkey";

-- DropForeignKey
ALTER TABLE "GmbVerificationRequest" DROP CONSTRAINT "GmbVerificationRequest_tenantId_fkey";

-- DropForeignKey
ALTER TABLE "GoogleApiLog" DROP CONSTRAINT "GoogleApiLog_tenantId_fkey";

-- DropTable
DROP TABLE "GmbAdvisorReport";

-- DropTable
DROP TABLE "GmbAutopilotConfig";

-- DropTable
DROP TABLE "GmbCitation";

-- DropTable
DROP TABLE "GmbDescription";

-- DropTable
DROP TABLE "GmbImageRequest";

-- DropTable
DROP TABLE "GmbInsightSnapshot";

-- DropTable
DROP TABLE "GmbKeywordIdeaSet";

-- DropTable
DROP TABLE "GmbLocation";

-- DropTable
DROP TABLE "GmbPlaceAction";

-- DropTable
DROP TABLE "GmbPost";

-- DropTable
DROP TABLE "GmbQuestion";

-- DropTable
DROP TABLE "GmbRankAlertRule";

-- DropTable
DROP TABLE "GmbRankGridSnapshot";

-- DropTable
DROP TABLE "GmbRankSnapshot";

-- DropTable
DROP TABLE "GmbReport";

-- DropTable
DROP TABLE "GmbReportSchedule";

-- DropTable
DROP TABLE "GmbReview";

-- DropTable
DROP TABLE "GmbTrackedKeyword";

-- DropTable
DROP TABLE "GmbVerificationRequest";

-- DropTable
DROP TABLE "GoogleApiLog";

-- DropEnum
DROP TYPE "GmbCitationStatus";

-- DropEnum
DROP TYPE "GmbDescriptionStatus";

-- DropEnum
DROP TYPE "GmbDescriptionTarget";

-- DropEnum
DROP TYPE "GmbImageStatus";

-- DropEnum
DROP TYPE "GmbLocationStatus";

-- DropEnum
DROP TYPE "GmbPlaceActionType";

-- DropEnum
DROP TYPE "GmbPostStatus";

-- DropEnum
DROP TYPE "GmbPostType";

-- DropEnum
DROP TYPE "GmbQuestionStatus";

-- DropEnum
DROP TYPE "GmbReportType";

-- DropEnum
DROP TYPE "GmbReviewStatus";

-- DropEnum
DROP TYPE "GmbVerificationMethod";

-- DropEnum
DROP TYPE "GmbVerificationRequestState";

-- DropEnum
DROP TYPE "GoogleApiLogStatus";

