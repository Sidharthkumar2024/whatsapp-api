-- Conversation snooze (automation SNOOZE action) — hidden from the active
-- inbox until this time.
ALTER TABLE "Conversation" ADD COLUMN "snoozedUntil" TIMESTAMP(3);
