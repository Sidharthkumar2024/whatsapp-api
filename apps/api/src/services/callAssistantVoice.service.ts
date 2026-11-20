import { createHash, randomUUID } from "node:crypto";
import { AiProviderKey, AiProviderKind, prisma, SecretScope, SecretStatus } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { getRedis } from "../lib/redis";
import { buildProviderRequest, parseProviderResponse } from "./aiGateway.service";
import { type ProviderChainEntry, resolveProviderChain } from "./aiProviderHub.service";
import { getAssistant } from "./callAssistant.service";
import { type SecretContext, resolveSecretValue } from "./secretVault.service";

const AUDIO_SAMPLE_RATE = 16_000;
const WAV_HEADER_BYTES = 44;
const MAX_WAV_BYTES = WAV_HEADER_BYTES + AUDIO_SAMPLE_RATE * 2 * 12;
export const MAX_PREVIEW_AUDIO_BASE64 = 4 * Math.ceil(MAX_WAV_BYTES / 3);
export const VOICE_PREVIEW_LANGUAGES = ["hi-IN", "en-IN"] as const;
export const MAX_VOICE_MODEL_LENGTH = 120;

const REQUEST_TIMEOUT_MS = 25_000;
const PROVIDER_TIMEOUT_MS = 10_000;
const REDIS_TIMEOUT_MS = 1_500;
const TENANT_LIMIT = 6;
const LIMIT_WINDOW_MS = 60_000;
const TENANT_DAILY_LIMIT = 30;
const DAILY_WINDOW_MS = 24 * 60 * 60 * 1_000;
const LEASE_TTL_MS = 30_000;
const MAX_REPLY_LENGTH = 480;
const MAX_TTS_JSON_BYTES = 2 * 1024 * 1024;

const reasoningVendors = [AiProviderKey.OPENAI, AiProviderKey.ANTHROPIC, AiProviderKey.GEMINI] as const;
type ReasoningVendor = (typeof reasoningVendors)[number];

interface ReasoningProvider {
  id: string;
  label: string;
  provider: ReasoningVendor;
  model: string;
}

interface PreviewReady {
  ready: boolean;
  reason?: string;
  reasoningProviders: ReasoningProvider[];
}

export interface VoicePreviewInput {
  audioBase64: string;
  reasoningProviderId: string;
  language: (typeof VOICE_PREVIEW_LANGUAGES)[number];
}

interface PreviewProvider extends ReasoningProvider {
  secretId: string;
}

const pilotDisabled = "Voice preview is not enabled for this workspace.";
const speechUnconfigured = "Voice preview is unavailable until the speech service is configured.";
const reasoningUnconfigured = "Connect an active OpenAI, Claude, or Gemini text provider with its own API key and a compatible chat model in Integrations.";

function previewGate(tenantId: string): { reason: string; sarvamKey: null } | { reason: null; sarvamKey: string } {
  const tenants = (process.env.AI_CALL_VOICE_PREVIEW_TENANT_IDS ?? "").split(",").map((id) => id.trim());
  if (process.env.AI_CALL_VOICE_PREVIEW_ENABLED !== "true" || !tenants.includes(tenantId)) {
    return { reason: pilotDisabled, sarvamKey: null };
  }
  const sarvamKey = process.env.SARVAM_API_KEY?.trim();
  if (!sarvamKey) return { reason: speechUnconfigured, sarvamKey: null };
  return { reason: null, sarvamKey };
}

function reasoningCandidate(entry: ProviderChainEntry): PreviewProvider | undefined {
  const provider = reasoningVendors.find((vendor) => vendor === entry.provider);
  const model = entry.defaultModel?.trim();
  if (!provider || !entry.secretId || entry.baseUrl?.trim() || !model ||
      model.length > MAX_VOICE_MODEL_LENGTH || !/^[a-zA-Z0-9][a-zA-Z0-9_.:-]*$/.test(model)) {
    return undefined;
  }
  return { id: entry.id, label: entry.label || provider, provider, model, secretId: entry.secretId };
}

