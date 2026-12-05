import { handChatToTeam } from "./aiLimits.service";
export async function telegramUnknownHandoff(tenantId: string, conversationId: string) {
  await handChatToTeam(tenantId, conversationId, "agent_failed", "TELEGRAM");
}
