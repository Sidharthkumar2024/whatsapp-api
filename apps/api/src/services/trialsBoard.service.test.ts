import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ tenants: vi.fn(), charges: vi.fn(), audits: vi.fn() }));
vi.mock("@nexaflow/db", () => ({
  prisma: { tenant: { findMany: m.tenants }, partnerAccountCharge: { findMany: m.charges }, auditLog: { findMany: m.audits } },
}));

import { getTrialsBoard, summarize, trialState } from "./trialsBoard.service";

const now = new Date("2026-11-12T00:00:00Z");
const days = (n: number) => new Date(now.getTime() + n * 86_400_000);
const trial = (end: Date, status = "ACTIVE") => ({ status, isTrial: true, trialEndsAt: end });

describe("trialState", () => {
  it("tells running, ending, activated and lapsed trials apart", () => {
    expect(trialState(trial(days(5)), false, now)).toBe("in_trial");
    expect(trialState(trial(days(1)), false, now)).toBe("ending_soon");
    expect(trialState(trial(days(-1), "EXPIRED"), false, now)).toBe("lapsed");
    expect(trialState(trial(days(-1)), false, now)).toBe("lapsed"); // job hasn't expired it yet
    expect(trialState({ status: "ACTIVE", isTrial: false, trialEndsAt: null }, true, now)).toBe("activated");
  });

  it("ignores accounts that never had a trial", () => {
    expect(trialState({ status: "ACTIVE", isTrial: false, trialEndsAt: null }, false, now)).toBeNull();
    expect(trialState(null, false, now)).toBeNull();
  });
});

describe("summarize", () => {
  it("counts each state and the share of finished trials that converted", () => {
    expect(summarize([{ state: "activated" }, { state: "activated" }, { state: "lapsed" }, { state: "in_trial" }]))
      .toEqual({ inTrial: 1, endingSoon: 0, activated: 2, lapsed: 1, conversionPercent: 67 });
    expect(summarize([{ state: "in_trial" }]).conversionPercent).toBeNull();
  });
});

describe("getTrialsBoard", () => {
  beforeEach(() => vi.clearAllMocks());

  it("lists partner customers only, marks domain sign-ups, and batches lookups", async () => {
    m.tenants.mockResolvedValue([
      { id: "c1", name: "Signed up", createdAt: days(-1), parentTenant: { id: "p1", name: "Acme" },
        subscriptions: [{ ...trial(days(2)), plan: { displayName: "Pro" } }], users: [{ email: "a@x.test", status: "PENDING_EMAIL_VERIFICATION" }] },
      { id: "c2", name: "Converted", createdAt: days(-9), parentTenant: { id: "p1", name: "Acme" },
        subscriptions: [{ status: "ACTIVE", isTrial: false, trialEndsAt: null, plan: { displayName: "Pro" } }], users: [{ email: "b@x.test", status: "ACTIVE" }] },
      { id: "c3", name: "Never a trial", createdAt: days(-3), parentTenant: { id: "p1", name: "Acme" },
        subscriptions: [{ status: "ACTIVE", isTrial: false, trialEndsAt: null, plan: null }], users: [] },
    ]);
    m.charges.mockResolvedValue([{ customerTenantId: "c2", createdAt: days(-5) }]);
    m.audits.mockResolvedValue([{ tenantId: "c1" }]);

    const board = await getTrialsBoard({ days: 30 }, now);
    expect(m.tenants.mock.calls[0][0].where).toMatchObject({ type: "BUSINESS", parentTenantId: { not: null } });
    expect(board.rows.map((r) => [r.customerId, r.state, r.source, r.daysLeft])).toEqual([
      ["c1", "ending_soon", "domain_signup", 2],
      ["c2", "activated", "added_by_partner", null],
    ]);
    expect(board.rows[0].ownerVerified).toBe(false);
    expect(board.summary).toMatchObject({ inTrial: 0, endingSoon: 1, activated: 1, conversionPercent: 100 });
  });
});