async function reasoningProviders(ctx: SecretContext): Promise<PreviewProvider[]> {
  const chain = await resolveProviderChain(ctx, AiProviderKind.TEXT);
  const candidates = chain.map(reasoningCandidate).filter((entry): entry is PreviewProvider => Boolean(entry));
  if (candidates.length === 0) return [];

  const secrets = await prisma.secretVaultEntry.findMany({
    where: {
      id: { in: candidates.map((entry) => entry.secretId) },
      scope: ctx.scope,
      tenantId: ctx.tenantId,
      status: SecretStatus.ACTIVE,
    },
    select: { id: true, provider: true },
  });
  const secretProviders = new Map(secrets.map((secret) => [secret.id, secret.provider]));
  return candidates.filter((entry) => secretProviders.get(entry.secretId) === entry.provider);
}

export async function listVoiceModels(tenantId: string): Promise<ReasoningProvider[]> {
  const providers = await reasoningProviders({ scope: SecretScope.CUSTOMER, tenantId });
  return providers.map(({ id, label, provider, model }) => ({ id, label, provider, model }));
}

export async function getVoicePreview(tenantId: string, assistantId: string): Promise<PreviewReady> {
  await getAssistant(tenantId, assistantId);
  const { reason } = previewGate(tenantId);
  if (reason) return { ready: false, reason, reasoningProviders: [] };

  const providers = await listVoiceModels(tenantId);
  if (providers.length === 0) return { ready: false, reason: reasoningUnconfigured, reasoningProviders: [] };
  return {
    ready: true,
    reasoningProviders: providers,
  };
}

function base64Buffer(value: string, maxLength: number): Buffer | null {
  if (!value || value.length > maxLength || value.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    return null;
  }
  const decoded = Buffer.from(value, "base64");
  return decoded.toString("base64") === value ? decoded : null;
}

function isRiffWave(buffer: Buffer): boolean {
  return buffer.length > WAV_HEADER_BYTES &&
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.readUInt32LE(4) === buffer.length - 8 &&
    buffer.toString("ascii", 8, 12) === "WAVE";
}

function requirePreviewWav(audioBase64: string): Buffer {
  const wav = base64Buffer(audioBase64, MAX_PREVIEW_AUDIO_BASE64);
  // The web recorder emits a canonical PCM WAV without ancillary chunks.
  if (
    !wav || wav.length > MAX_WAV_BYTES || wav.length % 2 !== 0 || !isRiffWave(wav) ||
    wav.toString("ascii", 12, 16) !== "fmt " || wav.readUInt32LE(16) !== 16 ||
    wav.readUInt16LE(20) !== 1 || wav.readUInt16LE(22) !== 1 || wav.readUInt32LE(24) !== AUDIO_SAMPLE_RATE ||
    wav.readUInt32LE(28) !== AUDIO_SAMPLE_RATE * 2 || wav.readUInt16LE(32) !== 2 || wav.readUInt16LE(34) !== 16 ||
    wav.toString("ascii", 36, 40) !== "data" || wav.readUInt32LE(40) !== wav.length - WAV_HEADER_BYTES
  ) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Record up to 12 seconds of 16 kHz mono WAV audio.");
  }
  return wav;
}

function untilAborted<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    operation.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
    if (signal.aborted) abort();
    else signal.addEventListener("abort", abort, { once: true });
  });
}

// Use Redis for a shared fail-closed budget and lease across API replicas.
// All keys use the same tenant hash tag so this also works with Redis Cluster.
const ACQUIRE_PREVIEW = `
  if redis.call('EXISTS', KEYS[1]) == 1 then return 0 end
  local dailyAttempts = tonumber(redis.call('GET', KEYS[3]) or 0)
  if dailyAttempts >= tonumber(ARGV[5]) then return -2 end
  local attempts = tonumber(redis.call('GET', KEYS[2]) or 0)
  if attempts >= tonumber(ARGV[3]) then return -1 end
  if redis.call('INCR', KEYS[2]) == 1 then redis.call('PEXPIRE', KEYS[2], ARGV[4]) end
  if redis.call('INCR', KEYS[3]) == 1 then redis.call('PEXPIRE', KEYS[3], ARGV[6]) end
  redis.call('SET', KEYS[1], ARGV[1], 'PX', ARGV[2])
  return 1
`;
const RELEASE_PREVIEW = `
  if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end
  return 0
`;

