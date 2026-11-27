import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Response } from "express";
import type { RequestWithAuth } from "./auth";
import { UserRole } from "@nexaflow/shared";
const mocks = vi.hoisted(() => ({ find: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { tenant: { findFirst: mocks.find } } }));
import { requirePartnerFirstTermPaid } from "./partnerFirstTerm";

beforeEach(() => vi.resetAllMocks());
const request = (userRole: string = UserRole.WHITE_LABEL_ADMIN) => ({ userRole, tenantId: "partner-a" }) as RequestWithAuth;
const response = {} as Response;

describe("self-service partner first-term gate", () => {
  it("rejects an unpaid owner and reads only the authenticated partner tenant", async () => {
    mocks.find.mockResolvedValue({ partnerFirstTermPaymentRequired: true, partnerTierPaidUntil: null });
    const next = vi.fn();
    await requirePartnerFirstTermPaid(request(), response, next);
    expect(mocks.find).toHaveBeenCalledWith({ where: { id: "partner-a", type: "WHITE_LABEL" }, select: {
      partnerFirstTermPaymentRequired: true, partnerTierPaidUntil: true,
    } });
    expect(next).toHaveBeenCalledOnce();
    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 403 });
  });

  it.each([
    { partnerFirstTermPaymentRequired: false, partnerTierPaidUntil: null },
    { partnerFirstTermPaymentRequired: true, partnerTierPaidUntil: new Date("2027-01-01") },
  ])("keeps free and legacy partners or an already paid first term accessible", async partner => {
    mocks.find.mockResolvedValue(partner);
    const next = vi.fn();
    await requirePartnerFirstTermPaid(request(), response, next);
    expect(next).toHaveBeenCalledWith();
  });

  it("retains platform administrator access without querying a partner", async () => {
    const next = vi.fn();
    await requirePartnerFirstTermPaid(request(UserRole.SUPER_ADMIN), response, next);
    expect(mocks.find).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith();
  });

  it("forwards a failed payment-state check without allowing the protected handler", async () => {
    const failure = new Error("database unavailable");
    mocks.find.mockRejectedValue(failure);
    const next = vi.fn();
    await requirePartnerFirstTermPaid(request(), response, next);
    expect(next).toHaveBeenCalledExactlyOnceWith(failure);
  });
});
