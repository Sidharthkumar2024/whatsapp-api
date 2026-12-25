import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import {
  prisma,
  AiAgent,
  AiAgentStatus,
  AiAgentFallback,
  KnowledgeBaseCategory,
  AiProviderKind,
  SecretScope,
} from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import {
  retrieveKnowledge,
  KnowledgeRetrievalResult,
} from "./knowledgeBaseEmbedding.service";
import { assertCanAffordAi, debitAi } from "./billing.service";
import { assertAiSpendAllowed } from "./aiLimits.service";
import { CLAUDE_FAST_MODEL, claudeLimits, claudeText, currentClaudeModel, modelPrice } from "./claudeModels";

// T-052 slice 2: AI Agent runtime.
//
// Takes a configured AiAgent + the live conversation and produces a reply
// grounded against the tenant's Knowledge Base (T-051). No tool dispatch
// happens here yet — we return the tool calls the model proposes so the
// caller (slice 3's flow node + inbound handler) can decide whether to
// execute them.
//
// Provider routing:
//   - agent.provider === "anthropic"  -> Anthropic SDK + agent.model
//   - agent.provider === "openai"     -> OpenAI SDK + agent.model
//   - If the requested provider's API key isn't configured but the OTHER
//     provider's is, we fall back rather than 500. The agent still works
//     just on a different model; we log the swap on the response so the
//     operator can see what happened.
//   - If neither is configured, we apply the agent's fallbackBehavior
//     immediately (no LLM call). This is the same path we take on a
//     provider error mid-call.

const MAX_HISTORY_MESSAGES = 12;
const MAX_KB_RESULTS = 8;
const MAX_KB_SNIPPET_CHARS = 600;

let anthropicClient: Anthropic | null = null;
let openaiClient: OpenAI | null = null;

function isUsableKey(key: string | undefined): boolean {
  const trimmed = key?.trim();
  return Boolean(
    trimmed &&
      !trimmed.startsWith("your_") &&
      !trimmed.includes("placeholder") &&
      trimmed !== "test",
  );
}

function getAnthropic(): Anthropic | null {
  if (anthropicClient) return anthropicClient;
  if (!isUsableKey(process.env.ANTHROPIC_API_KEY)) return null;
  anthropicClient = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! });
  return anthropicClient;
}

function getOpenAi(): OpenAI | null {
  if (openaiClient) return openaiClient;
  if (!isUsableKey(process.env.OPENAI_API_KEY)) return null;
  openaiClient = new OpenAI({ apiKey: process.env.OPENAI_API_KEY! });
  return openaiClient;
}

export interface AgentConversationMessage {
  // The role from the AGENT's perspective — "user" = the human on
  // WhatsApp, "assistant" = previous bot replies. We translate to each
  // provider's wire format inside callLlm.
  role: "user" | "assistant";
  content: string;
}

export interface RunAgentInput {
  tenantId: string;
  agentId: string;
  playground?: boolean;
  // Trailing conversation history. The LAST entry should be the user's
  // latest inbound message — that's what drives KB retrieval.
  conversation: AgentConversationMessage[];
  // Optional: a hint that the caller (the flow node, the inbound
  // handler) can pass to bias retrieval. e.g. {"customerName": "Sid"}.
  context?: Record<string, string>;
  /** Native transports can reduce tools, never grant tools absent from this agent. */
  allowedTools?: string[];
  /** AI Receptionist switch: true lets this agent book, false stops it. Unset keeps the agent's own tools. */
  booking?: boolean;
}

export interface AgentCitation {
  entryId: string;
  title: string;
  category: KnowledgeBaseCategory;
  score: number;
  snippet: string;
}

export interface AgentToolCall {
  // Tool key from AiAgent.tools (CREATE_LEAD, BOOK_APPOINTMENT, etc.).
  // The runner doesn't execute; it surfaces what the model asked for.
  tool: string;
  arguments: Record<string, unknown>;
}

export type AgentRunReason =
  | "ok"
  | "fallback_no_llm_configured"
  | "fallback_no_active_agent"
  | "fallback_llm_error"
  | "fallback_empty_user_message";

