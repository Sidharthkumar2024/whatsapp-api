import { AiProviderKind, SecretScope, SecretStatus, prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { type ZodType } from "zod";
import { buildProviderRequest, chatViaHub } from "./aiGateway.service";
import { resolveProviderChain } from "./aiProviderHub.service";
import { recordAiUsage } from "./aiCostManager.service";

export type CustomerTextAiModule = "COPYWRITING" | "ADS_OPTIMIZER";
const name = { COPYWRITING: "Copywriting", ADS_OPTIMIZER: "Ads optimizer" } as const;
const setup = (module: CustomerTextAiModule) => `Connect your own text AI provider in AI providers and enable ${name[module]}. Your provider bills AI usage directly.`;

export function assertCustomerTextAiActor(role?: string, actorUserId?: string, impersonating?: boolean) {
  if (!["BUSINESS_ADMIN", "TEAM_LEAD"].includes(role ?? "") || actorUserId || impersonating) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Use your own business account to generate AI content.");
  }
}

/** Configuration check only: no key decryption, provider calls or wallet use. */
export async function customerTextAiCapability(tenantId: string, module: CustomerTextAiModule) {
  const chain = await resolveProviderChain({ scope: SecretScope.CUSTOMER, tenantId }, AiProviderKind.TEXT, module);
  const ids = chain.filter(entry => {
    if (!entry.hasKey || !entry.secretId || entry.provider === "REPLICATE") return false;
    try {
      const request = buildProviderRequest({ provider: entry.provider, baseUrl: entry.baseUrl, model: entry.defaultModel, apiKey: "configuration-check", prompt: "" });
      const url = new URL(request.url);
      return url.protocol === "https:" && !url.username && !url.password;
    } catch { return false; }
  }).map(entry => entry.secretId!);
  const active = ids.length ? await prisma.secretVaultEntry.findMany({
    where: { id: { in: ids }, scope: SecretScope.CUSTOMER, tenantId, status: SecretStatus.ACTIVE }, select: { id: true },
  }) : [];
  const available = active.length > 0;
  return { available, reason: available ? "Uses your connected AI provider. Provider access, billing and limits are checked when you generate." : setup(module) };
}

/** Customer-owned text only. Deliberately does not call the platform AI helper. */
export async function runCustomerTextAiJson<T>(input: {
  tenantId: string; userId?: string; module: CustomerTextAiModule; feature: string;
  prompt: string; system: string; maxTokens: number; temperature: number; schema: ZodType<T>;
}): Promise<T> {
  if (!(await customerTextAiCapability(input.tenantId, input.module)).available) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, setup(input.module));
  }
  let result: Awaited<ReturnType<typeof chatViaHub>>;
  try {
    result = await chatViaHub({ scope: SecretScope.CUSTOMER, tenantId: input.tenantId }, {
      module: input.module, feature: input.feature, userId: input.userId, kind: AiProviderKind.TEXT,
      prompt: input.prompt, system: input.system, maxTokens: input.maxTokens, temperature: input.temperature,
    });
  } catch {
    // Provider details can contain raw payloads or credentials. Keep the public
    // error actionable and leave scrubbed diagnostics in the Hub activity log.
    throw new ApiError(ErrorCodes.INTERNAL_SERVER_ERROR, 502, "Your AI provider could not complete this request. Check its connection, model access, billing and limits in AI providers. Your draft is unchanged.");
  }
  // Provider usage is recorded separately from the Nexa wallet. The provider's
  // bill is authoritative; an unknown monetary amount remains zero in this
  // existing usage record rather than inventing a provider price.
  await recordAiUsage(input.tenantId, { model: result.model, feature: input.feature, inputTokens: result.inputTokens, outputTokens: result.outputTokens });
  try {
    if (result.text.length > 100_000) throw new Error("Output too large");
    const first = result.text.indexOf("{"); const last = result.text.lastIndexOf("}");
    if (first < 0 || last < first) throw new Error("Missing JSON");
    return input.schema.parse(JSON.parse(result.text.slice(first, last + 1)));
  } catch {
    throw new ApiError(ErrorCodes.INTERNAL_SERVER_ERROR, 502, "Your AI provider returned an invalid draft. Nothing was applied. Try again or choose another model in AI providers.");
  }
}
