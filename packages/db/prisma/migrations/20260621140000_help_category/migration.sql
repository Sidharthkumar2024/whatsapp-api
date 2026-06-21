-- Help Center categories (first-class, orderable).
CREATE TABLE "HelpCategory" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "locale" TEXT NOT NULL DEFAULT 'en',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "HelpCategory_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "HelpCategory_tenantId_locale_slug_key" ON "HelpCategory"("tenantId", "locale", "slug");
CREATE INDEX "HelpCategory_tenantId_locale_idx" ON "HelpCategory"("tenantId", "locale");
