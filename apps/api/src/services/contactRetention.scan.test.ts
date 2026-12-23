import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ tenants: vi.fn(), contacts: vi.fn(), config: vi.fn(), access: vi.fn() }));
vi.mock("@nexaflow/db", async original => ({ ...await original<typeof import("@nexaflow/db")>(), prisma: {
  tenant: { findMany: mocks.tenants }, contact: { findMany: mocks.contacts }, retentionConfig: { findUnique: mocks.config },
} }));
vi.mock("./automationWorkspaceAccess.service", () => ({ assertAutomationWorkspaceAccess: mocks.access }));
import { scanRetention } from "./contactRetention.service";
beforeEach(() => {
  vi.resetAllMocks(); mocks.access.mockResolvedValue(undefined); mocks.contacts.mockResolvedValue([]); mocks.config.mockResolvedValue(null);
});
it("scans direct and reseller businesses with an active parent, preserving the existing bounded scan", async () => {
  mocks.tenants.mockResolvedValue([{ id: "direct" }, { id: "child" }]);
  await scanRetention();
  expect(mocks.tenants).toHaveBeenCalledWith({ where: { type: { in: ["DIRECT", "BUSINESS"] }, status: "ACTIVE",
    OR: [{ parentTenantId: null }, { parentTenant: { status: "ACTIVE" } }] }, select: { id: true }, take: 25, orderBy: { updatedAt: "desc" } });
  expect(mocks.access.mock.calls).toEqual([["direct", { retention: true, dispatch: false }], ["child", { retention: true, dispatch: false }]]);
  expect(mocks.contacts.mock.calls.map(([query]) => query.where.tenantId)).toEqual(["direct", "child"]);
});
it("revoked Retention access prevents even background assessment and does not abort other tenants", async () => {
  mocks.tenants.mockResolvedValue([{ id: "revoked" }, { id: "allowed" }]);
  mocks.access.mockRejectedValueOnce(new Error("Retired access"));
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try { await scanRetention(); } finally { log.mockRestore(); }
  expect(mocks.contacts.mock.calls.map(([query]) => query.where.tenantId)).toEqual(["allowed"]);
  expect(mocks.config).toHaveBeenCalledOnce();
});
