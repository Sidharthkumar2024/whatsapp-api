import {
  prisma,
  Prisma,
  ProviderIncidentSeverity,
  ProviderIncidentStatus,
  ProviderRecoveryAction,
  WhatsAppProviderKey,
} from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import {
  getProviderCircuitSnapshot,
  resetCircuitCache,
  type ProviderCircuitSnapshot,
} from "./providerCircuit.service";

const ACTIVE_STATUSES: ProviderIncidentStatus[] = [
  ProviderIncidentStatus.OPEN,
  ProviderIncidentStatus.ACKNOWLEDGED,
  ProviderIncidentStatus.RECOVERING,
];

const incidentInclude = {
  tenant: { select: { id: true, name: true } },
  route: {
    select: {
      id: true,
      phoneNumberId: true,
      providerKey: true,
      fallbackProviderKey: true,
      isActive: true,
    },
  },
} satisfies Prisma.ProviderIncidentInclude;

type IncidentRow = Prisma.ProviderIncidentGetPayload<{
  include: typeof incidentInclude;
}>;

export interface ProviderIncidentPublic {
  id: string;
  tenantId: string;
  tenantName: string;
  routeId: string | null;
  providerKey: WhatsAppProviderKey;
  status: ProviderIncidentStatus;
  severity: ProviderIncidentSeverity;
  summary: string;
  snapshot: unknown;
  acknowledgment: string | null;
  acknowledgedAt: string | null;
  acknowledgedById: string | null;
  recoveryAction: ProviderRecoveryAction | null;
  recoveryNote: string | null;
  lastObservedAt: string;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
  route: {
    phoneNumberId: string | null;
    providerKey: WhatsAppProviderKey;
    fallbackProviderKey: WhatsAppProviderKey | null;
    isActive: boolean;
  } | null;
}

function toPublic(row: IncidentRow): ProviderIncidentPublic {
  return {
    id: row.id,
    tenantId: row.tenantId,
    tenantName: row.tenant.name,
    routeId: row.routeId,
    providerKey: row.providerKey,
    status: row.status,
    severity: row.severity,
    summary: row.summary,
    snapshot: row.snapshot,
    acknowledgment: row.acknowledgment,
    acknowledgedAt: row.acknowledgedAt?.toISOString() ?? null,
    acknowledgedById: row.acknowledgedById,
    recoveryAction: row.recoveryAction,
    recoveryNote: row.recoveryNote,
    lastObservedAt: row.lastObservedAt.toISOString(),
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    route: row.route
      ? {
          phoneNumberId: row.route.phoneNumberId,
          providerKey: row.route.providerKey,
          fallbackProviderKey: row.route.fallbackProviderKey,
          isActive: row.route.isActive,
        }
      : null,
  };
}

function severityForSnapshot(
  snapshot: ProviderCircuitSnapshot,
): ProviderIncidentSeverity {
  return snapshot.failureRate >= Math.max(0.75, snapshot.failureThreshold + 0.25)
    ? ProviderIncidentSeverity.CRITICAL
    : ProviderIncidentSeverity.WARNING;
}

function summaryForSnapshot(
  provider: WhatsAppProviderKey,
  snapshot: ProviderCircuitSnapshot,
): string {
  return `${provider} circuit open: ${snapshot.failureCount}/${snapshot.totalSamples} sends failed in ${snapshot.windowMinutes} minutes.`;
}

