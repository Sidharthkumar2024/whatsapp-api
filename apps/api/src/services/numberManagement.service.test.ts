import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  findFirst: vi.fn(), updateMany: vi.fn(), createMany: vi.fn(), eventsFindMany: vi.fn(), convCount: vi.fn(), groupBy: vi.fn(),
  transaction: vi.fn(), health: vi.fn(), creds: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    $transaction: m.transaction,
    wabaNumber: { findFirst: m.findFirst, updateMany: m.updateMany },
    wabaNumberHealthEvent: { createMany: m.createMany, findMany: m.eventsFindMany },
    conversation: { count: m.convCount },
    providerHealthSample: { groupBy: m.groupBy },
  },
}));
vi.mock("./wabaNumber.service", () => ({ checkNumberHealth: m.health, resolveNumberCredentials: m.creds }));

import { getNumberLink, getNumberOverview, getNumberProfile, healthChanges, qualityRank, updateNumberProfile } from "./numberManagement.service";

const number = {
  id: "n1", tenantId: "t1", label: "Sales", displayPhoneNumber: "+91 98765 43210", phoneNumberId: "pn1", wabaId: "w1",
  isPrimary: false, status: "ACTIVE", createdAt: new Date(), qualityRating: "GREEN", messagingLimitTier: "TIER_1K",
};

beforeEach(() => {
  vi.clearAllMocks();
  m.findFirst.mockResolvedValue(number);
  m.eventsFindMany.mockResolvedValue([]);
  m.convCount.mockResolvedValue(4);
  m.groupBy.mockResolvedValue([{ success: true, _count: { _all: 90 } }, { success: false, _count: { _all: 3 } }]);
  m.transaction.mockResolvedValue([]);
});

describe("healthChanges", () => {
  it("reports nothing when the check was unavailable or values are the same", () => {
    expect(healthChanges(number, { status: "unavailable", qualityRating: null, messagingLimit: null })).toEqual([]);
    expect(healthChanges(number, { status: "available", qualityRating: "GREEN", messagingLimit: "TIER_1K" })).toEqual([]);
  });
  it("reports a quality drop and a limit rise with previous and current", () => {
    expect(healthChanges(number, { status: "available", qualityRating: "YELLOW", messagingLimit: "TIER_10K" })).toEqual([
      { kind: "quality", previous: "GREEN", current: "YELLOW" },
      { kind: "limit", previous: "TIER_1K", current: "TIER_10K" },
    ]);
  });
  it("does not record a change when Meta sends no value", () => {
    expect(healthChanges(number, { status: "available", qualityRating: null, messagingLimit: null })).toEqual([]);
  });
  it("ranks red first and green last", () => {
    expect([qualityRank("RED"), qualityRank("yellow"), qualityRank(null), qualityRank("GREEN")]).toEqual([0, 1, 2, 3]);
  });
});

describe("getNumberOverview", () => {
  it("looks the number up inside the tenant and refuses another tenant's number", async () => {
    m.findFirst.mockResolvedValue(null);
    await expect(getNumberOverview("t2", "n1")).rejects.toMatchObject({ statusCode: 404 });
    expect(m.findFirst).toHaveBeenCalledWith({ where: { id: "n1", tenantId: "t2" } });
    expect(m.health).not.toHaveBeenCalled();
  });
  it("writes a history row and updates stored values when quality changed", async () => {
    m.health.mockResolvedValue({ status: "available", qualityRating: "RED", messagingLimit: "TIER_1K" });
    const out = await getNumberOverview("t1", "n1");
    expect(m.createMany).toHaveBeenCalledWith({ data: [{ tenantId: "t1", wabaNumberId: "n1", kind: "quality", previous: "GREEN", current: "RED" }] });
    expect(m.updateMany).toHaveBeenCalledWith({ where: { id: "n1", tenantId: "t1" }, data: { qualityRating: "RED", messagingLimitTier: undefined } });
    expect(out.last30Days).toEqual({ sent: 90, failed: 3, openChats: 4 });
    expect(m.eventsFindMany.mock.calls[0][0].where).toEqual({ tenantId: "t1", wabaNumberId: "n1" });
    expect(m.groupBy.mock.calls[0][0].where).toMatchObject({ tenantId: "t1", phoneNumberId: "pn1" });
  });
  it("writes nothing when the health check is unavailable", async () => {
    m.health.mockResolvedValue({ status: "unavailable", qualityRating: null, messagingLimit: null, reason: "meta_unavailable" });
    await getNumberOverview("t1", "n1");
    expect(m.transaction).not.toHaveBeenCalled();
  });
});

describe("profile", () => {
  it("never calls Meta for a disconnected number or one with no token", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    m.creds.mockResolvedValue({ phoneNumberId: "pn1", accessToken: "tok", status: "DISABLED" });
    await expect(getNumberProfile("t1", "n1")).rejects.toMatchObject({ statusCode: 400 });
    m.creds.mockResolvedValue({ phoneNumberId: "pn1", accessToken: null, status: "ACTIVE" });
    await expect(updateNumberProfile("t1", "n1", { about: "x" })).rejects.toMatchObject({ statusCode: 400 });
    m.creds.mockResolvedValue(null);
    await expect(getNumberProfile("t2", "n1")).rejects.toMatchObject({ statusCode: 404 });
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
  it("saves to Meta with the number's token and returns the fresh profile", async () => {
    m.creds.mockResolvedValue({ phoneNumberId: "pn1", accessToken: "tok", status: "ACTIVE" });
    const fetchSpy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [{ about: "Open 9-6", websites: ["https://a.example", 5], vertical: "HEALTH" }] }), { status: 200 }));
    const out = await updateNumberProfile("t1", "n1", { about: "Open 9-6" });
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/pn1/whatsapp_business_profile");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ messaging_product: "whatsapp", about: "Open 9-6" });
    expect(out).toMatchObject({ about: "Open 9-6", websites: ["https://a.example"], vertical: "HEALTH", description: "" });
    fetchSpy.mockRestore();
  });
  it("passes on Meta's refusal", async () => {
    m.creds.mockResolvedValue({ phoneNumberId: "pn1", accessToken: "tok", status: "ACTIVE" });
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "Invalid email" } }), { status: 400 }));
    await expect(updateNumberProfile("t1", "n1", { email: "x" })).rejects.toMatchObject({ statusCode: 502, message: "Invalid email" });
    fetchSpy.mockRestore();
  });
});

describe("getNumberLink", () => {
  it("builds a chat link and QR with the typed message", async () => {
    const out = await getNumberLink("t1", "n1", "Hi OFFER10");
    expect(out.url).toContain("919876543210");
    expect(decodeURIComponent(out.url)).toContain("Hi OFFER10");
    expect(out.svg).toContain("<svg");
  });
  it("refuses when no phone number is saved", async () => {
    m.findFirst.mockResolvedValue({ ...number, displayPhoneNumber: null });
    await expect(getNumberLink("t1", "n1")).rejects.toMatchObject({ statusCode: 400 });
  });
});
