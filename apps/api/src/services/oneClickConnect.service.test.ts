import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ request: vi.fn(), update: vi.fn(), api: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { integration: { updateMany: m.update } } }));
vi.mock("./flow/flowHttp", () => ({ requestPublicUrl: m.request }));
vi.mock("./platformSettings.service", () => ({ getApiUrl: m.api, getWebUrl: async () => "https://app.example.test/" }));
import { setupCalendlyWebhook, setupWooWebhooks, wooAuthorizeUrl, wooKeysSchema } from "./oneClickConnect.service";

const woo = { tenantId: "t1", integrationId: "i1", storeUrl: "https://shop.example.test", consumerKey: `ck_${"a".repeat(40)}`, consumerSecret: `cs_${"b".repeat(40)}`, webhookSecret: "secret" };
describe("one-click connections", () => {
  beforeEach(() => { vi.resetAllMocks(); m.api.mockResolvedValue("https://api.example.test"); m.request.mockResolvedValue({ status: 201, body: "{}" }); });
  it("asks the store for approval and sends the answer back to our server", async () => {
    const url = new URL(await wooAuthorizeUrl("https://shop.example.test", "state"));
    expect(url.pathname).toBe("/wc-auth/v1/authorize");
    expect(Object.fromEntries(url.searchParams)).toEqual({ app_name: "Nexadly", scope: "read_write", user_id: "state", return_url: "https://app.example.test/dashboard/integrations", callback_url: "https://api.example.test/webhooks/integrations/oauth/woocommerce" });
    m.api.mockResolvedValue("http://localhost:3001");
    await expect(wooAuthorizeUrl("https://shop.example.test", "state")).rejects.toThrow("public HTTPS address");
  });
  it("creates a signed webhook for new and changed orders", async () => {
    await setupWooWebhooks(woo);
    expect(m.request.mock.calls.map(([url, options]) => [url, JSON.parse(options.body)])).toEqual(["order.created", "order.updated"].map((topic) => [
      "https://shop.example.test/wp-json/wc/v3/webhooks",
      { name: `Nexadly ${topic}`, topic, delivery_url: "https://api.example.test/webhooks/integrations/woocommerce/i1", secret: "secret", status: "active" },
    ]));
    expect(m.update).not.toHaveBeenCalled();
  });
  it("marks the connection as failed when the store refuses, without leaking its keys", async () => {
    m.request.mockResolvedValue({ status: 401, body: "no" });
    const error = await setupWooWebhooks(woo).catch((reason: Error) => reason);
    expect(String(error)).toContain("could not be turned on"); expect(String(error)).not.toContain("ck_");
    expect(m.update).toHaveBeenCalledWith({ where: { id: "i1", tenantId: "t1" }, data: expect.objectContaining({ status: "ERROR" }) });
  });
  it("accepts only complete WooCommerce keys", () => {
    expect(wooKeysSchema.safeParse({ user_id: "x".repeat(40), consumer_key: woo.consumerKey, consumer_secret: woo.consumerSecret }).success).toBe(true);
    expect(wooKeysSchema.safeParse({ user_id: "short", consumer_key: "nope", consumer_secret: "" }).success).toBe(false);
  });
  it("explains Calendly's paid-plan refusal", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 403 }));
    await expect(setupCalendlyWebhook({ tenantId: "t1", integrationId: "i2", accessToken: "token", user: "u", organization: "o", signingKey: "k" })).rejects.toThrow("paid plans");
    vi.unstubAllGlobals();
  });
});
