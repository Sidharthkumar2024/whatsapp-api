// =====================================================================
// Chatbot core — pure helpers for the *simple* keyword/AI auto-reply bot that
// sits on top of the shared ChatbotFlow model. The Chatbot UI is the no-code
// front door (keyword → reply); the Flow builder is the advanced visual editor
// over the same rows. Keeping this dependency-free so the node-graph shaping and
// keyword parsing are unit-tested in isolation.
//
// Node shape matches the flow engine (see STARTER_FLOW / flow/nodes): a minimal
// keyword bot is START → MESSAGE{config.text} → END.
// =====================================================================

export interface BotNodeGraph {
  nodes: unknown[];
  edges: unknown[];
}

/** Build the minimal START → MESSAGE → END node graph for a one-reply bot. */
export function buildKeywordBotNodes(reply: string): BotNodeGraph {
  return {
    nodes: [
      { id: "start", type: "START", isEntry: true, config: {}, next: "reply" },
      { id: "reply", type: "MESSAGE", config: { text: reply }, next: "end" },
      { id: "end", type: "END", config: {} },
    ],
    edges: [
      { from: "start", to: "reply" },
      { from: "reply", to: "end" },
    ],
  };
}

interface BotNode { id?: unknown; type?: unknown; isEntry?: unknown; config?: Record<string, unknown> }

function readNodes(nodesJson: string): BotNode[] {
  try {
    const parsed: unknown = JSON.parse(nodesJson);
    return Array.isArray(parsed) ? parsed.filter((node): node is BotNode => Boolean(node) && typeof node === "object") : [];
  } catch {
    return [];
  }
}

/** A bot the keyword form can edit safely: START → MESSAGE → END, without regex keywords. */
export function isSimpleBot(nodesJson: string): boolean {
  const nodes = readNodes(nodesJson);
  const count = (type: string) => nodes.filter((node) => node.type === type).length;
  const start = nodes.find((node) => node.type === "START");
  const options = start?.config?.triggerOptions as { keywordMatch?: unknown } | undefined;
  return count("MESSAGE") === 1 && count("START") <= 1 && count("END") <= 1 &&
    nodes.length === count("START") + count("MESSAGE") + count("END") && options?.keywordMatch !== "regex";
}

/** Change only the reply text, keeping trigger conditions and message options. Null when the bot is not simple. */
export function replaceReplyText(nodesJson: string, reply: string): string | null {
  if (!isSimpleBot(nodesJson)) return null;
  return JSON.stringify(readNodes(nodesJson).map((node) =>
    node.type === "MESSAGE" ? { ...node, config: { ...node.config, text: reply } } : node));
}

/** Normalize a comma/newline-separated keyword string → clean, deduped, lowercased list. */
export function normalizeKeywords(raw: unknown): string[] {
  const text =
    typeof raw === "string"
      ? raw
      : Array.isArray(raw)
        ? raw.filter((x) => typeof x === "string").join(",")
        : "";
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of text.split(/[\n,]/)) {
    const k = part.trim().toLowerCase();
    if (k && !seen.has(k)) {
      seen.add(k);
      out.push(k);
    }
  }
  return out;
}

export const MAX_KEYWORDS = 100;
export const MAX_KEYWORD_LENGTH = 40;

/** Why these keywords can't be saved, or null. */
export function keywordProblem(keywords: string[]): string | null {
  if (keywords.length > MAX_KEYWORDS) return `Use up to ${MAX_KEYWORDS} keywords.`;
  if (keywords.some((keyword) => keyword.length > MAX_KEYWORD_LENGTH)) return `Keep each keyword to ${MAX_KEYWORD_LENGTH} characters or fewer.`;
  return null;
}

/** No keywords means the bot answers any message. Other triggers (dates, orders…) are left alone. */
export function triggerForKeywords(keywords: string[], current = "keyword"): string {
  if (current !== "keyword" && current !== "message_received") return current;
  return keywords.length ? "keyword" : "message_received";
}

/** Pull the first MESSAGE node's text out of a stored nodes JSON for list previews. */
export function extractReplyPreview(nodesJson: string): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(nodesJson);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) return null;
  for (const n of parsed) {
    if (n && typeof n === "object") {
      const node = n as { type?: unknown; config?: { text?: unknown } };
      if (node.type === "MESSAGE" && typeof node.config?.text === "string") {
        const t = node.config.text.trim();
        if (t) return t;
      }
    }
  }
  return null;
}

export interface ChatbotFlowRow {
  id: string;
  name: string;
  isActive: boolean;
  isPublished: boolean;
  whatsappEnabled?: boolean;
  nativeBindings?: Array<{ channel: string }>;
  trigger: string;
  triggerKeywords: string[];
  aiIntentEnabled: boolean;
  fallbackMessage: string | null;
  nodes: string;
  updatedAt: Date;
}

export interface BotSummary {
  id: string;
  name: string;
  isActive: boolean;
  isPublished: boolean;
  whatsappEnabled?: boolean;
  nativeChannels?: string[];
  trigger: string;
  triggerKeywords: string[];
  aiIntentEnabled: boolean;
  fallbackMessage: string | null;
  replyPreview: string | null;
  nodeCount: number;
  /** A simple bot is the START→MESSAGE→END shape; anything else was edited in the visual builder. */
  isSimple: boolean;
  updatedAt: string;
}

/** Project a ChatbotFlow row into the simple-bot view the /chatbot list renders. */
export function summarizeBot(flow: ChatbotFlowRow): BotSummary {
  let nodeCount = 0;
  try {
    const p = JSON.parse(flow.nodes);
    if (Array.isArray(p)) nodeCount = p.length;
  } catch {
    nodeCount = 0;
  }
  return {
    id: flow.id,
    name: flow.name,
    isActive: flow.isActive,
    isPublished: flow.isPublished,
    ...(flow.whatsappEnabled !== undefined ? { whatsappEnabled: flow.whatsappEnabled } : {}),
    ...(flow.nativeBindings !== undefined ? { nativeChannels: [...new Set(flow.nativeBindings.map(binding => binding.channel))] } : {}),
    trigger: flow.trigger,
    triggerKeywords: flow.triggerKeywords,
    aiIntentEnabled: flow.aiIntentEnabled,
    fallbackMessage: flow.fallbackMessage,
    replyPreview: extractReplyPreview(flow.nodes),
    nodeCount,
    isSimple: isSimpleBot(flow.nodes),
    updatedAt: flow.updatedAt.toISOString(),
  };
}
