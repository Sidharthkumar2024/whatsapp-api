-- CreateEnum
CREATE TYPE "AdPlanPlatform" AS ENUM ('META', 'GOOGLE');

-- CreateEnum
CREATE TYPE "AdPlanObjective" AS ENUM ('WHATSAPP_MESSAGES', 'WEBSITE_TRAFFIC', 'LEAD_GENERATION', 'SALES');

-- CreateEnum
CREATE TYPE "AdPlanStatus" AS ENUM ('DRAFT', 'READY_FOR_REVIEW');

-- CreateTable
CREATE TABLE "AdPlan" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "platform" "AdPlanPlatform" NOT NULL,
    "name" TEXT NOT NULL DEFAULT '',
    "objective" "AdPlanObjective" NOT NULL,
    "businessName" TEXT NOT NULL DEFAULT '',
    "audience" TEXT NOT NULL DEFAULT '',
    "destinationUrl" TEXT,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "dailyBudgetMinor" INTEGER,
    "durationDays" INTEGER NOT NULL DEFAULT 7,
    "countries" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "creative" JSONB NOT NULL,
    "keywords" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" "AdPlanStatus" NOT NULL DEFAULT 'DRAFT',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdPlan_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AdPlan_tenantId_platform_updatedAt_idx" ON "AdPlan"("tenantId", "platform", "updatedAt");

-- AddForeignKey
ALTER TABLE "AdPlan" ADD CONSTRAINT "AdPlan_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdPlan" ADD CONSTRAINT "AdPlan_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

