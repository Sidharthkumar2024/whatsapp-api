import { describe, expect, it, vi } from "vitest";
import type { Response } from "express";
import type { RequestWithAuth } from "./auth";
import {
  PlatformCapabilities,
  platformCapabilityForRequest,
  platformRoleCanAccessRequest,
  platformRoleHasCapability,
  requirePlatformRequestPolicy,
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

describe("shared-router platform request policy", () => {
  const variants = ["/api/v1/secret-vault/key/reveal", "/api/v1/secret-vault/key/REVEAL", "/API/V1/Secret-Vault/key/ReVeAl/", "/api/v1/secret-vault/key/reveal?reason=review", "/api/v1/secret-vault/key/REVEAL/?x=1"];
  it.each(variants)("keeps plaintext owner-only before broad OPS classification: %s", path => {
    expect(platformCapabilityForRequest("post", path)).toBeNull();
    for (const role of ["OPERATIONS", "FINANCE", "SUPPORT", "AUDITOR", "UNKNOWN"]) expect(platformRoleCanAccessRequest(role, "POST", path)).toBe(false);
    for (const role of ["OWNER", null, undefined]) expect(platformRoleCanAccessRequest(role, "POST", path)).toBe(true);
  });
  it.each(["GET", "HEAD", "OPTIONS"])("retains redacted %s reads and denies unknown operator roles", method => {
    for (const path of ["/api/v1/ai-providers", "/api/v1/secret-vault", "/api/v1/domains"]) {
      for (const role of ["OWNER", "OPERATIONS", "FINANCE", "SUPPORT", "AUDITOR"]) expect(platformRoleCanAccessRequest(role, method, path)).toBe(true);
      expect(platformRoleCanAccessRequest("UNKNOWN", method, path)).toBe(false);
    }
  });
  it.each(["POST", "PUT", "PATCH", "DELETE"])("reuses OPS for ordinary shared-router %s mutations", method => {
    for (const path of ["/api/v1/ai-providers/one/test", "/api/v1/secret-vault/one/rotate", "/api/v1/domains/one/check"]) {
      expect(platformRoleCanAccessRequest("OPERATIONS", method, path)).toBe(true);
      for (const role of ["FINANCE", "SUPPORT", "AUDITOR"]) expect(platformRoleCanAccessRequest(role, method, path)).toBe(false);
    }
  });
  it("requires an authenticated actor and applies the policy using the canonical router prefix", () => {
    const response = {} as Response;
    for (const actor of [{}, { userId: "operator" }, { userRole: "SUPER_ADMIN" }]) {
      const next = vi.fn(); requirePlatformRequestPolicy({ ...actor, method: "GET", baseUrl: "/api/v1/ai-providers", path: "/" } as RequestWithAuth, response, next);
      expect(next).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ statusCode: 401 }));
    }
    const next = vi.fn(); requirePlatformRequestPolicy({ userId: "operator", userRole: "SUPER_ADMIN", platformRole: "OPERATIONS", method: "POST", baseUrl: "/api/v1/secret-vault", path: "/key/REVEAL/" } as RequestWithAuth, response, next);
    expect(next).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ statusCode: 403 }));
  });
  it.each(["BUSINESS_ADMIN", "WHITE_LABEL_ADMIN", "TEAM_LEAD", "AGENT"])("passes %s to its existing permission/ownership guards without changing its scope", role => {
    const request = { userId: "member", userRole: role, tenantId: "own", platformRole: "AUDITOR", method: "POST", baseUrl: "/api/v1/secret-vault", path: "/key/reveal" } as RequestWithAuth;
    const before = { ...request }; const next = vi.fn(); requirePlatformRequestPolicy(request, {} as Response, next);
    expect(next).toHaveBeenCalledExactlyOnceWith(); expect(request).toEqual(before);
  });
});
