import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.JWT_SECRET ??= "test-jwt-secret-at-least-32-characters-long";
  process.env.JWT_REFRESH_SECRET ??= "test-refresh-secret-at-least-32-characters";
});
import { partnerPausedReadOnly } from "./auth";

const req = (method: string, originalUrl = "/api/v1/contacts", actorRole?: string) =>
  ({ method, originalUrl, actorRole }) as Parameters<typeof partnerPausedReadOnly>[1];

describe("partnerPausedReadOnly", () => {
  it("never blocks a direct customer or one whose partner is active", () => {
    expect(partnerPausedReadOnly({}, req("POST"))).toBe(false);
    expect(partnerPausedReadOnly({ parentTenantStatus: null }, req("POST"))).toBe(false);
    expect(partnerPausedReadOnly({ parentTenantStatus: "ACTIVE" }, req("DELETE"))).toBe(false);
  });

  it("blocks changes but keeps reads when the partner is paused", () => {
    const paused = { parentTenantStatus: "SUSPENDED" };
    for (const m of ["GET", "HEAD", "OPTIONS"]) expect(partnerPausedReadOnly(paused, req(m))).toBe(false);
    for (const m of ["POST", "PUT", "PATCH", "DELETE"]) expect(partnerPausedReadOnly(paused, req(m))).toBe(true);
  });

  it("keeps sign-in/out open and lets a Super Admin work inside the account", () => {
    const paused = { parentTenantStatus: "SUSPENDED" };
    expect(partnerPausedReadOnly(paused, req("POST", "/api/v1/auth/logout"))).toBe(false);
    expect(partnerPausedReadOnly(paused, req("POST", "/api/v1/contacts", "SUPER_ADMIN"))).toBe(false);
  });
});
