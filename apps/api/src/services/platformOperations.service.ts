import crypto from "node:crypto";
import {
  PlatformOperationMode,
  PlatformOperationStatus,
  PlatformOperationType,
  Prisma,
  prisma,
} from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";

const TERMINAL_STATUSES = new Set<PlatformOperationStatus>([
  PlatformOperationStatus.SUCCEEDED,
  PlatformOperationStatus.FAILED,
  PlatformOperationStatus.CANCELLED,
]);

export type PlatformEnvironment = "staging" | "production";

export interface CreatePlatformOperationInput {
  tenantId: string;
  requestedByUserId: string;
  idempotencyKey: string;
  type: PlatformOperationType;
  mode: PlatformOperationMode;
  environment: PlatformEnvironment;
  reason: string;
  targetVersion?: string;
  backupRef?: string;
  confirmation?: string;
}

export interface PlatformOperationPlan {
  version: 1;
  type: PlatformOperationType;
  mode: PlatformOperationMode;
  environment: PlatformEnvironment;
  safeguards: string[];
  steps: string[];
  requiredInputs: Record<string, string>;
}

export function requiredOperationConfirmation(input: {
  type: PlatformOperationType;
  mode: PlatformOperationMode;
  environment: PlatformEnvironment;
}): string | null {
  if (
    input.mode === PlatformOperationMode.LIVE &&
    input.environment === "production" &&
    (input.type === PlatformOperationType.RESTORE ||
      input.type === PlatformOperationType.DEPLOY)
  ) {
    return `${input.type} production`;
  }
  return null;
}

export function buildPlatformOperationPlan(input: {
  type: PlatformOperationType;
  mode: PlatformOperationMode;
  environment: PlatformEnvironment;
  targetVersion?: string;
  backupRef?: string;
}): PlatformOperationPlan {
  if (
    input.type === PlatformOperationType.DEPLOY &&
    !input.targetVersion?.trim()
  ) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "A release version or immutable commit SHA is required for deploys.",
    );
  }
  if (
    (input.type === PlatformOperationType.RESTORE ||
      input.type === PlatformOperationType.DR_DRILL) &&
    !input.backupRef?.trim()
  ) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "A verified backup reference is required for restore and DR drills.",
    );
  }

  const sharedSafeguards = [
    "two-person approval",
    "idempotent external run",
    "signed request and callback",
    "immutable operator audit trail",
  ];

  const plans: Record<PlatformOperationType, string[]> = {
    BACKUP: [
      "create database point-in-time snapshot",
      "snapshot object storage and configuration manifest",
      "verify checksums and restore metadata",
      "publish encrypted backup reference and retention expiry",
    ],
    RESTORE: [
      "validate backup checksum and encryption key access",
      "enable maintenance gate and quiesce writers",
      "restore database and object manifests",
      "run schema, tenant-isolation, and message-integrity probes",
      "resume traffic only after verification passes",
    ],
    DR_DRILL: [
      "provision isolated recovery environment",
      "restore selected backup without production traffic",
      "run recovery-time and recovery-point probes",
      "destroy isolated drill resources after evidence capture",
    ],
    DEPLOY: [
      "verify signed artifact and migration compatibility",
      "run pre-deploy health and backup gate",
      "roll out canary and evaluate error/latency guardrails",
      "promote or automatically roll back",
      "run post-deploy tenant-isolation smoke tests",
    ],
  };

  return {
    version: 1,
    type: input.type,
    mode: input.mode,
    environment: input.environment,
    safeguards: sharedSafeguards,
    steps: plans[input.type],
    requiredInputs: {
      ...(input.targetVersion
        ? { targetVersion: input.targetVersion.trim() }
        : {}),
      ...(input.backupRef ? { backupRef: input.backupRef.trim() } : {}),
    },
  };
}

function validateCreateConfirmation(input: CreatePlatformOperationInput) {
  const expected = requiredOperationConfirmation(input);
  if (expected && input.confirmation?.trim() !== expected) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      `Type “${expected}” to request this live production operation.`,
    );
  }
}

export async function listPlatformOperations(args: {
  tenantId: string;
  status?: PlatformOperationStatus;
  take?: number;
}) {
  return prisma.platformOperationRun.findMany({
    where: { tenantId: args.tenantId, ...(args.status ? { status: args.status } : {}) },
    orderBy: { createdAt: "desc" },
    take: Math.min(Math.max(args.take ?? 100, 1), 250),
  });
}

export async function createPlatformOperation(
  input: CreatePlatformOperationInput,
) {
  validateCreateConfirmation(input);
  const plan = buildPlatformOperationPlan(input);
  const normalizedKey = input.idempotencyKey.trim();
  if (!normalizedKey) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "An idempotency key is required.",
    );
  }

  const existing = await prisma.platformOperationRun.findUnique({
    where: {
      tenantId_idempotencyKey: {
        tenantId: input.tenantId,
        idempotencyKey: normalizedKey,
      },
    },
  });
  if (existing) return existing;

  try {
    return await prisma.platformOperationRun.create({
      data: {
        tenantId: input.tenantId,
        requestedByUserId: input.requestedByUserId,
        idempotencyKey: normalizedKey,
        type: input.type,
        mode: input.mode,
        environment: input.environment,
        reason: input.reason.trim(),
        targetVersion: input.targetVersion?.trim() || null,
        backupRef: input.backupRef?.trim() || null,
        plan: plan as unknown as Prisma.InputJsonValue,
      },
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      const raced = await prisma.platformOperationRun.findUnique({
        where: {
          tenantId_idempotencyKey: {
            tenantId: input.tenantId,
            idempotencyKey: normalizedKey,
          },
        },
      });
      if (raced) return raced;
    }
    throw error;
  }
}

