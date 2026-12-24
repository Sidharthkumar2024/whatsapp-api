import { AiProviderKey, AiProviderKind } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import type { CustomerAiModule } from "../lib/aiProviderModules";
import {
  getProvider,
  resolveProviderChain,
  type ProviderChainEntry,
} from "./aiProviderHub.service";
import { type SecretContext, resolveSecretValue } from "./secretVault.service";
import { logKeyEvent, scrubDetail } from "./aiProviderKeyLog.service";
import { requestPublicUrl } from "./flow/flowHttp";
import { CLAUDE_SMART_MODEL, claudeLimits, claudeText, currentClaudeModel } from "./claudeModels";

// =====================================================================
// AI Gateway (Complete Planning PDF §2.10 / Phase 4). Turns an
// AiProviderConfig + its encrypted vault key into a live provider call.
// This slice ships the per-provider request/response adapters (pure +
// unit-tested) and a bounded "test connection" that pings the provider.
// The full fallback-chain execution path wires into ai.service later,
// reusing these same adapters.
// =====================================================================

const DEFAULT_BASE_URL: Record<AiProviderKey, string | null> = {
  OPENAI: "https://api.openai.com/v1",
  ANTHROPIC: "https://api.anthropic.com",
  GEMINI: "https://generativelanguage.googleapis.com/v1beta",
  DEEPSEEK: "https://api.deepseek.com",
  GROK: "https://api.x.ai/v1",
  REPLICATE: "https://api.replicate.com", // image/QR generation only — not a chat provider
  CUSTOM: null, // must supply baseUrl
  GROQ: "https://api.groq.com/openai/v1",
  MISTRAL: "https://api.mistral.ai/v1",
  OPENROUTER: "https://openrouter.ai/api/v1",
  AZURE_OPENAI: null, // must supply the resource endpoint, e.g. https://<name>.openai.azure.com
};

const PROVIDER_RESPONSE_LIMIT_BYTES = 1024 * 1024;

const DEFAULT_MODEL: Record<AiProviderKey, string | null> = {
  OPENAI: "gpt-4o-mini",
  ANTHROPIC: CLAUDE_SMART_MODEL,
  GEMINI: "gemini-1.5-flash",
  DEEPSEEK: "deepseek-chat",
  GROK: "grok-2-latest",
  REPLICATE: null, // the Replicate model path/version comes from the config
  CUSTOM: null,
  GROQ: "llama-3.1-8b-instant",
  MISTRAL: "mistral-small-latest",
  OPENROUTER: "openai/gpt-4o-mini",
  AZURE_OPENAI: null, // the deployment name is the model
};

/** Azure OpenAI REST API version used for chat completions. */
export const AZURE_API_VERSION = "2024-06-01";

const OPENAI_COMPATIBLE: ReadonlySet<AiProviderKey> = new Set([
  AiProviderKey.OPENAI,
  AiProviderKey.DEEPSEEK,
  AiProviderKey.GROK,
  AiProviderKey.CUSTOM,
  AiProviderKey.GROQ,
  AiProviderKey.MISTRAL,
  AiProviderKey.OPENROUTER,
]);