export interface AgentRunResult {
  reply: string | null;
  toolCalls: AgentToolCall[];
  citations: AgentCitation[];
  // True when the runner returned without producing a reply, expecting
  // the caller to escalate to a human or send the fallback template.
  escalated: boolean;
  // What the agent intends the caller to do on escalation — mirrors
  // AiAgent.fallbackBehavior. Null when reply != null.
  escalationBehavior: AiAgentFallback | null;
  // Debug — which provider/model produced the reply, or what reason
  // we short-circuited on.
  modelUsed: string | null;
  /** "anthropic" / "openai" for NexaFlow's keys, or the business's own
   *  provider key (e.g. "groq") when its own key answered (ADR-078). */
  providerUsed: string | null;
  /** True when the reply came from the business's own provider key. */
  ownKey?: boolean;
  reason: AgentRunReason;
}

// ----------------------------------------------------------------------------
// Helpers — prompt assembly + provider dispatch
// ----------------------------------------------------------------------------

function lastUserMessage(conversation: AgentConversationMessage[]): string {
  for (let i = conversation.length - 1; i >= 0; i--) {
    if (conversation[i].role === "user") return conversation[i].content;
  }
  return "";
}

function clampHistory(
  conversation: AgentConversationMessage[],
): AgentConversationMessage[] {
  // Keep the trailing N to bound token spend; older context can be
  // reconstructed from the conversation log if the agent needs it.
  if (conversation.length <= MAX_HISTORY_MESSAGES) return conversation;
  return conversation.slice(-MAX_HISTORY_MESSAGES);
}

function trimSnippet(s: string): string {
  if (s.length <= MAX_KB_SNIPPET_CHARS) return s;
  return s.slice(0, MAX_KB_SNIPPET_CHARS - 1) + "…";
}

const HUMAN_TOOL = "TRANSFER_TO_HUMAN";
const BOOK_TOOL = "BOOK_APPOINTMENT";

/** Arguments each tool reads. Without them the model guesses names and the action fails. */
const TOOL_ARGUMENTS: Record<string, string> = {
  CREATE_LEAD: '{"title": short summary, "notes": details}',
  ADD_TAG: '{"tag": tag name}',
  BOOK_APPOINTMENT: '{"serviceId": id from the services list, "scheduledAt": ISO date-time with UTC offset, "notes": optional}',
  LOOKUP_CONTACT: '{"phone": number} or {"email": address}',
  LOOKUP_ORDER: '{"orderId": id the customer gave}',
  SEND_TEMPLATE: '{"templateName": name}',
  TRANSFER_TO_HUMAN: "{}",
};

/** The services and the current local time a booking needs. Null when nothing can be booked. */
async function bookingContext(tenantId: string): Promise<Record<string, string> | null> {
  const [services, settings] = await Promise.all([
    prisma.service.findMany({
      where: { tenantId, isActive: true }, orderBy: { createdAt: "asc" }, take: 20,
      select: { id: true, name: true, durationMinutes: true },
    }),
    prisma.bookingSettings.findUnique({ where: { tenantId }, select: { timezone: true } }),
  ]);
  if (!services.length) return null;
  const timeZone = settings?.timezone || "Asia/Kolkata";
  const now = new Intl.DateTimeFormat("en-GB", { timeZone, dateStyle: "full", timeStyle: "short", hour12: false }).format(new Date());
  return {
    "Services that can be booked": services.map((s) => `${s.name} (${s.durationMinutes} min, serviceId ${s.id})`).join("; "),
    "Current local time": `${now} (${timeZone})`,
    "Booking rule": "Ask for the service, day and time if any is missing. Never tell the customer a serviceId.",
  };
}

/** Knowledge-base markers are for the team; customers must not see them. */
function withoutCitations(text: string): string {
  return text.replace(/[ \t]*\[KB-\d+(?:\s*,\s*(?:KB-)?\d+)*\]/g, "").trim();
}

