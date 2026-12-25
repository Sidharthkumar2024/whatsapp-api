import { beforeEach, describe, expect, it, vi } from "vitest";
import { DomainHealthOutcome, PlatformActionSeverity } from "@nexaflow/db";
import { MANAGED_RESELLER_TOKEN_PREFIX } from "../lib/resellerManagedHost";
import { decideEscalation, explainDomainError, listPartnerDomainHealth, retryPendingCustomerDomainSetup, scanDomainHealth, startDomainHealthWorker, stopDomainHealthWorker } from "./domainHealth.service";

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(), findFirst: vi.fn(), updateMany: vi.fn(), checkDomain: vi.fn(), query: vi.fn(), prune: vi.fn(),
  queue: { removeJobScheduler: vi.fn(), upsertJobScheduler: vi.fn() }, worker: vi.fn(), close: vi.fn(),
}));

vi.mock("@nexaflow/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@nexaflow/db")>(),
  prisma: {
    $queryRaw: mocks.query,
    domain: { findMany: mocks.findMany, findFirst: mocks.findFirst, updateMany: mocks.updateMany },
    domainHealthSample: { deleteMany: mocks.prune },
  },
}));
vi.mock("./domain.service", () => ({ checkDomain: mocks.checkDomain }));
vi.mock("../lib/queue", () => ({
  getDomainHealthQueue: () => mocks.queue,
  getQueueConnection: () => ({}),
  QueueNames: { DOMAIN_HEALTH: "domain-health" },
  trackWorker: vi.fn(),
}));
vi.mock("bullmq", () => ({ Worker: function (...args: unknown[]) { mocks.worker(...args); return { on: vi.fn(), close: mocks.close }; } }));

describe("decideEscalation", () => {
  it("does not escalate when current sample is OK", () => {
    expect(
      decideEscalation({
        current: DomainHealthOutcome.OK,
        recent: [DomainHealthOutcome.OK, DomainHealthOutcome.DNS_DRIFT],
      }),
    ).toBeNull();
  });

  it("escalates SSL_FAILED immediately, no streak required", () => {
    expect(
      decideEscalation({
        current: DomainHealthOutcome.SSL_FAILED,
        recent: [DomainHealthOutcome.SSL_FAILED],
      }),
    ).toBe(PlatformActionSeverity.HIGH);
  });

  it("does NOT escalate a single DNS_DRIFT sample", () => {
    expect(
      decideEscalation({
        current: DomainHealthOutcome.DNS_DRIFT,
        recent: [DomainHealthOutcome.DNS_DRIFT, DomainHealthOutcome.OK],
      }),
    ).toBeNull();
  });

  it("does NOT escalate two consecutive non-OK samples", () => {
    expect(
      decideEscalation({
        current: DomainHealthOutcome.DNS_DRIFT,
        recent: [DomainHealthOutcome.DNS_DRIFT, DomainHealthOutcome.UNREACHABLE],
      }),
    ).toBeNull();
  });

  it("escalates three consecutive non-OK samples (DNS_DRIFT)", () => {
    expect(
      decideEscalation({
        current: DomainHealthOutcome.DNS_DRIFT,
        recent: [
          DomainHealthOutcome.DNS_DRIFT,
          DomainHealthOutcome.UNREACHABLE,
          DomainHealthOutcome.DNS_DRIFT,
        ],
      }),
    ).toBe(PlatformActionSeverity.HIGH);
  });

  it("breaks the streak on an OK in history", () => {
    expect(
      decideEscalation({
        current: DomainHealthOutcome.DNS_DRIFT,
        recent: [
          DomainHealthOutcome.DNS_DRIFT,
          DomainHealthOutcome.OK,
          DomainHealthOutcome.DNS_DRIFT,
          DomainHealthOutcome.DNS_DRIFT,
        ],
      }),
    ).toBeNull();
  });

  it("escalates four consecutive non-OK samples (still HIGH, not stacking)", () => {
    expect(
      decideEscalation({
        current: DomainHealthOutcome.UNREACHABLE,
        recent: [
          DomainHealthOutcome.UNREACHABLE,
          DomainHealthOutcome.UNREACHABLE,
          DomainHealthOutcome.UNREACHABLE,
          DomainHealthOutcome.UNREACHABLE,
        ],
      }),
    ).toBe(PlatformActionSeverity.HIGH);
  });

  it("escalates SSL_FAILED even if the prior streak was OK", () => {
    expect(
      decideEscalation({
        current: DomainHealthOutcome.SSL_FAILED,
        recent: [DomainHealthOutcome.SSL_FAILED, DomainHealthOutcome.OK, DomainHealthOutcome.OK],
      }),
    ).toBe(PlatformActionSeverity.HIGH);
  });
});

