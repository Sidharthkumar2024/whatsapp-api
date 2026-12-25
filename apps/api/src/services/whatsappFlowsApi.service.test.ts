import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  tenantFindUnique: vi.fn(),
  decrypt: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: { tenant: { findUnique: mocks.tenantFindUnique } },
}));
vi.mock("../lib/tokenCrypto", () => ({ decryptTokenIfNeeded: mocks.decrypt }));

import { getFlowsConfig, MetaFormPublicationUnconfirmed, syncFormToMeta } from "./whatsappFlowsApi.service";

const form = {
  name: "Lead form",
  description: null,
  questions: [{ id: "q1", type: "SHORT_ANSWER" as const, label: "Name", required: true }],
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.decrypt.mockImplementation((v: string) => v); // identity decrypt
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("getFlowsConfig", () => {
  it("returns null when WABA id / token is missing", async () => {
    mocks.tenantFindUnique.mockResolvedValue({ wabaId: null, wabaAccessToken: null });
    expect(await getFlowsConfig("t1")).toBeNull();
  });
  it("returns the decrypted config when present", async () => {
    mocks.tenantFindUnique.mockResolvedValue({ wabaId: "waba1", wabaAccessToken: "enc" });
    expect(await getFlowsConfig("t1")).toEqual({ wabaId: "waba1", accessToken: "enc" });
  });
});

describe("syncFormToMeta", () => {
  it("skips when WABA is not configured", async () => {
    mocks.tenantFindUnique.mockResolvedValue({ wabaId: null, wabaAccessToken: null });
    expect(await syncFormToMeta("t1", form)).toEqual({ skipped: "not_configured" });
  });

  it("creates → uploads → publishes and returns the flow id", async () => {
    mocks.tenantFindUnique.mockResolvedValue({ wabaId: "waba1", wabaAccessToken: "enc" });
    const calls: string[] = [];
    const fetchMock = vi.fn(async (url: string) => {
      calls.push(url);
      const body = url.endsWith("/flows") ? { id: "flow_123" } : { success: true };
      return { ok: true, json: async () => body } as unknown as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await syncFormToMeta("t1", form);
    expect(result).toEqual({ metaFlowId: "flow_123" });
    expect(calls.some((u) => u.endsWith("/waba1/flows"))).toBe(true);
    expect(calls.some((u) => u.endsWith("/flow_123/assets"))).toBe(true);
    expect(calls.some((u) => u.endsWith("/flow_123/publish"))).toBe(true);
  });

  it.each(["network failure", "gateway failure", "missing acknowledgement"])("retains the flow ID when publication has a %s", async (failure) => {
    mocks.tenantFindUnique.mockResolvedValue({ wabaId: "waba1", wabaAccessToken: "enc" });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.endsWith("/flows")) return Response.json({ id: "flow_123" });
        if (url.endsWith("/assets")) return Response.json({ success: true });
        if (failure === "network failure") throw new TypeError("fetch failed");
        if (failure === "gateway failure") return Response.json({}, { status: 502 });
        return Response.json({});
      }),
    );
    await expect(syncFormToMeta("t1", form)).rejects.toMatchObject({
      flowId: "flow_123",
      statusCode: 502,
    });
  });

  it("surfaces an explicit Meta publish rejection", async () => {
    mocks.tenantFindUnique.mockResolvedValue({ wabaId: "waba1", wabaAccessToken: "enc" });
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.endsWith("/flows")) return Response.json({ id: "flow_123" });
      if (url.endsWith("/assets")) return Response.json({ success: true });
      return Response.json({ success: false, error: { message: "not eligible" } });
    }));
    const rejected = syncFormToMeta("t1", form);
    await expect(rejected).rejects.toThrow(/not eligible/i);
    await expect(rejected).rejects.not.toBeInstanceOf(MetaFormPublicationUnconfirmed);
  });

  it("removes the draft at Meta after a rejection, but keeps an unconfirmed one", async () => {
    mocks.tenantFindUnique.mockResolvedValue({ wabaId: "waba1", wabaAccessToken: "enc" });
    const run = async (status: number) => {
      const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
        if (url.endsWith("/flows")) return Response.json({ id: "flow_123" });
        if (url.endsWith("/publish")) return Response.json({ error: { message: "no" } }, { status });
        return Response.json({ success: true });
      });
      vi.stubGlobal("fetch", fetchMock);
      await expect(syncFormToMeta("t1", form)).rejects.toThrow();
      expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).name).toMatch(/^Lead form · [0-9a-f]{6}$/);
      return fetchMock.mock.calls.filter(([url, init]) => init?.method === "DELETE" && url.endsWith("/flow_123")).length;
    };
    expect(await run(400)).toBe(1);
    expect(await run(502)).toBe(0);
  });

  it("throws when Meta rejects the Flow JSON", async () => {
    mocks.tenantFindUnique.mockResolvedValue({ wabaId: "waba1", wabaAccessToken: "enc" });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const body = url.includes("/flows")
          ? { id: "flow_123" }
          : { validation_errors: [{ message: "bad component" }] };
        return { ok: true, json: async () => body } as unknown as Response;
      }),
    );
    await expect(syncFormToMeta("t1", form)).rejects.toThrow(/rejected.*bad component/i);
  });
});
