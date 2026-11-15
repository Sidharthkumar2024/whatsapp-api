import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  routeFindMany: vi.fn(),
  routeFindUnique: vi.fn(),
  routeUpdate: vi.fn(),
  incidentFindUnique: vi.fn(),
  incidentFindMany: vi.fn(),
  incidentUpsert: vi.fn(),
  incidentUpdate: vi.fn(),
  incidentUpdateMany: vi.fn(),
  transaction: vi.fn(),
  getSnapshot: vi.fn(),
  resetCircuitCache: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    providerRoute: {
      findMany: mocks.routeFindMany,
      findUnique: mocks.routeFindUnique,
      update: mocks.routeUpdate,
    },
    providerIncident: {
      findUnique: mocks.incidentFindUnique,
      findMany: mocks.incidentFindMany,
      upsert: mocks.incidentUpsert,
      update: mocks.incidentUpdate,
      updateMany: mocks.incidentUpdateMany,
    },
    $transaction: mocks.transaction,
  },
  Prisma: {},
  ProviderIncidentSeverity: { WARNING: "WARNING", CRITICAL: "CRITICAL" },
  ProviderIncidentStatus: {
    OPEN: "OPEN",
    ACKNOWLEDGED: "ACKNOWLEDGED",
    RECOVERING: "RECOVERING",
    RESOLVED: "RESOLVED",
  },
  ProviderRecoveryAction: {
    RECHECK: "RECHECK",
    PROMOTE_FALLBACK: "PROMOTE_FALLBACK",
    DISABLE_ROUTE: "DISABLE_ROUTE",
    MANUAL_RESOLVE: "MANUAL_RESOLVE",
    AUTO_RECOVERY: "AUTO_RECOVERY",
  },
  WhatsAppProviderKey: {
    META: "META",
    GUPSHUP: "GUPSHUP",
  },
}));

vi.mock("./providerCircuit.service", () => ({
  getProviderCircuitSnapshot: mocks.getSnapshot,
  resetCircuitCache: mocks.resetCircuitCache,
}));

import { ProviderRecoveryAction } from "@nexaflow/db";
import {
  acknowledgeProviderIncident,
  recoverProviderIncident,
  scanProviderIncidents,
} from "./providerIncident.service";

function incident(overrides: Record<string, unknown> = {}) {
  const now = new Date("2026-08-27T00:00:00.000Z");
  return {
    id: "incident_1",
    openKey: "route_1:META",
    tenantId: "tenant_1",
    routeId: "route_1",
    providerKey: "META",
    status: "OPEN",
    severity: "WARNING",
    summary: "META circuit open",
    snapshot: {},
    acknowledgedAt: null,
    acknowledgedById: null,
    acknowledgment: null,
    recoveryAction: null,
    recoveryNote: null,
    lastObservedAt: now,
    resolvedAt: null,
    createdAt: now,
    updatedAt: now,
    tenant: { id: "tenant_1", name: "Acme" },
    route: {
      id: "route_1",
      phoneNumberId: null,
      providerKey: "META",
      fallbackProviderKey: "GUPSHUP",
      isActive: true,
    },
    ...overrides,
  };
}

const openSnapshot = {
  state: "open",
  totalSamples: 20,
  successCount: 5,
  failureCount: 15,
  failureRate: 0.75,
  windowMinutes: 15,
  minSamples: 10,
  failureThreshold: 0.5,
  evaluatedAt: "2026-08-27T00:00:00.000Z",
  telemetryAvailable: true,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.routeFindMany.mockResolvedValue([
    { id: "route_1", tenantId: "tenant_1", providerKey: "META" },
  ]);
  mocks.incidentFindMany.mockResolvedValue([]);
  mocks.incidentUpdateMany.mockResolvedValue({ count: 0 });
  // Support BOTH forms: the array-form $transaction([...]) (DISABLE_ROUTE) and
  // the interactive $transaction(async tx => ...) (PROMOTE_FALLBACK claim).
  mocks.transaction.mockImplementation((arg: unknown) =>
    typeof arg === "function"
      ? (arg as (tx: unknown) => unknown)({
          providerIncident: {
            updateMany: mocks.incidentUpdateMany,
            update: mocks.incidentUpdate,
          },
          providerRoute: { update: mocks.routeUpdate },
        })
      : Promise.resolve([]),
  );
});

