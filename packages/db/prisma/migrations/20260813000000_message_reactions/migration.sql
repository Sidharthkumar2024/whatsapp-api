-- Emoji reactions on a message: [{ emoji, from: "CUSTOMER" | "AGENT" }].
ALTER TABLE "Message" ADD COLUMN "reactions" JSONB;
