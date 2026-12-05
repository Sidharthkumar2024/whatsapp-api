vi.mock("./planIntegrationAccess.service", () => ({ assertIntegrationDispatchAllowed: vi.fn(async () => undefined), assertOwnedIntegrationDispatchAllowed: vi.fn(async () => undefined) }));
import { createHmac } from "node:crypto";
import { createServer, type IncomingMessage, type RequestOptions, type Server } from "node:http";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { dispatchAutomationEvent } from "./automationConnector.service";

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(), resolveSecret: vi.fn(), lookup: vi.fn(), http: vi.fn(), https: vi.fn(),
}));
vi.mock("@nexaflow/db", () => ({
  prisma: { integration: { findFirst: mocks.findFirst } },
  IntegrationProvider: { ZAPIER: "ZAPIER", MAKE: "MAKE", N8N: "N8N", CUSTOM_WEBHOOK: "CUSTOM_WEBHOOK" },
  SecretScope: { CUSTOMER: "CUSTOMER" },
}));
vi.mock("./secretVault.service", () => ({ resolveSecretValue: mocks.resolveSecret }));
vi.mock("node:dns/promises", () => ({ lookup: mocks.lookup }));
vi.mock("node:http", async (original) => ({ ...await original<typeof import("node:http")>(), request: mocks.http }));
vi.mock("node:https", async (original) => ({ ...await original<typeof import("node:https")>(), request: mocks.https }));

const event = { tenantId: "tenant-a", integrationId: "integration-a", event: "integration.test", data: { ready: true } };
const catchHook = "https://hooks.zapier.com/hooks/catch/example/secret/";
const publicAddress = { address: "93.184.216.34", family: 4 };
const privateAddress = { address: "127.0.0.1", family: 4 };

let listener: Server;
let fixtureOrigin: string;
const recorded: Array<{ path: string | undefined; method: string | undefined; headers: IncomingMessage["headers"]; body: string }> = [];

beforeAll(async () => {
  listener = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk);
    recorded.push({ path: request.url, method: request.method, headers: request.headers, body: Buffer.concat(chunks).toString() });
    if (request.url === "/redirect") {
      response.writeHead(307, { Location: `${fixtureOrigin}/internal` }).end();
    } else if (request.url === "/rejected") {
      response.writeHead(400).end(catchHook);
    } else {
      response.writeHead(204).end();
    }
  });
  await new Promise<void>(resolve => listener.listen(0, "127.0.0.1", resolve));
  const address = listener.address();
  if (!address || typeof address === "string") throw new Error("Connector fixture did not start.");
  fixtureOrigin = `http://127.0.0.1:${address.port}`;

  const { request } = await vi.importActual<typeof import("node:http")>("node:http");
  function toFixture(url: URL, options: RequestOptions, callback: (response: IncomingMessage) => void) {
    const connectedAddress = vi.fn();
    options.lookup!(url.hostname, { all: true }, connectedAddress);
    expect(connectedAddress).toHaveBeenCalledWith(null, [publicAddress]);
    return request(`${fixtureOrigin}${url.pathname}${url.search}`, { ...options, lookup: undefined }, callback);
  }
  mocks.http.mockImplementation(toFixture);
  mocks.https.mockImplementation(toFixture);
});

afterAll(() => new Promise<void>(resolve => listener.close(() => resolve())));

const unpinnedFetch = vi.fn();
function configureConnector(webhookUrl: string, provider = "CUSTOM_WEBHOOK") {
  mocks.findFirst.mockResolvedValue({ id: event.integrationId, provider, config: { webhookUrl }, secretId: "secret-a" });
  mocks.resolveSecret.mockResolvedValue("legacy-signing-secret");
}

