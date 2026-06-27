import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  tenantFindUnique: vi.fn(),
  decrypt: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: { tenant: { findUnique: mocks.tenantFindUnique } },
}));
vi.mock("../lib/tokenCrypto", () => ({ decryptTokenIfNeeded: mocks.decrypt }));

import { getFlowsConfig, syncFormToMeta } from "./whatsappFlowsApi.service";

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
    expect(await syncFormToMeta("t1", form, null)).toEqual({ skipped: "not_configured" });
  });

  it("creates → uploads → publishes and returns the flow id", async () => {
    mocks.tenantFindUnique.mockResolvedValue({ wabaId: "waba1", wabaAccessToken: "enc" });
    const calls: string[] = [];
    const fetchMock = vi.fn(async (url: string) => {
      calls.push(url);
      const body = url.includes("/flows")
        ? { id: "flow_123" }
        : url.includes("/assets")
          ? { success: true }
          : {};
      return { ok: true, json: async () => body } as unknown as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await syncFormToMeta("t1", form, null);
    expect(result).toEqual({ metaFlowId: "flow_123" });
    expect(calls.some((u) => u.endsWith("/waba1/flows"))).toBe(true);
    expect(calls.some((u) => u.endsWith("/flow_123/assets"))).toBe(true);
    expect(calls.some((u) => u.endsWith("/flow_123/publish"))).toBe(true);
  });

  it("reuses an existing flow id (no create call)", async () => {
    mocks.tenantFindUnique.mockResolvedValue({ wabaId: "waba1", wabaAccessToken: "enc" });
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        calls.push(url);
        return { ok: true, json: async () => ({ success: true }) } as unknown as Response;
      }),
    );
    const result = await syncFormToMeta("t1", form, "flow_existing");
    expect(result).toEqual({ metaFlowId: "flow_existing" });
    expect(calls.some((u) => u.includes("/flows"))).toBe(false);
    expect(calls.some((u) => u.endsWith("/flow_existing/publish"))).toBe(true);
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
    await expect(syncFormToMeta("t1", form, null)).rejects.toThrow(/rejected.*bad component/i);
  });
});
