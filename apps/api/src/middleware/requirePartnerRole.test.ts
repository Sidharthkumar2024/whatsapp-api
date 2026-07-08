import { describe, expect, it, vi } from "vitest";
import { UserRole } from "@nexaflow/shared";
import { requirePartnerRole } from "./rbac";
import type { RequestWithAuth } from "./auth";

function run(
  req: Partial<RequestWithAuth>,
  allowed: string[],
): { status?: number; passed: boolean } {
  const mw = requirePartnerRole(...allowed);
  let passed = false;
  let status: number | undefined;
  const next = vi.fn((err?: unknown) => {
    if (err) status = (err as { statusCode?: number }).statusCode;
    else passed = true;
  });
  mw(req as RequestWithAuth, {} as never, next as never);
  return { status, passed };
}

describe("requirePartnerRole", () => {
  it("401s when unauthenticated", () => {
    expect(run({}, ["OWNER"]).status).toBe(401);
  });

  it("lets a matching partner sub-role through", () => {
    const r = run(
      { userId: "u1", userRole: UserRole.WHITE_LABEL_ADMIN, partnerRole: "OWNER" },
      ["OWNER"],
    );
    expect(r.passed).toBe(true);
  });

  it("403s a partner sub-role not in the allow-list", () => {
    const r = run(
      { userId: "u1", userRole: UserRole.WHITE_LABEL_ADMIN, partnerRole: "STAFF" },
      ["OWNER"],
    );
    expect(r.passed).toBe(false);
    expect(r.status).toBe(403);
  });

  it("treats a null partnerRole on a WHITE_LABEL_ADMIN as OWNER (back-compat)", () => {
    const r = run(
      { userId: "u1", userRole: UserRole.WHITE_LABEL_ADMIN, partnerRole: null },
      ["OWNER"],
    );
    expect(r.passed).toBe(true);
  });

  it("lets non-partner platform roles (SUPER_ADMIN) pass through", () => {
    const r = run(
      { userId: "u1", userRole: UserRole.SUPER_ADMIN, partnerRole: null },
      ["OWNER"],
    );
    expect(r.passed).toBe(true);
  });

  it("allows ADMIN when ADMIN is in the list, denies STAFF", () => {
    expect(
      run(
        { userId: "u1", userRole: UserRole.WHITE_LABEL_ADMIN, partnerRole: "ADMIN" },
        ["OWNER", "ADMIN"],
      ).passed,
    ).toBe(true);
    expect(
      run(
        { userId: "u1", userRole: UserRole.WHITE_LABEL_ADMIN, partnerRole: "STAFF" },
        ["OWNER", "ADMIN"],
      ).status,
    ).toBe(403);
  });
});
