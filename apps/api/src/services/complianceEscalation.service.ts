import { Worker } from "bullmq";
import {
  prisma,
  ComplianceEscalationStage,
  PlatformActionCode,
  PlatformActionSeverity,
  PlatformActionStatus,
  TenantStatus,
} from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import {
  getQueueConnection,
  getComplianceEscalationQueue,
  trackWorker,
  type ComplianceEscalationJobData,
} from "../lib/queue";
import { logAudit } from "./audit.service";
import { setTenantThrottleOverride } from "./sendThrottle.service";

// ============================================================================
// Compliance suspension ladder (Tier 2 feature plan).
//
// Consumes OPEN PlatformActionItem signals already gathered by
// platformMonitor.service.ts (COMPLIANCE_BLOCK_SPIKE, WABA_QUALITY_DEGRADED,
// TEMPLATE_REJECTION_RATE, SUSPICIOUS_BULK_SEND) and escalates a tenant
// through NONE -> WARN -> THROTTLE -> BLOCK -> SUSPEND.
//
// SUSPEND is deliberately never auto-applied: it's the platform's highest-
// blast-radius action (Tenant.status = SUSPENDED blocks every authenticated
// request for that tenant, already enforced at the auth-context layer). The
// ladder caps automatic enforcement at BLOCK and raises a
// COMPLIANCE_ESCALATION_SUSPEND_PENDING platform item + pendingSuspendConfirmation
// flag; a SuperAdmin confirms via confirmSuspend() before Tenant.status flips.
//
// Enforcement per stage:
//   NONE / WARN   -> no send restriction (WARN is informational only).
//   THROTTLE      -> tenant's send-rate ceiling reduced via a Redis override
//                     consumed by sendThrottle.service.ts.
//   BLOCK         -> same throttle reduction as THROTTLE, PLUS new campaign
//                     dispatch is refused (see campaign.service.ts
//                     dispatchCampaign's early-return check).
//   SUSPEND       -> Tenant.status = SUSPENDED (existing auth-layer
//                     enforcement takes over); throttle override cleared
//                     since it's redundant once the tenant can't authenticate.
//
// A SuperAdmin manual override (overrideStage) freezes autoManaged=false so
// the automatic scan leaves that tenant alone until clearEscalation() resets
// it. Reactivating a SUSPENDED tenant (Tenant.status back to ACTIVE) is
// intentionally NOT done here — that's the existing tenant-management
// action; this service only ever writes SUSPENDED, never ACTIVE, so the two
// lifecycles can't fight each other.
// ============================================================================

const LADDER_CODES: PlatformActionCode[] = [
  PlatformActionCode.COMPLIANCE_BLOCK_SPIKE,
  PlatformActionCode.WABA_QUALITY_DEGRADED,
  PlatformActionCode.TEMPLATE_REJECTION_RATE,
  PlatformActionCode.SUSPICIOUS_BULK_SEND,
];

// Per-second send-rate ceiling applied at THROTTLE and BLOCK stages.
const THROTTLE_REDUCED_PER_SECOND_LIMIT = 2;

const SCAN_INTERVAL_MS = 15 * 60 * 1000; // every 15 minutes