function buildSystemPrompt(
  agent: AiAgent,
  knowledge: KnowledgeRetrievalResult,
  context: Record<string, string> | undefined,
): string {
  const parts: string[] = [];
  parts.push(agent.persona);

  if (knowledge.results.length > 0) {
    parts.push("");
    parts.push(
      "You have access to the following knowledge-base entries. Cite them when relevant and never invent facts not present in this list:",
    );
    knowledge.results.forEach((r, i) => {
      const summary = r.summary?.trim() ? `\nSummary: ${r.summary.trim()}` : "";
      parts.push(
        `[KB-${i + 1}] (${r.category}) ${r.title}${summary}\n${trimSnippet(r.content)}`,
      );
    });
    parts.push("");
    parts.push(
      "When you use a KB entry, end the sentence with [KB-N] where N matches the index above. If the customer asks something the KB doesn't cover, say so honestly instead of guessing.",
    );
  }

  if (agent.tools.length > 0) {
    parts.push("");
    parts.push(
      `If the conversation needs an action, propose ONE of these tools by returning JSON like {"tool":"TOOL_NAME","arguments":{...}}: ${agent.tools.map((tool) => TOOL_ARGUMENTS[tool] ? `${tool} ${TOOL_ARGUMENTS[tool]}` : tool).join(", ")}.`,
    );
    parts.push(
      "Otherwise reply with plain text. Never return both prose and tool JSON in the same response.",
    );
  }

  if (agent.tools.includes(HUMAN_TOOL)) {
    parts.push(`If the customer asks for a person, or you cannot help them, use ${HUMAN_TOOL}. Never refuse or argue.`);
  }

  if (context && Object.keys(context).length > 0) {
    parts.push("");
    parts.push("Conversation context:");
    for (const [k, v] of Object.entries(context)) {
      parts.push(`  ${k}: ${v}`);
    }
  }

  return parts.join("\n");
}

function extractToolCallIfAny(reply: string, allowedTools: string[]): {
  text: string | null;
  toolCalls: AgentToolCall[];
} {
  if (!allowedTools.length) return { text: reply, toolCalls: [] };

  // Look for a fenced JSON block or a leading {"tool":"..."} response.
  // We're deliberately permissive — both Claude and gpt-4 occasionally
  // wrap JSON in markdown fences.
  const fenceMatch = reply.match(/```(?:json)?\s*([\s\S]+?)```/);
  const candidate = fenceMatch ? fenceMatch[1] : reply.trim();
  const looksLikeJson =
    candidate.startsWith("{") && candidate.includes('"tool"');
  if (!looksLikeJson) return { text: reply, toolCalls: [] };

  try {
    const parsed = JSON.parse(candidate);
    if (
      parsed &&
      typeof parsed === "object" &&
      typeof parsed.tool === "string" &&
      allowedTools.includes(parsed.tool.toUpperCase())
    ) {
      const args =
        parsed.arguments && typeof parsed.arguments === "object"
          ? (parsed.arguments as Record<string, unknown>)
          : {};
      return {
        text: null,
        toolCalls: [{ tool: parsed.tool.toUpperCase(), arguments: args }],
      };
    }
  } catch {
    // Not actually JSON — fall through and return as plain text.
  }
  return { text: reply, toolCalls: [] };
}

interface LlmCallArgs {
  provider: "anthropic" | "openai";
  model: string;
  temperature: number;
  maxTokens: number;
  system: string;
  history: AgentConversationMessage[];
}

interface LlmCallResult {
  reply: string;
  inputTokens: number;
  outputTokens: number;
}

async function callLlm(args: LlmCallArgs): Promise<LlmCallResult> {
  if (args.provider === "anthropic") {
    const client = getAnthropic();
    if (!client) throw new Error("anthropic_unavailable");
    const response = await client.messages.create({
      model: args.model,
      ...claudeLimits(args.model, args.maxTokens, args.temperature),
      system: args.system,
      messages: args.history.map((m) => ({ role: m.role, content: m.content })),
    });
    const reply = claudeText(response);
    // A declined or cut-off answer goes to the agent's fallback, uncharged.
    if (!reply.trim()) throw new Error(`claude_no_answer:${response.stop_reason}`);
    return {
      reply,
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
    };
  }

  // openai
  const client = getOpenAi();
  if (!client) throw new Error("openai_unavailable");
  const response = await client.chat.completions.create({
    model: args.model,
    temperature: args.temperature,
    max_tokens: args.maxTokens,
    messages: [
      { role: "system", content: args.system },
      ...args.history.map((m) => ({ role: m.role as "user" | "assistant", content: m.content })),
    ],
  });
  const choice = response.choices[0];
  return {
    reply: choice?.message?.content ?? "",
    inputTokens: response.usage?.prompt_tokens ?? 0,
    outputTokens: response.usage?.completion_tokens ?? 0,
  };
}

function pickProvider(
  agent: AiAgent,
): { provider: "anthropic" | "openai"; model: string } | null {
  const desired = agent.provider as "anthropic" | "openai";
  const desiredOk =
    desired === "anthropic" ? getAnthropic() !== null : getOpenAi() !== null;
  if (desiredOk) return { provider: desired, model: desired === "anthropic" ? currentClaudeModel(agent.model) : agent.model };

  // Fall back to whichever provider IS configured. We can't honor the
  // exact model, so pick a sensible default for the fallback provider.
  if (desired === "openai" && getAnthropic()) {
    return { provider: "anthropic", model: CLAUDE_FAST_MODEL };
  }
  if (desired === "anthropic" && getOpenAi()) {
    return { provider: "openai", model: "gpt-4o-mini" };
  }
  return null;
}

