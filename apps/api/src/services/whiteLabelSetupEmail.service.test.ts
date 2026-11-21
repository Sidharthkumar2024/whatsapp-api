import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  domain: vi.fn(), savedDomains: vi.fn(), owner: vi.fn(), add: vi.fn(), getJob: vi.fn(), send: vi.fn(),
}));
vi.mock("@nexaflow/db", () => ({ prisma: { domain: { findFirst: mocks.domain, findMany: mocks.savedDomains }, user: { findFirst: mocks.owner } } }));
vi.mock("../lib/queue", () => ({
  getDomainHealthQueue: () => ({ add: mocks.add, getJob: mocks.getJob }),
  makeBullJobId: (...parts: string[]) => parts.join("-"),
}));
vi.mock("../lib/webOrigins", () => ({ workspaceWebOrigin: () => "https://portal.example.test" }));
vi.mock("./domain.service", () => ({
  paidWhiteLabelSetupAvailable: () => true,
  getDomainRecordInstructions: (row: { cnameHost: string; cnameValue: string; txtHost: string; txtValue: string }) => [
    { type: "CNAME", host: row.cnameHost, value: row.cnameValue },
    { type: "TXT", host: row.txtHost, value: row.txtValue },
  ],
}));
vi.mock("./email.service", () => ({ sendEmail: mocks.send }));

import { deliverWhiteLabelSetupEmail, requestSavedWhiteLabelSetupEmails, requestWhiteLabelSetupEmail, whiteLabelSetupEmailStatus } from "./whiteLabelSetupEmail.service";

const input = { tenantId: "partner-a", domainId: "domain-a", ownerId: "owner-a" };
const id = "white-label-setup-email-partner-a-domain-a-owner-a";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.owner.mockResolvedValue({ email: "owner@example.test" });
  mocks.domain.mockResolvedValue({
    domain: "app.example.test", cnameHost: "app.example.test", cnameValue: "portal.example.test",
    txtHost: "_verify.app.example.test", txtValue: "verification-value",
  });
});

describe("White-label setup email", () => {
  it("queues a scoped owner delivery once and reveals no address or DNS data in the job", async () => {
    expect(await requestWhiteLabelSetupEmail(input)).toBe("QUEUED");
    expect(mocks.domain).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({
      id: input.domainId, tenantId: input.tenantId, portalType: "CUSTOMER",
      tenant: expect.objectContaining({ partnerTierPaidUntil: { gt: expect.any(Date) } }),
    }) }));
    expect(mocks.owner).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({
      id: input.ownerId, tenantId: input.tenantId, role: "WHITE_LABEL_ADMIN", emailVerified: { not: null },
    }) }));
    expect(mocks.add).toHaveBeenCalledWith("partner-setup-email", { kind: "setup-email", ...input }, expect.objectContaining({ jobId: id }));
    mocks.getJob.mockResolvedValue({ getState: vi.fn().mockResolvedValue("completed") });
    expect(await requestWhiteLabelSetupEmail(input, true)).toBe("SENT");
    expect(await whiteLabelSetupEmailStatus(input)).toBe("SENT");
    expect(mocks.add).toHaveBeenCalledTimes(1);
  });

  it("rejects ineligible deliveries before queueing or sending", async () => {
    mocks.owner.mockResolvedValue(null);
    expect(await requestWhiteLabelSetupEmail(input)).toBeNull();
    await expect(deliverWhiteLabelSetupEmail(input)).rejects.toThrow("verified owner or paid white-label term");
    expect(mocks.add).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("queues prepared domains after a separate tier payment, using the verified partner owner", async () => {
    mocks.savedDomains.mockResolvedValue([{ id: input.domainId }]);
    mocks.owner.mockResolvedValue({ id: input.ownerId, email: "owner@example.test" });

    await requestSavedWhiteLabelSetupEmails(input.tenantId);

    expect(mocks.savedDomains).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({
      tenantId: input.tenantId, portalType: "CUSTOMER",
      tenant: expect.objectContaining({ partnerTierPaidUntil: { gt: expect.any(Date) } }),
    }) }));
    expect(mocks.add).toHaveBeenCalledWith("partner-setup-email", { kind: "setup-email", ...input }, expect.objectContaining({ jobId: id }));
  });

  it("retries a failed delivery without creating a new checkout or a second job", async () => {
    const retry = vi.fn().mockResolvedValue(undefined);
    mocks.getJob.mockResolvedValue({ getState: vi.fn().mockResolvedValue("failed"), retry });
    expect(await requestWhiteLabelSetupEmail(input)).toBe("FAILED");
    expect(retry).not.toHaveBeenCalled();
    expect(await requestWhiteLabelSetupEmail(input, true)).toBe("QUEUED");
    expect(retry).toHaveBeenCalledOnce();
    expect(mocks.add).not.toHaveBeenCalled();
  });

  it("uses platform mail, includes exact records, and sanitizes delivery errors", async () => {
    await deliverWhiteLabelSetupEmail(input);
    expect(mocks.send).toHaveBeenCalledWith({
      to: "owner@example.test", subject: "DNS instructions for your white-label portal",
      text: expect.stringContaining("CNAME app.example.test → portal.example.test"),
      requireDelivery: true, idempotencyKey: id,
    });
    mocks.send.mockRejectedValue(new Error("private provider failure"));
    await expect(deliverWhiteLabelSetupEmail(input)).rejects.toThrow("Could not deliver the white-label setup email");
  });
});