async function findScopedOperation(tenantId: string, id: string) {
  const operation = await prisma.platformOperationRun.findFirst({
    where: { id, tenantId },
  });
  if (!operation) {
    throw new ApiError(
      ErrorCodes.NOT_FOUND,
      404,
      "Platform operation not found.",
    );
  }
  return operation;
}

export async function approvePlatformOperation(args: {
  tenantId: string;
  id: string;
  approvedByUserId: string;
}) {
  const current = await findScopedOperation(args.tenantId, args.id);
  if (current.requestedByUserId === args.approvedByUserId) {
    throw new ApiError(
      ErrorCodes.FORBIDDEN,
      403,
      "Two-person approval is required; the requester cannot approve this operation.",
    );
  }
  const changed = await prisma.platformOperationRun.updateMany({
    where: {
      id: args.id,
      tenantId: args.tenantId,
      status: PlatformOperationStatus.PENDING_APPROVAL,
    },
    data: {
      status: PlatformOperationStatus.APPROVED,
      approvedByUserId: args.approvedByUserId,
      approvedAt: new Date(),
      error: null,
    },
  });
  if (changed.count !== 1) {
    throw new ApiError(
      ErrorCodes.CONFLICT,
      409,
      "Only a pending operation can be approved.",
    );
  }
  return findScopedOperation(args.tenantId, args.id);
}

export async function cancelPlatformOperation(args: {
  tenantId: string;
  id: string;
}) {
  const changed = await prisma.platformOperationRun.updateMany({
    where: {
      id: args.id,
      tenantId: args.tenantId,
      status: {
        in: [
          PlatformOperationStatus.PENDING_APPROVAL,
          PlatformOperationStatus.APPROVED,
        ],
      },
    },
    data: {
      status: PlatformOperationStatus.CANCELLED,
      completedAt: new Date(),
    },
  });
  if (changed.count !== 1) {
    throw new ApiError(
      ErrorCodes.CONFLICT,
      409,
      "Only a pending or approved operation can be cancelled.",
    );
  }
  return findScopedOperation(args.tenantId, args.id);
}

export function signPlatformOperationPayload(
  rawBody: string,
  timestamp: string,
  secret: string,
): string {
  return `sha256=${crypto
    .createHmac("sha256", secret)
    .update(`${timestamp}.${rawBody}`)
    .digest("hex")}`;
}

export function verifyPlatformOperationSignature(args: {
  rawBody: string;
  timestamp: string | undefined;
  signature: string | undefined;
  secret: string;
  now?: number;
}): boolean {
  if (!args.timestamp || !args.signature || !/^\d+$/.test(args.timestamp)) {
    return false;
  }
  const age = Math.abs((args.now ?? Date.now()) - Number(args.timestamp) * 1000);
  if (age > 5 * 60 * 1000) return false;
  const expected = signPlatformOperationPayload(
    args.rawBody,
    args.timestamp,
    args.secret,
  );
  const actualBuffer = Buffer.from(args.signature);
  const expectedBuffer = Buffer.from(expected);
  return (
    actualBuffer.length === expectedBuffer.length &&
    crypto.timingSafeEqual(actualBuffer, expectedBuffer)
  );
}

function orchestratorConfig() {
  const url = process.env.PLATFORM_OPERATIONS_WEBHOOK_URL?.trim();
  const secret = process.env.PLATFORM_OPERATIONS_WEBHOOK_SECRET?.trim();
  if (!url || !secret) {
    throw new ApiError(
      ErrorCodes.CONFLICT,
      409,
      "Live orchestrator is not configured. Set the operations webhook URL and secret, or run a dry-run.",
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      500,
      "The platform operations webhook URL is invalid.",
    );
  }
  if (!new Set(["http:", "https:"]).has(parsed.protocol)) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      500,
      "The operations webhook must use HTTP or HTTPS.",
    );
  }
  if (
    process.env.NODE_ENV === "production" &&
    (parsed.protocol !== "https:" ||
      ["localhost", "127.0.0.1", "::1"].includes(parsed.hostname))
  ) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      500,
      "Production operations require a remote HTTPS orchestrator.",
    );
  }
  return { url: parsed.toString(), secret };
}

