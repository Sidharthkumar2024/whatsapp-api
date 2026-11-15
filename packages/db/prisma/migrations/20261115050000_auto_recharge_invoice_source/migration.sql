ALTER TABLE "Invoice" ADD COLUMN "autoRechargeTransactionId" TEXT;

CREATE UNIQUE INDEX "Invoice_autoRechargeTransactionId_key" ON "Invoice"("autoRechargeTransactionId");
