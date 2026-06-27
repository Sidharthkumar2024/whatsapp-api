-- Lead-source attribution on contacts + Segment audiences.
ALTER TABLE "Contact" ADD COLUMN "source" TEXT;
CREATE INDEX "Contact_source_idx" ON "Contact"("source");

CREATE TABLE "Segment" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "sources" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Segment_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Segment_tenantId_idx" ON "Segment"("tenantId");
