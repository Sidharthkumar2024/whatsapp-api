import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  access: vi.fn(), enrollment: vi.fn(), current: vi.fn(), update: vi.fn(), updateMany: vi.fn(), tenant: vi.fn(), template: vi.fn(),
  send: vi.fn(), compliance: vi.fn(), throttle: vi.fn(), record: vi.fn(), afford: vi.fn(), debit: vi.fn(), billing: vi.fn(),
  conversation: vi.fn(), conversationUpdate: vi.fn(), message: vi.fn(), sequence: vi.fn(), contact: vi.fn(), upsert: vi.fn(),
}));
vi.mock("@nexaflow/db", async original => ({ ...await original<typeof import("@nexaflow/db")>(), prisma: {
  dripEnrollment: { findUnique: mocks.enrollment, findFirst: mocks.current, update: mocks.update, updateMany: mocks.updateMany, upsert: mocks.upsert },
  tenant: { findUnique: mocks.tenant }, whatsAppTemplate: { findFirst: mocks.template },
  conversation: { findFirst: mocks.conversation, update: mocks.conversationUpdate }, message: { create: mocks.message },
  dripSequence: { findFirst: mocks.sequence }, contact: { findFirst: mocks.contact },
} }));
vi.mock("./automationWorkspaceAccess.service", () => ({ assertAutomationWorkspaceAccess: mocks.access }));
vi.mock("../lib/queue", () => ({}));
vi.mock("./whatsapp.service", () => ({ sendWhatsAppTemplate: mocks.send }));
vi.mock("./sendThrottle.service", () => ({ canSendNow: mocks.throttle, recordSend: mocks.record }));
vi.mock("./billing.service", () => ({ assertCanAffordMessage: mocks.afford, debitMessage: mocks.debit }));
vi.mock("./whatsapp/metaBilling", () => ({ resolveWhatsAppMessageBilling: mocks.billing }));
vi.mock("../lib/tokenCrypto", () => ({ decryptTokenIfNeeded: () => "mock-token" }));
vi.mock("./compliance.service", () => ({ ComplianceScope: { DRIP_STEP: "DRIP_STEP" }, runComplianceCheck: mocks.compliance }));
import { enrollContact, processEnrollment } from "./dripSequence.service";
const steps = [{ delayHours: 0, templateId: "c1234567890123456789012345", languageCode: "en_US", bodyParams: [] }];
const enrollment = { id: "enrollment", tenantId: "workspace", status: "RUNNING", currentStep: 0,
  sequence: { id: "sequence", status: "ACTIVE", steps }, contact: { id: "contact", phoneNumber: "+12025550101", optedOut: false } };
