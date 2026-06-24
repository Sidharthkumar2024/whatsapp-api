-- Allow system-authored conversation notes (e.g. automation ADD_PRIVATE_NOTE).
ALTER TABLE "ConversationNote" ALTER COLUMN "authorId" DROP NOT NULL;
