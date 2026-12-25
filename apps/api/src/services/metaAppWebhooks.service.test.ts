import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const settings = vi.hoisted(() => ({
  getApiUrl: vi.fn(), getMetaAppCredentials: vi.fn(), getMetaWebhookVerifyToken: vi.fn(),
}));
vi.mock("./platformSettings.service", () => settings);
import { connectAppWebhooks, getAppWebhooks } from "./metaAppWebhooks.service";

const pageUrl = "https://api.example.test/api/v1/facebook/webhook";
const instagramUrl = "https://api.example.test/api/v1/instagram/webhook";
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const page = { object: "page", callback_url: pageUrl, active: true, fields: [{ name: "feed" }, { name: "messages" }, { name: "messaging_postbacks" }] };
const instagram = { object: "instagram", callback_url: instagramUrl, active: true, fields: [{ name: "comments" }, { name: "messages" }] };

describe("Meta app webhooks", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock.mockReset());
    vi.stubEnv("FB_VERIFY_TOKEN", ""); vi.stubEnv("IG_VERIFY_TOKEN", "");
    settings.getApiUrl.mockResolvedValue("https://api.example.test/");
    settings.getMetaAppCredentials.mockResolvedValue({ appId: "1", appSecret: "app-secret", configId: null });
    settings.getMetaWebhookVerifyToken.mockResolvedValue("verify-me");
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it("adds only what is missing and keeps secrets out of the address and the answer", async () => {
    fetchMock.mockResolvedValueOnce(reply({ data: [page] })).mockResolvedValueOnce(reply({ success: true })).mockResolvedValueOnce(reply({ data: [page, instagram] }));
    const result = await connectAppWebhooks();
    expect(result.map((item) => item.state)).toEqual(["CONNECTED", "CONNECTED"]);
    const [url, init] = fetchMock.mock.calls[1];
    expect(Object.fromEntries(init.body)).toEqual({ object: "instagram", callback_url: instagramUrl, verify_token: "verify-me", fields: "comments,messages" });
    expect(fetchMock.mock.calls.map(([address]) => address).join()).not.toMatch(/app-secret|verify-me/);
    expect(url).toMatch(/\/1\/subscriptions$/);
    expect(JSON.stringify(result)).not.toMatch(/app-secret|verify-me/);
  });

  it("reports Meta's refusal for one webhook and still adds the other", async () => {
    fetchMock.mockResolvedValueOnce(reply({ data: [] })).mockResolvedValueOnce(reply({ success: true }))
      .mockResolvedValueOnce(reply({ error: { message: "Not supported for verify-me" } }, 400)).mockResolvedValueOnce(reply({ data: [page] }));
    const [first, second] = await connectAppWebhooks();
    expect(first).toMatchObject({ state: "CONNECTED", error: null });
    expect(second).toMatchObject({ state: "NOT_CONNECTED", error: "Not supported for •••" });
  });

  it("leaves a webhook that points somewhere else alone", async () => {
    const other = { ...page, callback_url: "https://other.example.test/hook" };
    fetchMock.mockImplementation(async () => reply({ data: [other, instagram] }));
    expect((await connectAppWebhooks())[0].state).toBe("OTHER_ADDRESS");
    expect(fetchMock.mock.calls.every(([, init]) => init.method !== "POST")).toBe(true);
  });

  it("asks for missing settings before calling Meta", async () => {
    settings.getMetaAppCredentials.mockResolvedValue({ appId: null, appSecret: null, configId: null });
    await expect(getAppWebhooks()).rejects.toThrow("Save the Meta App ID");
    settings.getMetaAppCredentials.mockResolvedValue({ appId: "1", appSecret: "app-secret", configId: null });
    settings.getMetaWebhookVerifyToken.mockResolvedValue(null);
    fetchMock.mockImplementation(async () => reply({ data: [] }));
    await expect(connectAppWebhooks()).rejects.toThrow("verify token");
  });
});
