-- Developer webhook for messages typed in the WhatsApp Business app (ADR-126).
ALTER TYPE "WebhookEvent" ADD VALUE IF NOT EXISTS 'MESSAGE_ECHO';
