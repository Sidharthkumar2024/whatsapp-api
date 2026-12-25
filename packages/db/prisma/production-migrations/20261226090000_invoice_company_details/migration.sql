-- Company details printed on invoices. Blank values use the registered details in code.
ALTER TABLE "PlatformSetting" ADD COLUMN "invoiceIssuerAddress" TEXT,
ADD COLUMN "invoiceIssuerCin" TEXT,
ADD COLUMN "invoiceIssuerGstin" TEXT;
