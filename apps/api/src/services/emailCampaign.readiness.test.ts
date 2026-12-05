import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ tenant: vi.fn(), user: vi.fn(), features: vi.fn(), readiness: vi.fn(), lock: vi.fn(), prior: vi.fn(), segment: vi.fn(), contacts: vi.fn(), create: vi.fn(), createDeliveries: vi.fn(), update: vi.fn(), detail: vi.fn(), deliveries: vi.fn(), transaction: vi.fn() }));
vi.mock("@nexaflow/db", async original => ({ ...await original<typeof import("@nexaflow/db")>(), prisma: { tenant: { findFirst: m.tenant }, user: { findFirst: m.user }, emailMarketingCampaign: { updateMany: m.update, findFirst: m.detail }, emailMarketingDelivery: { findMany: m.deliveries }, $transaction: m.transaction } }));
vi.mock("./features.service", () => ({ getTenantFeatures: m.features }));
vi.mock("./email.service", () => ({ getMarketingEmailReadiness: m.readiness, sendEmail: vi.fn() }));
import { activateEmailCampaign, createEmailCampaign } from "./emailCampaign.service";
const input = { tenantId: "workspace", requestedByUserId: "operator", segmentId: "audience", subject: "Approved subject", body: "Approved content", mode: "SEND" as const, clientRequestId: "request-one" };
beforeEach(() => {
  vi.resetAllMocks(); m.tenant.mockResolvedValue({ id: "workspace" }); m.features.mockResolvedValue({ campaigns: true }); m.user.mockResolvedValue({ role: "BUSINESS_ADMIN", customRole: null }); m.readiness.mockResolvedValue({ configured: true });
  m.prior.mockResolvedValue(null); m.segment.mockResolvedValue({ sources: [] }); m.contacts.mockResolvedValue([{ id: "contact", email: "asha@example.test" }]);
  m.create.mockImplementation(async ({ data }) => ({ ...data, id: "campaign" })); m.update.mockResolvedValue({ count: 1 }); m.detail.mockResolvedValue({ id: "campaign" }); m.deliveries.mockResolvedValue([]);
  m.transaction.mockImplementation(async callback => callback({ $executeRaw: m.lock, emailMarketingCampaign: { findUnique: m.prior, create: m.create }, segment: { findFirst: m.segment }, contact: { findMany: m.contacts }, emailMarketingDelivery: { createMany: m.createDeliveries } }));
});
it.each(["SEND", "SCHEDULE"] as const)("blocks new %s before audience selection or persistence when transport is unconfigured", async mode => {
  m.readiness.mockResolvedValue({ configured: false });
  await expect(createEmailCampaign({ ...input, mode, ...(mode === "SCHEDULE" ? { scheduledAt: new Date(Date.now() + 60_000) } : {}) })).rejects.toMatchObject({ code: "EMAIL_DELIVERY_UNAVAILABLE", statusCode: 503 });
  expect(m.segment).not.toHaveBeenCalled(); expect(m.contacts).not.toHaveBeenCalled(); expect(m.create).not.toHaveBeenCalled(); expect(m.createDeliveries).not.toHaveBeenCalled();
});
it("still saves a tenant-scoped inactive draft and its recipient snapshot without a configured transport", async () => {
  m.readiness.mockResolvedValue({ configured: false }); const result = await createEmailCampaign({ ...input, mode: "DRAFT" });
  expect(result).toMatchObject({ id: "campaign", tenantId: "workspace", status: "DRAFT", scheduledAt: null }); expect(m.readiness).not.toHaveBeenCalled();
  expect(m.segment).toHaveBeenCalledWith({ where: { id: "audience", tenantId: "workspace" }, select: { sources: true } }); expect(m.createDeliveries).toHaveBeenCalledTimes(1);
});
it("returns the saved idempotent queue request after setup disappears without another readiness check or audience write", async () => {
  const first = await createEmailCampaign(input); m.prior.mockResolvedValue(first); m.readiness.mockResolvedValue({ configured: false });
  expect(await createEmailCampaign(input)).toEqual(first); expect(m.readiness).toHaveBeenCalledTimes(1); expect(m.create).toHaveBeenCalledTimes(1); expect(m.contacts).toHaveBeenCalledTimes(1);
});
it("rejects a revoked operator after readiness finishes and before snapshotting recipients", async () => {
  m.readiness.mockImplementation(async () => { m.user.mockResolvedValue({ role: "AGENT", customRole: null }); return { configured: true }; });
  await expect(createEmailCampaign(input)).rejects.toMatchObject({ statusCode: 403 }); expect(m.contacts).not.toHaveBeenCalled(); expect(m.create).not.toHaveBeenCalled();
});
it("cannot activate a saved draft when transport is missing or the operator loses access during the setup read", async () => {
  m.readiness.mockResolvedValue({ configured: false }); await expect(activateEmailCampaign("workspace", "campaign", "operator")).rejects.toMatchObject({ code: "EMAIL_DELIVERY_UNAVAILABLE" }); expect(m.update).not.toHaveBeenCalled();
  m.readiness.mockImplementation(async () => { m.user.mockResolvedValue({ role: "AGENT", customRole: null }); return { configured: true }; });
  await expect(activateEmailCampaign("workspace", "campaign", "operator")).rejects.toMatchObject({ statusCode: 403 }); expect(m.update).not.toHaveBeenCalled();
});
it("activates only the original operator's inactive workspace draft when configuration is present", async () => {
  await activateEmailCampaign("workspace", "campaign", "operator"); expect(m.update).toHaveBeenCalledWith({ where: { id: "campaign", tenantId: "workspace", status: "DRAFT", requestedByUserId: "operator" }, data: { status: "SCHEDULED", scheduledAt: expect.any(Date) } });
});
