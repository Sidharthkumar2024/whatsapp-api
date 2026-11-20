import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, ErrorCodes } from "@nexaflow/shared";

const mocks = vi.hoisted(() => ({
  assistant: vi.fn(),
  providers: vi.fn(),
  secretMetadata: vi.fn(),
  secretValue: vi.fn(),
  getRedis: vi.fn(),
  redisEval: vi.fn(),
}));

vi.mock("@nexaflow/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@nexaflow/db")>(),
  prisma: { secretVaultEntry: { findMany: mocks.secretMetadata } },
}));
vi.mock("./callAssistant.service", () => ({ getAssistant: mocks.assistant }));
vi.mock("./aiProviderHub.service", () => ({ getProvider: vi.fn(), resolveProviderChain: mocks.providers }));
vi.mock("./secretVault.service", () => ({ resolveSecretValue: mocks.secretValue }));
vi.mock("../lib/redis", () => ({ getRedis: mocks.getRedis }));

import { getVoicePreview, listVoiceModels, runVoicePreview, type VoicePreviewInput } from "./callAssistantVoice.service";

const tenantId = "workspace-a";
const assistantId = "assistant-a";
const ctx = { tenantId, scope: "CUSTOMER" };
const sarvamKey = "dummy-sarvam-key";
const openAiKey = "dummy-openai-key";
const openAi = { id: "openai", provider: "OPENAI", label: "Workspace OpenAI", defaultModel: "gpt-4o-mini", secretId: "secret-openai" };
const gemini = { id: "gemini", provider: "GEMINI", label: "Workspace Gemini", defaultModel: "gemini-2.5-flash", secretId: "secret-gemini" };
const anthropic = { id: "anthropic", provider: "ANTHROPIC", label: "Workspace Claude", defaultModel: "claude-sonnet-4-6", secretId: "secret-anthropic" };
const transcript = "नमस्ते, आपके खुलने का समय क्या है?";
const reply = "नमस्ते, हम सुबह नौ बजे खुलते हैं।";
const fetchMock = vi.fn<typeof fetch>();

