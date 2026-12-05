ALTER TABLE "InstagramAutoReply" ADD COLUMN "oncePerSender" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "CommentReplyLog" ADD COLUMN "senderRuleKey" TEXT;

CREATE UNIQUE INDEX "CommentReplyLog_senderRuleKey_key" ON "CommentReplyLog"("senderRuleKey");
