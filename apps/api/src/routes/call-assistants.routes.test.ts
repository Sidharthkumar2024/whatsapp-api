import type { Server } from "node:http";
import express, { type ErrorRequestHandler, type RequestHandler } from "express";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import type { RequestWithAuth } from "../middleware/auth";

const mocks = vi.hoisted(() => ({ getVoicePreview: vi.fn(), listVoiceModels: vi.fn(), runVoicePreview: vi.fn() }));

vi.mock("../middleware/auth", () => ({
  requireAuth: ((request: RequestWithAuth, _res, next) => {
    if (!request.headers.authorization) return next(new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Sign in required."));
    Object.assign(request, {
      tenantId: "tenant-from-session",
      userId: "signed-in-user",
      userRole: request.header("test-role") ?? "BUSINESS_ADMIN",
      actorUserId: request.header("test-support-actor"),
      impersonating: request.header("test-impersonating") === "true",
    });
    next();
  }) satisfies RequestHandler,
  requireTenantScope: ((_req, _res, next) => next()) satisfies RequestHandler,
}));
vi.mock("../services/callAssistantVoice.service", () => ({
  ...mocks,
  MAX_PREVIEW_AUDIO_BASE64: 512060,
  MAX_VOICE_MODEL_LENGTH: 120,
  VOICE_PREVIEW_LANGUAGES: ["hi-IN", "en-IN"],
}));

import router from "./call-assistants.routes";

const exampleRequest = { audioBase64: "dummy-test-audio", reasoningProviderId: "provider-a", language: "en-IN" };
let server: Server;
let url: string;

function preview(body?: unknown, headers?: HeadersInit) {
  return fetch(url, {
    method: body === undefined ? "GET" : "POST",
    headers: headers ?? { "Content-Type": "application/json", Authorization: "Bearer route-test" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

beforeAll(async () => {
  const app = express();
  app.use(express.json({ limit: "1mb" }), router);
  const errorHandler: ErrorRequestHandler = (error: ApiError, _req, res, _next) => {
    res.status(error.statusCode ?? 500).json({ success: false, error: { code: error.code, message: error.message } });
  };
  app.use(errorHandler);
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}/assistant-x/voice-preview`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getVoicePreview.mockResolvedValue({ ready: false, reason: "Test readiness.", reasoningProviders: [] });
  mocks.runVoicePreview.mockResolvedValue({ transcript: "Test transcript", reply: "Test reply", audioBase64: "test", audioMimeType: "audio/wav" });
});

describe("AI Call Assistant preview HTTP boundaries", () => {
  it("lists models using only the signed-in tenant with CALL_MANAGE and no support actor", async () => {
    const urlWithOverride = new URL("/voice-models?tenantId=untrusted", url);
    const signedIn = { Authorization: "Bearer route-test" };
    expect((await fetch(urlWithOverride)).status).toBe(401);
    expect((await fetch(urlWithOverride, { headers: { ...signedIn, "test-role": "AGENT" } })).status).toBe(403);
    expect((await fetch(urlWithOverride, { headers: { ...signedIn, "test-support-actor": "super-admin" } })).status).toBe(403);
    expect((await fetch(urlWithOverride, { headers: { ...signedIn, "test-impersonating": "true" } })).status).toBe(403);
    expect(mocks.listVoiceModels).not.toHaveBeenCalled();

    const options = [{ id: "provider-a", label: "Workspace model", model: "gpt-4o-mini", provider: "OPENAI" }];
    mocks.listVoiceModels.mockResolvedValue(options);
    const response = await fetch(urlWithOverride, { headers: signedIn });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ success: true, data: options });
    expect(mocks.listVoiceModels).toHaveBeenCalledExactlyOnceWith("tenant-from-session");
  });

  it("requires a session with CALL_MANAGE and blocks support sessions on both methods", async () => {
    for (const body of [undefined, exampleRequest]) {
      expect((await preview(body, { "Content-Type": "application/json" })).status).toBe(401);
      const signedIn = { "Content-Type": "application/json", Authorization: "Bearer route-test" };
      expect((await preview(body, { ...signedIn, "test-role": "AGENT" })).status).toBe(403);
      expect((await preview(body, { ...signedIn, "test-support-actor": "super-admin" })).status).toBe(403);
      expect((await preview(body, { ...signedIn, "test-impersonating": "true" })).status).toBe(403);
    }
    expect(mocks.getVoicePreview).not.toHaveBeenCalled();
    expect(mocks.runVoicePreview).not.toHaveBeenCalled();
  });

  it("takes tenant scope from the session and serves neither response from cache", async () => {
    const discovery = await preview();
    expect(discovery.headers.get("cache-control")).toBe("no-store");
    expect(await discovery.json()).toEqual({ success: true, data: { ready: false, reason: "Test readiness.", reasoningProviders: [] } });
    expect(mocks.getVoicePreview).toHaveBeenCalledExactlyOnceWith("tenant-from-session", "assistant-x");

    const execution = await preview(exampleRequest);
    expect(execution.headers.get("cache-control")).toBe("no-store");
    expect(await execution.json()).toMatchObject({ success: true, data: { transcript: "Test transcript", audioMimeType: "audio/wav" } });
    expect(mocks.runVoicePreview).toHaveBeenCalledExactlyOnceWith("tenant-from-session", "assistant-x", exampleRequest, expect.any(AbortSignal));
  });

  it("rejects identity overrides, other languages and oversized audio without echoing submitted data", async () => {
    const foreignTenant = "foreign-tenant";
    const audioBase64 = "x".repeat(512061);
    for (const requestBody of [
      { ...exampleRequest, [foreignTenant]: "extra" },
      { ...exampleRequest, language: "bad-language" },
      { ...exampleRequest, audioBase64 },
    ]) {
      const response = await preview(requestBody);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        success: false,
        error: { code: "BAD_REQUEST", message: "Provide the recorded audio, reasoning provider and preview language." },
      });
    }
    expect(mocks.runVoicePreview).not.toHaveBeenCalled();
  });
});
