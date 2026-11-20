import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TenantStatus, TenantType } from "@nexaflow/shared";

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  tenantFindUnique: vi.fn(),
  tenantDelete: vi.fn(),
  demoFindUnique: vi.fn(),
  demoFindMany: vi.fn(),
  demoCount: vi.fn(),
  demoUpdate: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    $transaction: mocks.transaction,
    tenant: { findUnique: mocks.tenantFindUnique, delete: mocks.tenantDelete },
    demoTenant: {
      findUnique: mocks.demoFindUnique,
      findMany: mocks.demoFindMany,
      count: mocks.demoCount,
      update: mocks.demoUpdate,
    },
  },
}));

// auth.service instantiates AuthService at import and requires JWT_SECRET; the
// guard paths under test never reach hashPassword, so stub it out.
vi.mock("./auth.service", () => ({
  authService: { hashPassword: vi.fn(async () => "hashed-demo-password") },
}));

import {
  cleanupExpiredDemos,
  createDemoTenant,
  deleteDemoTenant,
  getDemoTenant,
  listPartnerDemos,
  renewDemoTenant,
} from "./demo.service";

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("demo sign-in links", () => {
  it.each([
    { split: "true", expectedUrl: "https://login.nexadly.com/login" },
    { split: "false", expectedUrl: "https://app.example.test/login" },
  ])("uses the configured login URL for creation and existing demos with split origins set to $split", async ({ split, expectedUrl }) => {
    vi.stubEnv("NEXTEDLY_SPLIT_ORIGINS", split);
    vi.stubEnv("API_URL", "https://api.nexadly.com");
    vi.stubEnv("WEB_URL", "https://app.example.test/");

    const expiresAt = new Date("2026-12-01T00:00:00.000Z");
    const demo = { id: "demo-1", tenantId: "tenant-1", expiresAt, renewalCount: 0 };
    mocks.tenantFindUnique.mockResolvedValue({ id: "partner-1", type: TenantType.WHITE_LABEL, status: TenantStatus.ACTIVE });
    mocks.transaction.mockResolvedValue({ demoTenantId: demo.id, tenantId: demo.tenantId, expiresAt });
    mocks.demoFindMany.mockResolvedValue([demo]);
    mocks.demoCount.mockResolvedValue(1);

    await expect(createDemoTenant({ partnerTenantId: "partner-1" })).resolves.toMatchObject({ demoUrl: expectedUrl });
    await expect(listPartnerDemos("partner-1")).resolves.toMatchObject({ demos: [{ ...demo, demoUrl: expectedUrl }] });
    expect(mocks.demoFindMany).toHaveBeenCalledWith(expect.objectContaining({ where: { createdByPartnerId: "partner-1" } }));
  });
});

describe("createDemoTenant guards", () => {
  it("rejects when the partner tenant is missing", async () => {
    mocks.tenantFindUnique.mockResolvedValue(null);
    await expect(createDemoTenant({ partnerTenantId: "missing" })).rejects.toThrow(
      "Partner tenant not found",
    );
  });

  it("rejects a partner that is not WHITE_LABEL or DIRECT", async () => {
    mocks.tenantFindUnique.mockResolvedValue({
      id: "p1",
      type: TenantType.BUSINESS,
      status: TenantStatus.ACTIVE,
    });
    await expect(createDemoTenant({ partnerTenantId: "p1" })).rejects.toThrow(
      /WHITE_LABEL or DIRECT/,
    );
  });

  it("rejects an inactive partner", async () => {
    mocks.tenantFindUnique.mockResolvedValue({
      id: "p1",
      type: TenantType.WHITE_LABEL,
      status: "SUSPENDED",
    });
    await expect(createDemoTenant({ partnerTenantId: "p1" })).rejects.toThrow("not active");
  });
});

describe("renewDemoTenant", () => {
  it("rejects when the demo is not found", async () => {
    mocks.demoFindUnique.mockResolvedValue(null);
    await expect(renewDemoTenant("x")).rejects.toThrow("not found");
  });

  it("rejects after the 2-renewal cap", async () => {
    mocks.demoFindUnique.mockResolvedValue({ id: "d1", renewalCount: 2 });
    await expect(renewDemoTenant("d1")).rejects.toThrow(/maximum renewal/i);
  });

  it("extends expiry and increments the renewal count", async () => {
    mocks.demoFindUnique.mockResolvedValue({ id: "d1", renewalCount: 1 });
    mocks.demoUpdate.mockResolvedValue({
      expiresAt: new Date("2026-12-01T00:00:00.000Z"),
      renewalCount: 2,
    });
    const res = await renewDemoTenant("d1");
    expect(res.renewalCount).toBe(2);
    expect(mocks.demoUpdate).toHaveBeenCalledOnce();
  });
});

describe("deleteDemoTenant", () => {
  it("rejects when the demo is not found", async () => {
    mocks.demoFindUnique.mockResolvedValue(null);
    await expect(deleteDemoTenant("x")).rejects.toThrow("not found");
  });

  it("deletes the underlying tenant", async () => {
    mocks.demoFindUnique.mockResolvedValue({ id: "d1", tenantId: "t1" });
    mocks.tenantDelete.mockResolvedValue({});
    await deleteDemoTenant("d1");
    expect(mocks.tenantDelete).toHaveBeenCalledWith({ where: { id: "t1" } });
  });
});

describe("getDemoTenant", () => {
  it("rejects when the demo is not found", async () => {
    mocks.demoFindUnique.mockResolvedValue(null);
    await expect(getDemoTenant("x")).rejects.toThrow("not found");
  });
});

describe("cleanupExpiredDemos", () => {
  it("counts only the deletions that succeed", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.demoFindMany.mockResolvedValue([
      { tenantId: "t1" },
      { tenantId: "t2" },
      { tenantId: "t3" },
    ]);
    mocks.tenantDelete
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(new Error("fk constraint"))
      .mockResolvedValueOnce({});
    const res = await cleanupExpiredDemos();
    expect(res.deleted).toBe(2);
    expect(mocks.tenantDelete).toHaveBeenCalledTimes(3);
    errSpy.mockRestore();
  });
});