async function reservePreview(tenantId: string, signal: AbortSignal): Promise<() => void> {
  const tenantTag = createHash("sha256").update(tenantId).digest("hex");
  const redisKey = `voice-preview:{${tenantTag}}`;
  const token = randomUUID();
  const redisSignal = AbortSignal.any([signal, AbortSignal.timeout(REDIS_TIMEOUT_MS)]);
  let status: unknown;
  let redis: Awaited<ReturnType<typeof getRedis>>;
  try {
    redis = await untilAborted(getRedis(), redisSignal);
    redisSignal.throwIfAborted();
    status = await untilAborted(redis.eval(ACQUIRE_PREVIEW, {
      keys: [`${redisKey}:active`, `${redisKey}:attempts`, `${redisKey}:daily-attempts`],
      arguments: [token, String(LEASE_TTL_MS), String(TENANT_LIMIT), String(LIMIT_WINDOW_MS), String(TENANT_DAILY_LIMIT), String(DAILY_WINDOW_MS)],
    }), redisSignal);
  } catch {
    if (signal.aborted) throw signal.reason;
    throw new ApiError("VOICE_PREVIEW_UNAVAILABLE", 503, "Voice preview is temporarily unavailable. Try again shortly.");
  }
  if (status === 0) {
    throw new ApiError(ErrorCodes.TOO_MANY_REQUESTS, 429, "Another voice preview is running in this workspace.");
  }
  if (status === -1) {
    throw new ApiError(ErrorCodes.TOO_MANY_REQUESTS, 429, "The workspace has used its voice preview limit. Try again in a minute.");
  }
  if (status === -2) {
    throw new ApiError(ErrorCodes.TOO_MANY_REQUESTS, 429, "The workspace has used its 30 voice previews for this 24-hour period. Try again after the limit resets.");
  }
  if (status !== 1) {
    throw new ApiError("VOICE_PREVIEW_UNAVAILABLE", 503, "Voice preview is temporarily unavailable. Try again shortly.");
  }
  return () => {
    // If Redis goes away during cleanup, the lease expires on its own.
    void redis.eval(RELEASE_PREVIEW, { keys: [`${redisKey}:active`], arguments: [token] }).catch(() => undefined);
  };
}

async function requestJson(url: string | URL, init: RequestInit, signal: AbortSignal, byteLimit = 128 * 1024): Promise<unknown> {
  signal.throwIfAborted();
  const response = await fetch(url, {
    ...init,
    method: "POST",
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(PROVIDER_TIMEOUT_MS)]),
  });
  if (!response.ok || !response.body || Number(response.headers.get("content-length")) > byteLimit) {
    void response.body?.cancel().catch(() => undefined);
    throw new Error("Invalid provider response.");
  }

  const reader = response.body.getReader();
  try {
    let total = 0;
    const chunks: Uint8Array[] = [];
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > byteLimit) {
        void reader.cancel().catch(() => undefined);
        throw new Error("Provider response exceeded size limit.");
      }
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks, total).toString("utf8")) as unknown;
  } finally {
    reader.releaseLock();
  }
}

async function transcribe(wav: Buffer, language: VoicePreviewInput["language"], key: string, signal: AbortSignal) {
  const form = new FormData();
  form.set("file", new Blob([new Uint8Array(wav)], { type: "audio/wav" }), "preview.wav");
  form.set("language_code", language);
  form.set("model", "saaras:v4");
  form.set("mode", "transcribe");
  const data = await requestJson("https://api.sarvam.ai/speech-to-text", {
    headers: { "api-subscription-key": key },
    body: form,
  }, signal) as { transcript?: unknown } | null;
  if (typeof data?.transcript !== "string" || data.transcript.length > 1600) throw new Error("Invalid transcript response.");
  return data.transcript.trim();
}