function wav(samples = 160) {
  const dataBytes = samples * 2;
  const bytes = Buffer.alloc(44 + dataBytes);
  bytes.write("RIFF", 0);
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(16000, 24);
  bytes.writeUInt32LE(32000, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write("data", 36);
  bytes.writeUInt32LE(dataBytes, 40);
  return bytes;
}

function previewInput(overrides: Partial<VoicePreviewInput> = {}): VoicePreviewInput {
  return { audioBase64: wav().toString("base64"), reasoningProviderId: openAi.id, language: "hi-IN", ...overrides };
}

function run(input = previewInput(), signal = new AbortController().signal) {
  return runVoicePreview(tenantId, assistantId, input, signal);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("AI_CALL_VOICE_PREVIEW_ENABLED", "true");
  vi.stubEnv("AI_CALL_VOICE_PREVIEW_TENANT_IDS", `another-workspace, ${tenantId}`);
  vi.stubEnv("SARVAM_API_KEY", sarvamKey);
  vi.stubGlobal("fetch", fetchMock);
  mocks.assistant.mockResolvedValue({ name: "Office assistant", role: "Reception", systemPrompt: "We open at nine.", tools: ["CAPTURE_LEAD"], recordCalls: true });
  mocks.providers.mockResolvedValue([openAi]);
  mocks.secretMetadata.mockResolvedValue([{ id: openAi.secretId, provider: openAi.provider }]);
  mocks.secretValue.mockResolvedValue(openAiKey);
  mocks.getRedis.mockResolvedValue({ eval: mocks.redisEval });
  mocks.redisEval.mockResolvedValue(1);
  fetchMock.mockRejectedValue(new Error("Unexpected fetch in test."));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("voice preview permission boundaries", () => {
  it("lists active scoped models without unlocking credentials or enabling the voice pilot", async () => {
    vi.stubEnv("AI_CALL_VOICE_PREVIEW_ENABLED", "false");
    vi.stubEnv("SARVAM_API_KEY", "");
    expect(await listVoiceModels(tenantId)).toEqual([
      { id: openAi.id, label: openAi.label, provider: openAi.provider, model: openAi.defaultModel },
    ]);
    expect(mocks.providers).toHaveBeenCalledExactlyOnceWith(ctx, "TEXT", "VOICE_PREVIEW");
    expect(mocks.assistant).not.toHaveBeenCalled();
    expect(mocks.secretValue).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["AI_CALL_VOICE_PREVIEW_ENABLED", "false"],
    ["AI_CALL_VOICE_PREVIEW_TENANT_IDS", ""],
    ["AI_CALL_VOICE_PREVIEW_TENANT_IDS", "other-workspace"],
    ["SARVAM_API_KEY", ""],
  ])("leaves voice disabled for %s=%s and makes no provider calls", async (name, value) => {
    vi.stubEnv(name, value);
    expect(await getVoicePreview(tenantId, assistantId)).toMatchObject({ ready: false, reasoningProviders: [] });
    await expect(run()).rejects.toMatchObject({ statusCode: 503 });
    expect(mocks.providers).not.toHaveBeenCalled();
    expect(mocks.getRedis).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("checks assistant ownership for discovery and execution", async () => {
    mocks.assistant.mockRejectedValue(new ApiError(ErrorCodes.NOT_FOUND, 404, "Call assistant not found."));
    await expect(getVoicePreview(tenantId, assistantId)).rejects.toMatchObject({ statusCode: 404 });
    await expect(run()).rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.assistant.mock.calls).toEqual([[tenantId, assistantId], [tenantId, assistantId]]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("offers only selected-model configs with matching active tenant credentials", async () => {
    mocks.providers.mockResolvedValue([
      openAi,
      gemini,
      { ...anthropic, baseUrl: "https://alternative.example.test" },
      { ...gemini, defaultModel: "gemini-model/extra-path" },
      { ...openAi, defaultModel: null },
      { ...openAi, provider: "CUSTOM" },
    ]);
    mocks.secretMetadata.mockResolvedValue([
      { id: openAi.secretId, provider: openAi.provider },
      { id: gemini.secretId, provider: anthropic.provider },
    ]);
    const ready = await getVoicePreview(tenantId, assistantId);
    expect(ready).toEqual({ ready: true, reasoningProviders: [{ id: openAi.id, label: openAi.label, provider: openAi.provider, model: openAi.defaultModel }] });
    expect(mocks.providers).toHaveBeenCalledWith(ctx, "TEXT", "VOICE_PREVIEW");
    expect(mocks.secretMetadata).toHaveBeenCalledWith({
      where: { id: { in: [openAi.secretId, gemini.secretId] }, ...ctx, status: "ACTIVE" },
      select: { id: true, provider: true },
    });
    expect(mocks.secretValue).not.toHaveBeenCalled();
  });

  it("rejects another workspace's provider or a secret revoked since discovery", async () => {
    await expect(run(previewInput({ reasoningProviderId: "other-workspace-provider" }))).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.providers).toHaveBeenCalledWith(ctx, "TEXT", "VOICE_PREVIEW");
    mocks.secretValue.mockResolvedValue(null);
    await expect(run()).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.secretValue).toHaveBeenCalledExactlyOnceWith(ctx, openAi.secretId);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects invalid or overlong WAV before accessing provider credentials", async () => {
    const wrongFormat = wav();
    wrongFormat.writeUInt32LE(48000, 24);
    for (const bytes of ["a!d=", wrongFormat.toString("base64"), wav(16000 * 12 + 1).toString("base64")]) {
      await expect(run(previewInput({ audioBase64: bytes }))).rejects.toMatchObject({ statusCode: 400 });
    }
    expect(mocks.secretValue).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fails closed on quota, concurrent previews or a Redis failure", async () => {
    mocks.redisEval.mockResolvedValueOnce(0).mockResolvedValueOnce(-1).mockResolvedValueOnce(-2).mockRejectedValueOnce(new Error("Redis unavailable"));
    await expect(run()).rejects.toMatchObject({ statusCode: 429, message: expect.stringContaining("Another voice preview") });
    await expect(run()).rejects.toMatchObject({ statusCode: 429, message: expect.stringContaining("voice preview limit") });
    await expect(run()).rejects.toMatchObject({ statusCode: 429, message: expect.stringContaining("30 voice previews for this 24-hour period") });
    await expect(run()).rejects.toMatchObject({ statusCode: 503 });
    expect(mocks.redisEval).toHaveBeenCalledTimes(4);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("voice preview provider requests", () => {
  it.each([
    [openAi, "https://api.openai.com/v1/chat/completions", { choices: [{ message: { content: reply } }] }],
    [anthropic, "https://api.anthropic.com/v1/messages", { content: [{ text: reply }] }],
    [gemini, "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent", { candidates: [{ content: { parts: [{ text: reply }] } }] }],
  ])("transcribes, responds with $provider, and synthesizes a WAV", async (provider, url, providerResponse) => {
    const input = previewInput({ reasoningProviderId: provider.id });
    const audioBase64 = wav().toString("base64");
    mocks.providers.mockResolvedValue([provider]);
    mocks.secretMetadata.mockResolvedValue([{ id: provider.secretId, provider: provider.provider }]);
    fetchMock.mockResolvedValueOnce(Response.json({ transcript }))
      .mockResolvedValueOnce(Response.json(providerResponse))
      .mockResolvedValueOnce(Response.json({ audios: [audioBase64] }));

    const result = await run(input);
    expect(result).toStrictEqual({ transcript, reply, audioBase64, audioMimeType: "audio/wav" });
    expect(mocks.secretValue).toHaveBeenCalledExactlyOnceWith(ctx, provider.secretId);
    expect(fetchMock.mock.calls.map(([path]) => path.toString())).toEqual([
      "https://api.sarvam.ai/speech-to-text",
      url,
      "https://api.sarvam.ai/text-to-speech",
    ]);
    const request = fetchMock.mock.calls.map(([, init]) => init!);
    expect(request.every((init) => init.redirect === "error" && init.method === "POST")).toBe(true);
    const form = request[0].body as FormData;
    expect(form.get("language_code")).toBe("hi-IN");
    expect(form.get("model")).toBe("saaras:v4");
    expect(form.get("mode")).toBe("transcribe");
    expect(Buffer.from(await (form.get("file") as Blob).arrayBuffer()).toString("base64")).toBe(input.audioBase64);
    expect(request[0].headers).toHaveProperty("api-subscription-key", sarvamKey);
    expect(request[1].body).toContain(transcript);
    expect(request[1].body).toContain("We open at nine.");
    expect(JSON.parse(request[1].body as string)).not.toHaveProperty("tools");
    expect(request[1].body).not.toContain(input.audioBase64);
    if (provider.provider === "GEMINI") expect(request[1].headers).toHaveProperty("x-goog-api-key", openAiKey);
    if (provider.provider === "OPENAI") expect(JSON.parse(request[1].body as string)).toMatchObject({ store: false, max_completion_tokens: 512 });
    expect(JSON.parse(request[2].body as string)).toEqual({
      text: reply, language_code: "hi-IN", model: "bulbul:v3", speaker: "shubh",
      speech_sample_rate: 16000, output_audio_codec: "wav", enable_cached_responses: false,
    });
    const reserve = mocks.redisEval.mock.calls[0][1];
    const release = mocks.redisEval.mock.calls[1][1];
    expect(reserve.arguments.slice(1)).toEqual(["30000", "6", "60000", "30", "86400000"]);
    expect(reserve.keys[2]).toBe(reserve.keys[0].replace(/:active$/, ":daily-attempts"));
    expect(release).toEqual({ keys: [reserve.keys[0]], arguments: [reserve.arguments[0]] });
  });

  it("does not pass provider errors to the caller or try a different provider", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ transcript }))
      .mockResolvedValueOnce(Response.json({ error: `Sensitive provider detail: ${openAiKey}` }, { status: 401 }));
    await expect(run()).rejects.toMatchObject({
      statusCode: 502,
      message: "Voice preview could not finish. Check the selected provider and try again.",
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(mocks.redisEval).toHaveBeenCalledTimes(2);
  });

  it("cancels an outstanding provider request and releases its lease", async () => {
    const controller = new AbortController();
    fetchMock.mockImplementationOnce((_url, init) => {
      const providerSignal = init!.signal!;
      const wait = new Promise<Response>((_, reject) => {
        providerSignal.addEventListener("abort", () => reject(providerSignal.reason), { once: true });
      });
      controller.abort();
      return wait;
    });
    await expect(run(previewInput(), controller.signal)).rejects.toMatchObject({ statusCode: 504 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(mocks.redisEval).toHaveBeenCalledTimes(2);
  });

  it("rejects synthesized data that is not a WAV", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ transcript }))
      .mockResolvedValueOnce(Response.json({ choices: [{ message: { content: reply } }] }))
      .mockResolvedValueOnce(Response.json({ audios: [Buffer.from("not a WAV").toString("base64")] }));
    await expect(run()).rejects.toMatchObject({ statusCode: 502 });
    expect(mocks.redisEval).toHaveBeenCalledTimes(2);
  });
});