function escalation(
  behavior: AiAgentFallback,
  reason: AgentRunReason,
): AgentRunResult {
  return {
    reply: null,
    toolCalls: [],
    citations: [],
    escalated: true,
    escalationBehavior: behavior,
    modelUsed: null,
    providerUsed: null,
    reason,
  };
}

// ----------------------------------------------------------------------------
// Public API
// ----------------------------------------------------------------------------

export async function runAgent(input: RunAgentInput): Promise<AgentRunResult> {
  const agent = await prisma.aiAgent.findFirst({
    where: { id: input.agentId, tenantId: input.tenantId },
  });
  if (!agent) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "AI agent not found.");
  }
  // Playground may test a saved draft or disabled bot without activating it.
  const canPreview = input.playground && (agent.status === "DRAFT" || agent.status === "DISABLED");
  if (agent.status !== ("ACTIVE" as AiAgentStatus) && !canPreview) {
    return escalation(agent.fallbackBehavior, "fallback_no_active_agent");
  }

  const lastUser = lastUserMessage(input.conversation).trim();
  if (!lastUser) {
    return escalation(agent.fallbackBehavior, "fallback_empty_user_message");
  }

  // The business's own AI providers (with a key) are tried first (ADR-078);
  // NexaFlow's keys are the fallback.
  const ownCtx = { scope: SecretScope.CUSTOMER, tenantId: input.tenantId };
  // Loaded on use so modules that only import the runner don't load the gateway.
  const { resolveProviderChain } = await import("./aiProviderHub.service");
  const ownChain = (await resolveProviderChain(ownCtx, AiProviderKind.TEXT, "AI_AGENTS")).filter((entry) => entry.hasKey);
  const picked = pickProvider(agent);
  if (!picked && ownChain.length === 0) {
    return escalation(agent.fallbackBehavior, "fallback_no_llm_configured");
  }

  // Knowledge retrieval — scoped by the agent's knowledgeScope. We loop
  // through configured categories so a single agent can pull from FAQ
  // + POLICY + SERVICE without needing N agents.
  const scope = agent.knowledgeScope as {
    knowledgeBaseId?: string;
    categories?: string[];
    tags?: string[];
    topK?: number;
  };
  const topK = Math.min(
    MAX_KB_RESULTS,
    Math.max(1, Math.floor(scope.topK ?? 5)),
  );
  let knowledge: KnowledgeRetrievalResult = {
    query: lastUser,
    embeddingModel: "none",
    results: [],
  };
  try {
    if (!scope.categories || scope.categories.length === 0) {
      knowledge = await retrieveKnowledge(input.tenantId, {
        query: lastUser,
        knowledgeBaseId: scope.knowledgeBaseId,
        limit: topK,
        tags: scope.tags?.length ? scope.tags : undefined,
      });
    } else {
      // Round-robin across categories so one large category doesn't
      // crowd out the others. Quick & cheap; we can swap for a single
      // multi-category query when KB volume grows.
      const perCat = Math.max(1, Math.ceil(topK / scope.categories.length));
      const allResults: KnowledgeRetrievalResult["results"] = [];
      let embeddingModel = "none";
      for (const cat of scope.categories) {
        const partial = await retrieveKnowledge(input.tenantId, {
          query: lastUser,
          knowledgeBaseId: scope.knowledgeBaseId,
          limit: perCat,
          category: cat as KnowledgeBaseCategory,
          tags: scope.tags?.length ? scope.tags : undefined,
        });
        embeddingModel = partial.embeddingModel;
        allResults.push(...partial.results);
      }
      // Re-sort the merged set and clamp to topK.
      knowledge = {
        query: lastUser,
        embeddingModel,
        results: allResults.sort((a, b) => b.score - a.score).slice(0, topK),
      };
    }
  } catch (err) {
    // KB retrieval failure shouldn't kill the agent — log + continue
    // with an empty grounding context. The model will then either
    // answer from persona only or say "I don't know" (which is fine).
    console.warn("[ai-agent] KB retrieval failed; continuing ungrounded", err);
  }

  let chosenTools = input.allowedTools === undefined ? agent.tools : agent.tools.filter(tool => input.allowedTools!.includes(tool));
  if (input.booking === true && input.allowedTools === undefined) chosenTools = [...chosenTools, BOOK_TOOL];
  if (input.booking === false) chosenTools = chosenTools.filter((tool) => tool !== BOOK_TOOL);
  let context = input.context;
  if (chosenTools.includes(BOOK_TOOL)) {
    const booking = await bookingContext(input.tenantId).catch((err) => {
      console.warn("[ai-agent] booking details unavailable", err instanceof Error ? err.message : err);
      return null;
    });
    if (booking) context = { ...context, ...booking };
    else chosenTools = chosenTools.filter((tool) => tool !== BOOK_TOOL);
  }
  // Meta requires automated chats to offer a way to a person (ADR-141).
  const effectiveTools = [...new Set([...chosenTools, HUMAN_TOOL])];
  const system = buildSystemPrompt({ ...agent, tools: effectiveTools }, knowledge, context);
  const history = clampHistory(input.conversation);
  const feature = `ai_agent:${agent.id}`;

  let llmResult: LlmCallResult | null = null;
  let used: { provider: string; model: string; ownKey: boolean } | null = null;

  if (ownChain.length > 0) {
    // Own key: the business pays its provider, so only the monthly AI
    // spending limit applies — no NexaFlow AI credits are needed or used.
    await assertAiSpendAllowed(input.tenantId);
    try {
      const { chatViaHub } = await import("./aiGateway.service");
      const r = await chatViaHub(ownCtx, {
        prompt: lastUser,
        system,
        messages: history.map((m) => ({ role: m.role, content: m.content })),
        maxTokens: agent.maxTokens,
        temperature: agent.temperature,
        feature,
        module: "AI_AGENTS",
      });
      llmResult = { reply: r.text, inputTokens: r.inputTokens, outputTokens: r.outputTokens };
      used = { provider: r.provider.toLowerCase(), model: r.model, ownKey: true };
    } catch (err) {
      console.warn("[ai-agent] own AI providers failed; trying NexaFlow's", err instanceof Error ? err.message : err);
    }
  }

  if (!used) {
    if (!picked) return escalation(agent.fallbackBehavior, "fallback_llm_error");
    await assertCanAffordAi(input.tenantId, feature);
    try {
      llmResult = await callLlm({
        provider: picked.provider,
        model: picked.model,
        temperature: agent.temperature,
        maxTokens: agent.maxTokens,
        system,
        history,
      });
    } catch (err) {
      console.error("[ai-agent] LLM call failed; escalating", err);
      return escalation(agent.fallbackBehavior, "fallback_llm_error");
    }
    used = { provider: picked.provider, model: picked.model, ownKey: false };
  }

  // Usage is always recorded (limits and reports); only NexaFlow-key calls
  // are debited from AI credits. Best-effort — a logging failure must not
  // suppress the reply that the LLM already produced.
  try {
    const pricing = modelPrice(used.model) ?? { input: 0, output: 0 };
    const costInCents = Math.ceil(
      (llmResult!.inputTokens * pricing.input +
        llmResult!.outputTokens * pricing.output) *
        100,
    );
    const usage = await prisma.aiUsage.create({
      data: {
        tenantId: input.tenantId,
        model: used.model,
        feature,
        inputTokens: llmResult!.inputTokens,
        outputTokens: llmResult!.outputTokens,
        costInCents,
        ownKey: used.ownKey,
      },
    });
    if (!used.ownKey) {
      await debitAi(input.tenantId, {
        aiUsageId: usage.id,
        feature,
        reason: `AI agent "${agent.name}"`,
      });
    }
  } catch (err) {
    console.error("[ai-agent] usage/debit logging failed", err);
  }

  const { text, toolCalls } = extractToolCallIfAny(
    llmResult!.reply,
    effectiveTools,
  );

  return {
    reply: text === null ? null : withoutCitations(text),
    toolCalls,
    citations: knowledge.results.map((r) => ({
      entryId: r.id,
      title: r.title,
      category: r.category,
      score: r.score,
      snippet: r.snippet,
    })),
    escalated: false,
    escalationBehavior: null,
    modelUsed: used.model,
    providerUsed: used.provider,
    ownKey: used.ownKey,
    reason: "ok",
  };
}

export const __test__ = {
  buildSystemPrompt,
  extractToolCallIfAny,
  pickProvider,
  lastUserMessage,
  clampHistory,
};