export async function listProviderModels(
  ctx: SecretContext,
  provider: AiProviderKey,
  key?: string,
  configId?: string,
): Promise<string[]> {
  const base = DEFAULT_BASE_URL[provider];
  if (!base || provider === AiProviderKey.REPLICATE) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Enter the model or deployment name for this provider.");
  }
  if (!key && configId) {
    const config = await getProvider(ctx, configId);
    if (config.provider === provider) key = (await resolveSecretValue(ctx, config.secretId)) ?? undefined;
  }
  if (!key) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Enter an API key to load models.");

  const gemini = provider === AiProviderKey.GEMINI;
  const anthropic = provider === AiProviderKey.ANTHROPIC;
  const headers = new Headers();
  if (gemini) headers.set("x-goog-api-key", key);
  else if (anthropic) {
    headers.set("x-api-key", key);
    headers.set("anthropic-version", "2023-06-01");
  } else headers.set("Authorization", `Bearer ${key}`);

  const models = new Set<string>();
  const signal = AbortSignal.timeout(8000);
  let cursor: string | undefined;
  try {
    do {
      const url = new URL(`${base}${anthropic ? "/v1" : ""}/models`);
      if (cursor) url.searchParams.set(gemini ? "pageToken" : "after_id", cursor);
      const response = await requestPublicUrl(url.toString(), {
        method: "GET", headers: Object.fromEntries(headers), signal,
        httpsOnly: true, maxResponseBytes: PROVIDER_RESPONSE_LIMIT_BYTES,
      });
      if (response.status < 200 || response.status >= 300 || response.body === null) throw new Error("Provider rejected model discovery.");
      const data = JSON.parse(response.body) as {
        data?: { id: string }[];
        models?: { name: string; supportedGenerationMethods?: string[] }[];
        nextPageToken?: string;
        has_more?: boolean;
        last_id?: string;
      };
      for (const model of gemini ? (data.models ?? [])
        .filter(item => item.supportedGenerationMethods?.includes("generateContent"))
        .map(item => item.name.replace(/^models\//, "")) : (data.data ?? []).map(item => item.id)) {
        if (typeof model === "string" && model.length > 0 && model.length <= 120) models.add(model);
      }
      const next = gemini ? data.nextPageToken : anthropic && data.has_more ? data.last_id : undefined;
      cursor = next === cursor ? undefined : next;
    } while (cursor);
  } catch {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Could not load models. Check your API key and try again.");
  }
  return [...models].sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
}

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export interface ProviderRequestInput {
  provider: AiProviderKey;
  apiKey: string;
  prompt: string;
  model?: string | null;
  baseUrl?: string | null;
  maxTokens?: number;
  /** Optional system instructions and earlier turns (ADR-078). When
   *  messages is given it replaces prompt as the conversation. */
  system?: string;
  messages?: ChatTurn[];
  temperature?: number;
}

export interface ProviderHttpRequest {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
  provider: AiProviderKey;
  model: string;
}

function resolveModel(provider: AiProviderKey, model?: string | null): string {
  const m = (model ?? "").trim() || DEFAULT_MODEL[provider];
  if (!m) {
    throw new Error(`A model is required for ${provider}.`);
  }
  return m;
}

function resolveBaseUrl(provider: AiProviderKey, baseUrl?: string | null): string {
  const b = (baseUrl ?? "").trim().replace(/\/+$/, "") || DEFAULT_BASE_URL[provider];
  if (!b) {
    throw new Error(`A base URL is required for ${provider}.`);
  }
  return b;
}

/**
 * Build the HTTP request for a single chat/completion turn. Pure — does no
 * I/O — so the per-provider wire format is unit-testable.
 */
export function buildProviderRequest(input: ProviderRequestInput): ProviderHttpRequest {
  const named = resolveModel(input.provider, input.model);
  // A custom address may serve its own model names, so only Anthropic's own API is remapped.
  const model = input.provider === AiProviderKey.ANTHROPIC && !input.baseUrl?.trim() ? currentClaudeModel(named) : named;
  const base = resolveBaseUrl(input.provider, input.baseUrl);
  const maxTokens = input.maxTokens ?? 64;
  const turns: ChatTurn[] = input.messages?.length ? input.messages : [{ role: "user", content: input.prompt }];
  const system = input.system?.trim() || undefined;
  const temperature = input.temperature === undefined ? {} : { temperature: input.temperature };
  const openAiMessages = [...(system ? [{ role: "system", content: system }] : []), ...turns.map((t) => ({ role: t.role, content: t.content }))];

  if (input.provider === AiProviderKey.ANTHROPIC) {
    return {
      provider: input.provider,
      model,
      url: `${base}/v1/messages`,
      headers: {
        "x-api-key": input.apiKey,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: {
        model,
        ...claudeLimits(model, maxTokens, input.temperature),
        ...(system ? { system } : {}),
        messages: turns.map((t) => ({ role: t.role, content: t.content })),
      },
    };
  }

  if (input.provider === AiProviderKey.GEMINI) {
    return {
      provider: input.provider,
      model,
      url: `${base}/models/${model}:generateContent?key=${encodeURIComponent(input.apiKey)}`,
      headers: { "content-type": "application/json" },
      body: {
        ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
        contents: turns.map((t) => ({ role: t.role === "assistant" ? "model" : "user", parts: [{ text: t.content }] })),
        generationConfig: { maxOutputTokens: maxTokens, ...temperature },
      },
    };
  }

  if (input.provider === AiProviderKey.AZURE_OPENAI) {
    // Azure: the deployment name goes in the path; the key in "api-key".
    return {
      provider: input.provider,
      model,
      url: `${base}/openai/deployments/${encodeURIComponent(model)}/chat/completions?api-version=${AZURE_API_VERSION}`,
      headers: { "api-key": input.apiKey, "content-type": "application/json" },
      body: { max_tokens: maxTokens, ...temperature, messages: openAiMessages },
    };
  }

  if (OPENAI_COMPATIBLE.has(input.provider)) {
    return {
      provider: input.provider,
      model,
      url: `${base}/chat/completions`,
      headers: {
        Authorization: `Bearer ${input.apiKey}`,
        "content-type": "application/json",
      },
      body: {
        model,
        max_tokens: maxTokens,
        ...temperature,
        messages: openAiMessages,
      },
    };
  }

  throw new Error(`Unsupported provider: ${input.provider}`);
}

/** Extract the assistant text from a provider's JSON response. Pure. */
export function parseProviderResponse(
  provider: AiProviderKey,
  json: unknown,
): string {
  const j = json as Record<string, any>;
  if (provider === AiProviderKey.ANTHROPIC) {
    return claudeText(json).trim();
  }
  if (provider === AiProviderKey.GEMINI) {
    return String(j?.candidates?.[0]?.content?.parts?.[0]?.text ?? "").trim();
  }
  // OpenAI-compatible
  return String(j?.choices?.[0]?.message?.content ?? "").trim();
}

export interface ProviderTestResult {
  ok: boolean;
  provider: AiProviderKey;
  model: string | null;
  sample?: string;
  message: string;
}

/**
 * Live connectivity test: resolve the config + its vault key, send a tiny
 * prompt, and report success/failure. Bounded (max ~16 tokens). Uses the
 * caller's scope so a config can only test a key it owns.
 */
export async function testProviderConnection(
  ctx: SecretContext,
  configId: string,
  userId?: string,
): Promise<ProviderTestResult> {
  const cfg = await getProvider(ctx, configId); // throws 404 if not owned
  const apiKey = await resolveSecretValue(ctx, cfg.secretId);
  const result = await runProviderTest(cfg, apiKey);
  // The key activity log never stores the key (ADR-078).
  await logKeyEvent({ ctx, config: cfg, action: "test", ok: result.ok, model: result.model, detail: result.ok ? null : result.message, apiKey, userId });
  if (!result.ok && apiKey) result.message = scrubDetail(result.message, apiKey) ?? result.message;
  return result;
}

async function runProviderTest(
  cfg: { provider: AiProviderKey; baseUrl: string | null; defaultModel: string | null },
  apiKey: string | null,
): Promise<ProviderTestResult> {
  const provider = cfg.provider;
  if (!apiKey) {
    return {
      ok: false,
      provider,
      model: cfg.defaultModel,
      message: "No active vault secret is linked to this provider.",
    };
  }

  let req: ProviderHttpRequest;
  try {
    req = buildProviderRequest({
      provider,
      apiKey,
      baseUrl: cfg.baseUrl,
      model: cfg.defaultModel,
      prompt: "Reply with the single word: OK",
      maxTokens: 16,
    });
  } catch (e) {
    return {
      ok: false,
      provider,
      model: cfg.defaultModel,
      message: e instanceof Error ? e.message : "Could not build provider request.",
    };
  }

  try {
    const res = await requestPublicUrl(req.url, {
      method: "POST",
      headers: req.headers,
      body: JSON.stringify(req.body),
      signal: AbortSignal.timeout(20_000),
      httpsOnly: true,
      maxResponseBytes: PROVIDER_RESPONSE_LIMIT_BYTES,
    });
    if (res.body === null) throw new Error("Provider response exceeded its limit or could not be read.");
    if (res.status < 200 || res.status >= 300) {
      const detail = res.body.slice(0, 300);
      return {
        ok: false,
        provider,
        model: req.model,
        message: `Provider responded ${res.status}${detail ? `: ${detail}` : ""}`,
      };
    }
    const json = JSON.parse(res.body);
    const text = parseProviderResponse(provider, json);
    return {
      ok: true,
      provider,
      model: req.model,
      sample: text.slice(0, 200),
      message: "Provider reachable and key accepted.",
    };
  } catch (e) {
    return {
      ok: false,
      provider,
      model: req.model,
      message: e instanceof Error ? e.message : "Network error contacting provider.",
    };
  }
}

// ---------------------------------------------------------------------
// Live chat with fallback (Phase 4 "fallback models"). Walks the resolved
// provider chain and returns the first success. Usage is returned so the
// caller (route) can record AiUsage against the actor's tenant.
// ---------------------------------------------------------------------

export interface ChatUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface ChatResult extends ChatUsage {
  provider: AiProviderKey;
  model: string;
  text: string;
}

/** Extract token usage from a provider response. Pure. */
export function parseUsage(provider: AiProviderKey, json: unknown): ChatUsage {
  const j = json as Record<string, any>;
  if (provider === AiProviderKey.ANTHROPIC) {
    return {
      inputTokens: Number(j?.usage?.input_tokens ?? 0),
      outputTokens: Number(j?.usage?.output_tokens ?? 0),
    };
  }
  if (provider === AiProviderKey.GEMINI) {
    return {
      inputTokens: Number(j?.usageMetadata?.promptTokenCount ?? 0),
      outputTokens: Number(j?.usageMetadata?.candidatesTokenCount ?? 0),
    };
  }
  // OpenAI-compatible
  return {
    inputTokens: Number(j?.usage?.prompt_tokens ?? 0),
    outputTokens: Number(j?.usage?.completion_tokens ?? 0),
  };
}

export interface ChainOps {
  /** Resolve the plaintext key for a chain entry (null = skip entry). */
  getKey: (entry: ProviderChainEntry) => Promise<string | null>;
  /** Send the prompt to a provider; throws to trigger fallback. */
  send: (entry: ProviderChainEntry, key: string) => Promise<ChatResult>;
}

export interface ChainAttempt {
  provider: AiProviderKey;
  reason: string;
}

/**
 * Walk the fallback chain: skip entries with no key, try each provider in
 * order, return the first success. Throws (502) with per-provider failure
 * reasons when the chain is exhausted. I/O is injected via `ops`, so the
 * fallback logic is unit-testable offline.
 */
export async function runChatViaChain(
  chain: ProviderChainEntry[],
  ops: ChainOps,
): Promise<ChatResult> {
  const attempts: ChainAttempt[] = [];
  for (const entry of chain) {
    const key = await ops.getKey(entry);
    if (!key) {
      attempts.push({ provider: entry.provider, reason: "no vault key linked" });
      continue;
    }
    try {
      return await ops.send(entry, key);
    } catch (e) {
      attempts.push({
        provider: entry.provider,
        reason: e instanceof Error ? e.message : "provider call failed",
      });
    }
  }
  const detail = attempts.length
    ? attempts.map((a) => `${a.provider}: ${a.reason}`).join("; ")
    : "no AI providers configured for this scope";
  throw new ApiError(
    ErrorCodes.INTERNAL_SERVER_ERROR,
    502,
    `AI providers exhausted (${detail}).`,
  );
}

export interface ChatInput {
  prompt: string;
  system?: string;
  kind?: AiProviderKind;
  /** Earlier turns; replaces prompt as the conversation when given. */
  messages?: ChatTurn[];
  maxTokens?: number;
  temperature?: number;
  /** For the key activity log, e.g. "hub_chat" or "ai_agent:<id>". */
  feature?: string;
  userId?: string;
  module?: CustomerAiModule;
}

/**
 * Resolve the caller's provider chain and run a chat completion with
 * fallback, using each provider's vault key. Returns the first success.
 */
export async function chatViaHub(
  ctx: SecretContext,
  input: ChatInput,
): Promise<ChatResult> {
  const chain = await resolveProviderChain(ctx, input.kind ?? AiProviderKind.TEXT, input.module);
  const feature = input.feature ?? "hub_chat";

  return runChatViaChain(chain, {
    getKey: (entry) => resolveSecretValue(ctx, entry.secretId),
    send: async (entry, key) => {
      const config = { id: entry.id, provider: entry.provider, label: entry.label ?? entry.provider };
      try {
        const req = buildProviderRequest({
          provider: entry.provider,
          apiKey: key,
          baseUrl: entry.baseUrl,
          model: entry.defaultModel,
          prompt: input.prompt,
          system: input.system,
          messages: input.messages,
          temperature: input.temperature,
          maxTokens: input.maxTokens ?? 1024,
        });
        // Every scope and module shares the pinned public-destination
        // transport; provider credentials never follow a redirect.
        const response = await requestPublicUrl(req.url, {
          method: "POST", headers: req.headers, body: JSON.stringify(req.body),
          signal: AbortSignal.timeout(30_000), httpsOnly: true,
          maxResponseBytes: PROVIDER_RESPONSE_LIMIT_BYTES,
        });
        if (response.status < 200 || response.status >= 300 || response.body === null) throw new Error("Provider request failed or exceeded its response limit");
        const json: unknown = JSON.parse(response.body);
        const text = parseProviderResponse(entry.provider, json);
        // Claude declined or ran out of room: let the next provider answer.
        if (entry.provider === AiProviderKey.ANTHROPIC && !text) throw new Error("Claude gave no answer");
        const result = {
          provider: entry.provider,
          model: req.model,
          text,
          ...parseUsage(entry.provider, json),
        };
        await logKeyEvent({ ctx, config, action: "call", ok: true, model: result.model, feature, inputTokens: result.inputTokens, outputTokens: result.outputTokens, userId: input.userId });
        return result;
      } catch (e) {
        await logKeyEvent({ ctx, config, action: "call", ok: false, model: entry.defaultModel, feature, detail: e instanceof Error ? e.message : "provider call failed", apiKey: key, userId: input.userId });
        throw e;
      }
    },
  });
}