beforeEach(() => {
  vi.resetAllMocks(); mocks.access.mockResolvedValue(undefined);
  mocks.enrollment.mockResolvedValue(enrollment);
  mocks.current.mockResolvedValue({ id: enrollment.id, sequence: { steps } });
  mocks.tenant.mockResolvedValue({ id: "workspace", wabaPhoneNumber: "phone", wabaAccessToken: "encrypted-token" });
  mocks.template.mockResolvedValue({ id: steps[0].templateId, name: "approved_notice", bodyText: "Hello", status: "APPROVED", category: "UTILITY", headerType: "NONE" });
  mocks.compliance.mockResolvedValue({ decision: { allowed: true } }); mocks.throttle.mockResolvedValue({ allowed: true });
  mocks.billing.mockResolvedValue({ metaBillingDirect: true }); mocks.send.mockResolvedValue("wamid.mock");
  mocks.conversation.mockResolvedValue({ id: "conversation" }); mocks.conversationUpdate.mockResolvedValue({ id: "conversation" });
});
it("refuses enrollment before creating a row when workspace or automation access is unavailable", async () => {
  mocks.access.mockRejectedValue(new Error("Stopped"));
  await expect(enrollContact({ tenantId: "workspace", sequenceId: "sequence", contactId: "contact" })).rejects.toThrow("Stopped");
  expect(mocks.upsert).not.toHaveBeenCalled(); expect(mocks.sequence).not.toHaveBeenCalled();
});
it("a revoked workspace/partner/module stops before compliance, billing or provider dispatch", async () => {
  mocks.access.mockRejectedValue(new Error("Stopped"));
  await processEnrollment(enrollment.id);
  expect(mocks.compliance).not.toHaveBeenCalled(); expect(mocks.billing).not.toHaveBeenCalled(); expect(mocks.send).not.toHaveBeenCalled();
  expect(mocks.updateMany).toHaveBeenCalledWith({ where: expect.objectContaining({ id: enrollment.id, tenantId: "workspace", status: "RUNNING", currentStep: 0 }), data: expect.objectContaining({ status: "FAILED", nextStepAt: null }) });
});
it("rechecks access after asynchronous compliance/billing and blocks a newly revoked dispatch", async () => {
  mocks.access.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("Revoked"));
  await processEnrollment(enrollment.id);
  expect(mocks.compliance).toHaveBeenCalledOnce(); expect(mocks.access).toHaveBeenCalledTimes(2);
  expect(mocks.send).not.toHaveBeenCalled(); expect(mocks.debit).not.toHaveBeenCalled();
  expect(mocks.updateMany).toHaveBeenCalledWith({ where: expect.objectContaining({ id: enrollment.id, tenantId: "workspace", status: "RUNNING", currentStep: 0 }), data: expect.objectContaining({ status: "FAILED" }) });
});
it("a stopped/changed enrollment, opt-out or replaced connection cannot dispatch a stale step", async () => {
  mocks.current.mockResolvedValue(null);
  await processEnrollment(enrollment.id);
  expect(mocks.current).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({
    id: enrollment.id, tenantId: "workspace", status: "RUNNING", currentStep: 0,
    sequence: { tenantId: "workspace", status: "ACTIVE" },
    contact: { tenantId: "workspace", optedOut: false, phoneNumber: "+12025550101" },
    tenant: { status: "ACTIVE", OR: [{ parentTenantId: null }, { parentTenant: { status: "ACTIVE" } }],
      wabaPhoneNumber: "phone", wabaAccessToken: "encrypted-token" },
  }) }));
  expect(mocks.send).not.toHaveBeenCalled();
});
it("changing the saved sequence graph before dispatch cannot send an old message", async () => {
  mocks.current.mockResolvedValue({ id: enrollment.id, sequence: { steps: [{ ...steps[0], bodyParams: ["changed"] }] } });
  await processEnrollment(enrollment.id); expect(mocks.send).not.toHaveBeenCalled();
});
it("an authorized manual Drip keeps its direct Meta billing and one successful recorded send", async () => {
  await processEnrollment(enrollment.id);
  expect(mocks.access.mock.calls).toEqual([["workspace"], ["workspace"]]);
  expect(mocks.send).toHaveBeenCalledOnce();
  expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "workspace", metaBillingDirect: true, to: "12025550101", templateName: "approved_notice" }));
  expect(mocks.debit).toHaveBeenCalledOnce(); expect(mocks.message).toHaveBeenCalledOnce();
  expect(mocks.update).toHaveBeenLastCalledWith({ where: { id: enrollment.id }, data: expect.objectContaining({ status: "COMPLETED", currentStep: 1, nextStepAt: null }) });
});
it("an uncertain provider error retains the existing terminal failure without a second attempt", async () => {
  mocks.send.mockRejectedValue(new Error("Unconfirmed provider request"));
  await processEnrollment(enrollment.id); expect(mocks.send).toHaveBeenCalledOnce();
  expect(mocks.update).toHaveBeenCalledWith({ where: { id: enrollment.id }, data: expect.objectContaining({ status: "FAILED", nextStepAt: null }) });
  expect(mocks.debit).not.toHaveBeenCalled();
});

it.each([{ status: "CANCELLED", currentStep: 0 }, { status: "COMPLETED", currentStep: 1 }, { status: "RUNNING", currentStep: 1 }])(
  "a stale worker cannot overwrite newer $status step $currentStep state", async newer => {
    const state = { ...newer };
    mocks.current.mockResolvedValue(null);
    mocks.updateMany.mockImplementation(({ where, data }) => {
      if (state.status !== where.status || state.currentStep !== where.currentStep) return { count: 0 };
      Object.assign(state, data); return { count: 1 };
    });
    await processEnrollment(enrollment.id);
    expect(state).toEqual(newer);
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  },
);

it("a cancellation during the early access check is also preserved", async () => {
  const state = { status: "RUNNING", currentStep: 0 };
  mocks.access.mockImplementation(async () => { state.status = "CANCELLED"; throw new Error("Stopped"); });
  mocks.updateMany.mockImplementation(({ where }) => ({ count: state.status === where.status ? 1 : 0 }));
  await processEnrollment(enrollment.id);
  expect(state.status).toBe("CANCELLED");
  expect(mocks.updateMany).toHaveBeenCalledOnce();
  expect(mocks.update).not.toHaveBeenCalled();
  expect(mocks.send).not.toHaveBeenCalled();
});
