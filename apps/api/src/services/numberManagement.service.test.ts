import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  findFirst: vi.fn(), updateMany: vi.fn(), createMany: vi.fn(), eventsFindMany: vi.fn(), convCount: vi.fn(), groupBy: vi.fn(),
  transaction: vi.fn(), health: vi.fn(), creds: vi.fn(), recentInbound: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    $transaction: m.transaction,
    wabaNumber: { findFirst: m.findFirst, updateMany: m.updateMany },
    wabaNumberHealthEvent: { createMany: m.createMany, findMany: m.eventsFindMany },
    conversation: { count: m.convCount, findFirst: m.recentInbound },
    providerHealthSample: { groupBy: m.groupBy },
  },
}));
vi.mock("./wabaNumber.service", () => ({ checkNumberHealth: m.health, resolveNumberCredentials: m.creds }));

import { checkNumberConversionsDataset, createNumberConversionsDataset, deregisterNumberAtMeta, getNumberLink, getNumberOverview, getNumberProfile, healthChanges, qualityRank, numberCallingSettings, updateNumberPin, updateNumberProfile, uploadNumberFlowsPublicKey } from "./numberManagement.service";

const number = {
  id: "n1", tenantId: "t1", label: "Sales", displayPhoneNumber: "+91 98765 43210", phoneNumberId: "pn1", wabaId: "w1",
  isPrimary: false, status: "ACTIVE", createdAt: new Date(), qualityRating: "GREEN", messagingLimitTier: "TIER_1K",
};

describe("Meta calling status contract", () => {
  it.each([true, false])("uses documented status values and rereads number credentials (%s)", async enabled => {
    m.creds.mockResolvedValue({ status: "ACTIVE", phoneNumberId: "123456", accessToken: "test-number-token" });
    const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json({ success: true }))
      .mockResolvedValueOnce(Response.json({ calling: { status: enabled ? "ENABLED" : "DISABLED" } }));
    try {
      expect(await numberCallingSettings("tenant", "number", enabled)).toEqual({ enabled });
      expect(m.creds).toHaveBeenCalledWith("tenant", "number");
      expect(JSON.parse(fetcher.mock.calls[0][1]!.body as string)).toEqual({ calling: { status: enabled ? "ENABLED" : "DISABLED" } });
      expect(fetcher.mock.calls[0][1]!.headers).toMatchObject({ Authorization: "Bearer test-number-token" });
    } finally { fetcher.mockRestore(); }
  });
});

beforeEach(() => {
  vi.clearAllMocks();
  m.findFirst.mockResolvedValue(number);
  m.eventsFindMany.mockResolvedValue([]);
  m.convCount.mockResolvedValue(4);
  m.recentInbound.mockResolvedValue(null);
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
  it("reports incoming activity only for WhatsApp chats explicitly tied to the selected number", async () => {
    const lastInboundAt = new Date("2026-11-13T06:00:00Z");
    m.findFirst.mockResolvedValue({ ...number, isPrimary: true });
    m.health.mockResolvedValue({ status: "unavailable" });
    m.recentInbound.mockResolvedValue({ lastInboundAt });
    expect((await getNumberOverview("t1", "n1")).lastIncomingMessageAt).toBe(lastInboundAt);
    expect(m.recentInbound).toHaveBeenCalledWith({
      where: { tenantId: "t1", wabaNumberId: "n1", channel: "WHATSAPP", lastInboundAt: { not: null } },
      orderBy: { lastInboundAt: "desc" }, select: { lastInboundAt: true },
    });
  });

  it("reads business verification from the exact WhatsApp account without changing phone health", async () => {
    m.findFirst.mockResolvedValue({ ...number, wabaId: "123456" });
    m.health.mockResolvedValue({ status: "unavailable" });
    m.creds.mockResolvedValue({ phoneNumberId: number.phoneNumberId, accessToken: "number-token", status: "ACTIVE" });
    const fetchSpy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({ id: "123456", business_verification_status: "verified" }))
      .mockResolvedValueOnce(Response.json({ id: "654321", business_verification_status: "verified" }));
    try {
      expect((await getNumberOverview("t1", "n1")).businessVerification).toBe("VERIFIED");
      expect(fetchSpy).toHaveBeenCalledWith(expect.stringContaining("/123456?fields=id,business_verification_status"),
        expect.objectContaining({ headers: { Authorization: "Bearer number-token" }, redirect: "error" }));
      expect((await getNumberOverview("t1", "n1")).businessVerification).toBeNull();
    } finally {
      fetchSpy.mockRestore();
    }
  });
});

