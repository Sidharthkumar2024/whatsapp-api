import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ findMany: vi.fn(), findFirst: vi.fn(), updateMany: vi.fn(), runFindFirst: vi.fn(), request: vi.fn() }));
vi.mock("@nexaflow/db", async (original) => ({ ...await original<typeof import("@nexaflow/db")>(), prisma: {
  integration: { findMany: m.findMany, findFirst: m.findFirst, updateMany: m.updateMany }, integrationSyncRun: { findFirst: m.runFindFirst },
} }));
vi.mock("./planIntegrationAccess.service", () => ({ assertOwnedIntegrationDispatchAllowed: vi.fn(async () => undefined) }));
vi.mock("./secretVault.service", () => ({ resolveSecretValue: async () => null }));
vi.mock("./flow/flowHttp", () => ({ requestPublicUrl: m.request }));
import { automationDeliveries, connectionWantsEvent, DEFAULT_AUTOMATION_EVENTS, deliverAutomationEvent, slackText } from "./automationConnector.service";
import { retryDelayMs, sweepIntegrationSyncs } from "./integrationSync.service";

beforeEach(() => vi.resetAllMocks());

describe("events for connected automation tools", () => {
  it("sends only chosen events, and nothing for a connection that never chose", async () => {
    m.findMany.mockResolvedValue([{ id: "a", config: { events: ["LEAD_CREATED"] } }, { id: "b", config: { events: ["MESSAGE_SENT"] } }, { id: "c", config: {} }]);
    const out = await automationDeliveries("t1", "LEAD_CREATED", { leadId: "l" });
    expect(out.map((row) => row.integrationId)).toEqual(["a"]);
    expect(m.findMany.mock.calls[0][0].where.tenantId).toBe("t1");
  });
  it("does not include every message by default", () => {
    expect(DEFAULT_AUTOMATION_EVENTS).not.toContain("MESSAGE_RECEIVED");
    expect(connectionWantsEvent(null, "LEAD_CREATED")).toBe(false);
  });
  it("keeps the same event id on a retry and shows the failure on the connection", async () => {
    m.findFirst.mockResolvedValue({ id: "a", provider: "PABBLY", config: { webhookUrl: "https://connect.pabbly.com/x" }, secretId: null });
    m.request.mockResolvedValue({ status: 500 });
    const job = { tenantId: "t1", integrationId: "a", event: "LEAD_CREATED", id: "evt-1", occurredAt: "2026-12-24T00:00:00.000Z", data: {} };
    await expect(deliverAutomationEvent(job)).rejects.toThrow("HTTP 500");
    expect(m.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: "t1" }), data: expect.objectContaining({ status: "ERROR" }) }));
    m.request.mockResolvedValue({ status: 200 });
    await deliverAutomationEvent(job);
    expect(m.request.mock.calls.map((call) => JSON.parse(call[1].body).id)).toEqual(["evt-1", "evt-1"]);
    expect(m.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "CONNECTED", error: null }) }));
  });
});

it("writes a Slack message that customer text cannot turn into a link or mention", () => {
  expect(slackText("LEAD_CREATED", { title: "<!channel> *now* <https://x.test|win>", phoneNumber: "+9198", leadId: "l1" }))
    .toBe("*New lead* · &lt;!channel&gt; now &lt;https://x.test|win&gt; · +9198");
});

describe("automatic CRM sync", () => {
  it("waits longer after each failure, at most a day", () => {
    expect([0, 1, 2, 20].map(retryDelayMs)).toEqual([30, 60, 120, 1440].map((minutes) => minutes * 60_000));
  });
  it("takes only due sign-in connections of active workspaces and moves each on first", async () => {
    m.findMany.mockResolvedValue([{ id: "i", tenantId: "t1", syncMode: "BIDIRECTIONAL" }]);
    m.findFirst.mockResolvedValue(null);
    m.runFindFirst.mockResolvedValue(null);
    const now = new Date("2026-12-24T10:00:00Z");
    await expect(sweepIntegrationSyncs(now)).resolves.toBe(1);
    expect(m.findMany.mock.calls[0][0].where).toMatchObject({ authMethod: "OAUTH", nextSyncAt: { lte: now }, tenant: { status: "ACTIVE" } });
    expect(m.updateMany).toHaveBeenCalledWith({ where: { id: "i", tenantId: "t1" }, data: { nextSyncAt: new Date("2026-12-24T11:00:00Z") } });
  });
});