async function generateReply(
  assistant: Awaited<ReturnType<typeof getAssistant>>,
  provider: ReasoningProvider,
  apiKey: string,
  language: VoicePreviewInput["language"],
  transcript: string,
  signal: AbortSignal,
) {
  const replyLanguage = language === "hi-IN" ? "Hindi in Devanagari" : "English";
  const system = [
    `You are previewing the voice assistant ${assistant.name}.`,
    assistant.role && `Assistant role: ${assistant.role}`,
    assistant.systemPrompt && `Assistant instructions: ${assistant.systemPrompt}`,
    `Reply in ${replyLanguage} in at most two short spoken sentences. Use plain text. You have no tools and must never claim to have taken action outside this preview.`,
  ].filter(Boolean).join("\n\n");
  const request = buildProviderRequest({
    provider: provider.provider,
    model: provider.model,
    apiKey,
    prompt: transcript,
    system,
    maxTokens: 512,
  });
  const url = new URL(request.url);
  if (provider.provider === AiProviderKey.GEMINI) {
    url.searchParams.delete("key");
    request.headers["x-goog-api-key"] = apiKey;
  }
  if (provider.provider === AiProviderKey.OPENAI) {
    request.body.max_completion_tokens = request.body.max_tokens;
    delete request.body.max_tokens;
    request.body.store = false;
  }
  const data = await requestJson(url, { headers: request.headers, body: JSON.stringify(request.body) }, signal);
  const reply = parseProviderResponse(provider.provider, data);
  if (!reply || reply === "[object Object]") throw new Error("Invalid reply response.");
  return Array.from(reply).slice(0, MAX_REPLY_LENGTH).join("").trim();
}

async function synthesize(reply: string, language: VoicePreviewInput["language"], key: string, signal: AbortSignal) {
  const data = await requestJson("https://api.sarvam.ai/text-to-speech", {
    headers: { "api-subscription-key": key, "content-type": "application/json" },
    body: JSON.stringify({
      text: reply,
      language_code: language,
      model: "bulbul:v3",
      speaker: "shubh",
      speech_sample_rate: AUDIO_SAMPLE_RATE,
      output_audio_codec: "wav",
      enable_cached_responses: false,
    }),
  }, signal, MAX_TTS_JSON_BYTES) as { audios?: unknown } | null;
  const audioBase64 = Array.isArray(data?.audios) ? data.audios[0] : undefined;
  if (typeof audioBase64 !== "string") throw new Error("Invalid speech response.");
  const wav = base64Buffer(audioBase64, MAX_TTS_JSON_BYTES);
  if (!wav || !isRiffWave(wav)) throw new Error("Invalid speech response.");
  return audioBase64;
}

export async function runVoicePreview(tenantId: string, assistantId: string, input: VoicePreviewInput, requestSignal: AbortSignal) {
  const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]);
  try {
    signal.throwIfAborted();
    const assistant = await untilAborted(getAssistant(tenantId, assistantId), signal);
    const gate = previewGate(tenantId);
    if (gate.sarvamKey === null) throw new ApiError("VOICE_PREVIEW_UNAVAILABLE", 503, gate.reason);
    const wav = requirePreviewWav(input.audioBase64);
    const ctx = { scope: SecretScope.CUSTOMER, tenantId };
    const providers = await untilAborted(reasoningProviders(ctx), signal);
    const provider = providers.find((entry) => entry.id === input.reasoningProviderId);
    if (!provider) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Select an available reasoning provider for this workspace.");

    const apiKey = (await untilAborted(resolveSecretValue(ctx, provider.secretId), signal))?.trim();
    if (!apiKey) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "The selected provider needs an active API key.");

    const release = await reservePreview(tenantId, signal);
    try {
      const transcript = await transcribe(wav, input.language, gate.sarvamKey, signal);
      if (!transcript) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "No speech was recognised. Record again and speak clearly.");
      const reply = await generateReply(assistant, provider, apiKey, input.language, transcript, signal);
      const audioBase64 = await synthesize(reply, input.language, gate.sarvamKey, signal);
      return { transcript, reply, audioBase64, audioMimeType: "audio/wav" as const };
    } finally {
      release();
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (signal.aborted || (error instanceof Error && error.name === "TimeoutError")) {
      throw new ApiError("VOICE_PREVIEW_TIMEOUT", 504, "Voice preview timed out. Record a shorter sample and try again.");
    }
    // Provider errors can contain submitted text, audio, or credentials.
    throw new ApiError("VOICE_PREVIEW_PROVIDER_ERROR", 502, "Voice preview could not finish. Check the selected provider and try again.");
  }
}
