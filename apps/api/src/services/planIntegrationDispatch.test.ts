import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ findIntegration: vi.fn(), findTenant: vi.fn(), findContacts: vi.fn(), update: vi.fn(), credential: vi.fn(), policy: vi.fn(), request: vi.fn(), allowed: true, active: true }));
vi.mock("@nexaflow/db", async original => ({ ...await original<typeof import("@nexaflow/db")>(), prisma: {
  integration: { findFirst: m.findIntegration, update: m.update }, tenant: { findFirst: m.findTenant }, contact: { findMany: m.findContacts },
} }));
vi.mock("./planEntitlements.service", () => ({ assertPlanIntegrationAllowed: m.policy }));
vi.mock("./features.service", () => ({ getTenantFeatures: async () => ({ integrations: m.allowed }) }));
vi.mock("./integrationCredential.service", () => ({ getConnectorCredential: m.credential }));
vi.mock("./secretVault.service", () => ({ resolveSecretValue: async () => "fixture-webhook-secret" }));
vi.mock("./flow/flowHttp", () => ({ requestPublicUrl: m.request }));
import { assertOwnedIntegrationDispatchAllowed } from "./planIntegrationAccess.service";
import { syncAllContactsToCrm } from "./crmSync.service";
import { dispatchAutomationEvent } from "./automationConnector.service";

beforeEach(() => {
  vi.resetAllMocks(); m.allowed = true; m.active = true;
  m.findTenant.mockResolvedValue({ id: "tenant" });
  m.policy.mockResolvedValue({ connectionLimit: 0 });
  m.findIntegration.mockImplementation(async ({ where }) => where.status && !m.active ? null : { id: "integration", provider: "HUBSPOT", tenantId: "tenant", authMethod: "OAUTH", config: {}, secretId: "secret" });
  m.credential.mockResolvedValue({ provider: "HUBSPOT", token: "fixture-token", config: {} });
  m.findContacts.mockResolvedValue([{ name: "First", phoneNumber: "+919900000001" }, { name: "Second", phoneNumber: "+919900000002" }]);
});
afterEach(() => vi.unstubAllGlobals());

describe("exact catalog integration dispatch", () => {
  it("checks tenant, provider and active exact row without using the capacity cap at send", async () => {
    await expect(assertOwnedIntegrationDispatchAllowed("tenant", "integration", "HUBSPOT")).resolves.toBeUndefined();
    expect(m.findIntegration).toHaveBeenCalledWith({ where: { id: "integration", tenantId: "tenant", provider: "HUBSPOT", status: { in: ["CONNECTED", "ERROR"] } }, select: { id: true } });
    m.active = false;
    await expect(assertOwnedIntegrationDispatchAllowed("tenant", "integration", "HUBSPOT")).rejects.toMatchObject({ statusCode: 403 });
  });
  it("stops a cached OAuth CRM batch after that exact connection is disconnected", async () => {
    const provider = vi.fn(async (_url: string, init: { body?: string }) => { m.active = false; expect(init.body).not.toContain("+919900000002"); return Response.json({ id: "accepted-first" }); });
    vi.stubGlobal("fetch", provider);
    await expect(syncAllContactsToCrm("tenant", "integration")).rejects.toMatchObject({ statusCode: 403 });
    // The first person: one search and one create. The second is never sent.
    expect(provider).toHaveBeenCalledTimes(2);
    expect(m.credential).toHaveBeenCalledOnce();
  });
  it("rechecks the connection after DNS/preparation before the webhook request writes", async () => {
    m.findIntegration.mockImplementation(async ({ where }) => where.status && !m.active ? null : { id: "integration", provider: "CUSTOM_WEBHOOK", config: { webhookUrl: "https://public.example.test/hook" }, secretId: "secret" });
    m.request.mockImplementation(async (_url, options) => { m.active = false; await options.beforeRequest(); throw new Error("Provider write must never happen"); });
    await expect(dispatchAutomationEvent({ tenantId: "tenant", integrationId: "integration", event: "test", data: {} })).rejects.toMatchObject({ statusCode: 403 });
    expect(m.request).toHaveBeenCalledOnce();
  });
  it("preserves dedicated payment module guards without adding a hidden catalog allowlist", async () => {
    m.allowed = false;
    await expect(assertOwnedIntegrationDispatchAllowed("tenant", "payment", "RAZORPAY")).resolves.toBeUndefined();
    expect(m.policy).not.toHaveBeenCalled(); expect(m.findIntegration).not.toHaveBeenCalled();
  });
});