describe("profile", () => {
  it("explains rejected credentials without returning Meta's private token diagnostic", async () => {
    m.creds.mockResolvedValue({ phoneNumberId: "pn1", accessToken: "tok", status: "ACTIVE" });
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json({ error: { code: 190, message: "private token diagnostic" } }, { status: 401 }));
    try {
      await expect(getNumberProfile("t1", "n1")).rejects.toMatchObject({ statusCode: 502, message: expect.stringContaining("Update the connection credentials") });
    } finally { fetchSpy.mockRestore(); }
  });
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

describe("updateNumberPin", () => {
  it("requires confirmation from Meta for the selected workspace number", async () => {
    m.creds.mockResolvedValue({ status: "ACTIVE", phoneNumberId: "pn1", accessToken: "mock-token" });
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ success: true })));
    vi.stubGlobal("fetch", fetchMock);
    try {
      await updateNumberPin("t1", "n1", "123456");
      expect(m.creds).toHaveBeenCalledWith("t1", "n1");
      expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/pn1$/), expect.objectContaining({
        method: "POST", body: JSON.stringify({ pin: "123456" }),
      }));
      fetchMock.mockResolvedValue(new Response(JSON.stringify({ success: false })));
      await expect(updateNumberPin("t1", "n1", "123456")).rejects.toMatchObject({ statusCode: 502 });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

it("validates the Flows key before sending it to the selected number", async () => {
  const { generateKeyPairSync } = await import("node:crypto");
  const { publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = publicKey.export({ type: "spki", format: "pem" }).toString().trim();
  const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ success: true })));
  m.creds.mockResolvedValue({ status: "ACTIVE", phoneNumberId: "pn1", accessToken: "mock-token" });
  vi.stubGlobal("fetch", fetchMock);
  try {
    await expect(uploadNumberFlowsPublicKey("t1", "n1", "invalid")).rejects.toMatchObject({ statusCode: 400 });
    expect(fetchMock).not.toHaveBeenCalled();
    await uploadNumberFlowsPublicKey("t1", "n1", pem);
    expect(m.creds).toHaveBeenCalledWith("t1", "n1");
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/pn1\/whatsapp_business_encryption$/);
    expect(options.body.get("business_public_key")).toBe(pem);
  } finally {
    vi.unstubAllGlobals();
  }
});

describe("deregisterNumberAtMeta", () => {
  it("requires matching number confirmation and Meta success", async () => {
    m.creds.mockResolvedValue({ phoneNumberId: "123456", accessToken: "fixture-token", status: "ACTIVE" });
    const provider = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json({ success: true }));
    try {
      await expect(deregisterNumberAtMeta("t1", "n1", "999999")).rejects.toThrow("does not match");
      expect(provider).not.toHaveBeenCalled();
      await expect(deregisterNumberAtMeta("t1", "n1", "123456")).resolves.toBeUndefined();
      expect(m.creds).toHaveBeenCalledWith("t1", "n1");
      expect(provider).toHaveBeenCalledWith(expect.stringMatching(/123456\/deregister$/), expect.objectContaining({ method: "POST" }));
      provider.mockResolvedValueOnce(Response.json({ success: false }));
      await expect(deregisterNumberAtMeta("t1", "n1", "123456")).rejects.toThrow("did not confirm");
    } finally {
      provider.mockRestore();
    }
  });
});

