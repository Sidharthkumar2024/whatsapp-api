import { createHash } from "node:crypto";

/** Provider sender IDs are scoped to the receiving account, not global people. */
export function commentSenderRuleKey(tenantId: string, ruleId: string, event: {
  platform: string;
  accountId: string;
  senderId: string;
}) {
  return createHash("sha256").update(JSON.stringify(["comment-sender-v1", tenantId, event.platform, event.accountId, ruleId, event.senderId])).digest("hex");
}