describe("pending customer domain setup", () => {
  const now = new Date("2026-11-13T12:00:00.000Z");
  const rows = ["ready", "already-claimed", "provider-error", "still-pending"].map((id) => ({ id, tenantId: "partner-1", updatedAt: now }));

  beforeEach(() => {
    vi.resetAllMocks();
    mocks.findMany.mockResolvedValue([]);
    mocks.queue.removeJobScheduler.mockResolvedValue(true);
  });

  it("scopes, orders and claims a bounded batch of oldest due partner portal domains", async () => {
    mocks.findMany.mockResolvedValue(rows);
    mocks.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 }).mockResolvedValue({ count: 1 });
    mocks.checkDomain.mockResolvedValueOnce({ status: "LIVE" }).mockRejectedValueOnce(new Error("temporary"))
      .mockResolvedValueOnce({ status: "SSL_PENDING" });
    await expect(retryPendingCustomerDomainSetup(now)).resolves.toEqual({ checked: 3, live: 1, failed: 1 });
    const query = mocks.findMany.mock.calls[0][0];
    expect(query).toMatchObject({
      take: 10,
      where: {
        portalType: "CUSTOMER",
        status: { in: ["PENDING_DNS", "DNS_FOUND", "TXT_VERIFIED", "SSL_PENDING"] },
        tenant: { status: "ACTIVE", OR: [
          { type: "WHITE_LABEL", domainAsleepSince: null },
          { type: "BUSINESS", parentTenant: { type: "WHITE_LABEL", status: "ACTIVE", domainAsleepSince: null } },
        ] },
        OR: [{ lastCheckedAt: null }, { lastCheckedAt: { lte: new Date("2026-11-13T11:55:00.000Z") } }],
      },
      orderBy: [{ lastCheckedAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }, { id: "asc" }],
    });
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: { ...query.where, ...rows[0] }, data: { lastCheckedAt: now },
    });
    expect(mocks.checkDomain.mock.calls.flat()).toEqual(["ready", "provider-error", "still-pending"]);
    expect(mocks.prune).not.toHaveBeenCalled();
  });

  it("leaves pending setup out of the health outage scan", async () => {
    await expect(scanDomainHealth()).resolves.toEqual({ scanned: 0, escalated: 0 });
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: {
      status: { in: ["LIVE", "SSL_ACTIVE"] }, tenant: { status: "ACTIVE", domainAsleepSince: null },
      NOT: { verificationToken: { startsWith: MANAGED_RESELLER_TOKEN_PREFIX } },
    } }));
    expect(mocks.checkDomain).not.toHaveBeenCalled();
  });

  it("scopes partner refresh, list and diagnostics to owned and managed domains", async () => {
    const scope = { OR: [{ tenantId: "partner-1" }, { partnerTenantId: "partner-1" }, { tenant: { parentTenantId: "partner-1" } }] };
    await expect(scanDomainHealth("partner-1")).resolves.toEqual({ scanned: 0, escalated: 0 });
    expect(mocks.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { ...scope, status: { in: ["LIVE", "SSL_ACTIVE"] }, tenant: { status: "ACTIVE", domainAsleepSince: null },
        NOT: { verificationToken: { startsWith: MANAGED_RESELLER_TOKEN_PREFIX } } },
    }));
    expect(mocks.prune).not.toHaveBeenCalled();

    await expect(listPartnerDomainHealth({ partnerTenantId: "partner-1" })).resolves.toEqual([]);
    expect(mocks.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: scope }));

    mocks.findFirst.mockResolvedValue(null);
    await expect(explainDomainError({ partnerTenantId: "partner-1", domainId: "foreign-domain" })).rejects.toThrow("Domain not found.");
    expect(mocks.findFirst).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { id: "foreign-domain", ...scope },
    }));
  });

  it("registers independent BullMQ retry and health schedules and dispatches setup jobs", async () => {
    try {
      await startDomainHealthWorker();
      expect(mocks.queue.upsertJobScheduler).toHaveBeenCalledWith("domain-health-scan", { every: 21_600_000 }, {
        name: "domain-health-scan", data: { kind: "scan" },
      });
      expect(mocks.queue.upsertJobScheduler).toHaveBeenCalledWith("domain-setup-retry", { every: 300_000 }, {
        name: "domain-setup-retry", data: { kind: "setup-retry" }, opts: { removeOnComplete: true, removeOnFail: true },
      });
      const process = mocks.worker.mock.calls[0][1];
      await expect(process({ data: { kind: "setup-retry" } })).resolves.toEqual({ checked: 0, live: 0, failed: 0,
        managedResellers: { checked: 0, live: 0, failed: 0 } });
      await expect(process({ data: { kind: "scan" } })).resolves.toEqual({ scanned: 0, escalated: 0 });
    } finally {
      stopDomainHealthWorker();
    }
  });
});
