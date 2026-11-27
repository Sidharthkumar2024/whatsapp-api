-- The historical development directory is layered over db push, not replayed
-- from an empty database. The current production history is authoritative.
ALTER TABLE "ReminderDelivery"
  ADD COLUMN IF NOT EXISTS "senderPhoneNumberId" TEXT,
  ADD COLUMN IF NOT EXISTS "providerMessageId" TEXT,
  ADD COLUMN IF NOT EXISTS "paymentDueKey" TEXT,
  ADD COLUMN IF NOT EXISTS "paymentButtonText" TEXT;

ALTER TABLE "ReminderPaymentClaim"
  ADD COLUMN IF NOT EXISTS "reminderDeliveryId" TEXT,
  ADD COLUMN IF NOT EXISTS "paymentDueKey" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "ReminderDelivery_sender_message_key"
  ON "ReminderDelivery"("tenantId", "senderPhoneNumberId", "providerMessageId");
CREATE UNIQUE INDEX IF NOT EXISTS "ReminderPaymentClaim_reminderDeliveryId_key"
  ON "ReminderPaymentClaim"("reminderDeliveryId");
CREATE INDEX IF NOT EXISTS "ReminderPaymentClaim_due_status_idx"
  ON "ReminderPaymentClaim"("tenantId", "ruleId", "contactId", "paymentDueKey", "status");
