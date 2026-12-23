import { expect, test, type Page, type Request, type Route } from "@playwright/test";
import { holdReplacementAccount } from "./fixtures/heldReplacementAccount";

test.use({ launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } });

test.use({ launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } });

type Role = "BUSINESS_ADMIN" | "TEAM_LEAD" | "AGENT" | "SUPER_ADMIN";
type Fixture = (request: Request, url: URL, reply: (data: unknown, status?: number) => Promise<void>) => Promise<void> | undefined;

const timestamp = "2026-01-15T12:00:00.000Z";

async function workspaceFixture(page: Page, baseURL: string | undefined, role: Role, fixture: Fixture, platformRole?: "OWNER" | "AUDITOR") {
  if (!baseURL) throw new Error("The workspace test requires a base URL.");
  const origin = new URL(baseURL).origin;
  await page.addInitScript(() => localStorage.setItem("nx_access", "fixture-workspace-access"));
  await page.route("**/*", async (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) {
      return url.origin === origin ? route.continue() : route.abort();
    }
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const reply = (data: unknown, status = 200) => route.fulfill({
      headers, status,
      json: status >= 400 ? { success: false, error: { message: data } } : { success: true, data },
    });
    if (url.pathname === "/api/v1/auth/me") {
      return reply({ user: { id: "fixture-user", tenantId: "fixture-tenant", name: "Fixture user", email: "user@example.test", role, platformRole } });
    }
    const result = fixture(request, url, reply);
    if (result) return result;
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside this fixture." } } });
  });
}

test.describe("New AI assistant pickers", () => {
  type AssistantDraft = { name: string; role: string; model: string | null; voiceProvider: string; tools: string[] };
  type ConnectedModel = { id: string; label: string; provider: string; model: string };

  async function assistantFixture(page: Page, baseURL: string | undefined, models: ConnectedModel[]) {
    let submitted: AssistantDraft | undefined;
    await workspaceFixture(page, baseURL, "BUSINESS_ADMIN", (request, { pathname }, reply) => {
      if (pathname === "/api/v1/call-assistants/voice-models") return reply(models);
      if (pathname === "/api/v1/call-assistants/stats") return reply({ total: submitted ? 1 : 0, live: 0, draft: submitted ? 1 : 0, paused: 0 });
      if (pathname !== "/api/v1/call-assistants") return;
      if (request.method() === "POST") submitted = request.postDataJSON() as AssistantDraft;
      const assistant = submitted && { ...submitted, id: "fixture-assistant", model: submitted.model ?? "", voiceId: null, status: "DRAFT" };
      return request.method() === "POST" ? reply(assistant, 201) : reply(assistant ? [assistant] : []);
    });
    await page.goto("/call-assistants");
    await page.getByRole("button", { name: /New assistant/ }).click();
    return () => submitted;
  }

  test("saves a role preset and the exact connected model name", async ({ page, baseURL }) => {
    const submitted = await assistantFixture(page, baseURL, [
      { id: "openai-fixture", label: "OpenAI", provider: "OPENAI", model: "fixture-chat-model" },
      { id: "claude-fixture", label: "Claude", provider: "ANTHROPIC", model: "fixture-claude-model" },
    ]);
    await page.getByLabel("Assistant name", { exact: true }).fill("Campaign assistant");
    const role = page.getByRole("combobox", { name: "Role", exact: true });
    for (const label of ["Marketing", "Sales", "Customer Support", "Appointments", "Custom"]) {
      await expect(role.getByRole("option", { name: label, exact: true })).toHaveCount(1);
    }
    await role.selectOption({ label: "Marketing" });
    const model = page.getByRole("combobox", { name: "AI model", exact: true });
    await expect(model.getByRole("option", { name: /OpenAI.*fixture-chat-model/ })).toHaveCount(1);
    const selectedModel = model.getByRole("option", { name: /Claude.*fixture-claude-model/ });
    await expect(selectedModel).toHaveCount(1);
    await model.selectOption({ label: (await selectedModel.innerText()).trim() });
    await page.getByRole("button", { name: "Create assistant", exact: true }).click();
    await expect(page.getByText("Campaign assistant", { exact: true })).toBeVisible();
    expect(submitted()).toMatchObject({ name: "Campaign assistant", role: "Marketing", model: "fixture-claude-model" });
  });

  test("saves a custom role draft without a model when providers are unconfigured", async ({ page, baseURL }) => {
    const submitted = await assistantFixture(page, baseURL, []);
    await page.getByLabel("Assistant name", { exact: true }).fill("After-hours assistant");
    await page.getByRole("combobox", { name: "Role", exact: true }).selectOption({ label: "Custom" });
    await page.getByLabel("Custom role", { exact: true }).fill("Night shift enquiries");
    await expect(page.getByRole("link", { name: "Manage AI providers" })).toHaveAttribute("href", "/ai-providers");
    await expect(page.getByText("Connect a supported text model to choose it here.", { exact: false })).toBeVisible();
    const model = page.getByRole("combobox", { name: "AI model", exact: true });
    await expect(model.locator("option:checked")).toHaveText(/Choose later/);
    await expect(model.getByRole("option")).toHaveCount(1);
    await page.getByRole("button", { name: "Create assistant", exact: true }).click();
    await expect(page.getByText("After-hours assistant", { exact: true })).toBeVisible();
    await expect(page.getByText("Night shift enquiries", { exact: true })).toBeVisible();
    expect(submitted()).toMatchObject({ name: "After-hours assistant", role: "Night shift enquiries", model: null });
  });
});

