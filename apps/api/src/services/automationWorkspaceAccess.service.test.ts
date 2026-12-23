import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ flags: vi.fn(), product: vi.fn(), workspace: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { tenant: { findFirst: mocks.workspace } } }));
vi.mock("./features.service", () => ({ getTenantFeatures: mocks.flags }));
vi.mock("./productAccess.service", () => ({ assertProductEnabled: mocks.product }));
import { assertAutomationWorkspaceAccess } from "./automationWorkspaceAccess.service";
beforeEach(() => {
  vi.resetAllMocks();
  mocks.flags.mockResolvedValue({ flows: true, channelWhatsApp: true, retentionEngine: true });
  mocks.product.mockResolvedValue({ enabled: true });
  mocks.workspace.mockResolvedValue({ id: "workspace" });
});
it("requires an active direct or reseller business and active parent on every call", async () => {
  await assertAutomationWorkspaceAccess("workspace");
  expect(mocks.workspace).toHaveBeenCalledWith({ where: {
    id: "workspace", type: { in: ["DIRECT", "BUSINESS"] }, status: "ACTIVE",
    OR: [{ parentTenantId: null }, { parentTenant: { status: "ACTIVE" } }],
  }, select: { id: true } });
  mocks.workspace.mockResolvedValue(null);
  await expect(assertAutomationWorkspaceAccess("workspace")).rejects.toThrow("workspace or partner");
});
it.each(["flows", "channelWhatsApp"])("refuses a disabled %s dispatch module", async key => {
  mocks.flags.mockResolvedValue({ flows: true, channelWhatsApp: true, [key]: false });
  await expect(assertAutomationWorkspaceAccess("workspace")).rejects.toThrow("automation access");
});
it("Retention requires both its module and its exact product grant", async () => {
  mocks.flags.mockResolvedValue({ flows: true, channelWhatsApp: true, retentionEngine: false });
  await expect(assertAutomationWorkspaceAccess("workspace", { retention: true })).rejects.toThrow("Retention access");
  mocks.flags.mockResolvedValue({ flows: true, channelWhatsApp: true, retentionEngine: true });
  mocks.product.mockRejectedValue(new Error("Product revoked"));
  await expect(assertAutomationWorkspaceAccess("workspace", { retention: true })).rejects.toThrow("Product revoked");
  expect(mocks.product).toHaveBeenCalledWith("workspace", "retention");
});
it("manual Drip keeps its automation access without requiring Retention", async () => {
  mocks.flags.mockResolvedValue({ flows: true, channelWhatsApp: true, retentionEngine: false });
  await expect(assertAutomationWorkspaceAccess("workspace")).resolves.toBeUndefined();
  expect(mocks.product).not.toHaveBeenCalled();
});
it("Retention scoring may run without a WhatsApp channel but still needs its product and active workspace", async () => {
  mocks.flags.mockResolvedValue({ flows: false, channelWhatsApp: false, retentionEngine: true });
  await expect(assertAutomationWorkspaceAccess("workspace", { retention: true, dispatch: false })).resolves.toBeUndefined();
  expect(mocks.product).toHaveBeenCalledOnce();
  expect(mocks.workspace).toHaveBeenCalledOnce();
});
