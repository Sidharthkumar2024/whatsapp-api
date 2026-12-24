// One place for Claude model names, request rules and list prices (ADR-135).

export const CLAUDE_FAST_MODEL = "claude-haiku-5-5";
export const CLAUDE_SMART_MODEL = "claude-sonnet-5-6";

/** Anthropic refuses requests for retired models, so saved names move to the current model of the same family. */
export function currentClaudeModel(model: string): string {
  const id = model.trim();
  const retired =
    /^claude-(?:3|2|1|instant)(?:[-.]|$)/.test(id) ||
    /^claude-(?:sonnet|opus)-4-(?:0$|2025)/.test(id) ||
    /^claude-sonnet-4-5(?:-|$)/.test(id) ||
    /^claude-opus-4-1(?:-|$)/.test(id);
  if (!retired) return id;
  if (/haiku|instant/.test(id)) return CLAUDE_FAST_MODEL;
  return id.includes("opus") ? "claude-opus-5-5" : CLAUDE_SMART_MODEL;
}

/** These models return an error when temperature is sent. */
export function refusesTemperature(model: string): boolean {
  return /^claude-(?:[a-z]+-5|opus-4-[78])(?:-|$)/.test(model);
}

// These models may think before they answer, and thinking counts toward
// max_tokens. The room below keeps a short reply limit from cutting off the answer.
const THINKING_ROOM_TOKENS = 4_000;

export interface ClaudeLimits {
  max_tokens: number;
  temperature?: number;
  output_config?: { effort: "low" };
}

/** Length and style settings the chosen model accepts. */
export function claudeLimits(model: string, maxTokens: number, temperature?: number): ClaudeLimits {
  if (refusesTemperature(model)) {
    return { max_tokens: maxTokens + THINKING_ROOM_TOKENS, output_config: { effort: "low" } };
  }
  return { max_tokens: maxTokens, ...(temperature === undefined ? {} : { temperature }) };
}

/** Answer text of a Claude response. Empty when Claude declined or wrote no text. */
export function claudeText(response: unknown): string {
  const r = response as { stop_reason?: string | null; content?: Array<{ type?: string; text?: string }> } | null;
  if (!r || r.stop_reason === "refusal" || !Array.isArray(r.content)) return "";
  return r.content
    .filter((block) => typeof block?.text === "string" && (block.type === undefined || block.type === "text"))
    .map((block) => block.text)
    .join("");
}

// List prices in USD per token, for usage estimates only.
const usd = (input: number, output: number) => ({ input: input / 1_000_000, output: output / 1_000_000 });
const PRICING: Record<string, { input: number; output: number }> = {
  [CLAUDE_FAST_MODEL]: usd(0.1, 0.5),
  [CLAUDE_SMART_MODEL]: usd(2, 10),
  "claude-sonnet-5-5": usd(2, 10),
  "claude-sonnet-5": usd(2, 10),
  "claude-sonnet-4-6": usd(3, 15),
  "claude-haiku-4-5": usd(1, 5),
  "claude-opus-5-6": usd(4, 20),
  "claude-opus-5-5": usd(4, 20),
  "gpt-4o": usd(2.5, 10),
  "gpt-4o-mini": usd(0.15, 0.6),
  "gpt-4-turbo": usd(10, 30),
  "gpt-3.5-turbo": usd(0.5, 1.5),
};

/** Unknown models still record tokens, with no made-up cost. */
export function modelPrice(model: string): { input: number; output: number } | null {
  return PRICING[model] ?? null;
}
