import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  tenant: vi.fn(), templates: vi.fn(), contact: vi.fn(), send: vi.fn(), debit: vi.fn(), afford: vi.fn(), record: vi.fn(),
}));
vi.mock("@nexaflow/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@nexaflow/db")>()),
  prisma: {
    tenant: { findUnique: mocks.tenant },
    whatsAppTemplate: { findMany: mocks.templates },
    contact: { findUnique: mocks.contact },
  },
}));
vi.mock("./billing.service", () => ({ assertCanAffordMessage: mocks.afford, debitMessage: mocks.debit }));
vi.mock("./conversationSend.service", () => ({ getTenantWabaConfig: vi.fn(async () => ({ phoneNumberId: "p1", accessToken: "t" })) }));
vi.mock("./sendThrottle.service", () => ({ assertCanSend: vi.fn(), recordSend: mocks.record }));
vi.mock("./whatsapp/metaBilling", () => ({ resolveWhatsAppMessageBilling: vi.fn(async () => ({ metaBillingDirect: true })) }));
vi.mock("./whatsapp.service", () => ({ sendWhatsAppTemplate: mocks.send }));

import { OWN_NUMBER_ALERT_TEMPLATES as T, resolveOwnNumberAlert, sendOwnNumberAlert } from "./ownNumberAlerts.service";

const row = (status: string, bodyText: string = T.LOGIN.bodyText) => ({ id: "t1", name: T.LOGIN.name, status, bodyText, category: "UTILITY", approvalReason: null });
const alert = { tenantId: "tenant_1", userId: "u1", phoneNumber: "+919876543210", templateName: T.LOGIN.name, params: ["a", "b", "c"] };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.tenant.mockResolvedValue({ wabaPhoneNumber: "p1", wabaAccessToken: "t" });
  mocks.templates.mockResolvedValue([row("APPROVED")]);
  mocks.contact.mockResolvedValue(null);
  mocks.send.mockResolvedValue("wamid.1");
});

it("is ready only with a connected number and the approved, unedited message", async () => {
  await expect(resolveOwnNumberAlert("tenant_1", "LOGIN_ALERT")).resolves.toMatchObject({ ready: true });
  expect(mocks.templates).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: "tenant_1" }) }));
  for (const rows of [[], [row("DRAFT")], [row("SUBMITTED")], [row("REJECTED")], [row("APPROVED", "Changed {{1}}")]]) {
    mocks.templates.mockResolvedValue(rows);
    await expect(resolveOwnNumberAlert("tenant_1", "LOGIN_ALERT")).resolves.toMatchObject({ ready: false });
  }
  mocks.tenant.mockResolvedValue({ wabaPhoneNumber: null, wabaAccessToken: null });
  await expect(resolveOwnNumberAlert("tenant_1", "LOGIN_ALERT")).resolves.toMatchObject({ ready: false, reason: expect.stringContaining("connect") });
});

it("gives every message example values for each variable, and never ends on a variable", () => {
  for (const { bodyText, samples } of Object.values(T)) {
    expect(new Set(bodyText.match(/\{\{\d+\}\}/g)).size).toBe(samples.length);
    expect(bodyText).not.toMatch(/(^\{\{|\}\}\W*$)/);
  }
});

it("sends through the normal checks", async () => {
  await expect(sendOwnNumberAlert(alert)).resolves.toBe("wamid.1");
  expect(mocks.afford).toHaveBeenCalledBefore(mocks.send);
  expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({ to: "919876543210", metaBillingDirect: true }));
  expect(mocks.debit).toHaveBeenCalledWith("tenant_1", "wamid.1", expect.objectContaining({ metaBillingDirect: true }));
});

it("never messages an opted-out number", async () => {
  mocks.contact.mockResolvedValue({ optedOut: true });
  await expect(sendOwnNumberAlert(alert)).rejects.toThrow("opted out");
  expect(mocks.send).not.toHaveBeenCalled();
});

it("still counts as sent when recording it fails afterwards", async () => {
  mocks.record.mockRejectedValue(new Error("redis"));
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  await expect(sendOwnNumberAlert(alert)).resolves.toBe("wamid.1");
});
