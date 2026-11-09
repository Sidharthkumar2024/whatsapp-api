import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dispatchAutomationEvent } from "./automationConnector.service";

const mocks = vi.hoisted(() => ({ findFirst: vi.fn(), resolveSecret: vi.fn(), assertSafeUrl: vi.fn() }));
vi.mock("@nexaflow/db", () => ({
  prisma: { integration: { findFirst: mocks.findFirst } },
  IntegrationProvider: { ZAPIER: "ZAPIER", MAKE: "MAKE", N8N: "N8N", CUSTOM_WEBHOOK: "CUSTOM_WEBHOOK" },
  SecretScope: { CUSTOMER: "CUSTOMER" },
}));
vi.mock("./secretVault.service", () => ({ resolveSecretValue: mocks.resolveSecret }));
vi.mock("../lib/ssrfGuard", () => ({ assertSafeOutboundUrl: mocks.assertSafeUrl }));

const event = { tenantId: "tenant-a", integrationId: "integration-a", event: "integration.test", data: {} };
const catchHook = "https://hooks.zapier.com/hooks/catch/example/secret/";

describe("Zapier automation hook", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal("fetch", fetchMock);
    mocks.findFirst.mockResolvedValue({ id: event.integrationId, provider: "ZAPIER", config: {}, secretId: "secret-a" });
    mocks.resolveSecret.mockResolvedValue(catchHook);
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
  });

  afterEach(() => vi.unstubAllGlobals());

  it("uses the tenant vault URL without echoing or signing with it, and allows retries after failure", async () => {
    await expect(dispatchAutomationEvent(event)).resolves.toEqual({ delivered: true, provider: "ZAPIER", statusCode: 204 });
    expect(mocks.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: event.tenantId, status: { in: ["CONNECTED", "ERROR"] } }),
    }));
    expect(mocks.resolveSecret).toHaveBeenCalledWith({ scope: "CUSTOMER", tenantId: event.tenantId }, "secret-a");
    expect(mocks.assertSafeUrl).toHaveBeenCalledWith(catchHook);
    expect(fetchMock).toHaveBeenCalledWith(catchHook, expect.objectContaining({
      redirect: "manual",
      headers: { "content-type": "application/json", "user-agent": "NexaFlow-Integrations/1.0" },
    }));
  });

  it("rejects a vault entry for a different host before making a request", async () => {
    mocks.resolveSecret.mockResolvedValue("https://example.test/hooks/catch/example/secret/");
    await expect(dispatchAutomationEvent(event)).rejects.toMatchObject({ statusCode: 400 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reports only the provider status when a hook rejects the event", async () => {
    fetchMock.mockResolvedValue(new Response(catchHook, { status: 400 }));
    await expect(dispatchAutomationEvent(event)).rejects.toThrow("Automation webhook returned HTTP 400.");
  });
});