test.describe("AI assistant voice preview", () => {
  test.use({ permissions: ["microphone"] });

  const assistants = [
    { id: "preview-assistant", name: "Preview assistant", role: null, model: "fixture-gemini-model", voiceProvider: "ELEVENLABS", voiceId: null, tools: [], status: "DRAFT" },
    { id: "other-assistant", name: "Other assistant", role: null, voiceProvider: "GEMINI", voiceId: null, tools: [], status: "DRAFT" },
  ];

  async function voiceFixture(page: Page, baseURL: string | undefined, handlePreview: Fixture) {
    await page.addInitScript(() => {
      const state = { tracks: [] as MediaStreamTrack[], chunkCount: 0, revoked: [] as string[] };
      Object.assign(window, { voicePreviewTest: state });
      const getUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async (constraints) => {
        const stream = await getUserMedia(constraints);
        state.tracks.push(...stream.getTracks());
        return stream;
      };
      const revoke = URL.revokeObjectURL.bind(URL);
      URL.revokeObjectURL = (url) => { state.revoked.push(url); revoke(url); };
      window.MediaRecorder = class extends window.MediaRecorder {
        start() {
          this.addEventListener("dataavailable", ({ data }) => { if (data.size) state.chunkCount += 1; });
          super.start(100);
        }
      };
    });
    await workspaceFixture(page, baseURL, "BUSINESS_ADMIN", (request, url, reply) => {
      if (url.pathname === "/api/v1/call-assistants") return reply(assistants);
      if (url.pathname === "/api/v1/call-assistants/stats") return reply({ total: 2, live: 0, draft: 2, paused: 0 });
      if (url.pathname === "/api/v1/call-assistants/other-assistant/voice-preview") {
        return reply({ ready: false, reason: "Voice preview is disabled in this environment.", reasoningProviders: [] });
      }
      if (url.pathname === "/api/v1/call-assistants/preview-assistant/voice-preview" && request.method() === "GET") {
        return reply({ ready: true, reasoningProviders: [
          { id: "openai-fixture", label: "OpenAI", provider: "OPENAI", model: "fixture-chat-model" },
          { id: "gemini-fixture", label: "Gemini", provider: "GEMINI", model: "fixture-gemini-model" },
        ] });
      }
      return handlePreview(request, url, reply);
    });
    await page.goto("/call-assistants");
  }

  function browserAudio(page: Page) {
    return page.evaluate(() => {
      const state = (window as unknown as { voicePreviewTest: { tracks: MediaStreamTrack[]; chunkCount: number; revoked: string[] } }).voicePreviewTest;
      return { tracks: state.tracks.map((track) => track.readyState), chunkCount: state.chunkCount, revoked: state.revoked };
    });
  }

  test("requires both microphone and Send actions, submits mono PCM16, and keeps playback user-controlled", async ({ page, baseURL }) => {
    let submitted: { audioBase64: string; language: string; reasoningProviderId: string } | undefined;
    await voiceFixture(page, baseURL, (request, { pathname }, reply) => {
      if (pathname !== "/api/v1/call-assistants/preview-assistant/voice-preview" || request.method() !== "POST") return;
      submitted = request.postDataJSON();
      return reply({ transcript: "Test customer words", reply: "Test assistant answer", audioMimeType: "audio/wav", audioBase64: submitted?.audioBase64 });
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Test voice for Other assistant" }).click();
    await expect(page.getByText("Voice preview is disabled in this environment.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Record voice" })).toHaveCount(0);
    await page.getByRole("button", { name: "Test voice for Preview assistant" }).click();
    await expect(page.getByRole("heading", { name: "Voice preview" })).toBeFocused();
    const voicePreview = page.getByRole("region", { name: "Voice preview" });
    await expect(voicePreview.getByRole("link", { name: "Voice preview guide" })).toHaveAttribute("href", "/learn/guide/ai-voice-preview");
    await voicePreview.getByLabel("Language", { exact: true }).selectOption("hi-IN");
    const model = voicePreview.getByLabel("AI model", { exact: true });
    await expect(model).toHaveValue("gemini-fixture");
    await model.selectOption("openai-fixture");
    expect((await browserAudio(page)).tracks).toEqual([]);
    await page.getByRole("button", { name: "Record voice" }).click();
    await expect.poll(async () => (await browserAudio(page)).chunkCount).toBeGreaterThan(0);
    await page.getByRole("button", { name: "Stop recording" }).click();
    await expect(page.getByText("Clip ready to send.")).toBeVisible();
    expect((await browserAudio(page)).tracks).toEqual(["ended"]);
    expect(submitted).toBeUndefined();

    await page.getByRole("button", { name: "Send for preview" }).click();
    await expect(page.getByText("Test customer words")).toBeVisible();
    await expect(page.getByText("Test assistant answer")).toBeVisible();
    expect(submitted).toMatchObject({ language: "hi-IN", reasoningProviderId: "openai-fixture" });
    const wav = Buffer.from(submitted!.audioBase64, "base64");
    expect(wav.toString("ascii", 0, 4)).toBe("RIFF");
    expect(wav.toString("ascii", 8, 16)).toBe("WAVEfmt ");
    expect(wav.readUInt16LE(20)).toBe(1);
    expect(wav.readUInt16LE(22)).toBe(1);
    expect(wav.readUInt32LE(24)).toBe(16000);
    expect(wav.readUInt16LE(34)).toBe(16);
    expect(wav.readUInt32LE(40)).toBe(wav.length - 44);
    expect(wav.length).toBeGreaterThan(44);
    expect(wav.length).toBeLessThanOrEqual(384044);
    const player = page.locator("audio[aria-label='Play assistant reply']");
    const playback = await player.evaluate((element: HTMLAudioElement) => ({ url: element.src, paused: element.paused, looping: element.loop, autoplay: element.autoplay }));
    expect(playback.url).toMatch(/^blob:/);
    expect(playback).toMatchObject({ paused: true, looping: false, autoplay: false });
    await page.getByRole("button", { name: "Close voice preview" }).click();
    await expect(page.getByRole("button", { name: "Test voice for Preview assistant" })).toBeFocused();
    expect((await browserAudio(page)).revoked).toContain(playback.url);
  });

  test("stops the microphone on assistant and browser account changes", async ({ page, baseURL }) => {
    let previewSends = 0;
    await voiceFixture(page, baseURL, (request, { pathname }, reply) => {
      if (pathname.endsWith("/voice-preview") && request.method() === "POST") {
        previewSends += 1;
        return reply("No preview should be sent during this test.", 409);
      }
    });
    const replacement = await holdReplacementAccount(page, baseURL!);
    const preview = page.getByRole("button", { name: "Test voice for Preview assistant" });
    const record = page.getByRole("button", { name: "Record voice" });
    await preview.click();
    await record.click();
    await expect(page.getByRole("button", { name: "Stop recording" })).toBeVisible();
    await page.getByRole("button", { name: "Test voice for Other assistant" }).click();
    await expect.poll(async () => (await browserAudio(page)).tracks).toEqual(["ended"]);
    await preview.click();
    await record.click();
    await expect(page.getByRole("button", { name: "Stop recording" })).toBeVisible();
    await page.evaluate(token => {
      localStorage.setItem("nx_access", token);
      window.dispatchEvent(new Event("nexaflow:auth-token-changed"));
    }, replacement.token);
    await expect.poll(() => replacement.state.identityReads).toBeGreaterThanOrEqual(1);
    await expect.poll(async () => (await browserAudio(page)).tracks).toEqual(["ended", "ended"]);
    await expect(page.getByRole("region", { name: "Voice preview", exact: true })).toHaveCount(0);
    await expect(preview).toHaveCount(0);
    await expect(record).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Send for preview" })).toHaveCount(0);
    expect(previewSends).toBe(0);
    expect(replacement.state.resourceRequests).toEqual([]);
  });

  test("discards a delayed voice reply when changing assistants", async ({ page, baseURL }) => {
    let finishReply!: () => void;
    const pendingReply = new Promise<void>((resolve) => { finishReply = resolve; });
    let submitted = false;
    await voiceFixture(page, baseURL, (request, { pathname }, reply) => {
      if (pathname !== "/api/v1/call-assistants/preview-assistant/voice-preview" || request.method() !== "POST") return;
      submitted = true;
      return pendingReply.then(() => reply({ transcript: "Previous private transcript", reply: "Previous private answer", audioMimeType: "audio/wav", audioBase64: request.postDataJSON().audioBase64 }));
    });
    await page.getByRole("button", { name: "Test voice for Preview assistant" }).click();
    await page.getByRole("button", { name: "Record voice" }).click();
    await expect.poll(async () => (await browserAudio(page)).chunkCount).toBeGreaterThan(0);
    await page.getByRole("button", { name: "Stop recording" }).click();
    await page.getByRole("button", { name: "Send for preview" }).click();
    try {
      await expect.poll(() => submitted).toBe(true);
      await page.getByRole("button", { name: "Test voice for Other assistant" }).click();
    } finally {
      finishReply();
    }
    await expect(page.getByText("Voice preview is disabled in this environment.")).toBeVisible();
    await expect(page.getByText("Previous private transcript")).toHaveCount(0);
    await expect(page.locator("audio[aria-label='Play assistant reply']")).toHaveCount(0);
  });
});
