import { AiProviderKind, prisma, SecretScope } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { hasConfiguredAiClient, runTenantLlmJson } from "./ai.service";

const FEATURE = "comment_intent";

// Keep the existing AI-agent usage estimates for known models. Other
// tenant-supplied models still record tokens and requests, with no made-up cost.
const PRICING: Record<string, { input: number; output: number }> = {
  "claude-3-5-sonnet-latest": { input: 3 / 1_000_000, output: 15 / 1_000_000 },
  "claude-3-5-haiku-latest": { input: 0.8 / 1_000_000, output: 4 / 1_000_000 },
  "claude-3-opus-latest": { input: 15 / 1_000_000, output: 75 / 1_000_000 },
  "gpt-4o": { input: 2.5 / 1_000_000, output: 10 / 1_000_000 },
  "gpt-4o-mini": { input: 0.15 / 1_000_000, output: 0.6 / 1_000_000 },
  "gpt-4-turbo": { input: 10 / 1_000_000, output: 30 / 1_000_000 },
  "gpt-3.5-turbo": { input: 0.5 / 1_000_000, output: 1.5 / 1_000_000 },
};

function parseAnswer(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start !== -1 && end !== -1) {
    try { return JSON.parse(text.slice(start, end + 1)); } catch { /* Refuse unusable output. */ }
  }
  throw new ApiError(ErrorCodes.INTERNAL_SERVER_ERROR, 502, "AI provider returned an unusable comment classification.");
}

/**
 * Reuse the AI agent's tenant-owned provider chain before the existing
 * platform helper. Own-key calls are subject to the tenant spending limit
 * and recorded as ownKey; they never debit NexaFlow credits.
 */
export async function runCommentIntentJson(input: { tenantId: string; system: string; prompt: string }): Promise<unknown> {
  const ctx = { scope: SecretScope.CUSTOMER, tenantId: input.tenantId };
  const { resolveProviderChain } = await import("./aiProviderHub.service");
  const ownChain = (await resolveProviderChain(ctx, AiProviderKind.TEXT, "AI_AGENTS")).filter((entry) => entry.hasKey);

  if (ownChain.length > 0) {
    const { assertAiSpendAllowed } = await import("./aiLimits.service");
    // A spending denial must not be bypassed through the platform fallback.
    await assertAiSpendAllowed(input.tenantId);
    let result: Awaited<ReturnType<typeof import("./aiGateway.service").chatViaHub>> | null = null;
    try {
      const { chatViaHub } = await import("./aiGateway.service");
      result = await chatViaHub(ctx, { system: input.system, prompt: input.prompt, feature: FEATURE, module: "AI_AGENTS", maxTokens: 60, temperature: 0 });
    } catch {
      // Provider errors may use the existing metered platform fallback below.
      // Never log provider errors here: they may contain request credentials.
    }
    if (result) {
      const pricing = PRICING[result.model] ?? { input: 0, output: 0 };
      await prisma.aiUsage.create({
        data: {
          tenantId: input.tenantId,
          model: result.model,
          feature: FEATURE,
          inputTokens: result.inputTokens,
          outputTokens: result.outputTokens,
          costInCents: Math.ceil((result.inputTokens * pricing.input + result.outputTokens * pricing.output) * 100),
          ownKey: true,
        },
      });
      // Persist usage even if the provider's output is malformed. If usage
      // persistence fails, fail closed instead of producing an unmetered send.
      return parseAnswer(result.text);
    }
  }

  if (!hasConfiguredAiClient()) return null;
  return runTenantLlmJson<unknown>({ ...input, feature: FEATURE, maxTokens: 60, temperature: 0 });
}
