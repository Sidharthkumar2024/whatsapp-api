ALTER TABLE "PlatformSetting"
  ADD COLUMN "invoiceIssuerName" TEXT,
  ADD COLUMN "invoiceFooterText" TEXT;

ALTER TABLE "Invoice" ADD COLUMN "renderSnapshot" JSONB;