describe("Conversions dataset", () => {
  const connectedNumber = { ...number, wabaId: "987", phoneNumberId: "123456", updatedAt: new Date() };
  const queryRaw = vi.fn();
  const currentNumber = vi.fn();

  beforeEach(() => {
    m.findFirst.mockResolvedValue(connectedNumber);
    m.creds.mockResolvedValue({ status: "ACTIVE", accessToken: "fixture", phoneNumberId: connectedNumber.phoneNumberId });
    queryRaw.mockReset().mockResolvedValue([{ acquired: true }]);
    currentNumber.mockReset().mockResolvedValue({ id: "n1" });
    m.transaction.mockImplementation((fn) => fn({ $queryRaw: queryRaw, wabaNumber: { findFirst: currentNumber } }));
  });

  it("reads the selected account's dataset with the receiving number credentials", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ data: [{ id: "543" }, { id: "invalid" }] }));
    try {
      await expect(checkNumberConversionsDataset("t1", "n1")).resolves.toEqual({ status: "available", datasetIds: ["543"] });
      expect(m.findFirst).toHaveBeenCalledWith({ where: { tenantId: "t1", id: "n1" } });
      expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("/987/dataset?fields=id"), expect.anything());
      m.creds.mockResolvedValue(null);
      await expect(checkNumberConversionsDataset("t1", "n1")).resolves.toEqual({ status: "unavailable", datasetIds: [] });
      expect(fetchMock).toHaveBeenCalledOnce();
    } finally {
      fetchMock.mockRestore();
    }
  });

  it("creates the account-level dataset only after a successful empty read", async () => {
    const provider = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({ data: [] }))
      .mockResolvedValueOnce(Response.json({ id: "543" }));
    try {
      await expect(createNumberConversionsDataset("t1", "n1", "Bookings")).resolves.toEqual({
        status: "available", datasetIds: ["543"], created: true, wabaId: "987",
      });
      expect(queryRaw).toHaveBeenCalledWith(expect.anything(), "whatsapp-dataset:987");
      expect(currentNumber).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: "n1", tenantId: "t1", status: "ACTIVE", wabaId: "987", phoneNumberId: "123456" }) }));
      expect(provider).toHaveBeenNthCalledWith(1, expect.stringMatching(/987\/dataset\?fields=id$/), expect.objectContaining({ headers: { Authorization: "Bearer fixture" }, redirect: "error" }));
      expect(provider).toHaveBeenNthCalledWith(2, expect.stringMatching(/987\/dataset$/), expect.objectContaining({ method: "POST", body: new URLSearchParams({ dataset_name: "Bookings" }), redirect: "error" }));
    } finally { provider.mockRestore(); }
  });

  it("returns an existing dataset without making a create call", async () => {
    const provider = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json({ dataset_id: "543" }));
    try {
      await expect(createNumberConversionsDataset("t1", "n1", "Bookings")).resolves.toEqual({
        status: "available", datasetIds: ["543"], created: false, wabaId: "987",
      });
      expect(provider).toHaveBeenCalledOnce();
    } finally { provider.mockRestore(); }
  });

  it.each([Response.json({ error: { message: "access denied" } }, { status: 403 }), Response.json({ data: [{ id: "bad" }] }), Response.json({ data: [], paging: { next: "https://example.test" } })])("does not create after an inconclusive lookup", async (response) => {
    const provider = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(response);
    try {
      await expect(createNumberConversionsDataset("t1", "n1", "Bookings")).rejects.toThrow("Meta did not return the dataset");
      expect(provider).toHaveBeenCalledOnce();
    } finally { provider.mockRestore(); }
  });

  it("rejects failed and ambiguous creates without reporting a dataset as created", async () => {
    const provider = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({ data: [] }))
      .mockResolvedValueOnce(Response.json({ id: "123\n" }));
    try {
      await expect(createNumberConversionsDataset("t1", "n1", "Bookings")).rejects.toThrow("did not confirm dataset creation");
      expect(provider).toHaveBeenCalledTimes(2);
    } finally { provider.mockRestore(); }
  });

  it("requires ownership, an active connection, and the WABA creation lock", async () => {
    const provider = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected call"));
    try {
      m.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ ...connectedNumber, wabaId: "0" })
        .mockResolvedValueOnce({ ...connectedNumber, status: "DISABLED" });
      await expect(createNumberConversionsDataset("other-tenant", "n1", "Bookings")).rejects.toThrow("Number not found");
      await expect(createNumberConversionsDataset("t1", "n1", "Bookings")).rejects.toThrow("Connect this number");
      await expect(createNumberConversionsDataset("t1", "n1", "Bookings")).rejects.toThrow("Connect this number");
      m.creds.mockResolvedValueOnce({ status: "ACTIVE", accessToken: "fixture", phoneNumberId: "123457" });
      await expect(createNumberConversionsDataset("t1", "n1", "Bookings")).rejects.toThrow("Connect this number");
      queryRaw.mockResolvedValueOnce([{ acquired: false }]);
      await expect(createNumberConversionsDataset("t1", "n1", "Bookings")).rejects.toThrow("already in progress");
      currentNumber.mockResolvedValueOnce(null);
      await expect(createNumberConversionsDataset("t1", "n1", "Bookings")).rejects.toThrow("connection changed");
      expect(provider).not.toHaveBeenCalled();
    } finally { provider.mockRestore(); }
  });
});

describe("calling settings contract", () => {
  it("uses Meta uppercase status and reads back the authoritative result", async () => {
    m.creds.mockResolvedValue({phoneNumberId:"pn1",accessToken:"number-token",status:"ACTIVE"});
    const spy=vi.spyOn(globalThis,"fetch").mockResolvedValueOnce(Response.json({success:true})).mockResolvedValueOnce(Response.json({calling:{status:"ENABLED"}}));
    try { expect(await numberCallingSettings("t1","n1",true)).toEqual({enabled:true}); expect(JSON.parse(String(spy.mock.calls[0][1]?.body))).toEqual({calling:{status:"ENABLED"}}); }
    finally {spy.mockRestore();}
  });
});
