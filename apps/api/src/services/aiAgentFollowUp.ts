import type { ToolDispatchResult } from "./aiAgentTool.service";
import { runAgent, type AgentConversationMessage, type AgentRunResult } from "./aiAgentRunner.service";

/** What the model may be told about a tool result. Another customer's details never go back into a chat. */
function visibleResult(result: ToolDispatchResult, contactId: string | null) {
  if (result.ok && result.tool === "LOOKUP_CONTACT" && result.result.id !== contactId) return { ok: true, result: { found: false } };
  return result.ok ? { ok: true, result: result.result } : { ok: false, error: result.error };
}

/**
 * The model answers either with text or with a tool call, never both. After a
 * tool has run, ask once more for the words to send, so the customer is told
 * what happened instead of getting silence. Returns null when there is nothing
 * to say; the caller then hands the chat to the team.
 */
export async function replyAfterTools(input: {
  tenantId: string; agentId: string; contactId: string | null;
  conversation: AgentConversationMessage[]; context?: Record<string, string>;
}, results: ToolDispatchResult[]): Promise<AgentRunResult | null> {
  if (!results.length) return null;
  try {
    const done = results.map((result) => `${result.tool}: ${JSON.stringify(visibleResult(result, input.contactId))}`).join("\n");
    return await runAgent({
      tenantId: input.tenantId,
      agentId: input.agentId,
      conversation: input.conversation,
      allowedTools: [],
      context: {
        ...input.context,
        "Actions already run for the latest message": done,
        "What to do now": "Reply to the customer in plain text, in their language, about these results. Do not run the action again. Say something was done only when ok is true; otherwise explain simply and ask for what is missing or offer another option. Never show ids or raw data.",
      },
    });
  } catch (error) {
    console.warn("[ai-agent] follow-up reply failed", error instanceof Error ? error.message : error);
    return null;
  }
}
