import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ findFirst: vi.fn(), update: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { tenant: { findFirst: m.findFirst, update: m.update } }, Prisma: {}, SubscriptionStatus: { ACTIVE: "ACTIVE" } }));
vi.mock("./wallet.service", () => ({ applyWalletEntryInTransaction: vi.fn() }));
vi.mock("./email.service", () => ({ sendEmail: vi.fn() }));

import { attentionReasons, restartDomainCountdown } from "./partnerHealth.service";

const now = new Date("2026-11-12T00:00:00Z");
const days = (n: number) => new Date(now.getTime() + n * 86_400_000);
const healthy = {
  id: "p1", name: "Acme", status: "ACTIVE", createdAt: now,
  tier: { id: "t", name: "Free white-label", feePaise: 0, maxTrials: 10, requiresLivePaidCustomer: true },
  fee: { feePaise: 0, paidUntil: null, dueBy: null, overdue: false },
  livePaidCustomers: 2, openTrials: 1,
  domain: { liveDomains: 1, asleep: false, asleepSince: null, sleepsAt: null },
  smtp: { state: "none" as const, failing: false, lastError: null },
  walletBalancePaise: 50_000, referredCustomers: 0,
};

beforeEach(() => vi.clearAllMocks());

describe("attentionReasons", () => {
  it("is empty for a healthy partner", () => {
    expect(attentionReasons(healthy, now)).toEqual([]);
  });

  it("flags each problem, most urgent first", () => {
    expect(attentionReasons({
      ...healthy, status: "SUSPENDED",
      domain: { ...healthy.domain, asleep: true, asleepSince: days(-2) },
      fee: { ...healthy.fee, feePaise: 100, overdue: true },
      smtp: { state: "on", failing: true, lastError: "535" },
      openTrials: 10, walletBalancePaise: 0,
    }, now)).toEqual([
      "Partner is suspended", "Custom domain is asleep", "Tier fee overdue", "Their email server is failing",
      "All trial slots in use", "Partner wallet is empty",
    ]);
  });

  it("warns only when the domain sleeps within 14 days", () => {
    expect(attentionReasons({ ...healthy, domain: { ...healthy.domain, sleepsAt: days(10) } }, now)).toEqual(["Domain sleeps in 10 days"]);
    expect(attentionReasons({ ...healthy, domain: { ...healthy.domain, sleepsAt: days(30) } }, now)).toEqual([]);
  });

  it("ignores an empty wallet when the partner has no customers yet", () => {
    expect(attentionReasons({ ...healthy, livePaidCustomers: 0, openTrials: 0, walletBalancePaise: 0 }, now)).toEqual([]);
  });
});

describe("restartDomainCountdown", () => {
  it("wakes the domain and starts a fresh 60-day countdown", async () => {
    m.findFirst.mockResolvedValue({ id: "p1", noLivePaidSince: days(-70), domainAsleepSince: days(-10) });
    const r = await restartDomainCountdown("p1", now);
    expect(m.update).toHaveBeenCalledWith({ where: { id: "p1" }, data: { noLivePaidSince: now, domainSleepWarnedAt: null, domainAsleepSince: null } });
    expect(r.sleepsAt).toEqual(days(60));
  });

  it("only works on partners", async () => {
    m.findFirst.mockResolvedValue(null);
    await expect(restartDomainCountdown("c1", now)).rejects.toMatchObject({ statusCode: 404 });
    expect(m.findFirst.mock.calls[0][0].where).toEqual({ id: "c1", type: "WHITE_LABEL" });
  });
});