function dayKey(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

let cachedSuperAdminId: string | null = null;
async function systemActorUserId(): Promise<string> {
  if (cachedSuperAdminId) return cachedSuperAdminId;
  const u = await prisma.user.findFirst({
    where: { role: "SUPER_ADMIN" },
    select: { id: true },
  });
  cachedSuperAdminId = u?.id ?? "system";
  return cachedSuperAdminId;
}

// ----------------------------------------------------------------------------
// Ladder stage computation — pure, unit-tested.
// ----------------------------------------------------------------------------

export interface LadderSignal {
  severity: PlatformActionSeverity;
  code?: PlatformActionCode;
}

export function computeLadderStage(signals: LadderSignal[]): {
  stage: ComplianceEscalationStage;
  reason: string;
} {
  const urgent = signals.filter((s) => s.severity === PlatformActionSeverity.URGENT).length;
  const high = signals.filter((s) => s.severity === PlatformActionSeverity.HIGH).length;
  const medium = signals.filter((s) => s.severity === PlatformActionSeverity.MEDIUM).length;

  if (urgent >= 2 || (urgent >= 1 && high >= 2)) {
    return {
      stage: ComplianceEscalationStage.SUSPEND,
      reason: `${urgent} urgent + ${high} high compliance signal(s) open.`,
    };
  }
  if (urgent >= 1 || high >= 2) {
    return {
      stage: ComplianceEscalationStage.BLOCK,
      reason: `${urgent} urgent + ${high} high compliance signal(s) open.`,
    };
  }
  if (high >= 1 || medium >= 2) {
    return {
      stage: ComplianceEscalationStage.THROTTLE,
      reason: `${high} high + ${medium} medium compliance signal(s) open.`,
    };
  }
  if (medium >= 1) {
    return {
      stage: ComplianceEscalationStage.WARN,
      reason: `${medium} medium compliance signal(s) open.`,
    };
  }
  return { stage: ComplianceEscalationStage.NONE, reason: "" };
}

// ----------------------------------------------------------------------------
// Enforcement side-effects per stage.
// ----------------------------------------------------------------------------

async function applyEnforcement(
  tenantId: string,
  stage: ComplianceEscalationStage,
): Promise<void> {
  switch (stage) {
    case ComplianceEscalationStage.NONE:
    case ComplianceEscalationStage.WARN:
    case ComplianceEscalationStage.SUSPEND:
      // SUSPEND relies on Tenant.status enforcement at the auth layer; a
      // throttle override would be redundant (the tenant can't authenticate
      // to send at all) and would linger uselessly if later un-suspended.
      await setTenantThrottleOverride(tenantId, null);
      break;
    case ComplianceEscalationStage.THROTTLE:
    case ComplianceEscalationStage.BLOCK:
      await setTenantThrottleOverride(tenantId, THROTTLE_REDUCED_PER_SECOND_LIMIT);
      break;
  }
}

async function upsertSuspendPendingItem(tenantId: string, reason: string): Promise<void> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { name: true },
  });
  await prisma.platformActionItem.upsert({
    where: {
      dedupeKey: `${PlatformActionCode.COMPLIANCE_ESCALATION_SUSPEND_PENDING}:${tenantId}:${dayKey()}`,
    },
    create: {
      code: PlatformActionCode.COMPLIANCE_ESCALATION_SUSPEND_PENDING,
      severity: PlatformActionSeverity.URGENT,
      title: `${tenant?.name ?? "Tenant"}: suspension recommended`,
      body: `The compliance ladder recommends SUSPEND (${reason}). Auto-enforcement is capped at BLOCK — confirm to suspend this tenant.`,
      targetTenantId: tenantId,
      context: { reason },
      dedupeKey: `${PlatformActionCode.COMPLIANCE_ESCALATION_SUSPEND_PENDING}:${tenantId}:${dayKey()}`,
    },
    update: {
      status: PlatformActionStatus.OPEN,
      resolvedAt: null,
      resolvedByUserId: null,
      snoozedUntil: null,
      body: `The compliance ladder recommends SUSPEND (${reason}). Auto-enforcement is capped at BLOCK — confirm to suspend this tenant.`,
      context: { reason },
    },
  });
}

// ----------------------------------------------------------------------------
// Scan — the automatic ladder. Called by the worker on a 15-minute cadence.
// ----------------------------------------------------------------------------

async function applyLadderForTenant(
  tenantId: string,
  signals: LadderSignal[],
): Promise<boolean> {
  const existing = await prisma.complianceEscalation.findUnique({ where: { tenantId } });
  // A SuperAdmin override freezes this tenant — the automatic scan leaves
  // it alone until clearEscalation() resets autoManaged.
  if (existing && !existing.autoManaged) return false;

  const { stage: computedStage, reason } = computeLadderStage(signals);
  const signalCodes = [...new Set(signals.map((s) => s.code).filter((c): c is PlatformActionCode => Boolean(c)))];

  let appliedStage = computedStage;
  let pendingSuspendConfirmation = false;
  if (computedStage === ComplianceEscalationStage.SUSPEND) {
    appliedStage = ComplianceEscalationStage.BLOCK;
    pendingSuspendConfirmation = true;
  }

  const currentStage = existing?.stage ?? ComplianceEscalationStage.NONE;
  const currentPending = existing?.pendingSuspendConfirmation ?? false;
  const unchanged = currentStage === appliedStage && currentPending === pendingSuspendConfirmation;

  await prisma.complianceEscalation.upsert({
    where: { tenantId },
    create: {
      tenantId,
      stage: appliedStage,
      reason,
      signalCodes,
      pendingSuspendConfirmation,
      autoManaged: true,
      stageChangedAt: new Date(),
    },
    update: {
      stage: appliedStage,
      reason,
      signalCodes,
      pendingSuspendConfirmation,
      ...(unchanged ? {} : { stageChangedAt: new Date(), stageChangedByUserId: null }),
    },
  });

  await applyEnforcement(tenantId, appliedStage);

  if (pendingSuspendConfirmation) {
    await upsertSuspendPendingItem(tenantId, reason);
  }

  if (!unchanged) {
    await logAudit({
      tenantId,
      userId: await systemActorUserId(),
      action: "COMPLIANCE_ESCALATION_STAGE_CHANGE",
      resource: "ComplianceEscalation",
      resourceId: tenantId,
      oldValues: { stage: currentStage },
      newValues: { stage: appliedStage, reason, pendingSuspendConfirmation },
    });
  }

  return !unchanged;
}