beforeEach(() => {
  recorded.length = 0;
  vi.clearAllMocks();
  mocks.lookup.mockReset().mockResolvedValueOnce([publicAddress]).mockResolvedValue([privateAddress]);
  vi.stubGlobal("fetch", unpinnedFetch.mockResolvedValue(new Response(null, { status: 204 })));
  mocks.findFirst.mockResolvedValue({ id: event.integrationId, provider: "ZAPIER", config: {}, secretId: "secret-a" });
  mocks.resolveSecret.mockResolvedValue(catchHook);
});

afterEach(() => vi.unstubAllGlobals());

describe("automation connector destination and delivery", () => {
  it("uses the tenant vault URL without echoing or signing with it, and allows retries after failure", async () => {
    await expect(dispatchAutomationEvent(event)).resolves.toEqual({ delivered: true, provider: "ZAPIER", statusCode: 204 });
    expect(mocks.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: event.tenantId, status: { in: ["CONNECTED", "ERROR"] } }),
    }));
    expect(mocks.resolveSecret).toHaveBeenCalledWith({ scope: "CUSTOMER", tenantId: event.tenantId }, "secret-a");
    expect(mocks.https).toHaveBeenCalledWith(new URL(catchHook), expect.objectContaining({ agent: false }), expect.any(Function));
    expect(recorded[0].headers["x-nexaflow-signature"]).toBeUndefined();
  });

  it("rejects a vault entry for a different host before making a request", async () => {
    mocks.resolveSecret.mockResolvedValue("https://example.test/hooks/catch/example/secret/");
    await expect(dispatchAutomationEvent(event)).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.https).not.toHaveBeenCalled();
  });

  it.each(["http://[::1]/private", "http://[::ffff:127.0.0.1]/private"])("blocks a bracketed IPv6 private destination (%s) before sending the event", async (webhookUrl) => {
    configureConnector(webhookUrl, "MAKE");
    await expect(dispatchAutomationEvent(event)).rejects.toMatchObject({ statusCode: 400 });
    expect(unpinnedFetch).not.toHaveBeenCalled();
    expect(mocks.http).not.toHaveBeenCalled();
  });

  it("pins the first public DNS answer and preserves HTTP payload and legacy HMAC", async () => {
    configureConnector("http://public.example.test/deliver", "N8N");
    await expect(dispatchAutomationEvent(event)).resolves.toEqual({ delivered: true, provider: "N8N", statusCode: 204 });
    expect(mocks.lookup).toHaveBeenCalledOnce();
    expect(mocks.lookup).toHaveBeenCalledWith("public.example.test", { all: true });
    expect(unpinnedFetch).not.toHaveBeenCalled();
    const [delivery] = recorded;
    expect(delivery).toMatchObject({ method: "POST", path: "/deliver", headers: {
      "content-type": "application/json", "user-agent": "NexaFlow-Integrations/1.0",
    } });
    expect(JSON.parse(delivery.body)).toMatchObject({ event: event.event, tenantId: event.tenantId, data: event.data });
    expect(delivery.headers["x-nexaflow-signature"]).toBe(createHmac("sha256", "legacy-signing-secret").update(delivery.body).digest("hex"));
  });

  it("rejects DNS responses that mix public and private addresses", async () => {
    configureConnector("http://public.example.test/deliver");
    mocks.lookup.mockReset().mockResolvedValue([publicAddress, privateAddress]);
    await expect(dispatchAutomationEvent(event)).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.http).not.toHaveBeenCalled();
  });

  it("reports a redirect as a rejected response without following its private target", async () => {
    configureConnector("http://public.example.test/redirect");
    await expect(dispatchAutomationEvent(event)).rejects.toThrow("Automation webhook returned HTTP 307.");
    expect(recorded.map(request => request.path)).toEqual(["/redirect"]);
  });

  it("reports only the provider status when a hook rejects the event", async () => {
    configureConnector("https://public.example.test/rejected");
    await expect(dispatchAutomationEvent(event)).rejects.toThrow("Automation webhook returned HTTP 400.");
  });
});