describe("scanProviderIncidents", () => {
  it("opens one persisted critical incident from a tripped circuit", async () => {
    mocks.getSnapshot.mockResolvedValue(openSnapshot);
    mocks.incidentFindUnique.mockResolvedValue(null);
    mocks.incidentUpsert.mockResolvedValue(incident({ severity: "CRITICAL" }));
    mocks.incidentFindMany.mockResolvedValue([incident({ severity: "CRITICAL" })]);

    const result = await scanProviderIncidents({ now: Date.parse(openSnapshot.evaluatedAt) });
    expect(result).toMatchObject({ checked: 1, opened: 1, resolved: 0 });
    expect(mocks.incidentUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { openKey: "route_1:META" },
        create: expect.objectContaining({ status: "OPEN", severity: "CRITICAL" }),
      }),
    );
  });

  it("auto-resolves an active incident when the circuit closes", async () => {
    mocks.getSnapshot.mockResolvedValue({ ...openSnapshot, state: "closed", failureRate: 0.1 });
    mocks.incidentUpdateMany.mockResolvedValue({ count: 1 });
    const result = await scanProviderIncidents();
    expect(result.resolved).toBe(1);
    expect(mocks.incidentUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          openKey: null,
          status: "RESOLVED",
          recoveryAction: "AUTO_RECOVERY",
        }),
      }),
    );
  });
});

describe("incident controls", () => {
  it("does not acknowledge a resolved incident", async () => {
    mocks.incidentFindUnique.mockResolvedValue(incident({ status: "RESOLVED" }));
    await expect(
      acknowledgeProviderIncident({ id: "incident_1", actorUserId: "owner", note: "Seen" }),
    ).rejects.toThrow(/resolved incidents/i);
  });

  it("promotes the configured fallback and resolves the incident atomically", async () => {
    mocks.incidentFindUnique
      .mockResolvedValueOnce(incident())
      .mockResolvedValueOnce(
        incident({
          status: "RESOLVED",
          openKey: null,
          recoveryAction: "PROMOTE_FALLBACK",
          resolvedAt: new Date("2026-08-27T00:01:00.000Z"),
        }),
      );
    mocks.routeFindUnique.mockResolvedValue({
      id: "route_1",
      providerKey: "META",
      config: "encrypted-meta",
      fallbackProviderKey: "GUPSHUP",
      fallbackConfig: "encrypted-gupshup",
    });
    mocks.routeUpdate.mockReturnValue({ op: "route-update" });
    mocks.incidentUpdate.mockReturnValue({ op: "incident-update" });
    // The atomic incident claim succeeds (exactly one active row transitioned).
    mocks.incidentUpdateMany.mockResolvedValue({ count: 1 });

    const result = await recoverProviderIncident({
      id: "incident_1",
      actorUserId: "owner",
      action: ProviderRecoveryAction.PROMOTE_FALLBACK,
      note: "Promote healthy BSP",
    });

    expect(mocks.routeUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          providerKey: "GUPSHUP",
          fallbackProviderKey: "META",
        }),
      }),
    );
    expect(mocks.transaction).toHaveBeenCalledOnce();
    expect(mocks.resetCircuitCache).toHaveBeenCalledOnce();
    expect(result.status).toBe("RESOLVED");
  });

  it("does NOT swap the route when a concurrent promote already claimed the incident", async () => {
    mocks.incidentFindUnique.mockResolvedValue(incident());
    mocks.routeFindUnique.mockResolvedValue({
      id: "route_1",
      providerKey: "META",
      config: "encrypted-meta",
      fallbackProviderKey: "GUPSHUP",
      fallbackConfig: "encrypted-gupshup",
    });
    // The atomic claim finds no active row (a concurrent promote won the race).
    mocks.incidentUpdateMany.mockResolvedValue({ count: 0 });

    await expect(
      recoverProviderIncident({
        id: "incident_1",
        actorUserId: "owner",
        action: ProviderRecoveryAction.PROMOTE_FALLBACK,
        note: "Second click",
      }),
    ).rejects.toThrow(/no longer active/i);
    // Critical: the route must NOT be swapped a second time.
    expect(mocks.routeUpdate).not.toHaveBeenCalled();
  });
});