export interface ComplianceEscalationScanResult {
  tenantsScanned: number;
  stageChanges: number;
}

export async function runComplianceEscalationScan(): Promise<ComplianceEscalationScanResult> {
  const [openSignals, existingRows] = await Promise.all([
    prisma.platformActionItem.findMany({
      where: {
        status: PlatformActionStatus.OPEN,
        code: { in: LADDER_CODES },
        targetTenantId: { not: null },
      },
      select: { targetTenantId: true, severity: true, code: true },
    }),
    prisma.complianceEscalation.findMany({
      where: { stage: { not: ComplianceEscalationStage.NONE } },
      select: { tenantId: true },
    }),
  ]);

  const signalsByTenant = new Map<string, LadderSignal[]>();
  for (const item of openSignals) {
    if (!item.targetTenantId) continue;
    const list = signalsByTenant.get(item.targetTenantId) ?? [];
    list.push({ severity: item.severity, code: item.code });
    signalsByTenant.set(item.targetTenantId, list);
  }

  const tenantIds = new Set<string>([
    ...signalsByTenant.keys(),
    ...existingRows.map((r) => r.tenantId),
  ]);

  let stageChanges = 0;
  for (const tenantId of tenantIds) {
    try {
      const changed = await applyLadderForTenant(tenantId, signalsByTenant.get(tenantId) ?? []);
      if (changed) stageChanges += 1;
    } catch (err) {
      console.error(
        `[compliance-escalation] tenant ${tenantId} failed:`,
        (err as Error).message,
      );
    }
  }

  return { tenantsScanned: tenantIds.size, stageChanges };
}

// ----------------------------------------------------------------------------
// SuperAdmin actions (routes call these).
// ----------------------------------------------------------------------------

export async function confirmSuspend(tenantId: string, actingUserId: string): Promise<void> {
  const escalation = await prisma.complianceEscalation.findUnique({ where: { tenantId } });
  if (!escalation || !escalation.pendingSuspendConfirmation) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "No pending suspend confirmation for this tenant.",
    );
  }

  await prisma.$transaction([
    prisma.tenant.update({ where: { id: tenantId }, data: { status: TenantStatus.SUSPENDED, partnerActivationSuspendedAt: null } }),
    prisma.complianceEscalation.update({
      where: { tenantId },
      data: {
        stage: ComplianceEscalationStage.SUSPEND,
        pendingSuspendConfirmation: false,
        autoManaged: false,
        stageChangedAt: new Date(),
        stageChangedByUserId: actingUserId,
      },
    }),
  ]);
  await setTenantThrottleOverride(tenantId, null);

  await logAudit({
    tenantId,
    userId: actingUserId,
    action: "COMPLIANCE_ESCALATION_SUSPEND_CONFIRMED",
    resource: "Tenant",
    resourceId: tenantId,
    newValues: { status: "SUSPENDED", reason: escalation.reason },
  });
}