export async function scanProviderIncidents(args: {
  tenantId?: string;
  routeId?: string;
  now?: number;
} = {}): Promise<{
  checked: number;
  opened: number;
  resolved: number;
  incidents: ProviderIncidentPublic[];
}> {
  const nowMs = args.now ?? Date.now();
  const observedAt = new Date(nowMs);
  const routes = await prisma.providerRoute.findMany({
    where: {
      isActive: true,
      ...(args.tenantId ? { tenantId: args.tenantId } : {}),
      ...(args.routeId ? { id: args.routeId } : {}),
    },
    select: {
      id: true,
      tenantId: true,
      providerKey: true,
    },
    take: 500,
  });

  let opened = 0;
  let resolved = 0;
  const touchedIds: string[] = [];
  for (const route of routes) {
    const snapshot = await getProviderCircuitSnapshot(
      route.tenantId,
      route.providerKey,
      nowMs,
      true,
    );
    if (!snapshot.telemetryAvailable) continue;
    const openKey = `${route.id}:${route.providerKey}`;
    if (snapshot.state === "open") {
      const prior = await prisma.providerIncident.findUnique({
        where: { openKey },
        select: { id: true },
      });
      const incident = await prisma.providerIncident.upsert({
        where: { openKey },
        create: {
          openKey,
          tenantId: route.tenantId,
          routeId: route.id,
          providerKey: route.providerKey,
          status: ProviderIncidentStatus.OPEN,
          severity: severityForSnapshot(snapshot),
          summary: summaryForSnapshot(route.providerKey, snapshot),
          snapshot: snapshot as unknown as Prisma.InputJsonValue,
          lastObservedAt: observedAt,
        },
        update: {
          severity: severityForSnapshot(snapshot),
          summary: summaryForSnapshot(route.providerKey, snapshot),
          snapshot: snapshot as unknown as Prisma.InputJsonValue,
          lastObservedAt: observedAt,
        },
        include: incidentInclude,
      });
      if (!prior) opened += 1;
      touchedIds.push(incident.id);
      continue;
    }

    const result = await prisma.providerIncident.updateMany({
      where: { openKey, status: { in: ACTIVE_STATUSES } },
      data: {
        openKey: null,
        status: ProviderIncidentStatus.RESOLVED,
        recoveryAction: ProviderRecoveryAction.AUTO_RECOVERY,
        recoveryNote: "Circuit returned below the configured failure threshold.",
        snapshot: snapshot as unknown as Prisma.InputJsonValue,
        lastObservedAt: observedAt,
        resolvedAt: observedAt,
      },
    });
    resolved += result.count;
  }

  const incidents = touchedIds.length
    ? await prisma.providerIncident.findMany({
        where: { id: { in: touchedIds } },
        include: incidentInclude,
        orderBy: { createdAt: "desc" },
      })
    : [];
  return {
    checked: routes.length,
    opened,
    resolved,
    incidents: incidents.map(toPublic),
  };
}

export async function listProviderIncidents(args: {
  tenantId?: string;
  status?: ProviderIncidentStatus;
  limit?: number;
}): Promise<ProviderIncidentPublic[]> {
  const rows = await prisma.providerIncident.findMany({
    where: {
      ...(args.tenantId ? { tenantId: args.tenantId } : {}),
      ...(args.status ? { status: args.status } : {}),
    },
    include: incidentInclude,
    orderBy: [{ resolvedAt: "asc" }, { createdAt: "desc" }],
    take: Math.min(Math.max(args.limit ?? 100, 1), 250),
  });
  return rows.map(toPublic);
}

async function getIncident(id: string): Promise<IncidentRow> {
  const incident = await prisma.providerIncident.findUnique({
    where: { id },
    include: incidentInclude,
  });
  if (!incident) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Provider incident not found.");
  }
  return incident;
}

export async function acknowledgeProviderIncident(args: {
  id: string;
  actorUserId: string;
  note: string;
}): Promise<ProviderIncidentPublic> {
  const incident = await getIncident(args.id);
  if (incident.status === ProviderIncidentStatus.RESOLVED) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "Resolved incidents cannot be acknowledged.");
  }
  const updated = await prisma.providerIncident.update({
    where: { id: incident.id },
    data: {
      status: ProviderIncidentStatus.ACKNOWLEDGED,
      acknowledgedAt: new Date(),
      acknowledgedById: args.actorUserId,
      acknowledgment: args.note.trim(),
    },
    include: incidentInclude,
  });
  return toPublic(updated);
}

