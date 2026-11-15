import { describe, expect, it, vi } from "vitest";
import { UserRole } from "@nexaflow/shared";
import {
  PartnerCapabilities,
  partnerRoleHasCapability,
  requirePartnerCapability,
} from "./rbac";

describe("partner capability matrix", () => {
  it("gives OWNER every capability and preserves legacy null as OWNER", () => {
    for (const capability of Object.values(PartnerCapabilities)) {
      expect(partnerRoleHasCapability("OWNER", capability)).toBe(true);
      expect(partnerRoleHasCapability(null, capability)).toBe(true);
    }
  });

  it("limits ADMIN to portfolio, support and own profile", () => {
    expect(
      partnerRoleHasCapability("ADMIN", PartnerCapabilities.PORTFOLIO_MANAGE),
    ).toBe(true);
    expect(
      partnerRoleHasCapability("ADMIN", PartnerCapabilities.SUPPORT_MANAGE),
    ).toBe(true);
    expect(
      partnerRoleHasCapability("ADMIN", PartnerCapabilities.FINANCE_MANAGE),
    ).toBe(false);
    expect(
      partnerRoleHasCapability("ADMIN", PartnerCapabilities.BRANDING_MANAGE),
    ).toBe(false);
  });

  it("limits STAFF to tickets and its own profile", () => {
    expect(
      partnerRoleHasCapability("STAFF", PartnerCapabilities.SUPPORT_MANAGE),
    ).toBe(true);
    expect(
      partnerRoleHasCapability("STAFF", PartnerCapabilities.PROFILE_SELF),
    ).toBe(true);
    expect(
      partnerRoleHasCapability("STAFF", PartnerCapabilities.PORTFOLIO_MANAGE),
    ).toBe(false);
  });

  it("middleware rejects a partner member without the capability", () => {
    const next = vi.fn();
    requirePartnerCapability(PartnerCapabilities.FINANCE_MANAGE)(
      {
        userId: "u1",
        userRole: UserRole.WHITE_LABEL_ADMIN,
        partnerRole: "ADMIN",
      } as never,
      {} as never,
      next,
    );
    expect(next).toHaveBeenCalledWith(
      expect.objectContaining({ statusCode: 403 }),
    );
  });

  it("does not replace the separate SuperAdmin permission boundary", () => {
    const next = vi.fn();
    requirePartnerCapability(PartnerCapabilities.FINANCE_MANAGE)(
      { userId: "root", userRole: UserRole.SUPER_ADMIN } as never,
      {} as never,
      next,
    );
    expect(next).toHaveBeenCalledWith();
  });
});
