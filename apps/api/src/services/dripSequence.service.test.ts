import { beforeEach, describe, expect, it, vi } from "vitest";
import { bulkEnrollNumbers, processEnrollment, updateDripSequence } from "./dripSequence.service";

const db = vi.hoisted(() => ({
  sequenceFind: vi.fn(), sequenceUpdate: vi.fn(), templates: vi.fn(), enrollmentFind: vi.fn(),
  tenantFind: vi.fn(), transaction: vi.fn(), contacts: vi.fn(), contactsCreate: vi.fn(),
  enrollmentMatches: vi.fn(), enrollmentsCreate: vi.fn(), compliance: vi.fn(),
}));

vi.mock("@nexaflow/db", async (original) => ({
  ...await original<typeof import("@nexaflow/db")>(),
  prisma: {
    dripSequence: { findFirst: db.sequenceFind, update: db.sequenceUpdate },
    whatsAppTemplate: { findMany: db.templates },
    dripEnrollment: { findUnique: db.enrollmentFind },
    tenant: { findUnique: db.tenantFind },
    $transaction: db.transaction,
  },
}));
vi.mock("../lib/queue", () => ({}));
vi.mock("./whatsapp.service", () => ({}));
vi.mock("./sendThrottle.service", () => ({}));
vi.mock("./billing.service", () => ({}));
vi.mock("./whatsapp/metaBilling", () => ({}));
vi.mock("./compliance.service", () => ({ ComplianceScope: { DRIP_STEP: "DRIP_STEP" }, enforceCompliance: db.compliance }));

const templateId = "c1234567890123456789012345";
const step = { delayHours: 24, templateId, languageCode: "en_US", bodyParams: ["Asha"] };
const template = { id: templateId, status: "APPROVED", bodyText: "Hi {{1}}, your booking is confirmed.", category: "UTILITY" };
const sequence = { id: "sequence", tenantId: "workspace", updatedAt: new Date(), status: "DRAFT", trigger: "MANUAL", triggerTag: null, steps: [step] };

beforeEach(() => {
  vi.resetAllMocks();
  db.sequenceFind.mockResolvedValue(sequence);
  db.templates.mockResolvedValue([template]);
});

describe("drip lifecycle", () => {
  it("rejects activation for missing steps, unapproved templates and missing body values", async () => {
    db.sequenceFind.mockResolvedValueOnce({ ...sequence, steps: [] });
    await expect(updateDripSequence("workspace", "sequence", { status: "ACTIVE" })).rejects.toThrow("Add at least one message step");
    db.templates.mockResolvedValueOnce([{ ...template, status: "DRAFT" }]);
    await expect(updateDripSequence("workspace", "sequence", { status: "ACTIVE" })).rejects.toThrow("approved by Meta");
    await expect(updateDripSequence("workspace", "sequence", { steps: [{ ...step, bodyParams: [] }] })).rejects.toThrow("every numbered body variable");
    expect(db.sequenceUpdate).not.toHaveBeenCalled();
  });

  it("updates the existing tag trigger and saves an activation against the read version", async () => {
    db.sequenceFind.mockResolvedValue({ ...sequence, trigger: "TAG_ADDED", triggerTag: "lead" });
    await updateDripSequence("workspace", "sequence", { triggerTag: "vip", status: "ACTIVE" });
    expect(db.templates).toHaveBeenCalledWith(expect.objectContaining({ where: { id: { in: [templateId] }, tenantId: "workspace" } }));
    expect(db.sequenceUpdate).toHaveBeenCalledWith({
      where: { id: "sequence", tenantId: "workspace", updatedAt: sequence.updatedAt },
      data: { triggerTag: "vip", status: "ACTIVE" },
    });
  });

  it.each(["PAUSED", "ARCHIVED", "DRAFT"])("does not dispatch a %s sequence", async (status) => {
    db.enrollmentFind.mockResolvedValue({ status: "RUNNING", sequence: { status } });
    await processEnrollment("enrollment");
    expect(db.tenantFind).not.toHaveBeenCalled();
  });
});

describe("drip CSV enrollment", () => {
  it("requires a manual active sequence before touching contacts", async () => {
    await expect(bulkEnrollNumbers("workspace", "sequence", ["+12025550101"])).rejects.toThrow("Activate a manual sequence");
    db.sequenceFind.mockResolvedValue({ ...sequence, status: "ACTIVE", trigger: "CONTACT_CREATED" });
    await expect(bulkEnrollNumbers("workspace", "sequence", ["+12025550101"])).rejects.toThrow("Activate a manual sequence");
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it("skips existing enrollments and opt-outs across both stored number forms and counts only new rows", async () => {
    db.sequenceFind.mockResolvedValue({ ...sequence, status: "ACTIVE" });
    const contacts = [
      { id: "existing", phoneNumber: "12025550101", optedOut: false },
      { id: "optout", phoneNumber: "12025550102", optedOut: true },
      { id: "alternate", phoneNumber: "+12025550102", optedOut: false },
      { id: "ready", phoneNumber: "+12025550103", optedOut: false },
    ];
    db.contacts.mockResolvedValue(contacts);
    db.enrollmentMatches.mockResolvedValue([{ contact: { phoneNumber: contacts[0].phoneNumber } }]);
    db.enrollmentsCreate.mockResolvedValue({ count: 1 });
    db.transaction.mockImplementation((run) => run({
      dripSequence: { findFirst: db.sequenceFind },
      contact: { findMany: db.contacts, createMany: db.contactsCreate },
      dripEnrollment: { findMany: db.enrollmentMatches, createMany: db.enrollmentsCreate },
    }));
    await expect(bulkEnrollNumbers("workspace", "sequence", ["+12025550101", "12025550101", "+12025550102", "+12025550103"]))
      .resolves.toEqual({ requested: 3, enrolled: 1 });
    expect(db.contactsCreate).not.toHaveBeenCalled();
    expect(db.enrollmentsCreate).toHaveBeenCalledWith({
      data: [{ contactId: "ready", sequenceId: "sequence", tenantId: "workspace", nextStepAt: expect.any(Date) }],
      skipDuplicates: true,
    });
  });
});
