-- Additive: inbox pending + timed bot pause, auto-assign switch, opt-in
-- source/date, widget consent, webhooks v2 events + delivery id.
ALTER TABLE "Conversation" ADD COLUMN IF NOT EXISTS "chatbotPausedUntil" TIMESTAMP(3);
ALTER TABLE "Conversation" ADD COLUMN IF NOT EXISTS "pendingSince" TIMESTAMP(3);
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "inboxAutoAssign" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Contact" ADD COLUMN IF NOT EXISTS "optedInAt" TIMESTAMP(3);
ALTER TABLE "Contact" ADD COLUMN IF NOT EXISTS "optInSource" TEXT;
ALTER TABLE "ChatWidget" ADD COLUMN IF NOT EXISTS "askConsent" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ChatWidget" ADD COLUMN IF NOT EXISTS "consentText" TEXT;
ALTER TABLE "WebhookLog" ADD COLUMN IF NOT EXISTS "deliveryId" TEXT;
-- New subscriptions retry for about 21 hours; existing rows keep their setting.
ALTER TABLE "Webhook" ALTER COLUMN "retryAttempts" SET DEFAULT 7;
ALTER TYPE "WebhookEvent" ADD VALUE IF NOT EXISTS 'MESSAGE_STATUS';
ALTER TYPE "WebhookEvent" ADD VALUE IF NOT EXISTS 'CONTACT_OPTED_IN';
ALTER TYPE "WebhookEvent" ADD VALUE IF NOT EXISTS 'CONTACT_OPTED_OUT';
ALTER TYPE "WebhookEvent" ADD VALUE IF NOT EXISTS 'REMINDER_SENT';
ALTER TYPE "WebhookEvent" ADD VALUE IF NOT EXISTS 'REMINDER_FAILED';
ALTER TYPE "WebhookEvent" ADD VALUE IF NOT EXISTS 'REMINDER_SKIPPED';
