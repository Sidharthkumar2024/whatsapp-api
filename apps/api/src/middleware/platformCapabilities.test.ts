import { describe, expect, it } from "vitest";
import {
  PlatformCapabilities,
  platformCapabilityForRequest,
  platformRoleCanAccessRequest,
  platformRoleHasCapability,
} from "./rbac";

describe("platform operator capability matrix", () => {
  it("treats legacy null roles as owners", () => {
    for (const capability of Object.values(PlatformCapabilities)) {
      expect(platformRoleHasCapability(null, capability)).toBe(true);
    }
  });

  it("keeps every operator read-capable but auditors mutation-free", () => {
    for (const role of ["OPERATIONS", "FINANCE", "SUPPORT", "AUDITOR"]) {
      expect(platformRoleCanAccessRequest(role, "GET", "/api/v1/admin/payments"))
        .toBe(true);
    }
    expect(
      platformRoleCanAccessRequest(
        "AUDITOR",
        "PATCH",
        "/api/v1/admin/payments/order_1",
      ),
    ).toBe(false);
  });

  it("separates finance, support, operations and staff mutations", () => {
    expect(
      platformRoleCanAccessRequest(
        "FINANCE",
        "POST",
        "/api/v1/admin/recharge-requests/request_1/approve",
      ),
    ).toBe(true);
    expect(
      platformRoleCanAccessRequest(
        "SUPPORT",
        "PATCH",
        "/api/v1/admin/support-tickets/ticket_1",
      ),
    ).toBe(true);
    expect(
      platformRoleCanAccessRequest(
        "OPERATIONS",
        "POST",
        "/api/v1/admin/provider-routes/route_1/test",
      ),
    ).toBe(true);
    expect(
      platformRoleCanAccessRequest(
        "FINANCE",
        "PATCH",
        "/api/v1/platform-staff/staff_1",
      ),
    ).toBe(false);
    expect(
      platformRoleCanAccessRequest(
        "SUPPORT",
        "POST",
        "/api/v1/admin/recharge-requests/request_1/approve",
      ),
    ).toBe(false);
  });

  it("defaults unknown mutations to owner-only", () => {
    expect(platformCapabilityForRequest("DELETE", "/api/v1/admin/new-sensitive-tool"))
      .toBeNull();
    expect(
      platformRoleCanAccessRequest(
        "OPERATIONS",
        "DELETE",
        "/api/v1/admin/new-sensitive-tool",
      ),
    ).toBe(false);
    expect(
      platformRoleCanAccessRequest(
        "OWNER",
        "DELETE",
        "/api/v1/admin/new-sensitive-tool",
      ),
    ).toBe(true);
  });

  it("allows the matching role to manage partner health actions", () => {
    const feePath = "/api/v1/admin/partner-tiers/partners/partner_1/tier-fee";
    const domainPath = "/api/v1/admin/partner-health/partner_1/domain-countdown";
    expect(platformRoleCanAccessRequest("FINANCE", "PUT", feePath)).toBe(true);
    expect(platformRoleCanAccessRequest("OPERATIONS", "POST", domainPath)).toBe(true);
    expect(platformRoleCanAccessRequest("OPERATIONS", "PUT", feePath)).toBe(false);
    expect(platformRoleCanAccessRequest("FINANCE", "POST", domainPath)).toBe(false);
    expect(platformRoleCanAccessRequest("SUPPORT", "POST", domainPath)).toBe(false);
    expect(platformRoleCanAccessRequest("AUDITOR", "PUT", feePath)).toBe(false);
    expect(platformRoleCanAccessRequest("OPERATIONS", "POST", "/api/v1/admin/queues/campaign-dispatch/retry-failed")).toBe(false);
  });
});