export async function recoverProviderIncident(args: {
  id: string;
  actorUserId: string;
  action: ProviderRecoveryAction;
  note: string;
}): Promise<ProviderIncidentPublic> {
  const incident = await getIncident(args.id);
  if (incident.status === ProviderIncidentStatus.RESOLVED) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "Provider incident is already resolved.");
  }

  if (args.action === ProviderRecoveryAction.RECHECK) {
    const snapshot = await getProviderCircuitSnapshot(
      incident.tenantId,
      incident.providerKey,
      Date.now(),
      true,
    );
    const healthy = snapshot.telemetryAvailable && snapshot.state === "closed";
    const updated = await prisma.providerIncident.update({
      where: { id: incident.id },
      data: {
        openKey: healthy ? null : incident.openKey,
        status: healthy
          ? ProviderIncidentStatus.RESOLVED
          : ProviderIncidentStatus.RECOVERING,
        recoveryAction: ProviderRecoveryAction.RECHECK,
        recoveryNote: args.note.trim(),
        snapshot: snapshot as unknown as Prisma.InputJsonValue,
        lastObservedAt: new Date(snapshot.evaluatedAt),
        resolvedAt: healthy ? new Date(snapshot.evaluatedAt) : null,
      },
      include: incidentInclude,
    });
    return toPublic(updated);
  }

  const resolvedAt = new Date();
  if (args.action === ProviderRecoveryAction.PROMOTE_FALLBACK) {
    if (!incident.routeId) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "The incident route no longer exists.");
    }
    const route = await prisma.providerRoute.findUnique({
      where: { id: incident.routeId },
    });
    if (!route?.fallbackProviderKey) {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "No fallback provider is configured.");
    }
    const fallbackProviderKey = route.fallbackProviderKey; // non-null (checked above)
    await prisma.$transaction(async (tx) => {
      // Claim the incident ATOMICALLY before swapping. A concurrent second
      // PROMOTE_FALLBACK on the same incident finds it already resolved
      // (count 0) and rolls back — otherwise a double swap would silently
      // revert the failover back onto the failing provider.
      const claimed = await tx.providerIncident.updateMany({
        where: { id: incident.id, status: { in: ACTIVE_STATUSES } },
        data: {
          openKey: null,
          status: ProviderIncidentStatus.RESOLVED,
          recoveryAction: ProviderRecoveryAction.PROMOTE_FALLBACK,
          recoveryNote: args.note.trim(),
          resolvedAt,
        },
      });
      if (claimed.count !== 1) {
        throw new ApiError(
          ErrorCodes.CONFLICT,
          409,
          "Provider incident is no longer active.",
        );
      }
      await tx.providerRoute.update({
        where: { id: route.id },
        data: {
          providerKey: fallbackProviderKey,
          config: route.fallbackConfig,
          fallbackProviderKey: route.providerKey,
          fallbackConfig: route.config,
        },
      });
    });
    resetCircuitCache();
    return getIncident(incident.id).then(toPublic);
  }

  if (args.action === ProviderRecoveryAction.DISABLE_ROUTE) {
    if (!incident.routeId) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "The incident route no longer exists.");
    }
    await prisma.$transaction([
      prisma.providerRoute.update({
        where: { id: incident.routeId },
        data: { isActive: false },
      }),
      prisma.providerIncident.update({
        where: { id: incident.id },
        data: {
          openKey: null,
          status: ProviderIncidentStatus.RESOLVED,
          recoveryAction: ProviderRecoveryAction.DISABLE_ROUTE,
          recoveryNote: args.note.trim(),
          resolvedAt,
        },
      }),
    ]);
    resetCircuitCache();
    return getIncident(incident.id).then(toPublic);
  }

  if (args.action !== ProviderRecoveryAction.MANUAL_RESOLVE) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Unsupported recovery action.");
  }
  const updated = await prisma.providerIncident.update({
    where: { id: incident.id },
    data: {
      openKey: null,
      status: ProviderIncidentStatus.RESOLVED,
      recoveryAction: ProviderRecoveryAction.MANUAL_RESOLVE,
      recoveryNote: args.note.trim(),
      resolvedAt,
    },
    include: incidentInclude,
  });
  return toPublic(updated);
}
