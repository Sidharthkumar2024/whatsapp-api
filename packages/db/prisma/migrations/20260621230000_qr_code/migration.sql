-- Click-to-WhatsApp QR codes (Marketing → QR Codes).
CREATE TABLE "QrCode" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phoneNumber" TEXT NOT NULL,
    "prefilledMessage" TEXT,
    "scanCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "QrCode_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "QrCode_tenantId_idx" ON "QrCode"("tenantId");
