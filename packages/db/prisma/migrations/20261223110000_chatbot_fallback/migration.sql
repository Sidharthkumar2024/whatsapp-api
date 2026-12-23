-- When the chatbot fallback message last went out in a chat (at most once every few hours).
ALTER TABLE "Conversation" ADD COLUMN "lastFallbackReplyAt" TIMESTAMP(3);
