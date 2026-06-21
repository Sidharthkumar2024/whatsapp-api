-- Help Center articles (Omnibox Help Center). One row per article.
CREATE TABLE "HelpArticle" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'General',
    "locale" TEXT NOT NULL DEFAULT 'en',
    "content" TEXT NOT NULL,
    "excerpt" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "authorName" TEXT,
    "views" INTEGER NOT NULL DEFAULT 0,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "HelpArticle_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "HelpArticle_tenantId_locale_slug_key" ON "HelpArticle"("tenantId", "locale", "slug");
CREATE INDEX "HelpArticle_tenantId_status_idx" ON "HelpArticle"("tenantId", "status");
CREATE INDEX "HelpArticle_tenantId_category_idx" ON "HelpArticle"("tenantId", "category");
