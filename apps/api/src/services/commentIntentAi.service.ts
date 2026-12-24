import { AiProviderKind, prisma, SecretScope } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { hasConfiguredAiClient, runTenantLlmJson } from "./ai.service";
import { modelPrice } from "./claudeModels";

const FEATURE = "comment_intent";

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
      const pricing = modelPrice(result.model) ?? { input: 0, output: 0 };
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
