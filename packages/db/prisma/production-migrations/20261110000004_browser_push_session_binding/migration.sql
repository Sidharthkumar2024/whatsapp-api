-- AlterTable
ALTER TABLE "UserDevice" ADD COLUMN     "platformSessionId" TEXT;

-- CreateIndex
CREATE INDEX "UserDevice_platformSessionId_idx" ON "UserDevice"("platformSessionId");
