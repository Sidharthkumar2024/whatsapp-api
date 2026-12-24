import { beforeEach, describe, expect, it, vi } from "vitest";
import { TenantStatus, TenantType } from "@nexaflow/shared";

const mocks = vi.hoisted(() => ({
  tenantFindUnique: vi.fn(),
  tenantDelete: vi.fn(),
  demoFindUnique: vi.fn(),
  demoFindMany: vi.fn(),
  demoCount: vi.fn(),
  demoUpdate: vi.fn(),
  transaction: vi.fn(),
}));
vi.mock("./platformSettings.service", () => ({ getWebUrl: async () => "https://app.example.test/" }));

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
  convertDemoToPaid,
  createDemoTenant,
  deleteDemoTenant,
  getDemoTenant,
  renewDemoTenant,
} from "./demo.service";

beforeEach(() => {
  vi.clearAllMocks();
});

it("gives the partner a login address that opens and a different email for every demo", async () => {
  mocks.tenantFindUnique.mockResolvedValue({ id: "p1", type: TenantType.WHITE_LABEL, status: TenantStatus.ACTIVE });
  // Two demos made in the same moment share the start of their ids.
  const row = vi.fn(async () => ({ id: "cmy04brqe00t9" }));
  const users: string[] = [];
  const tx = new Proxy({}, { get: (_t, model) => new Proxy({}, { get: () => model === "user"
    ? async ({ data }: { data: { email: string } }) => { users.push(data.email); return { id: "u" }; } : row }) });
  mocks.transaction.mockImplementation(async (work: (t: unknown) => unknown) => work(tx));
  const demos = await Promise.all([createDemoTenant({ partnerTenantId: "p1" }), createDemoTenant({ partnerTenantId: "p1" })]);
  expect(demos.map((demo) => demo.demoUrl)).toEqual(Array(2).fill("https://app.example.test/login"));
  expect(new Set(demos.map((demo) => demo.credentials.email)).size).toBe(2);
  expect(users.sort()).toEqual(demos.map((demo) => demo.credentials.email).sort());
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

  it("extends expiry, reopens an expired demo, and respects a platform suspension", async () => {
    mocks.demoFindUnique.mockResolvedValue({ id: "d1", tenantId: "t1", renewalCount: 1 });
    const tenantUpdate = vi.fn();
    const suspension = vi.fn().mockResolvedValue(null);
    const renew = vi.fn().mockResolvedValue({ count: 1 });
    mocks.transaction.mockImplementation(async (work: (t: unknown) => unknown) => work({
      demoTenant: { updateMany: renew }, tenant: { updateMany: tenantUpdate }, auditLog: { findFirst: suspension },
    }));
    expect((await renewDemoTenant("d1")).renewalCount).toBe(2);
    expect(tenantUpdate).toHaveBeenCalledWith({ where: { id: "t1", status: "SUSPENDED" }, data: { status: "ACTIVE" } });
    tenantUpdate.mockClear();
    suspension.mockResolvedValue({ resource: "Tenant" });
    await renewDemoTenant("d1");
    expect(tenantUpdate).not.toHaveBeenCalled();
    renew.mockResolvedValue({ count: 0 });
    await expect(renewDemoTenant("d1")).rejects.toThrow("just renewed");
  });
});

it("does not convert a demo that the platform suspended", async () => {
  mocks.demoFindUnique.mockResolvedValue({ id: "d1", tenantId: "t1", tenant: { status: "SUSPENDED" } });
  const remove = vi.fn();
  mocks.transaction.mockImplementation(async (work: (t: unknown) => unknown) => work({
    demoTenant: { delete: remove }, auditLog: { findFirst: async () => ({ resource: "ComplianceEscalation" }) },
  }));
  await expect(convertDemoToPaid("d1")).rejects.toThrow("platform team");
  expect(remove).not.toHaveBeenCalled();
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