export async function dispatchPlatformOperation(args: {
  tenantId: string;
  id: string;
}) {
  const current = await findScopedOperation(args.tenantId, args.id);
  if (current.status !== PlatformOperationStatus.APPROVED) {
    throw new ApiError(
      ErrorCodes.CONFLICT,
      409,
      "Only an approved operation can be dispatched.",
    );
  }

  if (current.mode === PlatformOperationMode.DRY_RUN) {
    const changed = await prisma.platformOperationRun.updateMany({
      where: {
        id: current.id,
        tenantId: args.tenantId,
        status: PlatformOperationStatus.APPROVED,
      },
      data: {
        status: PlatformOperationStatus.SUCCEEDED,
        dispatchedAt: new Date(),
        completedAt: new Date(),
        result: {
          dryRun: true,
          message:
            "Plan and safeguards validated. No infrastructure command was executed.",
        },
        error: null,
      },
    });
    if (changed.count !== 1) {
      throw new ApiError(
        ErrorCodes.CONFLICT,
        409,
        "The operation was already dispatched by another operator.",
      );
    }
    return findScopedOperation(args.tenantId, args.id);
  }

  const config = orchestratorConfig();
  const reserved = await prisma.platformOperationRun.updateMany({
    where: {
      id: current.id,
      tenantId: args.tenantId,
      status: PlatformOperationStatus.APPROVED,
    },
    data: { status: PlatformOperationStatus.DISPATCHING, error: null },
  });
  if (reserved.count !== 1) {
    throw new ApiError(
      ErrorCodes.CONFLICT,
      409,
      "The operation was already dispatched by another operator.",
    );
  }

  const payload = JSON.stringify({
    operationId: current.id,
    idempotencyKey: current.idempotencyKey,
    type: current.type,
    mode: current.mode,
    environment: current.environment,
    targetVersion: current.targetVersion,
    backupRef: current.backupRef,
    plan: current.plan,
    callbackUrl: `${process.env.API_PUBLIC_URL ?? "http://localhost:3201"}/webhooks/platform-operations`,
  });
  const timestamp = String(Math.floor(Date.now() / 1000));

  try {
    const response = await fetch(config.url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-nexaflow-timestamp": timestamp,
        "x-nexaflow-signature": signPlatformOperationPayload(
          payload,
          timestamp,
          config.secret,
        ),
      },
      body: payload,
      signal: AbortSignal.timeout(15_000),
    });
    const responseText = await response.text();
    let responseBody: { runId?: string; message?: string } = {};
    try {
      responseBody = responseText ? JSON.parse(responseText) : {};
    } catch {
      responseBody = { message: responseText.slice(0, 500) };
    }
    if (!response.ok || !responseBody.runId) {
      throw new Error(
        responseBody.message ||
          `Orchestrator rejected the dispatch (${response.status}).`,
      );
    }
    await prisma.platformOperationRun.updateMany({
      where: {
        id: current.id,
        tenantId: args.tenantId,
        status: PlatformOperationStatus.DISPATCHING,
      },
      data: {
        status: PlatformOperationStatus.DISPATCHED,
        externalRunId: responseBody.runId,
        dispatchedAt: new Date(),
        error: null,
      },
    });
    return findScopedOperation(args.tenantId, args.id);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Dispatch failed.";
    await prisma.platformOperationRun.updateMany({
      where: {
        id: current.id,
        tenantId: args.tenantId,
        status: PlatformOperationStatus.DISPATCHING,
      },
      data: { status: PlatformOperationStatus.APPROVED, error: message },
    });
    throw new ApiError(ErrorCodes.INTERNAL_SERVER_ERROR, 502, message);
  }
}

export interface PlatformOperationCallback {
  operationId: string;
  externalRunId: string;
  status: "RUNNING" | "SUCCEEDED" | "FAILED";
  result?: unknown;
  error?: string;
}

export async function applyPlatformOperationCallback(
  input: PlatformOperationCallback,
) {
  return prisma.$transaction(async (tx) => {
    const current = await tx.platformOperationRun.findUnique({
      where: { id: input.operationId },
    });
    if (!current) {
      throw new ApiError(
        ErrorCodes.NOT_FOUND,
        404,
        "Platform operation not found.",
      );
    }
    if (
      current.externalRunId &&
      current.externalRunId !== input.externalRunId
    ) {
      throw new ApiError(
        ErrorCodes.FORBIDDEN,
        403,
        "External run identifier does not match the dispatched operation.",
      );
    }
    if (TERMINAL_STATUSES.has(current.status)) return current;
    if (
      current.status !== PlatformOperationStatus.DISPATCHED &&
      current.status !== PlatformOperationStatus.RUNNING
    ) {
      throw new ApiError(
        ErrorCodes.CONFLICT,
        409,
        "This operation is not waiting for an orchestrator callback.",
      );
    }

    const status = PlatformOperationStatus[input.status];
    return tx.platformOperationRun.update({
      where: { id: current.id },
      data: {
        status,
        externalRunId: input.externalRunId,
        result:
          input.result === undefined
            ? undefined
            : (input.result as Prisma.InputJsonValue),
        error:
          status === PlatformOperationStatus.FAILED
            ? input.error?.trim() || "External operation failed."
            : null,
        completedAt:
          status === PlatformOperationStatus.SUCCEEDED ||
          status === PlatformOperationStatus.FAILED
            ? new Date()
            : null,
      },
    });
  });
}