export async function overrideStage(
  tenantId: string,
  stage: ComplianceEscalationStage,
  actingUserId: string,
  reason: string,
): Promise<void> {
  const escalationUpsert = prisma.complianceEscalation.upsert({
    where: { tenantId },
    create: {
      tenantId,
      stage,
      reason,
      autoManaged: false,
      pendingSuspendConfirmation: false,
      stageChangedByUserId: actingUserId,
      stageChangedAt: new Date(),
    },
    update: {
      stage,
      reason,
      autoManaged: false,
      pendingSuspendConfirmation: false,
      stageChangedByUserId: actingUserId,
      stageChangedAt: new Date(),
    },
  });
  if (stage === ComplianceEscalationStage.SUSPEND) {
    await prisma.$transaction([
      escalationUpsert,
      prisma.tenant.update({ where: { id: tenantId }, data: { status: TenantStatus.SUSPENDED, partnerActivationSuspendedAt: null } }),
    ]);
  } else {
    await escalationUpsert;
  }
  await applyEnforcement(tenantId, stage);

  await logAudit({
    tenantId,
    userId: actingUserId,
    action: "COMPLIANCE_ESCALATION_MANUAL_OVERRIDE",
    resource: "ComplianceEscalation",
    resourceId: tenantId,
    newValues: { stage, reason },
  });
}

export async function clearEscalation(tenantId: string, actingUserId: string): Promise<void> {
  await prisma.complianceEscalation.upsert({
    where: { tenantId },
    create: {
      tenantId,
      stage: ComplianceEscalationStage.NONE,
      reason: "",
      autoManaged: true,
      pendingSuspendConfirmation: false,
      stageChangedByUserId: actingUserId,
      stageChangedAt: new Date(),
    },
    update: {
      stage: ComplianceEscalationStage.NONE,
      reason: "",
      autoManaged: true,
      pendingSuspendConfirmation: false,
      stageChangedByUserId: actingUserId,
      stageChangedAt: new Date(),
    },
  });
  await setTenantThrottleOverride(tenantId, null);

  await logAudit({
    tenantId,
    userId: actingUserId,
    action: "COMPLIANCE_ESCALATION_CLEARED",
    resource: "ComplianceEscalation",
    resourceId: tenantId,
    newValues: { stage: "NONE" },
  });
}

export interface ListEscalationsFilter {
  stage?: ComplianceEscalationStage;
  pendingSuspendConfirmation?: boolean;
}

export async function listEscalations(filter: ListEscalationsFilter = {}) {
  return prisma.complianceEscalation.findMany({
    where: {
      ...(filter.stage ? { stage: filter.stage } : { stage: { not: ComplianceEscalationStage.NONE } }),
      ...(filter.pendingSuspendConfirmation !== undefined
        ? { pendingSuspendConfirmation: filter.pendingSuspendConfirmation }
        : {}),
    },
    include: { tenant: { select: { id: true, name: true, status: true } } },
    orderBy: { stageChangedAt: "desc" },
    take: 200,
  });
}

// ----------------------------------------------------------------------------
// BullMQ worker
// ----------------------------------------------------------------------------

const SCAN_JOB_NAME = "compliance-escalation-scan";
let complianceEscalationWorker: Worker<ComplianceEscalationJobData> | null = null;

export async function startComplianceEscalationWorker(): Promise<void> {
  if (complianceEscalationWorker) return;
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    console.warn(
      "[compliance-escalation] database unavailable; worker not started.",
    );
    return;
  }

  const q = getComplianceEscalationQueue();
  try {
    await q.removeJobScheduler(SCAN_JOB_NAME).catch(() => undefined);
    await q.upsertJobScheduler(
      SCAN_JOB_NAME,
      { every: SCAN_INTERVAL_MS },
      { name: SCAN_JOB_NAME, data: { kind: "scan" } },
    );
  } catch (err) {
    console.warn(
      "[compliance-escalation] could not register scan scheduler:",
      (err as Error).message,
    );
    return;
  }

  complianceEscalationWorker = new Worker<ComplianceEscalationJobData>(
    "compliance-escalation",
    async () => {
      const result = await runComplianceEscalationScan();
      if (result.stageChanges > 0) {
        console.warn(
          `[compliance-escalation] scan changed ${result.stageChanges} tenant stage(s) of ${result.tenantsScanned} scanned`,
        );
      }
      return result;
    },
    { connection: getQueueConnection(), concurrency: 1 },
  );

  complianceEscalationWorker.on("failed", (job, err) => {
    console.error(
      `[compliance-escalation] job ${job?.id} failed:`,
      err?.message,
    );
  });
  complianceEscalationWorker.on("error", (err) => {
    console.error("[compliance-escalation] worker error:", err.message);
  });

  trackWorker(complianceEscalationWorker);
}

export function stopComplianceEscalationWorker(): void {
  if (!complianceEscalationWorker) return;
  void complianceEscalationWorker.close();
  complianceEscalationWorker = null;
}
