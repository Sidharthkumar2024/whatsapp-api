ALTER TABLE "ReminderDelivery"
  ADD COLUMN "senderPhoneNumberId" TEXT,
  ADD COLUMN "providerMessageId" TEXT,
  ADD COLUMN "paymentDueKey" TEXT,
  ADD COLUMN "paymentButtonText" TEXT;

ALTER TABLE "ReminderPaymentClaim"
  ADD COLUMN "reminderDeliveryId" TEXT,
  ADD COLUMN "paymentDueKey" TEXT;

CREATE UNIQUE INDEX "ReminderDelivery_sender_message_key"
  ON "ReminderDelivery"("tenantId", "senderPhoneNumberId", "providerMessageId");
CREATE UNIQUE INDEX "ReminderPaymentClaim_reminderDeliveryId_key"
  ON "ReminderPaymentClaim"("reminderDeliveryId");
CREATE INDEX "ReminderPaymentClaim_due_status_idx"
  ON "ReminderPaymentClaim"("tenantId", "ruleId", "contactId", "paymentDueKey", "status");
